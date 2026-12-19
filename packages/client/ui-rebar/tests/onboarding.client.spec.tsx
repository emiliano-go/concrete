// @vitest-environment jsdom
/**
 * The first-login wizard as a person meets it: the first-run decision, the
 * local-only path, the join path with a connection test, the deferral, and the
 * refusals that keep a step from moving on.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { OnboardingWizard } from '../src/client/OnboardingWizard.tsx'
import {
  DONE_KEY,
  DRAFT_KEY,
  SKIP_KEY,
  needsOnboarding,
  shouldAutoOpen,
  summaryOf,
  validateStep,
  visibleSteps,
  defaultDraft,
} from '../src/client/onboarding.ts'
import { resetOrgApi } from '../src/client/orgApi.ts'
import { normalizeServerUrl, readServerUrl, writeServerUrl } from '../src/client/serverUrl.ts'

/** A readable answer without depending on jsdom's Response implementation. */
function answer(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    type: 'basic',
    json: async () => body,
  } as Response
}

/** A browser-ish redirect answer, as the OIDC probe reads it. */
function redirect(): Response {
  return { ok: false, status: 302, type: 'opaqueredirect', json: async () => null } as Response
}

const PROFILE = {
  id: 'ana', display_name: 'Ana Lima', email: '', locale: '', timezone: 'UTC',
  onboarded: false, default_scope: '', onboarding: { profile: false, org: false, scope: false },
}

/** The engine's onboarding report around a profile. */
function report(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    ok: true,
    user: 'ana',
    profile: PROFILE,
    steps: { profile: false, org: false, scope: false },
    required: ['profile', 'org', 'scope'],
    complete: false,
    ...overrides,
  }
}

const fetchMock = vi.fn<typeof fetch>()

/** The URL of a fetch input, whatever form it took. */
function urlOf(input: RequestInfo | URL): URL {
  if (input instanceof URL) return input
  if (typeof input === 'string') return new URL(input, 'http://localhost')
  return new URL(input.url, 'http://localhost')
}

/** A request body as text, for the JSON the wizard sends. */
function textOf(body: BodyInit | null | undefined): string {
  return typeof body === 'string' ? body : ''
}

/** Calls the mocked wire saw, as `METHOD path`. */
function calls(): string[] {
  return fetchMock.mock.calls.map(([input, init]) => {
    const url = urlOf(input)
    return `${init?.method ?? 'GET'} ${url.pathname}`
  })
}

/** The JSON body sent for one method and path. */
function bodyOf(method: string, path: string): Record<string, unknown> | undefined {
  for (const [input, init] of fetchMock.mock.calls) {
    const url = urlOf(input)
    if (url.pathname === path && (init?.method ?? 'GET') === method && textOf(init?.body) !== '') {
      const parsed: unknown = JSON.parse(textOf(init?.body))
      if (typeof parsed === 'object' && parsed !== null) return parsed as Record<string, unknown>
    }
  }
  return undefined
}

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
  window.localStorage.clear()
  window.sessionStorage.clear()
  fetchMock.mockImplementation(async (input, init) => {
    const url = urlOf(input)
    const method = init?.method ?? 'GET'
    if (url.pathname === '/healthz') return answer({ ok: true })
    if (url.pathname === '/v1/rebar/capabilities') return answer({ tools: [{ tool: 'shopping' }, { tool: 'expenses' }] })
    if (url.pathname === '/v1/rebar/me' && method === 'GET') return answer({ user: 'ana', admin: false, orgs: [] })
    if (url.pathname === '/v1/rebar/auth/oidc/login') return redirect()
    if (url.pathname === '/v1/rebar/orgs' && method === 'GET') return answer({ orgs: [] })
    if (url.pathname === '/v1/rebar/me/profile' && method === 'GET') return answer(PROFILE)
    if (url.pathname === '/v1/rebar/me/profile' && method === 'POST') {
      const sent: unknown = JSON.parse(textOf(init?.body) || '{}')
      return answer({ ok: true, profile: { ...PROFILE, ...(typeof sent === 'object' && sent !== null ? sent : {}) } })
    }
    if (url.pathname === '/v1/rebar/me/onboarding' && method === 'GET') return answer(report())
    if (url.pathname === '/v1/rebar/me/onboarding' && method === 'POST') {
      return answer(report({ complete: true }))
    }
    if (url.pathname === '/v1/rebar/invites/accept') return answer({ org: 'acme', role: 'member' })
    return answer({ error: { message: 'not found' } }, 404)
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  resetOrgApi()
})

describe('the first-run decision', () => {
  it('opens only while setup is unfinished, unskipped, and not already opened', () => {
    const pending = report() as never
    expect(needsOnboarding(pending)).toBe(true)
    expect(needsOnboarding(pending, { skipped: true })).toBe(false)
    expect(needsOnboarding(pending, { done: true })).toBe(false)
    expect(needsOnboarding(report({ complete: true }) as never)).toBe(false)
    expect(needsOnboarding(null)).toBe(false)
    expect(shouldAutoOpen(pending, 'hub')).toBe(true)
    expect(shouldAutoOpen(pending, 'org')).toBe(false)
    expect(shouldAutoOpen(pending, 'hub', { opened: true })).toBe(false)
  })

  it('hides the server and organization steps for a local-only draft', () => {
    const local = defaultDraft()
    expect(visibleSteps(local)).not.toContain('server')
    expect(visibleSteps(local)).not.toContain('org')
    const org = { ...local, workspace: 'org' as const }
    expect(visibleSteps(org)).toEqual(expect.arrayContaining(['server', 'org']))
  })

  it('refuses a profile step without a name and a privacy step without consent', () => {
    const draft = defaultDraft()
    expect(validateStep('profile', draft)).toBe('a display name is required')
    expect(validateStep('profile', { ...draft, displayName: 'Ana' })).toBe('')
    expect(validateStep('privacy', draft)).toBe('confirm what is stored before finishing')
    expect(validateStep('privacy', { ...draft, consent: { accepted: true, at: 'now' } })).toBe('')
  })

  it('summarises the answers the review shows', () => {
    const draft = { ...defaultDraft(), displayName: 'Ana', workspace: 'local' as const }
    const rows = summaryOf(draft)
    expect(rows).toEqual(expect.arrayContaining([
      { label: 'Name', value: 'Ana' },
      { label: 'Workspace', value: 'Local only' },
    ]))
  })
})

describe('the server address', () => {
  it('accepts an origin, with or without a scheme, and refuses a path or credentials', () => {
    expect(normalizeServerUrl('rebar.example.com', 'http://localhost:3000')).toBe('https://rebar.example.com')
    expect(normalizeServerUrl('https://rebar.example.com/', 'http://localhost:3000')).toBe('https://rebar.example.com')
    expect(normalizeServerUrl('', 'http://localhost:3000')).toBe('')
    expect(normalizeServerUrl('http://localhost:3000', 'http://localhost:3000')).toBe('')
    expect(() => normalizeServerUrl('https://rebar.example.com/app', 'http://localhost:3000')).toThrow(/origin only/)
    expect(() => normalizeServerUrl('https://ana:secret@rebar.example.com', 'http://localhost:3000')).toThrow(/credentials/)
    expect(() => normalizeServerUrl('ftp://rebar.example.com', 'http://localhost:3000')).toThrow(/http or https/)
  })

  it('keeps the choice and clears an organization that belonged to the old server', () => {
    window.localStorage.setItem('dsh.rebar.org', 'acme')
    window.localStorage.setItem('dsh.rebar.scope', 'org')
    writeServerUrl('https://rebar.example.com')
    expect(readServerUrl()).toBe('https://rebar.example.com')
    expect(window.localStorage.getItem('dsh.rebar.org')).toBeNull()
    expect(window.localStorage.getItem('dsh.rebar.scope')).toBe('personal')
    writeServerUrl('')
    expect(readServerUrl()).toBe('')
  })
})

describe('the local-only path', () => {
  it('walks the steps and writes the profile and three onboarding answers', async () => {
    const onClose = vi.fn()
    render(<OnboardingWizard onClose={onClose} />)
    expect(await screen.findByRole('heading', { name: 'Welcome' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Get started' }))

    fireEvent.click(await screen.findByLabelText(/Just me, on this server/))
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))

    fireEvent.change(await screen.findByLabelText(/Display name/), { target: { value: 'Ana Lima' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))

    fireEvent.click(await screen.findByRole('button', { name: 'Continue' })) // defaults
    fireEvent.click(await screen.findByLabelText(/I understand what is stored/))
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))

    expect(await screen.findByRole('heading', { name: 'Review' })).toBeTruthy()
    expect(screen.getByText('Ana Lima')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Finish setup' }))

    await waitFor(() => { expect(onClose).toHaveBeenCalled() })
    expect(calls()).toEqual(expect.arrayContaining([
      'POST /v1/rebar/me/profile',
      'POST /v1/rebar/me/onboarding',
    ]))
    expect(bodyOf('POST', '/v1/rebar/me/profile')).toMatchObject({ display_name: 'Ana Lima' })
    const steps = fetchMock.mock.calls
      .filter(([input, init]) => urlOf(input).pathname === '/v1/rebar/me/onboarding' && init?.method === 'POST')
      .map(([, init]) => {
        const parsed: unknown = JSON.parse(textOf(init?.body))
        return parsed as { step: string; value?: string }
      })
    expect(steps).toEqual([
      { step: 'profile', value: 'Ana Lima' },
      { step: 'org', value: 'local' },
      { step: 'scope', value: 'personal' },
    ])
    expect(window.localStorage.getItem(DONE_KEY)).not.toBeNull()
    expect(window.localStorage.getItem(DRAFT_KEY)).toBeNull()
  })
})

describe('the join path', () => {
  it('tests the server, redeems an invitation, and finishes in the organization', async () => {
    const onClose = vi.fn()
    render(<OnboardingWizard onClose={onClose} />)
    await screen.findByRole('heading', { name: 'Welcome' })
    fireEvent.click(screen.getByRole('button', { name: 'Get started' }))

    fireEvent.click(await screen.findByLabelText(/With an organization/))
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))

    fireEvent.change(await screen.findByLabelText(/REBAR server address/), {
      target: { value: 'https://rebar.example.com' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Test connection' }))
    expect(await screen.findByText(/Connected to https:\/\/rebar.example.com/)).toBeTruthy()
    expect(screen.getByText('2 tools declared')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))

    fireEvent.change(await screen.findByLabelText(/Invitation code/), { target: { value: 'abc123' } })
    fireEvent.click(screen.getByRole('button', { name: 'Join organization' }))

    fireEvent.change(await screen.findByLabelText(/Display name/), { target: { value: 'Ana Lima' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Continue' }))
    fireEvent.click(await screen.findByLabelText(/I understand what is stored/))
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Finish setup' }))

    await waitFor(() => { expect(onClose).toHaveBeenCalled() })
    expect(bodyOf('POST', '/v1/rebar/invites/accept')).toEqual({ code: 'abc123' })
    expect(window.localStorage.getItem('dsh.rebar.org')).toBe('acme')
    expect(window.localStorage.getItem('dsh.rebar.scope')).toBe('org')
  })

  it('keeps a deferred organization out of the finish after one was joined', async () => {
    const onClose = vi.fn()
    render(<OnboardingWizard onClose={onClose} />)
    await screen.findByRole('heading', { name: 'Welcome' })
    fireEvent.click(screen.getByRole('button', { name: 'Get started' }))
    fireEvent.click(await screen.findByLabelText(/With an organization/))
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Continue' })) // page's own server
    fireEvent.change(await screen.findByLabelText(/Invitation code/), { target: { value: 'abc123' } })
    fireEvent.click(screen.getByRole('button', { name: 'Join organization' }))

    // Back on the organization step, the reader changes their mind.
    fireEvent.click(await screen.findByRole('button', { name: 'Back' }))
    fireEvent.click(await screen.findByLabelText(/Not now/))
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))

    fireEvent.change(await screen.findByLabelText(/Display name/), { target: { value: 'Ana Lima' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Continue' })) // defaults
    fireEvent.click(await screen.findByLabelText(/I understand what is stored/))
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Finish setup' }))

    await waitFor(() => { expect(onClose).toHaveBeenCalled() })
    expect(window.localStorage.getItem('dsh.rebar.org')).toBeNull()
    expect(window.localStorage.getItem('dsh.rebar.scope')).toBe('personal')
  })

  it('refuses to continue when the server does not answer as REBAR', async () => {
    fetchMock.mockImplementation(async (input) => {
      const url = urlOf(input)
      if (url.pathname === '/v1/rebar/me/profile') return answer(PROFILE)
      if (url.pathname === '/v1/rebar/me/onboarding') return answer(report())
      return answer({ error: { message: 'no' } }, 404)
    })
    render(<OnboardingWizard onClose={vi.fn()} />)
    await screen.findByRole('heading', { name: 'Welcome' })
    fireEvent.click(screen.getByRole('button', { name: 'Get started' }))
    fireEvent.click(await screen.findByLabelText(/With an organization/))
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    fireEvent.change(await screen.findByLabelText(/REBAR server address/), {
      target: { value: 'https://nowhere.example.com' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Test connection' }))
    expect(await screen.findByText(/No REBAR answer from https:\/\/nowhere.example.com/)).toBeTruthy()
    expect(screen.getByText('the server did not answer as a REBAR engine')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Continue' }).hasAttribute('disabled')).toBe(true)
  })
})

describe('deferring and resuming', () => {
  it('remembers a deferred setup and keeps the draft', async () => {
    const onClose = vi.fn()
    render(<OnboardingWizard onClose={onClose} />)
    await screen.findByRole('heading', { name: 'Welcome' })
    fireEvent.click(screen.getByRole('button', { name: 'Later' }))
    expect(onClose).toHaveBeenCalled()
    expect(window.localStorage.getItem(SKIP_KEY)).not.toBeNull()
    expect(window.localStorage.getItem(DRAFT_KEY)).not.toBeNull()
  })

  it('resumes the remembered draft instead of starting over', async () => {
    window.localStorage.setItem(DRAFT_KEY, JSON.stringify({
      ...defaultDraft(),
      displayName: 'Remembered Name',
      workspace: 'local',
    }))
    render(<OnboardingWizard onClose={vi.fn()} initialStep="profile" />)
    const name = await screen.findByLabelText(/Display name/) as HTMLInputElement
    expect(name.value).toBe('Remembered Name')
  })
})

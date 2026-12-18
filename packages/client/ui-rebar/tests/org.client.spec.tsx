// @vitest-environment jsdom
/**
 * The organization surfaces as a person meets them: who the switcher says you
 * are, which workspace a switch opens, what a member may see, what an admin may
 * change, and what an engine that does not serve the API leaves on screen.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { PagesOrg } from '../src/client/PagesOrg.tsx'
import { WorkspaceSwitcher } from '../src/client/WorkspaceSwitcher.tsx'
import type { OrgController } from '../src/client/useOrg.ts'
import type { OrgIdentity, OrgSummary } from '../src/client/orgApi.ts'
import { SCOPE_KEY } from '../src/client/orgScope.ts'

/** A readable answer without depending on jsdom's Response implementation. */
function answer(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response
}

const ACME: OrgSummary = { id: 'acme', name: 'Acme', role: 'admin', memberCount: 3, mode: true }

/** An identity as the engine would report it. */
function identityOf(overrides: Partial<OrgIdentity> = {}): OrgIdentity {
  return {
    user: 'ana',
    displayName: 'Ana Lima',
    email: 'ana@example.com',
    role: 'admin',
    admin: false,
    workspace: 'ana',
    org: ACME,
    orgs: [ACME],
    orgMode: true,
    source: 'org',
    ...overrides,
  }
}

/** A controller whose writes are spies instead of requests. */
function controllerOf(overrides: Partial<OrgController> = {}): OrgController {
  return {
    identity: identityOf(),
    status: 'ready',
    error: '',
    reload: vi.fn(),
    chooseOrg: vi.fn(async () => {}),
    addOrg: vi.fn(async (name: string) => ({ ...ACME, id: name.toLowerCase(), name })),
    setMode: vi.fn(async () => {}),
    ...overrides,
  }
}

const fetchMock = vi.fn<typeof fetch>()

/**
 * Answer requests by the path they start with, and 404 everything else, the
 * way an engine without a route behaves.
 */
function route(routes: Readonly<Record<string, unknown>>): void {
  fetchMock.mockImplementation(async (input) => {
    const url = typeof input === 'string' ? input : String(input)
    for (const [prefix, body] of Object.entries(routes)) {
      if (url.startsWith(prefix)) {
        if (typeof body === 'function') return (body as (url: string, init?: RequestInit) => Response)(url, undefined)
        return answer(body)
      }
    }
    return answer({ error: { message: 'not found' } }, 404)
  })
}

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
  window.localStorage.clear()
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('the workspace switcher', () => {
  it('names the person, the organization and its mode', () => {
    render(<WorkspaceSwitcher org={controllerOf()} />)
    const trigger = screen.getByRole('button', { name: /Ana Lima, Acme, organization mode/ })
    expect(trigger.textContent).toContain('Ana Lima')
    expect(trigger.textContent).toContain('Acme')
    expect(trigger.textContent).toContain('admin')
  })

  it('lists the organizations and switches to the one chosen', async () => {
    const chooseOrg = vi.fn(async () => {})
    render(<WorkspaceSwitcher org={controllerOf({ chooseOrg })} />)
    fireEvent.click(screen.getByRole('button', { name: /Ana Lima/ }))
    const acme = await screen.findByRole('menuitem', { name: /Acme · admin/ })
    fireEvent.click(acme)
    expect(chooseOrg).toHaveBeenCalledWith('acme')
  })

  it('offers the personal workspace and a way back to settings', async () => {
    const chooseOrg = vi.fn(async () => {})
    render(<WorkspaceSwitcher org={controllerOf({ chooseOrg })} />)
    fireEvent.click(screen.getByRole('button', { name: /Ana Lima/ }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Personal workspace' }))
    expect(chooseOrg).toHaveBeenCalledWith(null)
  })

  it('says a workspace could not be read and retries it', async () => {
    const reload = vi.fn()
    render(<WorkspaceSwitcher org={controllerOf({ identity: null, status: 'error', error: 'engine offline', reload })} />)
    fireEvent.click(screen.getByRole('button', { name: 'Workspace identity' }))
    expect(await screen.findByText('Workspace could not be read')).toBeTruthy()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Try again' }))
    expect(reload).toHaveBeenCalled()
  })
})

describe('the organization page', () => {
  it('draws the identity and creates an organization', async () => {
    route({
      '/v1/rebar/orgs/acme/members': { members: [] },
      '/v1/rebar/orgs/acme/invites': { invites: [] },
      '/v1/rebar/orgs/acme/settings': { attention_window: 2048, doc_context_window: 32768 },
    })
    const addOrg = vi.fn(async (name: string) => ({ ...ACME, id: 'labs', name }))
    const chooseOrg = vi.fn(async () => {})
    render(<PagesOrg org={controllerOf({ addOrg, chooseOrg })} />)

    expect(await screen.findByRole('heading', { name: 'Organization' })).toBeTruthy()
    expect(screen.getByText(/ana@example\.com/)).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Create an organization'), { target: { value: 'Labs' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create' }))
    await waitFor(() => { expect(addOrg).toHaveBeenCalledWith('Labs') })
    await waitFor(() => { expect(chooseOrg).toHaveBeenCalledWith('labs') })
    expect(await screen.findByText('Created Labs.')).toBeTruthy()
  })

  it('shows an engine without the organization API as a state, not a failure', async () => {
    render(<PagesOrg org={controllerOf({
      identity: identityOf({ source: 'records', org: null, orgs: [], orgMode: false, role: 'member' }),
    })} />)
    expect(await screen.findByText('Organization management is not deployed on this engine.')).toBeTruthy()
    expect(screen.queryByLabelText('Create an organization')).toBeNull()
    expect(screen.queryByRole('heading', { name: /Members of/ })).toBeNull()
    // The identity the records answer carries is still on screen.
    expect(screen.getByText('Ana Lima')).toBeTruthy()
  })

  it('turns organization mode on for an admin and refuses it for a member', async () => {
    route({
      '/v1/rebar/orgs/acme/members': { members: [] },
      '/v1/rebar/orgs/acme/invites': { invites: [] },
      '/v1/rebar/orgs/acme/settings': { attention_window: 2048, doc_context_window: 32768 },
    })
    const setMode = vi.fn(async () => {})
    const { unmount } = render(<PagesOrg org={controllerOf({ setMode })} />)
    const adminSwitch = await screen.findByRole('switch', { name: 'Organization mode' })
    expect((adminSwitch as HTMLButtonElement).disabled).toBe(false)
    fireEvent.click(adminSwitch)
    expect(setMode).toHaveBeenCalledWith(false)
    unmount()

    render(<PagesOrg org={controllerOf({
      setMode,
      identity: identityOf({ role: 'member', admin: false, org: { ...ACME, role: 'member' } }),
    })} />)
    const memberSwitch = await screen.findByRole('switch', { name: 'Organization mode' })
    expect((memberSwitch as HTMLButtonElement).disabled).toBe(true)
  })

  it('hides every admin control from a member but keeps the read-only values', async () => {
    route({
      '/v1/rebar/orgs/acme/members': { members: [{ id: 'm1', user: 'ana', role: 'member' }] },
      '/v1/rebar/orgs/acme/invites': { invites: [] },
      '/v1/rebar/orgs/acme/settings': { attention_window: 2048, doc_context_window: 32768 },
    })
    render(<PagesOrg org={controllerOf({ identity: identityOf({ role: 'member', admin: false }) })} />)

    expect(await screen.findByText('Only admins can invite, change roles or remove people.')).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Invite someone' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Save role' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Save organization defaults' })).toBeNull()
    // The windows are still readable, just not editable.
    const attention = await screen.findByRole('radio', { name: '2K attention window (default)' })
    expect((attention.closest('fieldset') as HTMLFieldSetElement).disabled).toBe(true)
  })

  it('lets an admin invite and re-role a member', async () => {
    const calls: Array<{ url: string; method: string; body: string }> = []
    fetchMock.mockImplementation(async (input, init) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      calls.push({ url, method, body: typeof init?.body === 'string' ? init.body : '' })
      if (url.startsWith('/v1/rebar/orgs/acme/members') && method === 'GET') {
        return answer({ members: [{ id: 'm2', user: 'bo', email: 'bo@example.com', role: 'member', status: 'active' }] })
      }
      if (url.startsWith('/v1/rebar/orgs/acme/invites') && method === 'GET') return answer({ invites: [] })
      if (url.startsWith('/v1/rebar/orgs/acme/invites') && method === 'POST') {
        return answer({ invite: { id: 'i1', email: 'cy@example.com', role: 'admin' } })
      }
      if (url.startsWith('/v1/rebar/orgs/acme/members') && method === 'POST') {
        return answer({ member: { id: 'm2', user: 'bo', role: 'admin' } })
      }
      if (url.startsWith('/v1/rebar/orgs/acme/settings')) return answer({ attention_window: 2048, doc_context_window: 32768 })
      return answer({}, 404)
    })
    render(<PagesOrg org={controllerOf()} />)

    fireEvent.change(await screen.findByLabelText('Email address'), { target: { value: 'cy@example.com' } })
    fireEvent.change(screen.getByLabelText('Role'), { target: { value: 'admin' } })
    fireEvent.click(screen.getByRole('button', { name: 'Invite' }))
    await waitFor(() => {
      expect(calls.some(call => call.url === '/v1/rebar/orgs/acme/invites' && call.method === 'POST'
        && call.body === JSON.stringify({ action: 'create', email: 'cy@example.com', role: 'admin' }))).toBe(true)
    })

    fireEvent.change(await screen.findByLabelText('Role for bo'), { target: { value: 'admin' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save role' }))
    await waitFor(() => {
      expect(calls.some(call => call.url === '/v1/rebar/orgs/acme/members' && call.method === 'POST'
        && call.body === JSON.stringify({ action: 'role', user: 'm2', role: 'admin' }))).toBe(true)
    })
  })

  it('asks before removing a member, then removes them', async () => {
    const removals: string[] = []
    fetchMock.mockImplementation(async (input, init) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      if (url === '/v1/rebar/orgs/acme/members' && method === 'POST') {
        removals.push(String(init?.body))
        return answer({ ok: true })
      }
      if (url.startsWith('/v1/rebar/orgs/acme/members') && method === 'GET') {
        return answer({ members: [{ id: 'm2', user: 'bo', role: 'member', status: 'active' }] })
      }
      if (url.startsWith('/v1/rebar/orgs/acme/invites')) return answer({ invites: [] })
      if (url.startsWith('/v1/rebar/orgs/acme/settings')) return answer({ attention_window: 2048, doc_context_window: 32768 })
      return answer({}, 404)
    })
    render(<PagesOrg org={controllerOf()} />)

    fireEvent.click(await screen.findByRole('button', { name: 'Remove' }))
    // Nothing is deleted until the reader confirms.
    expect(removals).toEqual([])
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm remove' }))
    await waitFor(() => {
      expect(removals).toEqual([JSON.stringify({ action: 'remove', user: 'm2' })])
    })
  })

  it('names a workspace read failure and offers a retry', async () => {
    const reload = vi.fn()
    render(<PagesOrg org={controllerOf({ identity: null, status: 'error', error: 'engine offline', reload })} />)
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', expect.stringContaining('engine offline'))
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(reload).toHaveBeenCalled()
  })

  it('names a member read failure without hiding the page', async () => {
    route({
      '/v1/rebar/orgs/acme/members': answer({ error: { message: 'roster unavailable' } }, 500),
      '/v1/rebar/orgs/acme/invites': { invites: [] },
      '/v1/rebar/orgs/acme/settings': { attention_window: 2048, doc_context_window: 32768 },
    })
    // The route helper answers 200 for object routes, so make this one a refusal.
    fetchMock.mockImplementation(async (input) => {
      const url = String(input)
      if (url.startsWith('/v1/rebar/orgs/acme/members')) return answer({ error: { message: 'roster unavailable' } }, 500)
      if (url.startsWith('/v1/rebar/orgs/acme/invites')) return answer({ invites: [] })
      if (url.startsWith('/v1/rebar/orgs/acme/settings')) return answer({ attention_window: 2048, doc_context_window: 32768 })
      return answer({}, 404)
    })
    render(<PagesOrg org={controllerOf()} />)
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('roster unavailable')
    expect(screen.getByRole('heading', { name: 'Organization' })).toBeTruthy()
  })

  it('draws engine text as text, never as markup', async () => {
    route({
      '/v1/rebar/orgs/acme/members': { members: [] },
      '/v1/rebar/orgs/acme/invites': { invites: [] },
      '/v1/rebar/orgs/acme/settings': { attention_window: 2048, doc_context_window: 32768 },
    })
    const { container } = render(<PagesOrg org={controllerOf({
      identity: identityOf({
        org: { ...ACME, name: '<img src=x onerror="window.__xss=1">' },
        orgs: [{ ...ACME, name: '<img src=x onerror="window.__xss=1">' }],
      }),
    })} />)
    expect((await screen.findAllByText(/<img src=x/)).length).toBeGreaterThan(0)
    expect(container.querySelector('img')).toBeNull()
  })

  it('remembers the data scope and disables the shared side with no organization', async () => {
    route({
      '/v1/rebar/orgs/acme/members': { members: [] },
      '/v1/rebar/orgs/acme/invites': { invites: [] },
      '/v1/rebar/orgs/acme/settings': { attention_window: 2048, doc_context_window: 32768 },
    })
    const { unmount } = render(<PagesOrg org={controllerOf()} />)
    fireEvent.click(await screen.findByRole('radio', { name: 'Organization' }))
    expect(window.localStorage.getItem(SCOPE_KEY)).toBe('org')
    unmount()

    render(<PagesOrg org={controllerOf({
      identity: identityOf({ org: null, orgs: [], orgMode: false }),
    })} />)
    const shared = await screen.findByRole('radio', { name: /Organization/ })
    expect((shared as HTMLInputElement).disabled).toBe(true)
  })

  it('reads the operator directory only when asked', async () => {
    route({
      '/v1/rebar/orgs/acme/members': { members: [] },
      '/v1/rebar/orgs/acme/invites': { invites: [] },
      '/v1/rebar/orgs/acme/settings': { attention_window: 2048, doc_context_window: 32768 },
      '/v1/rebar/users': { users: [{ id: 'u1', name: 'Bo', email: 'bo@example.com', role: 'member' }] },
    })
    render(<PagesOrg org={controllerOf()} />)
    expect(fetchMock).not.toHaveBeenCalledWith('/v1/rebar/users', expect.anything())
    fireEvent.click(await screen.findByRole('button', { name: 'Show users' }))
    expect(await screen.findByText('Bo')).toBeTruthy()
  })
})

describe('organization settings', () => {
  it('shows the 2K/32K defaults and saves a changed pair with the caps', async () => {
    let posted: string | undefined
    fetchMock.mockImplementation(async (input, init) => {
      const url = String(input)
      if (url.startsWith('/v1/rebar/orgs/acme/settings') && init?.method === 'POST') {
        posted = String(init.body)
        return answer({ settings: { attention_window: 128, doc_context_window: 16384, caps: {} } })
      }
      if (url.startsWith('/v1/rebar/orgs/acme/settings')) {
        return answer({
          settings: { attention_window: 2048, doc_context_window: 32768, caps: { jobs: 4 } },
        })
      }
      if (url.startsWith('/v1/rebar/orgs/acme/members')) return answer({ members: [] })
      if (url.startsWith('/v1/rebar/orgs/acme/invites')) return answer({ invites: [] })
      return answer({}, 404)
    })
    render(<PagesOrg org={controllerOf()} />)

    const attention = await screen.findByRole('radio', { name: '2K attention window (default)' })
    expect((attention as HTMLInputElement).checked).toBe(true)
    expect((screen.getByRole('radio', { name: '32K document context window (default)' }) as HTMLInputElement).checked).toBe(true)
    expect((screen.getByLabelText('Cap name') as HTMLInputElement).value).toBe('jobs')

    fireEvent.click(screen.getByRole('radio', { name: '128 attention window' }))
    fireEvent.click(screen.getByRole('radio', { name: '16K document context window' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save organization defaults' }))

    await waitFor(() => { expect(posted).toBeDefined() })
    expect(JSON.parse(posted ?? '{}')).toEqual({
      caps: { jobs: 4, attention_window: 128, doc_context_window: 16384 },
    })
    expect(await screen.findByText(/Saved\. These defaults apply/)).toBeTruthy()
  })

  it('explains a settings endpoint that is not deployed', async () => {
    fetchMock.mockImplementation(async (input) => {
      if (String(input).startsWith('/v1/rebar/orgs/acme/settings')) return answer({}, 404)
      return answer({}, 404)
    })
    render(<PagesOrg org={controllerOf()} />)
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('does not expose the organization API')
  })
})

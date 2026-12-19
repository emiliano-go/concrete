// @vitest-environment jsdom
/**
 * The first-login wizard against a live REBAR engine.
 *
 * A throwaway rebar-api process with a temporary data root serves the real
 * profile and onboarding routes, two people, and one organization. The wizard
 * is driven through both ways a first login ends: finishing locally, and
 * joining with an invitation. Nothing here mocks the engine's answers; only
 * the browser's missing credential is supplied, as the deployment proxy would.
 *
 * It needs a REBAR checkout and its rebar-mcp sibling, and skips without them.
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { OnboardingWizard } from '../src/client/OnboardingWizard.tsx'
import { configureOrgApi, resetOrgApi } from '../src/client/orgApi.ts'

vi.setConfig({ testTimeout: 180_000, hookTimeout: 180_000 })

const REPO = path.resolve(process.cwd())
const REBAR_HOME = process.env.REBAR_HOME
  ? path.resolve(process.env.REBAR_HOME)
  : path.join(path.dirname(REPO), 'rebar')
const MCP_HOME = process.env.REBAR_MCP_HOME
  ? path.resolve(process.env.REBAR_MCP_HOME)
  : path.join(path.dirname(REBAR_HOME), 'rebar-mcp')
const AVAILABLE = existsSync(path.join(REBAR_HOME, 'tool_system', 'rebar_api.py'))
  && existsSync(path.join(MCP_HOME, 'rebar_mcp_server'))

/** The first free loopback port, released before the server binds it. */
async function freePort(): Promise<number> {
  const probe = createServer()
  probe.listen(0, '127.0.0.1')
  await once(probe, 'listening')
  const port = (probe.address() as { port: number }).port
  await new Promise<void>((resolve) => { probe.close(() => { resolve() }) })
  return port
}

/** Wait until the API answers its health check, or fail with its log tail. */
async function waitReady(origin: string, child: ChildProcess, log: () => string): Promise<void> {
  const deadline = Date.now() + 90_000
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`rebar-api exited ${String(child.exitCode)}\n${log()}`)
    try {
      const response = await fetch(`${origin}/healthz`)
      if (response.ok) return
    } catch {
      // not listening yet
    }
    await new Promise(resolve => setTimeout(resolve, 200))
  }
  throw new Error(`rebar-api did not become ready\n${log()}`)
}

describe.skipIf(!AVAILABLE)('the first-login wizard against a live engine', () => {
  const realFetch = globalThis.fetch
  let token = 'tok-a'
  let dataRoot = ''
  let api: ChildProcess | undefined
  let apiOrigin = ''
  let serverLog = ''

  /** One call to the live API as the current token's person. */
  async function call(pathname: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers)
    headers.set('authorization', `Bearer ${token}`)
    if (init.body !== undefined) headers.set('content-type', 'application/json')
    return await realFetch(`${apiOrigin}${pathname}`, { ...init, headers })
  }

  beforeAll(async () => {
    dataRoot = mkdtempSync(path.join(tmpdir(), 'rebar-onboarding-live-'))
    const port = await freePort()
    apiOrigin = `http://127.0.0.1:${String(port)}`
    api = spawn('python3', [path.join(REBAR_HOME, 'tool_system', 'rebar_api.py')], {
      cwd: REBAR_HOME,
      env: {
        ...process.env,
        TMPDIR: process.env.TMPDIR ?? '/data/agent-work/tmp',
        REBAR_DATA_ROOT: dataRoot,
        REBAR_API_PORT: String(port),
        REBAR_API_KEYS: JSON.stringify({ 'tok-a': 'alice', 'tok-b': 'bob', 'tok-c': 'carol' }),
        REBAR_ADMIN_USERS: 'alice',
        REBAR_MCP_HOME: MCP_HOME,
        REBAR_TOTEM: '0',
        REBAR_TICK: '0',
        REBAR_DECODER: '0',
        REBAR_RATE_PER_MIN: '0',
        REBAR_REQUEST_TIMEOUT: '20',
        PYTHONPATH: [REBAR_HOME, path.join(REBAR_HOME, 'tool_system'), MCP_HOME].join(path.delimiter),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    api.stdout?.on('data', (chunk: Buffer) => { serverLog += String(chunk) })
    api.stderr?.on('data', (chunk: Buffer) => { serverLog += String(chunk) })
    await waitReady(apiOrigin, api, () => serverLog.slice(-3000))
  })

  afterAll(async () => {
    if (api !== undefined) {
      api.kill('SIGTERM')
      await Promise.race([once(api, 'exit'), new Promise(resolve => setTimeout(resolve, 5000))])
    }
    if (dataRoot !== '') rmSync(dataRoot, { recursive: true, force: true })
  })

  beforeEach(() => {
    cleanup()
    window.localStorage.clear()
    window.sessionStorage.clear()
    resetOrgApi()
    configureOrgApi({
      me: `${apiOrigin}/v1/rebar/me`,
      orgs: `${apiOrigin}/v1/rebar/orgs`,
      accept: `${apiOrigin}/v1/rebar/invites/accept`,
      users: `${apiOrigin}/v1/rebar/users`,
      records: `${apiOrigin}/v1/rebar/records`,
      profile: `${apiOrigin}/v1/rebar/me/profile`,
      onboarding: `${apiOrigin}/v1/rebar/me/onboarding`,
    })
    // The deployment proxy turns the browser into one authenticated person;
    // this stub does the same for one token at a time.
    vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers)
      headers.set('authorization', `Bearer ${token}`)
      return realFetch(input, { ...init, headers })
    })
  })

  it('finishes locally and records the profile and the three steps', async () => {
    token = 'tok-c'
    const onClose = vi.fn()
    render(<OnboardingWizard onClose={onClose} />)
    await screen.findByRole('heading', { name: 'Welcome' })
    fireEvent.click(screen.getByRole('button', { name: 'Get started' }))
    fireEvent.click(await screen.findByLabelText(/Just me, on this server/))
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    fireEvent.change(await screen.findByLabelText(/Display name/), { target: { value: 'Carol Local' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Continue' }))
    fireEvent.click(await screen.findByLabelText(/I understand what is stored/))
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Finish setup' }))
    await waitFor(() => { expect(onClose).toHaveBeenCalled() })

    const me = await (await call('/v1/rebar/me')).json() as {
      profile?: { display_name?: string; onboarded?: boolean }
      onboarding?: { complete?: boolean }
    }
    expect(me.profile?.display_name).toBe('Carol Local')
    expect(me.profile?.onboarded).toBe(true)
    expect(me.onboarding?.complete).toBe(true)
  })

  it('joins an organization with an invitation and finishes in its scope', async () => {
    token = 'tok-a'
    const created = await (await call('/v1/rebar/orgs', {
      method: 'POST', body: JSON.stringify({ name: 'Live Onboarding Org' }),
    })).json() as { org?: { id?: string } }
    const orgId = created.org?.id ?? ''
    expect(orgId).not.toBe('')
    token = 'tok-b'
    await call('/v1/rebar/me/profile', {
      method: 'POST', body: JSON.stringify({ email: 'bob@example.com' }),
    })
    token = 'tok-a'
    const invite = await (await call(`/v1/rebar/orgs/${orgId}/invites`, {
      method: 'POST', body: JSON.stringify({ email: 'bob@example.com', role: 'member' }),
    })).json() as { code?: string }
    const code = invite.code ?? ''
    expect(code).not.toBe('')

    token = 'tok-b'
    const onClose = vi.fn()
    render(<OnboardingWizard onClose={onClose} />)
    await screen.findByRole('heading', { name: 'Welcome' })
    fireEvent.click(screen.getByRole('button', { name: 'Get started' }))
    fireEvent.click(await screen.findByLabelText(/With an organization/))
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    fireEvent.change(await screen.findByLabelText(/REBAR server address/), { target: { value: apiOrigin } })
    fireEvent.click(screen.getByRole('button', { name: 'Test connection' }))
    expect(await screen.findByText(new RegExp(`Connected to ${apiOrigin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`))).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    fireEvent.change(await screen.findByLabelText(/Invitation code/), { target: { value: code } })
    fireEvent.click(screen.getByRole('button', { name: 'Join organization' }))
    fireEvent.change(await screen.findByLabelText(/Display name/), { target: { value: 'Bob Joined' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Continue' }))
    fireEvent.click(await screen.findByLabelText(/I understand what is stored/))
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Finish setup' }))
    await waitFor(() => { expect(onClose).toHaveBeenCalled() })

    const me = await (await call('/v1/rebar/me')).json() as {
      profile?: { display_name?: string; onboarded?: boolean }
      orgs?: Array<{ id?: string }>
    }
    expect(me.profile?.display_name).toBe('Bob Joined')
    expect(me.profile?.onboarded).toBe(true)
    expect((me.orgs ?? []).map(row => row.id)).toContain(orgId)
    expect(window.localStorage.getItem('dsh.rebar.org')).toBe(orgId)
    expect(window.localStorage.getItem('dsh.rebar.scope')).toBe('org')
  })
})

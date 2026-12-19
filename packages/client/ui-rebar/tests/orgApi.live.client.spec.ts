// @vitest-environment jsdom
/**
 * The dashboard's organisation client against a live REBAR engine.
 *
 * This is the end-to-end wire test: a throwaway rebar-api process on a free
 * port with a temporary data root, two people and their organisation. Nothing
 * here is a mock of the engine: the paths, the rows, the refusals and the
 * workspace header are the ones the backend actually serves. The dashboard
 * proxy in front of those paths is covered by the host proxy suite.
 *
 * It needs a REBAR checkout and its rebar-mcp sibling. REBAR_HOME names the
 * checkout; without it the test looks for `../rebar` beside this repository
 * and skips when neither exists.
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  acceptInvite,
  changeMemberRole,
  configureOrgApi,
  createOrg,
  inviteMember,
  listInvites,
  listMembers,
  listOrgs,
  listUsers,
  loadIdentity,
  loadOrgSettings,
  removeMember,
  resetOrgApi,
  saveOrgSettings,
  selectOrg,
  setOrgMode,
} from '../src/client/orgApi.ts'
import { orgScopeHeaders, readScope, readSelectedOrg } from '../src/client/orgScope.ts'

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

describe.skipIf(!AVAILABLE)('the organization client against a live engine', () => {
  const realFetch = globalThis.fetch
  let token = 'tok-a'
  let dataRoot = ''
  let api: ChildProcess | undefined
  let apiOrigin = ''
  let serverLog = ''

  beforeAll(async () => {
    dataRoot = mkdtempSync(path.join(tmpdir(), 'rebar-org-live-'))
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

    configureOrgApi({
      me: `${apiOrigin}/v1/rebar/me`,
      orgs: `${apiOrigin}/v1/rebar/orgs`,
      accept: `${apiOrigin}/v1/rebar/invites/accept`,
      users: `${apiOrigin}/v1/rebar/users`,
      records: `${apiOrigin}/v1/rebar/records`,
    })
    // The dashboard proxy authenticates the browser; this test speaks for one
    // person at a time by putting that person's engine key on every call.
    vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
      // A Headers instance has no enumerable fields, so it is copied through
      // Headers rather than spread; the proxy's own upstream fetch sees this
      // stub too and must keep every header it set.
      const headers = new Headers(init?.headers)
      headers.set('authorization', `Bearer ${token}`)
      return realFetch(input, { ...init, headers })
    })
  })

  afterAll(async () => {
    vi.unstubAllGlobals()
    resetOrgApi()
    if (api !== undefined) {
      api.kill('SIGTERM')
      await Promise.race([once(api, 'exit'), new Promise(resolve => setTimeout(resolve, 5000))])
    }
    if (dataRoot !== '') rmSync(dataRoot, { recursive: true, force: true })
  })

  it('runs the organisation lifecycle over the real wire', async () => {
    token = 'tok-a'
    const alice = await loadIdentity()
    expect(alice).toMatchObject({ user: 'alice', admin: true, source: 'org' })
    expect(alice.orgs).toEqual([])

    const acme = await createOrg('Acme Corp')
    expect(acme.id).toBe('acme-corp')
    expect((await listOrgs()).map(row => row.id)).toContain('acme-corp')

    await selectOrg('acme-corp')
    const scoped = await loadIdentity()
    expect(scoped.org?.id).toBe('acme-corp')
    expect(scoped.orgMode).toBe(true)
    expect(scoped.workspace).toBe('org-acme-corp')

    const roster = await listMembers('acme-corp')
    expect(roster.map(row => row.user)).toContain('alice')
    expect(roster.find(row => row.user === 'alice')?.role).toBe('admin')

    const invite = await inviteMember('acme-corp', 'bob@example.com', 'member')
    expect(invite.code).not.toBe('')
    expect((await listInvites('acme-corp')).map(row => row.id)).toContain(invite.id)

    token = 'tok-b'
    // An invite for an address is only redeemable by the account that owns
    // that address, so the invited person sets theirs first.
    const profile = await fetch(`${apiOrigin}/v1/rebar/me/profile`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'bob@example.com' }),
    })
    expect(profile.ok).toBe(true)
    expect(await acceptInvite(invite.code)).toEqual({ orgId: 'acme-corp', role: 'member' })
    expect((await listMembers('acme-corp')).map(row => row.user).sort()).toEqual(['alice', 'bob'])

    token = 'tok-a'
    expect(await changeMemberRole('acme-corp', 'bob', 'admin')).toMatchObject({ user: 'bob', role: 'admin' })

    const loaded = await loadOrgSettings('acme-corp')
    expect(loaded.attentionWindow).toBe(2048)
    expect(loaded.documentWindow).toBe(32768)
    const document = loaded.documentChoices.find(size => size !== loaded.documentWindow)
    expect(document).toBeDefined()
    const saved = await saveOrgSettings('acme-corp', {
      attentionWindow: loaded.attentionWindow,
      documentWindow: document ?? loaded.documentWindow,
      caps: { ...loaded.caps, retrieval_k: 10 },
    }, loaded)
    expect(saved.documentWindow).toBe(document)
    expect(saved.caps.retrieval_k).toBe(10)

    const directory = await listUsers()
    expect(directory.map(row => row.id)).toEqual(expect.arrayContaining(['alice', 'bob']))
    expect(directory.find(row => row.id === 'alice')?.orgs).toContain('acme-corp')

    token = 'tok-b'
    await expect(listUsers()).rejects.toMatchObject({ kind: 'forbidden' })

    await setOrgMode(false)
    expect(readScope()).toBe('personal')
    expect(orgScopeHeaders()).toEqual({})
    const personal = await (await fetch(`${apiOrigin}/v1/rebar/records`)).json() as { user?: string }
    expect(personal.user).toBe('bob')

    await selectOrg('acme-corp')
    expect(readSelectedOrg()).toBe('acme-corp')
    expect(orgScopeHeaders()).toEqual({ 'X-Rebar-Org': 'acme-corp' })
    const shared = await (await fetch(`${apiOrigin}/v1/rebar/records`, {
      headers: orgScopeHeaders(),
    })).json() as { user?: string }
    expect(shared.user).toBe('org-acme-corp')

    await setOrgMode(false)
    expect(orgScopeHeaders()).toEqual({})
    await setOrgMode(true)
    expect(orgScopeHeaders()).toEqual({ 'X-Rebar-Org': 'acme-corp' })

    token = 'tok-a'
    await removeMember('acme-corp', 'bob')
    expect((await listMembers('acme-corp')).map(row => row.user)).toEqual(['alice'])
  })

  it('shows a viewer the organisation but refuses every change', async () => {
    token = 'tok-a'
    const made = await createOrg('Viewer Org')
    expect(made.id).toBe('viewer-org')
    const added = await fetch(`${apiOrigin}/v1/rebar/orgs/viewer-org/members`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer tok-a' },
      body: JSON.stringify({ user: 'carol', role: 'viewer' }),
    })
    expect(added.ok).toBe(true)

    token = 'tok-c'
    await selectOrg('viewer-org')
    expect((await listOrgs()).map(row => row.id)).toContain('viewer-org')
    const roster = await listMembers('viewer-org')
    expect(roster.find(row => row.user === 'carol')?.role).toBe('viewer')
    // reading the shared workspace and its settings is what a viewer is for
    await expect(loadOrgSettings('viewer-org')).resolves.toBeTruthy()
    const shared = await (await fetch(`${apiOrigin}/v1/rebar/records`, {
      headers: orgScopeHeaders(),
    })).json() as { user?: string }
    expect(shared.user).toBe('org-viewer-org')
    // every change is refused, and the refusals say why
    const settings = await loadOrgSettings('viewer-org')
    await expect(saveOrgSettings('viewer-org', {
      attentionWindow: settings.attentionWindow,
      documentWindow: settings.documentWindow,
      caps: settings.caps,
    }, settings)).rejects.toMatchObject({ kind: 'forbidden' })
    await expect(inviteMember('viewer-org', 'dave@example.com', 'member'))
      .rejects.toMatchObject({ kind: 'forbidden' })
    await expect(changeMemberRole('viewer-org', 'carol', 'admin'))
      .rejects.toMatchObject({ kind: 'forbidden' })
    await expect(removeMember('viewer-org', 'carol'))
      .rejects.toMatchObject({ kind: 'forbidden' })
    const turn = await fetch(`${apiOrigin}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...orgScopeHeaders() },
      body: JSON.stringify({ model: 'rebar', messages: [{ role: 'user', content: 'hello' }] }),
    })
    expect(turn.status).toBe(403)

    // once removed, the shared workspace is closed to her next request
    token = 'tok-a'
    await removeMember('viewer-org', 'carol')
    token = 'tok-c'
    expect((await listOrgs()).map(row => row.id)).not.toContain('viewer-org')
    const after = await fetch(`${apiOrigin}/v1/rebar/records`, {
      headers: orgScopeHeaders(),
    })
    expect(after.status).toBe(403)
  })
})

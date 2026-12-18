// @vitest-environment jsdom
/**
 * The organisation client speaks the engine's contract: the paths REBAR
 * serves, the rows it answers with, the scope header it reads, and the
 * records identity it falls back to when the organisation surface is absent.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  acceptInvite,
  changeMemberRole,
  checkEmail,
  checkOrgName,
  checkSettingsDraft,
  configureOrgApi,
  createOrg,
  DEFAULT_ORG_ENDPOINTS,
  initialsOf,
  inviteMember,
  listInvites,
  listMembers,
  listUsers,
  loadIdentity,
  loadOrgSettings,
  OrgApiError,
  orgEndpoints,
  orgPath,
  parseOrgSettings,
  removeMember,
  resetOrgApi,
  revokeInvite,
  saveOrgSettings,
  selectOrg,
  setOrgMode,
} from '../src/client/orgApi.ts'
import { ORG_KEY, readScope, readSelectedOrg } from '../src/client/orgScope.ts'

/** A readable answer without depending on jsdom's Response implementation. */
function answer(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response
}

const fetchMock = vi.fn<typeof fetch>()

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
  resetOrgApi()
  window.localStorage.clear()
})

afterEach(() => {
  vi.unstubAllGlobals()
  resetOrgApi()
  window.localStorage.clear()
})

describe('endpoint configuration', () => {
  it('starts on the engine contract', () => {
    expect(orgEndpoints()).toEqual(DEFAULT_ORG_ENDPOINTS)
    expect(DEFAULT_ORG_ENDPOINTS.me).toBe('/v1/rebar/me')
    expect(DEFAULT_ORG_ENDPOINTS.orgs).toBe('/v1/rebar/orgs')
    expect(DEFAULT_ORG_ENDPOINTS.accept).toBe('/v1/rebar/invites/accept')
  })

  it('lets an embedding move one endpoint and restore it', () => {
    configureOrgApi({ me: '/tenant/org/whoami' })
    expect(orgEndpoints().me).toBe('/tenant/org/whoami')
    expect(orgEndpoints().orgs).toBe(DEFAULT_ORG_ENDPOINTS.orgs)
    configureOrgApi({ me: '' })
    expect(orgEndpoints().me).toBe(DEFAULT_ORG_ENDPOINTS.me)
  })

  it('reads deployment overrides from the window', () => {
    window.__REBAR_ORG_API__ = { users: '/custom/users' }
    expect(orgEndpoints().users).toBe('/custom/users')
    configureOrgApi({ users: '/explicit' })
    expect(orgEndpoints().users).toBe('/explicit')
  })
})

describe('identity', () => {
  it('reads the engine me payload: person, profile, organisations and admin', async () => {
    window.localStorage.setItem(ORG_KEY, 'acme')
    window.localStorage.setItem('dsh.rebar.scope', 'org')
    fetchMock.mockResolvedValue(answer({
      user: 'ana',
      admin: true,
      profile: { id: 'ana', display_name: 'Ana Lima', email: 'ana@example.com' },
      onboarding: { complete: true },
      orgs: [
        { id: 'acme', name: 'Acme', role: 'owner', members: 3 },
        { id: 'beta', name: 'Beta', role: 'member', members: 1 },
      ],
    }))
    const identity = await loadIdentity()
    expect(identity).toMatchObject({
      user: 'ana',
      displayName: 'Ana Lima',
      email: 'ana@example.com',
      role: 'admin',
      admin: true,
      workspace: 'org-acme',
      orgMode: true,
      source: 'org',
    })
    expect(identity.org?.name).toBe('Acme')
    expect(identity.orgs.map(row => row.id)).toEqual(['acme', 'beta'])
    expect(identity.orgs[0]?.mode).toBe(true)
    expect(identity.orgs[1]?.mode).toBe(false)
  })

  it('forgets a remembered organisation the person no longer belongs to', async () => {
    window.localStorage.setItem(ORG_KEY, 'ghost')
    fetchMock.mockResolvedValue(answer({ user: 'ana', profile: { id: 'ana' }, orgs: [] }))
    const identity = await loadIdentity()
    expect(identity.org).toBeNull()
    expect(identity.orgMode).toBe(false)
    expect(readSelectedOrg()).toBe('')
  })

  it('falls back to the records user when the organization API is absent', async () => {
    fetchMock
      .mockResolvedValueOnce(answer({ error: { message: 'not found' } }, 404))
      .mockResolvedValueOnce(answer({ user: 'ana', total: 0, tools: {} }))
    const identity = await loadIdentity()
    expect(fetchMock).toHaveBeenNthCalledWith(1, DEFAULT_ORG_ENDPOINTS.me, expect.anything())
    expect(fetchMock).toHaveBeenNthCalledWith(2, DEFAULT_ORG_ENDPOINTS.records, expect.anything())
    expect(identity).toMatchObject({ user: 'ana', org: null, orgs: [], orgMode: false, source: 'records' })
  })

  it('keeps a real failure a failure instead of falling back', async () => {
    fetchMock.mockResolvedValue(answer({ error: { message: 'boom' } }, 500))
    await expect(loadIdentity()).rejects.toMatchObject({ kind: 'server', status: 500 })
  })

  it('maps each refusal to the sentence a reader can act on', async () => {
    fetchMock.mockResolvedValueOnce(answer({ error: { message: 'who are you' } }, 401))
    await expect(loadIdentity()).rejects.toMatchObject({ kind: 'unauthenticated' })
    fetchMock.mockResolvedValueOnce(answer({ error: { message: 'admins only' } }, 403))
    await expect(loadIdentity()).rejects.toMatchObject({ kind: 'forbidden', message: 'admins only' })
    fetchMock.mockResolvedValueOnce(answer({}, 501)).mockResolvedValueOnce(answer({ user: 'ana' }))
    expect(await loadIdentity()).toMatchObject({ source: 'records', user: 'ana' })
  })

  it('reports an unreachable engine and a non-JSON answer', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'))
    await expect(loadIdentity()).rejects.toMatchObject({ kind: 'unreachable' })
    fetchMock.mockResolvedValueOnce({ ok: true, status: 200, json: async () => { throw new SyntaxError('nope') } } as unknown as Response)
    await expect(loadIdentity()).rejects.toMatchObject({ kind: 'invalid' })
  })
})

describe('organizations', () => {
  it('creates one with the trimmed name', async () => {
    fetchMock.mockResolvedValue(answer({ ok: true, org: { id: 'acme', name: 'Acme', role: 'owner' } }))
    const created = await createOrg('  Acme  ')
    expect(created).toMatchObject({ id: 'acme', name: 'Acme', role: 'admin' })
    const [url, init] = fetchMock.mock.calls[0] ?? []
    expect(url).toBe(DEFAULT_ORG_ENDPOINTS.orgs)
    expect(init?.method).toBe('POST')
    expect(init?.body).toBe(JSON.stringify({ name: 'Acme' }))
  })

  it('refuses an empty or marked-up name before the wire', () => {
    expect(() => checkOrgName('a')).toThrow(OrgApiError)
    expect(() => checkOrgName('a\u0000b')).toThrow(/control/)
    expect(checkOrgName('  Acme  ')).toBe('Acme')
  })

  it('selects a workspace locally and turns mode with it', async () => {
    expect(await selectOrg('acme')).toEqual({ orgId: 'acme', orgMode: true })
    expect(readSelectedOrg()).toBe('acme')
    expect(readScope()).toBe('org')
    expect(await setOrgMode(false)).toBe(false)
    expect(readScope()).toBe('personal')
    expect(await setOrgMode(true)).toBe(true)
    expect(readScope()).toBe('org')
    expect(await selectOrg(null)).toEqual({ orgId: null, orgMode: false })
    expect(readSelectedOrg()).toBe('')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('interpolates the organisation id into one path component', () => {
    expect(orgPath('acme', 'members')).toBe('/v1/rebar/orgs/acme/members')
    expect(orgPath('a b/c', 'settings')).toBe('/v1/rebar/orgs/a%20b%2Fc/settings')
    expect(() => orgPath('', 'members')).toThrow(/choose an organization/)
  })

  it('sends the selected workspace as X-Rebar-Org on every request', async () => {
    await selectOrg('acme')
    fetchMock.mockResolvedValue(answer({ members: [] }))
    await listMembers('acme')
    const [, init] = fetchMock.mock.calls[0] ?? []
    expect((init?.headers as Record<string, string>)['X-Rebar-Org']).toBe('acme')
    await setOrgMode(false)
    fetchMock.mockResolvedValue(answer({ members: [] }))
    await listMembers('acme')
    const [, personal] = fetchMock.mock.calls[1] ?? []
    expect((personal?.headers as Record<string, string>)['X-Rebar-Org']).toBeUndefined()
  })
})

describe('membership', () => {
  it('reads the roster from the organisation path and keeps rows that name someone', async () => {
    fetchMock.mockResolvedValue(answer({
      ok: true,
      org: 'acme',
      role: 'admin',
      members: [
        { user: 'ana', role: 'owner', joined: '2026-12-18T00:00:00Z' },
        { user: 'bo', role: 'member', joined: '2026-12-18T00:00:00Z' },
        { nonsense: true },
      ],
      count: 2,
    }))
    const members = await listMembers('acme')
    expect(members).toHaveLength(2)
    expect(members[0]).toMatchObject({ id: 'ana', user: 'ana', role: 'admin', status: 'active' })
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/v1/rebar/orgs/acme/members')
  })

  it('changes a role with the action body the engine reads', async () => {
    fetchMock.mockResolvedValue(answer({ ok: true, member: 'bo', role: 'admin' }))
    expect(await changeMemberRole('acme', 'bo', 'admin')).toMatchObject({ user: 'bo', role: 'admin' })
    const [url, init] = fetchMock.mock.calls[0] ?? []
    expect(url).toBe('/v1/rebar/orgs/acme/members')
    expect(init?.method).toBe('POST')
    expect(init?.body).toBe(JSON.stringify({ action: 'role', user: 'bo', role: 'admin' }))
  })

  it('removes a member with the action body, not DELETE', async () => {
    fetchMock.mockResolvedValue(answer({ ok: true, removed: 'bo' }))
    await removeMember('acme', 'bo')
    const [url, init] = fetchMock.mock.calls[0] ?? []
    expect(url).toBe('/v1/rebar/orgs/acme/members')
    expect(init?.method).toBe('POST')
    expect(init?.body).toBe(JSON.stringify({ action: 'remove', user: 'bo' }))
  })

  it('validates an address and sends a typed invitation', async () => {
    expect(() => checkEmail('not-an-address')).toThrow(/email/)
    fetchMock.mockResolvedValue(answer({
      ok: true, id: 'i1', code: 'share-me', role: 'member',
      email: 'bo@example.com', expires: '2026-12-25T00:00:00Z',
    }))
    expect(await inviteMember('acme', ' bo@example.com ', 'member')).toMatchObject({
      id: 'i1', email: 'bo@example.com', code: 'share-me', expiresAt: '2026-12-25T00:00:00Z',
    })
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/v1/rebar/orgs/acme/invites')
    expect(fetchMock.mock.calls[0]?.[1]?.body).toBe(JSON.stringify({
      action: 'create', email: 'bo@example.com', role: 'member',
    }))
  })

  it('lists and revokes invitations on the organisation path', async () => {
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString()
    fetchMock.mockResolvedValue(answer({
      invites: [{ id: 'i1', email: 'bo@example.com', role: 'member', expires: tomorrow, revoked: false }],
    }))
    const invites = await listInvites('acme')
    expect(invites[0]).toMatchObject({ id: 'i1', status: 'pending', expiresAt: tomorrow })
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/v1/rebar/orgs/acme/invites')
    fetchMock.mockResolvedValue(answer({ ok: true, revoked: 'i1' }))
    await revokeInvite('acme', 'i1')
    expect(fetchMock.mock.calls[1]?.[1]?.body).toBe(JSON.stringify({ action: 'revoke', id: 'i1' }))
  })

  it('derives an invitation status from expiry and remaining uses', async () => {
    const future = new Date(Date.now() + 86_400_000).toISOString()
    const past = new Date(Date.now() - 86_400_000).toISOString()
    fetchMock.mockResolvedValue(answer({
      invites: [
        { id: 'expired', expires: past },
        { id: 'used', expires: future, max_uses: 1, uses: 1 },
        { id: 'live', expires: future, max_uses: 2, uses: 1 },
        { id: 'revoked', expires: future, revoked: true },
      ],
    }))
    const rows = await listInvites('acme')
    expect(rows.map(row => row.status)).toEqual([
      'expired', 'accepted', 'pending', 'revoked',
    ])
  })

  it('keeps the viewer role distinct from a member', async () => {
    fetchMock.mockResolvedValue(answer({
      members: [{ user: 'vic', role: 'viewer' }],
    }))
    expect(await listMembers('acme')).toMatchObject([{ user: 'vic', role: 'viewer' }])
    fetchMock.mockResolvedValue(answer({ member: 'vic', role: 'viewer' }))
    expect(await changeMemberRole('acme', 'vic', 'viewer')).toMatchObject({ user: 'vic', role: 'viewer' })
  })

  it('accepts an invitation code and names the organisation it joined', async () => {
    fetchMock.mockResolvedValue(answer({ ok: true, org: 'acme', user: 'bo', role: 'member' }))
    expect(await acceptInvite(' code ')).toEqual({ orgId: 'acme', role: 'member' })
    expect(fetchMock.mock.calls[0]?.[0]).toBe(DEFAULT_ORG_ENDPOINTS.accept)
    expect(fetchMock.mock.calls[0]?.[1]?.body).toBe(JSON.stringify({ code: 'code' }))
  })

  it('reads the operator directory the engine serves', async () => {
    fetchMock.mockResolvedValue(answer({
      ok: true,
      users: [{ id: 'u1', name: 'Ana', email: 'ana@example.com', role: 'admin', status: 'active', orgs: ['acme'] }],
    }))
    expect(await listUsers()).toEqual([{
      id: 'u1', name: 'Ana', email: 'ana@example.com', role: 'admin', status: 'active', orgs: ['acme'],
    }])
  })
})

describe('organization settings', () => {
  it('reads the engine report: 2K attention, 32K document, caps and choices', () => {
    const settings = parseOrgSettings({
      ok: true,
      org: 'acme',
      role: 'admin',
      settings: {},
      caps: {
        attention_window: { value: 2048 },
        doc_context_window: { value: 32768 },
        custom_cap: { value: 7 },
      },
      windows: {
        attention: { window: 2048, default: 2048, trained_profiles: [128, 2048] },
        document: { window: 32768, default: 32768, selectable: [16384, 32768, 65536] },
      },
      defaults: {
        attention_window: { default: 2048 },
        doc_context_window: { default: 32768 },
      },
    })
    expect(settings).toMatchObject({
      attentionWindow: 2048,
      documentWindow: 32768,
      caps: { custom_cap: 7 },
      attentionDefault: 2048,
      documentDefault: 32768,
    })
    expect(settings.attentionChoices).toEqual([128, 2048])
    expect(settings.documentChoices).toEqual([16384, 32768, 65536])
  })

  it('reads a bare answer and the engine’s own choices', () => {
    const settings = parseOrgSettings({
      attention_window: 2048,
      doc_context_window: '32k',
      attentionChoices: [128, 2048],
      documentChoices: [8192, 32768],
      defaults: { attentionWindow: 128, documentWindow: 16384 },
    })
    expect(settings).toMatchObject({
      attentionWindow: 2048,
      documentWindow: 32768,
      attentionDefault: 128,
      documentDefault: 16384,
    })
    expect(settings.documentChoices).toEqual([8192, 32768])
  })

  it('refuses an answer that names no window', () => {
    expect(() => parseOrgSettings({ settings: {} })).toThrow(/without either model window/)
  })

  it('refuses a value the engine did not offer before saving', () => {
    const settings = parseOrgSettings({ attention_window: 2048, doc_context_window: 32768 })
    expect(() => checkSettingsDraft({ attentionWindow: 256, documentWindow: 32768, caps: {} }, settings))
      .toThrow(/attention/)
    expect(() => checkSettingsDraft({ attentionWindow: 2048, documentWindow: 1, caps: {} }, settings))
      .toThrow(/document/)
    expect(() => checkSettingsDraft({ attentionWindow: 2048, documentWindow: 32768, caps: { 'not a cap': 1 } }, settings))
      .toThrow(/cap name/)
    expect(() => checkSettingsDraft({ attentionWindow: 2048, documentWindow: 32768, caps: { jobs: -1 } }, settings))
      .toThrow(/whole number/)
  })

  it('saves both windows and the caps as one engine caps batch', async () => {
    const settings = parseOrgSettings({ attention_window: 2048, doc_context_window: 32768 })
    fetchMock.mockResolvedValue(answer({
      windows: { attention: { window: 128 }, document: { window: 16384 } },
      caps: { jobs: { value: 2 } },
    }))
    const saved = await saveOrgSettings('acme', {
      attentionWindow: 128, documentWindow: 16384, caps: { jobs: 2 },
    }, settings)
    expect(saved).toMatchObject({ attentionWindow: 128, documentWindow: 16384, caps: { jobs: 2 } })
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/v1/rebar/orgs/acme/settings')
    expect(fetchMock.mock.calls[0]?.[1]?.body).toBe(JSON.stringify({
      caps: { jobs: 2, attention_window: 128, doc_context_window: 16384 },
    }))
  })

  it('loads one organization’s settings by id', async () => {
    fetchMock.mockResolvedValue(answer({ attention_window: 2048, doc_context_window: 32768 }))
    await loadOrgSettings('acme')
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/v1/rebar/orgs/acme/settings')
  })
})

describe('small helpers', () => {
  it('draws initials from a name, an address or an id', () => {
    expect(initialsOf('Ana Lima')).toBe('AL')
    expect(initialsOf('ana@example.com')).toBe('AE')
    expect(initialsOf('ana')).toBe('AN')
    expect(initialsOf('   ')).toBe('?')
  })
})

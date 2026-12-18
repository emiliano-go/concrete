// @vitest-environment jsdom
/**
 * The organisation client speaks the documented contract, names every
 * refusal it can act on, and falls back to the records identity on an engine
 * that does not serve the organisation API at all.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  changeMemberRole,
  checkEmail,
  checkOrgName,
  checkSettingsDraft,
  configureOrgApi,
  createOrg,
  DEFAULT_ORG_ENDPOINTS,
  initialsOf,
  inviteMember,
  listMembers,
  listUsers,
  loadIdentity,
  loadOrgSettings,
  OrgApiError,
  orgEndpoints,
  parseOrgSettings,
  resetOrgApi,
  saveOrgSettings,
  selectOrg,
  setOrgMode,
} from '../src/client/orgApi.ts'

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
})

afterEach(() => {
  vi.unstubAllGlobals()
  resetOrgApi()
})

describe('endpoint configuration', () => {
  it('starts on the documented contract', () => {
    expect(orgEndpoints()).toEqual(DEFAULT_ORG_ENDPOINTS)
  })

  it('lets an embedding move one endpoint and restore it', () => {
    configureOrgApi({ me: '/tenant/org/whoami' })
    expect(orgEndpoints().me).toBe('/tenant/org/whoami')
    expect(orgEndpoints().orgs).toBe(DEFAULT_ORG_ENDPOINTS.orgs)
    configureOrgApi({ me: '' })
    expect(orgEndpoints().me).toBe(DEFAULT_ORG_ENDPOINTS.me)
  })

  it('reads deployment overrides from the window', () => {
    window.__REBAR_ORG_API__ = { settings: '/custom/settings' }
    expect(orgEndpoints().settings).toBe('/custom/settings')
    // An explicit configuration still wins over the deployment default.
    configureOrgApi({ settings: '/explicit' })
    expect(orgEndpoints().settings).toBe('/explicit')
  })
})

describe('identity', () => {
  it('reads the user, their role and their organisations', async () => {
    fetchMock.mockResolvedValue(answer({
      user: { id: 'ana', name: 'Ana', email: 'ana@example.com', role: 'admin' },
      workspace: 'ana',
      org: { id: 'acme', name: 'Acme', role: 'admin', memberCount: 3 },
      orgs: [
        { id: 'acme', name: 'Acme', role: 'admin', memberCount: 3 },
        { id: 'beta', name: 'Beta', role: 'member' },
      ],
      orgMode: true,
    }))
    const identity = await loadIdentity()
    expect(identity).toMatchObject({
      user: 'ana',
      displayName: 'Ana',
      email: 'ana@example.com',
      role: 'admin',
      admin: true,
      workspace: 'ana',
      orgMode: true,
      source: 'org',
    })
    expect(identity.org?.name).toBe('Acme')
    expect(identity.orgs.map(row => row.id)).toEqual(['acme', 'beta'])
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
    fetchMock.mockResolvedValue(answer({ org: { id: 'acme', name: 'Acme', role: 'admin' } }))
    const created = await createOrg('  Acme  ')
    expect(created).toMatchObject({ id: 'acme', name: 'Acme', role: 'admin' })
    const [, init] = fetchMock.mock.calls[0] ?? []
    expect(init?.method).toBe('POST')
    expect(init?.body).toBe(JSON.stringify({ name: 'Acme' }))
  })

  it('refuses an empty or marked-up name before the wire', () => {
    expect(() => checkOrgName('a')).toThrow(OrgApiError)
    expect(() => checkOrgName('a\u0000b')).toThrow(/control/)
    expect(checkOrgName('  Acme  ')).toBe('Acme')
  })

  it('selects an organization, and the personal workspace with null', async () => {
    fetchMock.mockResolvedValueOnce(answer({ org: { id: 'acme', name: 'Acme' }, orgMode: true }))
    expect(await selectOrg('acme')).toMatchObject({ org: { id: 'acme' }, orgMode: true })
    expect(fetchMock.mock.calls[0]?.[1]?.body).toBe(JSON.stringify({ orgId: 'acme' }))
    fetchMock.mockResolvedValueOnce(answer({ org: null, orgMode: false }))
    expect(await selectOrg(null)).toEqual({ org: null, orgMode: false })
    expect(fetchMock.mock.calls[1]?.[1]?.body).toBe(JSON.stringify({ orgId: null }))
  })

  it('turns organization mode on and off', async () => {
    fetchMock.mockResolvedValueOnce(answer({ orgMode: true }))
    expect(await setOrgMode(true)).toBe(true)
    expect(fetchMock.mock.calls[0]?.[1]?.body).toBe(JSON.stringify({ enabled: true }))
    fetchMock.mockResolvedValueOnce(answer({ mode: 'off' }))
    expect(await setOrgMode(false)).toBe(false)
  })

  it('refuses a mode answer that says nothing', async () => {
    fetchMock.mockResolvedValue(answer({}))
    await expect(setOrgMode(true)).rejects.toMatchObject({ kind: 'invalid' })
  })
})

describe('membership', () => {
  it('reads the roster and keeps only rows that name someone', async () => {
    fetchMock.mockResolvedValue(answer({
      members: [
        { id: 'm1', user: 'ana', role: 'admin', status: 'active' },
        { id: 'm2', email: 'bo@example.com', role: 'member' },
        { nonsense: true },
      ],
    }))
    const members = await listMembers('acme')
    expect(members).toHaveLength(2)
    expect(members[0]).toMatchObject({ id: 'm1', user: 'ana', role: 'admin' })
    expect(fetchMock.mock.calls[0]?.[0]).toBe(`${DEFAULT_ORG_ENDPOINTS.members}?org=acme`)
  })

  it('changes a role with PATCH and returns the row', async () => {
    fetchMock.mockResolvedValue(answer({ member: { id: 'm2', user: 'bo', role: 'admin' } }))
    expect(await changeMemberRole('m2', 'admin')).toMatchObject({ user: 'bo', role: 'admin' })
    const [url, init] = fetchMock.mock.calls[0] ?? []
    expect(url).toBe(`${DEFAULT_ORG_ENDPOINTS.members}/m2`)
    expect(init?.method).toBe('PATCH')
    expect(init?.body).toBe(JSON.stringify({ role: 'admin' }))
  })

  it('validates an address and sends a typed invitation', async () => {
    expect(() => checkEmail('not-an-address')).toThrow(/email/)
    fetchMock.mockResolvedValue(answer({ invite: { id: 'i1', email: 'bo@example.com', role: 'member' } }))
    expect(await inviteMember(' bo@example.com ', 'member')).toMatchObject({ id: 'i1', email: 'bo@example.com' })
    expect(fetchMock.mock.calls[0]?.[1]?.body).toBe(JSON.stringify({ email: 'bo@example.com', role: 'member' }))
  })

  it('reads the operator directory', async () => {
    fetchMock.mockResolvedValue(answer({
      users: [{ id: 'u1', name: 'Ana', email: 'ana@example.com', role: 'admin', orgs: [{ id: 'acme' }] }],
    }))
    expect(await listUsers()).toEqual([{
      id: 'u1', name: 'Ana', email: 'ana@example.com', role: 'admin', status: 'active', orgs: ['acme'],
    }])
  })
})

describe('organization settings', () => {
  it('reads a wrapped report with caps and keeps the 2K/32K defaults', () => {
    const settings = parseOrgSettings({
      report: undefined,
      settings: {
        windows: { attention: { window: 128 }, document: { window: '16k' } },
        caps: { doc_context_window: { value: 16384 }, custom_cap: 7, ignored: 'x' },
      },
    })
    expect(settings).toMatchObject({
      attentionWindow: 128,
      documentWindow: 16384,
      caps: { doc_context_window: 16384, custom_cap: 7 },
      attentionDefault: 2048,
      documentDefault: 32768,
    })
    expect(settings.attentionChoices).toEqual([128, 2048])
    expect(settings.documentChoices).toEqual([16384, 32768])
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

  it('saves both windows and the caps as one batch', async () => {
    const settings = parseOrgSettings({ attention_window: 2048, doc_context_window: 32768 })
    fetchMock.mockResolvedValue(answer({ settings: { attention_window: 128, doc_context_window: 16384, caps: { jobs: 2 } } }))
    const saved = await saveOrgSettings({ attentionWindow: 128, documentWindow: 16384, caps: { jobs: 2 } }, settings)
    expect(saved).toMatchObject({ attentionWindow: 128, documentWindow: 16384, caps: { jobs: 2 } })
    expect(fetchMock.mock.calls[0]?.[1]?.body).toBe(JSON.stringify({
      attentionWindow: 128,
      documentWindow: 16384,
      caps: { jobs: 2 },
    }))
  })

  it('loads one organization’s settings by id', async () => {
    fetchMock.mockResolvedValue(answer({ attention_window: 2048, doc_context_window: 32768 }))
    await loadOrgSettings('acme')
    expect(fetchMock.mock.calls[0]?.[0]).toBe(`${DEFAULT_ORG_ENDPOINTS.settings}?org=acme`)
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

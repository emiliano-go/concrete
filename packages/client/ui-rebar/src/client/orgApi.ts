/**
 * The dashboard's client for the REBAR organisation and user surface.
 *
 * Everything here goes through the same-origin `/v1/rebar` proxy the rest of
 * the dashboard uses, so the browser never needs the engine's address and the
 * deployment's proxy decides where those paths land. The engine endpoints for
 * organisation management are a contract this client expects, not one this
 * package can create: a build that does not serve them answers 404 (or 405 or
 * 501), and every caller here turns that into one typed `unsupported` answer
 * instead of an error the reader cannot act on. Identity then falls back to
 * the `user` field of the records answer, which every REBAR engine already
 * serves, so the switcher can still say who you are on an engine without an
 * organisation API.
 *
 * The contract is the engine's organisation surface, documented in the
 * package README. Endpoints are configurable at runtime - `configureOrgApi`
 * for a test or an embedding, or `window.__REBAR_ORG_API__` for a deployment
 * that mounts the surface under a different path.
 */
import {
  orgScopeHeaders,
  readScope,
  readSelectedOrg,
  writeScope,
  writeSelectedOrg,
} from './orgScope.ts'
import {
  ATTENTION_CHOICES,
  ATTENTION_DEFAULT,
  DOCUMENT_CHOICES,
  DOCUMENT_DEFAULT,
} from './modelSettings.ts'

/** A person's power inside one organisation, as the engine reports it. */
export type OrgRole = 'admin' | 'member' | 'viewer'

/** One organisation the signed-in person can see. */
export interface OrgSummary {
  /** Stable identifier the engine uses in writes; may equal the name. */
  readonly id: string
  /** Human name, drawn as text only. */
  readonly name: string
  /** What this person may do inside it. */
  readonly role: OrgRole
  /** How many people belong, when the engine says; zero when it does not. */
  readonly memberCount: number
  /** Whether the organisation is the active workspace mode. */
  readonly mode: boolean
}

/** One person's account profile, as the engine keeps it. */
export interface OrgProfile {
  /** Workspace user id this profile belongs to. */
  readonly id: string
  /** The name other people read; the id when none was chosen. */
  readonly displayName: string
  readonly email: string
  /** BCP 47 language tag, or empty when unset. */
  readonly locale: string
  /** IANA time zone, or empty when unset. */
  readonly timezone: string
  /** Whether the engine considers first-login setup finished. */
  readonly onboarded: boolean
  /** The workspace this account asks for by default. */
  readonly defaultScope: string
  /** Which onboarding steps the engine has recorded. */
  readonly onboarding: Readonly<Record<string, boolean>>
  /** The organisation choice recorded in onboarding, when one was. */
  readonly orgChoice: string
}

/** What a new account still has to answer. */
export interface OrgOnboarding {
  readonly user: string
  readonly profile: OrgProfile
  readonly steps: Readonly<Record<string, boolean>>
  /** The steps this engine requires, in its order. */
  readonly required: readonly string[]
  readonly complete: boolean
}

/** Who the reader is, which workspace answers, and what they may do. */
export interface OrgIdentity {
  /** Workspace user id the engine authenticated, never one typed into a message. */
  readonly user: string
  /** A readable name when the engine sends one; the id otherwise. */
  readonly displayName: string
  readonly email: string
  /** This person's role in the active organisation. */
  readonly role: OrgRole
  /** Whether the engine lists this person as an operator of the install. */
  readonly admin: boolean
  /** The workspace directory the engine reads/writes for this person. */
  readonly workspace: string
  /** The active organisation, or null for the personal workspace. */
  readonly org: OrgSummary | null
  /** Every organisation this person may switch to. */
  readonly orgs: readonly OrgSummary[]
  /** Whether organisation mode is on for the active workspace. */
  readonly orgMode: boolean
  /** Which answer this identity came from. */
  readonly source: 'org' | 'records'
  /** The account profile, when the engine serves the account surface. */
  readonly profile?: OrgProfile
  /** The onboarding state, when the engine serves the account surface. */
  readonly onboarding?: OrgOnboarding
}

/** One person in an organisation. */
export interface OrgMember {
  readonly id: string
  readonly user: string
  readonly email: string
  readonly role: OrgRole
  /** `active`, `invited`, `suspended`, or whatever the engine names. */
  readonly status: string
  readonly joinedAt: string
}

/** One outstanding invitation. */
export interface OrgInvite {
  readonly id: string
  readonly email: string
  readonly role: OrgRole
  readonly status: string
  readonly createdAt: string
  readonly expiresAt: string
  /** The one-time code to share; the engine stores only its hash. */
  readonly code: string
}

/** One row of the operator's user directory. */
export interface DirectoryUser {
  readonly id: string
  readonly name: string
  readonly email: string
  readonly role: OrgRole
  readonly status: string
  /** Organisation names or ids this user belongs to. */
  readonly orgs: readonly string[]
}

/** The organisation's defaults for models, documents and engine caps. */
export interface OrgSettings {
  /** Attention window this organisation uses by default. */
  readonly attentionWindow: number
  /** Document context window this organisation uses by default. */
  readonly documentWindow: number
  /** Extra engine caps, by cap name. */
  readonly caps: Readonly<Record<string, number>>
  /** Attention values the engine offers. */
  readonly attentionChoices: readonly number[]
  /** Document values the engine offers. */
  readonly documentChoices: readonly number[]
  /** The attention default this build names. */
  readonly attentionDefault: number
  /** The document default this build names. */
  readonly documentDefault: number
}

/** The values a reader has edited but not saved. */
export interface OrgSettingsDraft {
  readonly attentionWindow: number
  readonly documentWindow: number
  readonly caps: Readonly<Record<string, number>>
}

/** The engine paths this client calls; every one may be overridden. */
export interface OrgApiEndpoints {
  /** Who the reader is, with their organisations. */
  readonly me: string
  /** List and create organisations; every per-organisation path hangs off it. */
  readonly orgs: string
  /** Redeem an invitation code into the signed-in person's account. */
  readonly accept: string
  /** The operator's user directory. */
  readonly users: string
  /** The records answer used for identity when there is no organisation API. */
  readonly records: string
  /** The signed-in person's own account profile. */
  readonly profile: string
  /** The steps a new account still has to finish. */
  readonly onboarding: string
}

/** The contract this client is written against. */
export const DEFAULT_ORG_ENDPOINTS: OrgApiEndpoints = Object.freeze({
  me: '/v1/rebar/me',
  orgs: '/v1/rebar/orgs',
  accept: '/v1/rebar/invites/accept',
  users: '/v1/rebar/users',
  records: '/v1/rebar/records',
  profile: '/v1/rebar/me/profile',
  onboarding: '/v1/rebar/me/onboarding',
})

declare global {
  interface Window {
    /** Deployment overrides for the organisation endpoints, read per call. */
    __REBAR_ORG_API__?: Partial<OrgApiEndpoints>
  }
}

/** Overrides set through {@link configureOrgApi}. */
let configured: Partial<OrgApiEndpoints> = {}

/**
 * Point the client at different endpoints.
 *
 * An empty string removes an override instead of naming an empty path, so a
 * test that changes one route can restore it by passing `''`.
 * @param overrides - endpoint paths to replace.
 */
export function configureOrgApi(overrides: Partial<OrgApiEndpoints>): void {
  const next = new Map<string, string>(Object.entries(configured))
  for (const [key, value] of Object.entries(overrides)) {
    if (typeof value === 'string' && value.trim() !== '') next.set(key, value.trim())
    else next.delete(key)
  }
  configured = Object.fromEntries(next) as Partial<OrgApiEndpoints>
}

/** Forget every override, including the ones read from the window. */
export function resetOrgApi(): void {
  configured = {}
  if (typeof window !== 'undefined') delete window.__REBAR_ORG_API__
}

/**
 * The endpoints in force now.
 * @returns the defaults with the window and explicit overrides applied.
 */
export function orgEndpoints(): OrgApiEndpoints {
  const fromWindow = typeof window === 'undefined' ? undefined : window.__REBAR_ORG_API__
  return { ...DEFAULT_ORG_ENDPOINTS, ...fromWindow, ...configured }
}

/** The organisation collection, without a trailing slash. */
function orgBase(): string {
  return orgEndpoints().orgs.replace(/\/+$/, '')
}

/**
 * The organisation one request is about: the argument, else the selected one.
 * @param orgId - an explicit organisation, or empty for the active one.
 * @returns the id.
 * @throws OrgApiError when neither names one.
 */
export function activeOrgId(orgId = ''): string {
  const id = orgId.trim() !== '' ? orgId.trim() : readSelectedOrg()
  if (id === '') throw new OrgApiError('invalid', 'choose an organization first')
  return id
}

/**
 * One organisation's path, with the id interpolated as one component.
 * @param orgId - the organisation, or empty for the active one.
 * @param sub - an optional sub-resource (`members`, `invites`, `settings`).
 * @returns the engine path.
 */
export function orgPath(orgId = '', sub = ''): string {
  const base = `${orgBase()}/${encodeURIComponent(activeOrgId(orgId))}`
  return sub === '' ? base : `${base}/${sub}`
}

/** How long one organisation request waits before it is reported as a timeout. */
export const ORG_TIMEOUT_MS = 8000

/** What kind of failure an organisation request had. */
export type OrgErrorKind =
  /** The engine does not serve this surface (404, 405, 501). */
  | 'unsupported'
  /** The engine wants a credential the browser did not present (401). */
  | 'unauthenticated'
  /** The credential is known but not allowed to do this (403). */
  | 'forbidden'
  /** The proxy or engine could not be reached. */
  | 'unreachable'
  /** The engine accepted the connection but did not answer in time. */
  | 'timeout'
  /** The engine answered with something that is not the documented JSON. */
  | 'invalid'
  /** The engine answered 5xx or another refusal. */
  | 'server'

/** One organisation request that did not produce the documented answer. */
export class OrgApiError extends Error {
  /** HTTP status, or 0 when no answer arrived. */
  readonly status: number
  readonly kind: OrgErrorKind

  /**
   * @param kind - what sort of failure this is.
   * @param message - the sentence the reader sees.
   * @param status - the HTTP status, or 0.
   */
  constructor(kind: OrgErrorKind, message: string, status = 0) {
    super(message)
    this.name = 'OrgApiError'
    this.kind = kind
    this.status = status
  }
}

/** A JSON object from an answer, or undefined for a list, scalar or null. */
function objectOf(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  return value as Record<string, unknown>
}

/** A non-empty string from an answer, trimmed. */
function textOf(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

/** The first non-empty string among the candidates. */
function firstText(...values: unknown[]): string {
  for (const value of values) {
    const text = textOf(value)
    if (text !== '') return text
  }
  return ''
}

/** A finite, non-negative count from an answer, or zero. */
function countOf(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.trunc(value) : 0
}

/** A window size, accepting the engine's integer or `32k` form. */
function windowOf(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return Math.trunc(value)
  if (typeof value !== 'string') return undefined
  const match = /^(\d+(?:\.\d+)?)([kmg])?$/i.exec(value.trim())
  if (match === null) return undefined
  const scale = match[2] === undefined ? 1 : { k: 1024, m: 1024 * 1024, g: 1024 * 1024 * 1024 }[match[2].toLowerCase() as 'k' | 'm' | 'g']
  return Math.round(Number(match[1]) * scale)
}

/** The first window size among the candidates. */
function firstWindow(...values: unknown[]): number | undefined {
  for (const value of values) {
    const size = windowOf(value)
    if (size !== undefined) return size
  }
  return undefined
}

/** A role from an answer: the engine's words, mapped onto the UI's three. */
function roleOf(value: unknown): OrgRole {
  const text = textOf(value).toLowerCase()
  // owner and platform_admin are administratively the strongest roles; a
  // viewer is the one role that may read but not spend a turn, so it must not
  // be shown as an ordinary member.
  if (text === 'admin' || text === 'owner' || text === 'operator'
    || text === 'platform_admin') return 'admin'
  if (text === 'viewer') return 'viewer'
  return 'member'
}

/** A boolean from an answer, accepting the engine's 1/0 and words. */
function boolOf(value: unknown): boolean | undefined {
  if (typeof value === 'boolean') return value
  if (value === 1 || value === 0) return value === 1
  if (typeof value !== 'string') return undefined
  const text = value.trim().toLowerCase()
  if (text === '1' || text === 'true' || text === 'on' || text === 'yes') return true
  if (text === '0' || text === 'false' || text === 'off' || text === 'no') return false
  return undefined
}

/** A step map from an answer: only the entries that are booleans. */
function stepMapOf(value: unknown): Record<string, boolean> {
  const record = objectOf(value)
  const steps: Record<string, boolean> = {}
  if (record === undefined) return steps
  for (const [name, raw] of Object.entries(record)) {
    const flag = boolOf(raw)
    if (flag !== undefined) steps[name] = flag
  }
  return steps
}

/**
 * One account profile from an answer, filling what the engine left out.
 * @param value - the profile record, or a wrapper carrying one.
 * @param fallbackId - the user id to name when the profile names none.
 * @returns the profile.
 */
export function profileOf(value: unknown, fallbackId = 'default'): OrgProfile {
  const outer = objectOf(value) ?? {}
  const record = objectOf(outer.profile) ?? outer
  const id = firstText(record.id, record.user, record.username, fallbackId)
  const onboarding = stepMapOf(record.onboarding)
  return {
    id,
    displayName: firstText(record.display_name, record.displayName, record.name, id),
    email: firstText(record.email),
    locale: firstText(record.locale, record.language),
    timezone: firstText(record.timezone, record.time_zone, record.tz),
    onboarded: boolOf(record.onboarded ?? record.onboarding_complete) ?? false,
    defaultScope: firstText(record.default_scope, record.defaultScope),
    onboarding,
    orgChoice: firstText(record.org_choice, record.orgChoice, onboarding.org_choice),
  }
}

/**
 * The onboarding report from an answer, accepting a wrapper or a bare profile.
 * @param value - the onboarding record.
 * @param profile - the profile the same answer carried.
 * @returns the report, with completion derived when the engine omits it.
 */
export function onboardingOf(value: unknown, profile: OrgProfile): OrgOnboarding {
  const outer = objectOf(value) ?? {}
  const record = objectOf(outer.onboarding) ?? outer
  const steps = Object.keys(stepMapOf(record.steps)).length === 0
    ? profile.onboarding
    : stepMapOf(record.steps)
  const required = Array.isArray(record.required)
    ? record.required.filter((step): step is string => typeof step === 'string' && step.trim() !== '')
    : Object.keys(steps)
  const complete = boolOf(record.complete ?? record.onboarded)
    ?? (profile.onboarded || (required.length > 0 && required.every(step => steps[step] === true)))
  return { user: firstText(record.user, profile.id), profile, steps, required, complete }
}

/** The list inside an answer, whether it is the answer or a named field of it. */
function listOf(value: unknown, ...fields: readonly string[]): readonly unknown[] {
  if (Array.isArray(value)) return value
  const record = objectOf(value)
  if (record === undefined) return []
  for (const field of fields) {
    const inner = record[field]
    if (Array.isArray(inner)) return inner
  }
  return []
}

/** One organisation from an answer, or null when the row names none. */
function orgOf(value: unknown, activeId = ''): OrgSummary | null {
  const record = objectOf(value)
  if (record === undefined) return null
  const name = firstText(record.name, record.title, record.displayName, record.org, record.id)
  if (name === '') return null
  const id = firstText(record.id, record.orgId, record.org_id, record.slug, name)
  const role = roleOf(record.role ?? record.myRole ?? record.membershipRole)
  const mode = boolOf(record.mode ?? record.orgMode ?? record.active) ?? (activeId !== '' && id === activeId)
  return {
    id,
    name,
    role,
    memberCount: countOf(record.memberCount ?? record.members ?? record.users),
    mode,
  }
}

/** Every organisation in an answer, in the engine's order, without duplicates. */
function orgsOf(value: unknown): readonly OrgSummary[] {
  const found: OrgSummary[] = []
  const seen = new Set<string>()
  for (const row of listOf(value, 'orgs', 'organizations', 'organisations', 'items', 'data')) {
    const org = orgOf(row)
    if (org === null || seen.has(org.id)) continue
    seen.add(org.id)
    found.push(org)
  }
  return found
}

/** A bounded refusal sentence from an error body. */
function errorText(value: unknown): string {
  const record = objectOf(value)
  const raw = record?.error ?? record?.detail ?? record?.message
  const nested = objectOf(raw)
  const text = typeof raw === 'string' ? raw : firstText(nested?.message, record?.hint)
  return text.slice(0, 300)
}

/** One request's options: method, JSON body, extra headers. */
interface RequestOptions {
  readonly method?: string
  readonly body?: unknown
  readonly headers?: Readonly<Record<string, string>>
}

/**
 * One request to the engine, with every refusal turned into an {@link OrgApiError}.
 * @param path - the proxied path.
 * @param options - method, body and headers.
 * @param signal - caller cancellation.
 * @returns the parsed JSON answer.
 */
async function request(path: string, options: RequestOptions = {}, signal?: AbortSignal): Promise<unknown> {
  const controller = new AbortController()
  const timer = setTimeout(() => { controller.abort() }, ORG_TIMEOUT_MS)
  const onCallerAbort = (): void => { controller.abort() }
  signal?.addEventListener('abort', onCallerAbort, { once: true })
  let response: Response
  try {
    response = await fetch(path, {
      method: options.method ?? 'GET',
      headers: {
        accept: 'application/json',
        'x-rebar-ui': '1',
        ...orgScopeHeaders(),
        ...(options.body === undefined ? {} : { 'content-type': 'application/json' }),
        ...options.headers,
      },
      cache: 'no-store',
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
      signal: controller.signal,
    })
  } catch (why) {
    if (signal?.aborted) throw why
    if (controller.signal.aborted) {
      throw new OrgApiError('timeout', `the engine did not answer within ${ORG_TIMEOUT_MS / 1000}s`)
    }
    const reason = why instanceof Error ? why.message : String(why)
    throw new OrgApiError('unreachable', `could not reach the REBAR engine: ${reason}`)
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onCallerAbort)
  }

  if (!response.ok) {
    let detail = ''
    try {
      detail = errorText(await response.json())
    } catch {
      // A refusal need not carry JSON; the status still says what happened.
    }
    const said = detail === '' ? '' : `: ${detail}`
    if (response.status === 404 || response.status === 405 || response.status === 501) {
      throw new OrgApiError(
        'unsupported',
        'this REBAR engine does not expose the organization API',
        response.status,
      )
    }
    if (response.status === 401) {
      throw new OrgApiError('unauthenticated', `the engine did not accept this browser's identity${said}`, 401)
    }
    if (response.status === 403) {
      throw new OrgApiError('forbidden', detail === '' ? 'this action needs an organization admin' : detail, 403)
    }
    throw new OrgApiError('server', `the engine answered http ${response.status}${said}`, response.status)
  }

  try {
    return await response.json()
  } catch {
    throw new OrgApiError('invalid', 'the engine answered with something that is not JSON', response.status)
  }
}

/**
 * The identity the records answer already carries, for engines with no
 * organisation API.
 * @param signal - caller cancellation.
 * @returns the identity, with no organisations and organisation mode off.
 */
async function identityFromRecords(signal?: AbortSignal): Promise<OrgIdentity> {
  const body = objectOf(await request(orgEndpoints().records, {}, signal))
  const user = firstText(body?.user, body?.userId, body?.workspace)
  return {
    user: user === '' ? 'default' : user,
    displayName: user === '' ? 'default' : user,
    email: '',
    role: 'member',
    admin: false,
    workspace: user === '' ? 'default' : user,
    org: null,
    orgs: [],
    orgMode: false,
    source: 'records',
  }
}

/**
 * Read who the reader is and which organisations they belong to.
 *
 * An engine without the organisation API is not an error: the records answer
 * names the workspace user, so the switcher still shows one identity and the
 * organisation page explains that the surface is not deployed.
 * @param signal - caller cancellation.
 * @returns the identity.
 */
export async function loadIdentity(signal?: AbortSignal): Promise<OrgIdentity> {
  let body: unknown
  try {
    body = await request(orgEndpoints().me, {}, signal)
  } catch (why) {
    if (why instanceof OrgApiError && why.kind === 'unsupported') return identityFromRecords(signal)
    throw why
  }
  const outer = objectOf(body) ?? {}
  const profile = objectOf(outer.profile) ?? {}
  const user = firstText(outer.user, profile.id, outer.userId, outer.username)
  const orgs = orgsOf(outer.orgs ?? outer.organizations ?? outer.organisations)
  const selected = readSelectedOrg()
  if (selected !== '' && !orgs.some(row => row.id === selected)) writeSelectedOrg(null)
  const activeId = selected !== '' && orgs.some(row => row.id === selected) ? selected : ''
  const org = orgs.find(row => row.id === activeId) ?? null
  const rows = orgs.map(row => ({ ...row, mode: row.id === activeId }))
  const admin = boolOf(outer.admin ?? outer.isAdmin) ?? false
  const role = org?.role ?? 'member'
  const orgMode = org !== null && readScope() === 'org'
  const account = profileOf(profile, user === '' ? 'default' : user)
  const onboarding = onboardingOf(outer.onboarding, account)
  return {
    user: user === '' ? 'default' : user,
    displayName: firstText(profile.display_name, profile.displayName, profile.name, user),
    email: firstText(profile.email),
    role,
    admin,
    workspace: org === null ? firstText(profile.id, user) : `org-${org.id}`,
    org,
    orgs: rows,
    orgMode,
    source: 'org',
    profile: account,
    onboarding,
  }
}

/**
 * Read every organisation this person can see.
 * @param signal - caller cancellation.
 * @returns the organisations.
 */
export async function listOrgs(signal?: AbortSignal): Promise<readonly OrgSummary[]> {
  return orgsOf(await request(orgEndpoints().orgs, {}, signal))
}

/**
 * Validate an organisation name before it reaches the wire.
 * @param name - what the reader typed.
 * @returns the trimmed name.
 * @throws OrgApiError when it is empty, too long, or carries control characters.
 */
export function checkOrgName(name: string): string {
  const trimmed = name.trim()
  if (trimmed.length < 2) throw new OrgApiError('invalid', 'an organization name needs at least 2 characters')
  if (trimmed.length > 64) throw new OrgApiError('invalid', 'an organization name is at most 64 characters')
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) throw new OrgApiError('invalid', 'an organization name has control characters')
  return trimmed
}

/**
 * Create one organisation.
 * @param name - the name to create.
 * @param signal - caller cancellation.
 * @returns the created organisation.
 */
export async function createOrg(name: string, signal?: AbortSignal): Promise<OrgSummary> {
  const body = await request(orgEndpoints().orgs, { method: 'POST', body: { name: checkOrgName(name) } }, signal)
  const record = objectOf(body)
  const org = orgOf(record?.org ?? record?.organization ?? record?.organisation ?? record ?? body)
  if (org === null) throw new OrgApiError('invalid', 'the engine created nothing that names an organization')
  return org
}

/**
 * Choose the workspace reads and turns belong to.
 *
 * Selection is a property of this browser, not of the engine: every later
 * request carries the choice as `X-Rebar-Org`, so two tabs may read two
 * workspaces without either one changing what the other asks for.
 * @param orgId - the organisation id, or null for the personal workspace.
 * @returns the selected id, and whether organisation mode is on.
 */
export async function selectOrg(orgId: string | null): Promise<{ orgId: string | null; orgMode: boolean }> {
  writeSelectedOrg(orgId)
  const orgMode = orgId !== null
  writeScope(orgMode ? 'org' : 'personal')
  return { orgId, orgMode }
}

/**
 * Turn organisation mode on or off.
 * @param enabled - the state to set.
 * @returns whether organisation mode is on afterwards.
 */
export async function setOrgMode(enabled: boolean): Promise<boolean> {
  const mode = enabled && readSelectedOrg() !== ''
  writeScope(mode ? 'org' : 'personal')
  return mode
}

/** One member from an answer, or null when the row names nobody. */
function memberOf(value: unknown): OrgMember | null {
  const record = objectOf(value)
  if (record === undefined) return null
  const user = firstText(record.user, record.username, record.name, record.email, record.id)
  if (user === '') return null
  return {
    id: firstText(record.id, record.memberId, record.member_id, user),
    user,
    email: firstText(record.email),
    role: roleOf(record.role),
    status: firstText(record.status, record.state) || 'active',
    joinedAt: firstText(record.joinedAt, record.joined_at, record.joined, record.createdAt),
  }
}

/**
 * Read the members of one organisation.
 * @param orgId - the organisation, or empty for the active one.
 * @param signal - caller cancellation.
 * @returns the members.
 */
export async function listMembers(orgId = '', signal?: AbortSignal): Promise<readonly OrgMember[]> {
  const found: OrgMember[] = []
  for (const row of listOf(await request(orgPath(orgId, 'members'), {}, signal), 'members', 'users', 'items', 'data')) {
    const member = memberOf(row)
    if (member !== null) found.push(member)
  }
  return found
}

/**
 * Change one member's role.
 * @param orgId - the organisation.
 * @param memberId - the member's user id.
 * @param role - the role to grant.
 * @param signal - caller cancellation.
 * @returns the member as the engine reports it.
 */
export async function changeMemberRole(orgId: string, memberId: string, role: OrgRole, signal?: AbortSignal): Promise<OrgMember> {
  const body = await request(orgPath(orgId, 'members'), {
    method: 'POST',
    body: { action: 'role', user: memberId, role },
  }, signal)
  const record = objectOf(body)
  const named = firstText(record?.member, record?.user, memberId)
  const member = memberOf(record?.member ?? record ?? body)
    ?? (named === '' ? null : {
      id: named,
      user: named,
      email: firstText(record?.email),
      role: roleOf(record?.role ?? role),
      status: 'active',
      joinedAt: '',
    })
  if (member === null) throw new OrgApiError('invalid', 'the engine did not return the changed member')
  return member
}

/**
 * Remove one member from the active organisation.
 * @param orgId - the organisation.
 * @param memberId - the member's user id.
 * @param signal - caller cancellation.
 */
export async function removeMember(orgId: string, memberId: string, signal?: AbortSignal): Promise<void> {
  await request(orgPath(orgId, 'members'), {
    method: 'POST',
    body: { action: 'remove', user: memberId },
  }, signal)
}

/** A shape check strict enough to catch typos before the engine has to. */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/**
 * Validate an invitation address.
 * @param email - what the reader typed.
 * @returns the trimmed address.
 * @throws OrgApiError when it is not one address.
 */
export function checkEmail(email: string): string {
  const trimmed = email.trim()
  if (!EMAIL.test(trimmed) || trimmed.length > 254) throw new OrgApiError('invalid', 'that is not an email address')
  return trimmed
}

/**
 * Invite one person to the active organisation.
 * @param email - their address.
 * @param orgId - the organisation.
 * @param role - what they may do once they join.
 * @param signal - caller cancellation.
 * @returns the invitation as the engine recorded it.
 */
export async function inviteMember(orgId: string, email: string, role: OrgRole, signal?: AbortSignal): Promise<OrgInvite> {
  const body = await request(orgPath(orgId, 'invites'), {
    method: 'POST',
    body: { action: 'create', email: checkEmail(email), role },
  }, signal)
  const record = objectOf(body)
  const invite = inviteOf(record?.invite ?? record ?? body)
  if (invite === null) throw new OrgApiError('invalid', 'the engine did not return the invitation')
  return invite
}

/** One invitation from an answer, or null when the row names none. */
function inviteOf(value: unknown): OrgInvite | null {
  const record = objectOf(value)
  if (record === undefined) return null
  const email = firstText(record.email, record.address, record.invitee)
  const id = firstText(record.id, record.inviteId, record.invite_id, email)
  if (id === '' && email === '') return null
  const revoked = record.revoked === true
  const accepted = Array.isArray(record.accepted_by) && record.accepted_by.length > 0
  const expiresAt = firstText(record.expiresAt, record.expires_at, record.expires)
  const expiresMs = expiresAt === '' ? Number.NaN : Date.parse(expiresAt)
  const expired = Number.isFinite(expiresMs) && expiresMs < Date.now()
  const maxUses = countOf(record.max_uses ?? record.maxUses)
  const exhausted = maxUses > 0 && countOf(record.uses) >= maxUses
  return {
    id,
    email,
    role: roleOf(record.role),
    status: firstText(record.status, record.state)
      || (revoked ? 'revoked'
        : expired ? 'expired'
          : accepted || exhausted ? 'accepted' : 'pending'),
    createdAt: firstText(record.createdAt, record.created_at, record.created),
    expiresAt,
    code: firstText(record.code),
  }
}

/**
 * Read the outstanding invitations of the active organisation.
 * @param orgId - the organisation.
 * @param signal - caller cancellation.
 * @returns the invitations.
 */
export async function listInvites(orgId: string, signal?: AbortSignal): Promise<readonly OrgInvite[]> {
  const found: OrgInvite[] = []
  for (const row of listOf(await request(orgPath(orgId, 'invites'), {}, signal), 'invites', 'invitations', 'items', 'data')) {
    const invite = inviteOf(row)
    if (invite !== null) found.push(invite)
  }
  return found
}

/**
 * Revoke one invitation.
 * @param orgId - the organisation.
 * @param inviteId - the invitation row.
 * @param signal - caller cancellation.
 */
export async function revokeInvite(orgId: string, inviteId: string, signal?: AbortSignal): Promise<void> {
  await request(orgPath(orgId, 'invites'), {
    method: 'POST',
    body: { action: 'revoke', id: inviteId },
  }, signal)
}

/**
 * Redeem an invitation code into the signed-in person's account.
 * @param code - the code an admin shared.
 * @param signal - caller cancellation.
 * @returns the organisation joined and the role it granted.
 */
export async function acceptInvite(code: string, signal?: AbortSignal): Promise<{ orgId: string; role: OrgRole }> {
  const body = objectOf(await request(orgEndpoints().accept, {
    method: 'POST',
    body: { code: code.trim() },
  }, signal)) ?? {}
  const orgId = firstText(body.org, body.orgId, body.organization)
  if (orgId === '') throw new OrgApiError('invalid', 'the engine accepted nothing that names an organization')
  return { orgId, role: roleOf(body.role) }
}

/** The caps object from an answer, keeping only finite non-negative numbers. */
function capsOf(value: unknown): Record<string, number> {
  const record = objectOf(value)
  const caps: Record<string, number> = {}
  if (record === undefined) return caps
  for (const [name, raw] of Object.entries(record)) {
    const amount = typeof raw === 'number' ? raw : objectOf(raw)?.value
    if (typeof amount === 'number' && Number.isFinite(amount) && amount >= 0) caps[name] = amount
  }
  return caps
}

/** A list of window sizes from an answer, in the engine's order. */
function choicesOf(value: unknown, fallback: readonly number[]): readonly number[] {
  if (!Array.isArray(value)) return fallback
  const found: number[] = []
  for (const item of value) {
    const size = windowOf(item)
    if (size !== undefined && !found.includes(size)) found.push(size)
  }
  return found.length === 0 ? fallback : found
}

/**
 * Read one organisation's settings.
 * @param orgId - the organisation, or empty for the active one.
 * @param signal - caller cancellation.
 * @returns the settings.
 */
export async function loadOrgSettings(orgId = '', signal?: AbortSignal): Promise<OrgSettings> {
  return parseOrgSettings(await request(orgPath(orgId, 'settings'), {}, signal))
}

/**
 * Read a settings answer, accepting it wrapped or bare and naming each window
 * by any of the spellings the engine may use.
 * @param body - the parsed answer.
 * @returns the settings.
 * @throws OrgApiError when the answer names no model window at all.
 */
export function parseOrgSettings(body: unknown): OrgSettings {
  const outer = objectOf(body) ?? {}
  // A report may carry its fields beside an empty `settings` object; the
  // inner document wins where it says something, the outer fills the rest.
  const settings = { ...outer, ...(objectOf(outer.settings) ?? {}) }
  const windows = objectOf(settings.windows)
  const capsRecord = objectOf(settings.caps) ?? objectOf(outer.caps)
  const defaults = objectOf(settings.defaults) ?? objectOf(outer.defaults)
  const attentionWindow = objectOf(windows?.attention)
  const documentWindow = objectOf(windows?.document)
  const attention = firstWindow(
    settings.attentionWindow, settings.attention_window,
    attentionWindow?.window,
    objectOf(capsRecord?.attention_window)?.value,
  )
  const document = firstWindow(
    settings.documentWindow, settings.document_window, settings.doc_context_window, settings.docContextWindow,
    documentWindow?.window,
    objectOf(capsRecord?.doc_context_window)?.value,
  )
  if (attention === undefined && document === undefined) {
    throw new OrgApiError('invalid', 'the engine answered without either model window')
  }
  const caps = capsOf(capsRecord)
  // The two model windows have their own controls; a caps row for them would
  // be a second writer of the same value.
  delete caps.attention_window
  delete caps.doc_context_window
  return {
    attentionWindow: attention ?? ATTENTION_DEFAULT,
    documentWindow: document ?? DOCUMENT_DEFAULT,
    caps,
    attentionChoices: choicesOf(
      settings.attentionChoices ?? settings.attention_choices ?? attentionWindow?.trained_profiles,
      ATTENTION_CHOICES,
    ),
    documentChoices: choicesOf(
      settings.documentChoices ?? settings.document_choices ?? documentWindow?.selectable,
      DOCUMENT_CHOICES,
    ),
    attentionDefault: firstWindow(
      attentionWindow?.default, defaults?.attentionWindow, defaults?.attention_window,
      objectOf(defaults?.attention_window)?.default,
    ) ?? ATTENTION_DEFAULT,
    documentDefault: firstWindow(
      documentWindow?.default, defaults?.documentWindow, defaults?.document_window,
      objectOf(defaults?.doc_context_window)?.default,
    ) ?? DOCUMENT_DEFAULT,
  }
}

/** A cap name the engine could have declared. */
const CAP_NAME = /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/

/**
 * Validate a settings draft before it reaches the wire.
 * @param draft - the edited values.
 * @param settings - what the engine currently offers.
 * @returns the batch to send.
 * @throws OrgApiError naming the first value the engine did not offer.
 */
export function checkSettingsDraft(draft: OrgSettingsDraft, settings: OrgSettings): OrgSettingsDraft {
  if (!settings.attentionChoices.includes(draft.attentionWindow)) {
    throw new OrgApiError('invalid', `attention must be one of ${settings.attentionChoices.join(', ')}`)
  }
  if (!settings.documentChoices.includes(draft.documentWindow)) {
    throw new OrgApiError('invalid', `document context must be one of ${settings.documentChoices.join(', ')}`)
  }
  const caps: Record<string, number> = {}
  for (const [name, value] of Object.entries(draft.caps)) {
    if (!CAP_NAME.test(name)) throw new OrgApiError('invalid', `${name} is not a cap name`)
    if (!Number.isInteger(value) || value < 0) throw new OrgApiError('invalid', `${name} must be a whole number of zero or more`)
    caps[name] = value
  }
  return { attentionWindow: draft.attentionWindow, documentWindow: draft.documentWindow, caps }
}

/**
 * Save one organisation's settings as a batch.
 * @param orgId - the organisation.
 * @param draft - the edited values.
 * @param settings - what the engine currently offers, for validation.
 * @param signal - caller cancellation.
 * @returns the settings as the engine reports them after the write.
 */
export async function saveOrgSettings(
  orgId: string,
  draft: OrgSettingsDraft,
  settings: OrgSettings,
  signal?: AbortSignal,
): Promise<OrgSettings> {
  const checked = checkSettingsDraft(draft, settings)
  // Only what changed is written: attention is a property of the selected
  // weights, and re-validating an unchanged value can fail on a machine that
  // has no checkpoint for it.
  const caps: Record<string, number> = { ...checked.caps }
  if (checked.attentionWindow !== settings.attentionWindow) {
    caps.attention_window = checked.attentionWindow
  }
  if (checked.documentWindow !== settings.documentWindow) {
    caps.doc_context_window = checked.documentWindow
  }
  if (Object.keys(caps).length === 0) return settings
  const body = await request(orgPath(orgId, 'settings'), {
    method: 'POST',
    body: { caps },
  }, signal)
  return parseOrgSettings(body)
}

/**
 * Read the operator's user directory.
 * @param signal - caller cancellation.
 * @returns one row per known user.
 */
export async function listUsers(signal?: AbortSignal): Promise<readonly DirectoryUser[]> {
  const found: DirectoryUser[] = []
  for (const row of listOf(await request(orgEndpoints().users, {}, signal), 'users', 'items', 'data')) {
    const record = objectOf(row)
    if (record === undefined) continue
    const name = firstText(record.name, record.user, record.username, record.email, record.id)
    if (name === '') continue
    found.push({
      id: firstText(record.id, record.userId, record.user_id, name),
      name,
      email: firstText(record.email),
      role: roleOf(record.role),
      status: firstText(record.status, record.state) || 'active',
      orgs: listOf(record.orgs ?? record.organizations ?? record.organisations)
        .map(entry => typeof entry === 'string' ? entry : firstText(objectOf(entry)?.name, objectOf(entry)?.id))
        .filter(entry => entry !== ''),
    })
  }
  return found
}

/** The profile fields a reader may change on their own account. */
export interface ProfileDraft {
  readonly displayName?: string
  readonly email?: string
  readonly locale?: string
  readonly timezone?: string
  readonly onboarded?: boolean
}

/**
 * Read the signed-in person's own account profile.
 * @param signal - caller cancellation.
 * @returns the profile.
 */
export async function loadProfile(signal?: AbortSignal): Promise<OrgProfile> {
  return profileOf(await request(orgEndpoints().profile, {}, signal))
}

/**
 * Write the fields the reader changed on their own profile.
 *
 * Only named fields are sent, so a save never clears an answer the step did
 * not show. The engine validates the address and the name and refuses with
 * its own sentence, which the caller shows unchanged.
 * @param draft - the changed fields.
 * @param signal - caller cancellation.
 * @returns the profile as the engine reports it after the write.
 */
export async function saveProfile(draft: ProfileDraft, signal?: AbortSignal): Promise<OrgProfile> {
  const body: Record<string, unknown> = {}
  if (draft.displayName !== undefined) body.display_name = draft.displayName
  if (draft.email !== undefined) body.email = draft.email
  if (draft.locale !== undefined) body.locale = draft.locale
  if (draft.timezone !== undefined) body.timezone = draft.timezone
  if (draft.onboarded !== undefined) body.onboarded = draft.onboarded
  return profileOf(await request(orgEndpoints().profile, { method: 'POST', body }, signal))
}

/**
 * Read the onboarding report of the signed-in account.
 * @param signal - caller cancellation.
 * @returns the steps, the profile, and whether setup is complete.
 */
export async function loadOnboarding(signal?: AbortSignal): Promise<OrgOnboarding> {
  const body = objectOf(await request(orgEndpoints().onboarding, {}, signal)) ?? {}
  return onboardingOf(body, profileOf(body.profile ?? body))
}

/**
 * Record one onboarding answer.
 * @param step - the engine's step name (`profile`, `org`, `scope`).
 * @param value - what the step was answered with, when it takes one.
 * @param signal - caller cancellation.
 * @returns the report after the write.
 */
export async function saveOnboardingStep(
  step: string,
  value: string | undefined,
  signal?: AbortSignal,
): Promise<OrgOnboarding> {
  const body = objectOf(await request(orgEndpoints().onboarding, {
    method: 'POST',
    body: value === undefined ? { step } : { step, value },
  }, signal)) ?? {}
  return onboardingOf(body, profileOf(body.profile ?? body))
}

/**
 * The first initials of a person, for an avatar that carries no image.
 * @param name - the display name or id.
 * @returns one or two upper-case letters.
 */
export function initialsOf(name: string): string {
  const words = name.trim().split(/[\s._@-]+/).filter(word => word !== '')
  if (words.length === 0) return '?'
  if (words.length === 1) return (words[0] ?? '?').slice(0, 2).toUpperCase()
  return `${(words[0] ?? '').slice(0, 1)}${(words[1] ?? '').slice(0, 1)}`.toUpperCase()
}

/**
 * The reason a promise failed, as one sentence a reader can act on.
 * @param why - whatever was thrown.
 * @returns the message, without a stack.
 */
export function reasonOf(why: unknown): string {
  return why instanceof Error ? why.message : String(why)
}

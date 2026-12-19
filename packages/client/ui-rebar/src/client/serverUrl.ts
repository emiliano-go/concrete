/**
 * Which REBAR server this browser's dashboard talks to.
 *
 * By default every dashboard request is same-origin: the Host proxies
 * `/v1/rebar` to the engine it was configured with, so the browser never needs
 * an engine address. A deployment that reaches a different engine can name it
 * once here; the organisation client then sends its paths to that server.
 *
 * The choice is per browser and per server, never merged: changing it clears
 * the remembered organisation and scope, because an organisation id from one
 * server means nothing (or something else) on another.
 */
import { configureOrgApi, DEFAULT_ORG_ENDPOINTS } from './orgApi.ts'
import { writeScope, writeSelectedOrg } from './orgScope.ts'

/** Where the chosen server is remembered. */
export const SERVER_KEY = 'dsh.rebar.server'

/** Fired on the window when the server choice changes. */
export const SERVER_CHANGED = 'rebar:server'

/**
 * The origin a typed address names.
 * @param raw - what the reader typed, with or without a scheme.
 * @param origin - the page's own origin, used for an empty value.
 * @returns the origin, or an empty string for the same-origin default.
 * @throws Error when the address is not a plain http(s) origin.
 */
export function normalizeServerUrl(raw: string, origin = currentOrigin()): string {
  const text = raw.trim()
  if (text === '') return ''
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`
  let url: URL
  try {
    url = new URL(withScheme)
  } catch {
    throw new Error('that is not a server address')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('a REBAR server address is http or https')
  }
  if (url.username !== '' || url.password !== '') {
    throw new Error('a REBAR server address carries no credentials')
  }
  if (url.pathname !== '/' && url.pathname !== '') {
    throw new Error('name the server origin only, without a path')
  }
  if (url.search !== '' || url.hash !== '') {
    throw new Error('name the server origin only, without a query or fragment')
  }
  if (url.origin === origin) return ''
  return url.origin
}

/** The page's origin, or an empty string outside a browser. */
function currentOrigin(): string {
  return typeof window === 'undefined' ? '' : window.location.origin
}

/**
 * The server remembered in this browser.
 * @returns the origin, or empty for the same-origin default.
 */
export function readServerUrl(): string {
  try {
    const stored = window.localStorage.getItem(SERVER_KEY) ?? ''
    return stored.trim()
  } catch {
    return ''
  }
}

/** Tell mounted surfaces that the server choice changed. */
function announce(): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent(SERVER_CHANGED, { detail: SERVER_KEY }))
}

/**
 * Remember a server, or forget it with an empty value.
 *
 * A change resets the organisation scope: the previous server's workspace id
 * must not be sent to the new one.
 * @param url - the origin, or empty for the same-origin default.
 */
export function writeServerUrl(url: string): void {
  const next = url.trim()
  const before = readServerUrl()
  try {
    if (next === '') window.localStorage.removeItem(SERVER_KEY)
    else window.localStorage.setItem(SERVER_KEY, next)
  } catch {
    // storage refused: the choice still applies for this session
  }
  if (next !== before) {
    writeSelectedOrg(null)
    writeScope('personal')
  }
  applyServerUrl()
  announce()
}

/** The absolute endpoints for one server origin. */
export function serverEndpoints(origin: string): Record<keyof typeof DEFAULT_ORG_ENDPOINTS, string> {
  return {
    me: `${origin}${DEFAULT_ORG_ENDPOINTS.me}`,
    orgs: `${origin}${DEFAULT_ORG_ENDPOINTS.orgs}`,
    accept: `${origin}${DEFAULT_ORG_ENDPOINTS.accept}`,
    users: `${origin}${DEFAULT_ORG_ENDPOINTS.users}`,
    records: `${origin}${DEFAULT_ORG_ENDPOINTS.records}`,
    profile: `${origin}${DEFAULT_ORG_ENDPOINTS.profile}`,
    onboarding: `${origin}${DEFAULT_ORG_ENDPOINTS.onboarding}`,
  }
}

/**
 * Point the organisation client at the remembered server.
 *
 * Called once when the dashboard mounts and again after a change. With no
 * remembered server the overrides are removed, so a deployment's own
 * `window.__REBAR_ORG_API__` still decides the paths.
 */
export function applyServerUrl(): void {
  const origin = readServerUrl()
  if (origin === '') {
    configureOrgApi({
      me: '', orgs: '', accept: '', users: '', records: '', profile: '', onboarding: '',
    })
    return
  }
  configureOrgApi(serverEndpoints(origin))
}

/**
 * Whether an address is the server this page was served from.
 * @param url - an origin, or empty for the same-origin default.
 * @returns true when requests to it are same-origin.
 */
export function isSameServer(url: string): boolean {
  return url === '' || url === currentOrigin()
}

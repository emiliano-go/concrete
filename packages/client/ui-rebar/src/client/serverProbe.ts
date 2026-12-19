/**
 * The connection test a first-login wizard runs against a REBAR server.
 *
 * Four questions, each answered by the server itself rather than inferred
 * from a socket opening:
 *
 *   health        is something answering on this origin?
 *   capabilities  is it a REBAR engine, and how many tools does it declare?
 *   auth          does it know who this browser is?
 *   oidc          if not, can it start a sign-in?
 *
 * Nothing is written and no credential is minted here: the OIDC probe asks
 * the login route with a manual redirect, so it reads whether the route exists
 * without leaving the page. Every refusal is one short sentence beside the
 * check it belongs to; a failed check never hides the others.
 */
import { normalizeServerUrl } from './serverUrl.ts'

/** What one check found. */
export type CheckState = 'ok' | 'warn' | 'fail' | 'skip'

/** One line of the connection report. */
export interface ServerCheck {
  readonly id: 'health' | 'capabilities' | 'auth' | 'oidc'
  readonly label: string
  readonly state: CheckState
  readonly detail: string
}

/** The whole report, as the wizard shows it. */
export interface ServerProbeResult {
  /** The origin that was tested, without a trailing slash. */
  readonly origin: string
  /** Whether that origin is the page's own. */
  readonly sameOrigin: boolean
  readonly checks: readonly ServerCheck[]
  /** Whether any check proved a REBAR answer. */
  readonly reachable: boolean
  /** Tool entries the capabilities answer declared, zero when none did. */
  readonly tools: number
  /** The signed-in user the server named, or empty. */
  readonly user: string
  /** Whether the auth check found an identity. */
  readonly signedIn: boolean
  /** Whether the login route offered a redirect. */
  readonly oidc: boolean
}

/** What a probe may be given. */
export interface ProbeOptions {
  readonly fetch?: typeof fetch
  readonly signal?: AbortSignal
  readonly timeoutMs?: number
  /** The page origin; the same-origin default when empty. */
  readonly pageOrigin?: string
}

/** How long one check waits before it is reported as unanswered. */
export const PROBE_TIMEOUT_MS = 4000

/** One check's raw outcome. */
interface CheckOutcome {
  readonly state: CheckState
  readonly detail: string
  readonly data?: unknown
  readonly status?: number
}

/** A JSON body, or undefined when the answer was not one. */
async function jsonOf(response: Response): Promise<unknown> {
  try {
    return await response.json()
  } catch {
    return undefined
  }
}

/** One sentence for a network refusal, without a stack. */
function reasonOf(why: unknown): string {
  if (why instanceof Error) return why.message
  return String(why)
}

/**
 * Run the four checks against one origin.
 * @param raw - a typed address, or empty for the page's own server.
 * @param options - fetch, cancellation, timeout and the page origin.
 * @returns the report, one entry per check.
 */
export async function probeServer(raw: string, options: ProbeOptions = {}): Promise<ServerProbeResult> {
  const pageOrigin = options.pageOrigin ?? (typeof window === 'undefined' ? '' : window.location.origin)
  const origin = normalizeServerUrl(raw, pageOrigin) || pageOrigin
  if (origin === '') throw new Error('name the server address')
  const fetcher = options.fetch ?? fetch
  const timeout = options.timeoutMs ?? PROBE_TIMEOUT_MS
  const sameOrigin = origin === pageOrigin

  const ask = async (
    path: string,
    init: RequestInit = {},
  ): Promise<{ response?: Response; why?: string }> => {
    const controller = new AbortController()
    const timer = setTimeout(() => { controller.abort() }, timeout)
    const onAbort = (): void => { controller.abort() }
    options.signal?.addEventListener('abort', onAbort, { once: true })
    try {
      const response = await fetcher(`${origin}${path}`, {
        cache: 'no-store',
        credentials: 'include',
        headers: { accept: 'application/json', 'x-rebar-ui': '1' },
        ...init,
        signal: controller.signal,
      })
      return { response }
    } catch (why) {
      if (options.signal?.aborted) throw why
      if (controller.signal.aborted) return { why: `no answer within ${timeout / 1000}s` }
      return { why: reasonOf(why) }
    } finally {
      clearTimeout(timer)
      options.signal?.removeEventListener('abort', onAbort)
    }
  }

  const health = await (async (): Promise<CheckOutcome> => {
    const { response, why } = await ask('/healthz')
    if (response === undefined) return { state: 'fail', detail: why ?? 'no answer' }
    if (response.ok) return { state: 'ok', detail: 'the server answers', status: response.status }
    if (response.status === 404 || response.status === 405) {
      return { state: 'warn', detail: 'no health route; capabilities decides', status: response.status }
    }
    return { state: 'fail', detail: `health answered http ${response.status}`, status: response.status }
  })()

  const capabilities = await (async (): Promise<CheckOutcome> => {
    const { response, why } = await ask('/v1/rebar/capabilities')
    if (response === undefined) return { state: 'fail', detail: why ?? 'no answer' }
    if (!response.ok) {
      return {
        state: response.status === 401 || response.status === 403 ? 'warn' : 'fail',
        detail: response.status === 404
          ? 'not a REBAR server: no capabilities route'
          : `capabilities answered http ${response.status}`,
        status: response.status,
      }
    }
    const body = await jsonOf(response) as { readonly tools?: unknown } | undefined
    const tools = Array.isArray(body?.tools) ? body.tools.length : 0
    return {
      state: 'ok',
      detail: tools === 0 ? 'the engine answered' : `${tools} tools declared`,
      data: body,
      status: response.status,
    }
  })()

  const auth = await (async (): Promise<CheckOutcome> => {
    const { response, why } = await ask('/v1/rebar/me')
    if (response === undefined) return { state: 'fail', detail: why ?? 'no answer' }
    if (response.ok) {
      const body = await jsonOf(response) as { readonly user?: unknown } | undefined
      const user = typeof body?.user === 'string' ? body.user : ''
      return {
        state: 'ok',
        detail: user === '' ? 'signed in' : `signed in as ${user}`,
        data: body,
        status: response.status,
      }
    }
    if (response.status === 401) return { state: 'warn', detail: 'sign-in needed', status: 401 }
    if (response.status === 403) return { state: 'warn', detail: 'signed in, but this server refuses the account', status: 403 }
    return { state: 'warn', detail: `identity answered http ${response.status}`, status: response.status }
  })()

  const oidc = await (async (): Promise<CheckOutcome> => {
    if (auth.state === 'ok') return { state: 'skip', detail: 'not needed while signed in' }
    const { response, why } = await ask('/v1/rebar/auth/oidc/login', { redirect: 'manual' })
    if (response === undefined) return { state: 'warn', detail: why ?? 'the login route did not answer' }
    // A manual redirect is either readable (same origin) or opaque (a
    // cross-origin answer the browser will not expose). Both mean the route
    // exists and wants to send the reader somewhere.
    if (response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400)) {
      return { state: 'ok', detail: 'single sign-on is available', status: response.status }
    }
    if (response.status === 404 || response.status === 405) {
      return { state: 'warn', detail: 'no single sign-on route; sign in on the server', status: response.status }
    }
    return { state: 'warn', detail: `login route answered http ${response.status}`, status: response.status }
  })()

  const checks: readonly ServerCheck[] = [
    { id: 'health', label: 'Health', state: health.state, detail: health.detail },
    { id: 'capabilities', label: 'Capabilities', state: capabilities.state, detail: capabilities.detail },
    { id: 'auth', label: 'Identity', state: auth.state, detail: auth.detail },
    { id: 'oidc', label: 'Single sign-on', state: oidc.state, detail: oidc.detail },
  ]

  const authBody = auth.data as { readonly user?: unknown } | undefined
  const user = typeof authBody?.user === 'string' ? authBody.user : ''
  return {
    origin,
    sameOrigin,
    checks,
    reachable: health.state === 'ok' || capabilities.state === 'ok',
    tools: (() => {
      const body = capabilities.data as { readonly tools?: unknown } | undefined
      return Array.isArray(body?.tools) ? body.tools.length : 0
    })(),
    user,
    signedIn: auth.state === 'ok',
    oidc: oidc.state === 'ok',
  }
}

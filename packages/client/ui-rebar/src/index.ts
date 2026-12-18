/**
 * Host half of the REBAR UI plugin: it stamps every model call to the local
 * REBAR route with the Session that made it, so the engine can remember the
 * conversation. The engine keeps one turn log per session id (it resolves
 * "the second one" and "what did we just talk about" against that log); with
 * no stamp it can only hash the first user message, so two sessions whose
 * first turns read alike would share one thread.
 *
 * The stamp is applied by the `llm/stream` waterfall listener, which sees each
 * request before the provider adapter renders it: a provider row's headers are
 * static, and pi-ai's per-call headers cannot see the Session. The browser half
 * (src/client) owns the rest.
 * @module @deepseek-ai/dsh-client-ui-rebar
 */

import type { Context } from '@deepseek-ai/cordis'
import type { ContentBlock, GenerateOptions, RequestMessage, StreamChunk } from '@deepseek-ai/dsh-llm'
import type {} from '@deepseek-ai/dsh-llm'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { WebRoute } from '@deepseek-ai/dsh-host-webserver'

/** The local engine route this plugin stamps. */
export const REBAR_PROVIDER = 'rebar'

/** The system section that carries the session stamp; the engine reads it as metadata, not a request. */
export const SESSION_MARK = '[rebar-session:'

/** Services the stamp needs; a composition without the LLM runtime skips it. */
export const inject = ['llm']

/** The same-origin prefix the browser half calls; the host half answers it from the engine. */
export const ORGAN_ROUTE = '/v1/rebar'

/** Where the engine listens when the deployment names no other origin. */
export const DEFAULT_ORGAN_ORIGIN = 'http://127.0.0.1:8791'

/** The environment variable that moves the proxy target. */
export const ORGAN_ORIGIN_ENV = 'REBAR_ORGAN_ORIGIN'

/**
 * The shared secret that lets the proxy assert a browser user's identity to
 * the engine (`REBAR_PROXY_TOKEN` on the engine side). Unset keeps the old
 * single-user behaviour: whatever credential the browser sent is forwarded.
 */
export const PROXY_TOKEN_ENV = 'REBAR_ORGAN_PROXY_TOKEN'

/** The header Cloudflare Access sets (and strips from clients) once it admits a visitor. */
export const CF_ACCESS_EMAIL_HEADER = 'cf-access-authenticated-user-email'

/** Extra origins allowed to drive state-changing dashboard requests. */
export const ALLOWED_ORIGINS_ENV = 'REBAR_ORGAN_ALLOWED_ORIGINS'

/** The engine's patience, mirrored so a widget never waits longer than the page does. */
export const ORGAN_TIMEOUT_MS = 4000

/** The largest request body the proxy buffers before refusing it, matching the engine's own default. */
export const MAX_PROXY_BODY = 8 * 1024 * 1024

/** How long the proxy waits for the dashboard's request body before giving up on it. */
export const MAX_BODY_READ_MS = ORGAN_TIMEOUT_MS

/**
 * Headers that belong to one connection and must not be copied to the other.
 * `host` and `content-length` describe the incoming message rather than the
 * upstream one, and `accept-encoding` is dropped so the buffered body is the
 * bytes the engine meant to send.
 */
const HOP_BY_HOP: ReadonlySet<string> = new Set([
  'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization',
  'te', 'trailer', 'transfer-encoding', 'upgrade',
  'host', 'content-length', 'accept-encoding',
])

/**
 * Request headers that carry the dashboard's own credentials and are for this
 * server, not the engine: forwarding them would hand a Cloudflare Access token
 * or a dashboard cookie to whatever the proxy target is.
 */
const CREDENTIAL_HEADERS: ReadonlySet<string> = new Set([
  'cookie', 'cf-access-jwt-assertion',
])

/**
 * Identity headers only this proxy may set. A browser (or anything else in
 * front of it) must not be able to name the user it acts as by sending them.
 */
const PROXY_OWNED_HEADERS: ReadonlySet<string> = new Set([
  'x-rebar-user', 'x-rebar-proxy-token', CF_ACCESS_EMAIL_HEADER,
])

/** The dashboard user a trusted Cloudflare Access address maps to, or undefined. */
export function dashboardUser(email: string | undefined, env: NodeJS.ProcessEnv = process.env): string | undefined {
  if (email === undefined || email.trim() === '') return undefined
  const address = email.trim().toLowerCase()
  let mapped: unknown
  try {
    mapped = (JSON.parse(env.REBAR_ORGAN_USER_MAP ?? '{}') as Record<string, unknown>)[address]
  } catch {
    mapped = undefined
  }
  const candidate = typeof mapped === 'string'
    ? mapped
    : (address.split('@')[0] ?? address)
  // `org-<id>` is an organisation's shared workspace, never a person: an
  // address whose local part looked like one must not become an identity
  // that reads the organisation without being a member. The engine applies
  // the same reservation to every asserted user name.
  if (candidate.startsWith('org-')) return undefined
  return /^[A-Za-z0-9][A-Za-z0-9._@-]{0,63}$/.test(candidate) ? candidate : undefined
}

/** Whether a state-changing request's Origin is this dashboard. */
function originAllowed(origin: string | undefined, host: string | undefined, env: NodeJS.ProcessEnv): boolean {
  if (origin === undefined || origin === '') return true // no browser Origin: a local client
  const extra = (env[ALLOWED_ORIGINS_ENV] ?? '').split(',').map(part => part.trim()).filter(Boolean)
  if (extra.includes(origin)) return true
  if (host === undefined) return false
  return origin === `http://${host}` || origin === `https://${host}`
}

/**
 * The engine origin this deployment proxies to.
 *
 * Read per request, not at load, so a test or a restart can move the target
 * without reloading the plugin. A trailing slash is trimmed because the
 * forwarded path already starts with one.
 * @param env - environment to read; the process environment by default.
 * @returns the configured origin, or {@link DEFAULT_ORGAN_ORIGIN}.
 */
export function organOrigin(env: NodeJS.ProcessEnv = process.env): string {
  const configured = env[ORGAN_ORIGIN_ENV]?.trim()
  if (configured === undefined || configured === '') return DEFAULT_ORGAN_ORIGIN
  return configured.replace(/\/+$/, '')
}

/**
 * Read a request body to one buffer, bounded by {@link MAX_PROXY_BODY}.
 *
 * The bound is enforced while reading rather than from `content-length`,
 * which a chunked request does not have to declare. Once the body is over the
 * limit the remaining bytes are discarded as they arrive, so the connection
 * stays healthy while memory stops growing.
 * @param req - the incoming dashboard request.
 * @param limit - largest accepted body in bytes.
 * @returns the body, or null when it exceeded the limit.
 */
async function readBody(
  req: IncomingMessage,
  limit: number = MAX_PROXY_BODY,
  timeoutMs: number = MAX_BODY_READ_MS,
): Promise<Buffer | null> {
  return await new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    let tooLarge = false
    const finish = (): void => {
      clearTimeout(timer)
      req.off('data', onData)
      req.off('end', onEnd)
      req.off('error', onError)
    }
    const onData = (chunk: Buffer | string): void => {
      if (tooLarge) return
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      size += buffer.length
      if (size > limit) {
        tooLarge = true
        chunks.length = 0
        req.off('data', onData)
        req.resume()
        return
      }
      chunks.push(buffer)
    }
    const onEnd = (): void => { finish(); resolve(tooLarge ? null : Buffer.concat(chunks)) }
    const onError = (error: Error): void => { finish(); reject(error) }
    // A client that opens a request and then stalls must not hold the handler
    // (and its socket) forever: the engine timeout only starts after this read.
    const timer = setTimeout(() => {
      finish()
      // Stop reading but leave the socket able to carry the answer: the
      // handler refuses the request and then closes the connection.
      req.pause()
      reject(new Error('request body read timed out'))
    }, timeoutMs)
    req.on('data', onData)
    req.once('end', onEnd)
    req.once('error', onError)
  })
}

/** Read an upstream answer, bounded so one engine response cannot exhaust the proxy's memory. */
async function readUpstream(upstream: Response, limit: number = MAX_PROXY_BODY): Promise<Buffer | null> {
  if (upstream.body === null) return Buffer.alloc(0)
  const reader = upstream.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (value === undefined) continue
    size += value.byteLength
    if (size > limit) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks.map(chunk => Buffer.from(chunk)))
}

/** Answer with JSON, unless the client already went away. */
function json(res: ServerResponse, status: number, body: unknown): void {
  if (res.destroyed || res.writableEnded) return
  const payload = Buffer.from(JSON.stringify(body))
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': String(payload.length),
    'cache-control': 'no-store',
  })
  res.end(payload)
}

/**
 * Forward one request to the engine and relay its answer.
 *
 * The path and query are kept verbatim, the method and body are passed
 * through, and `X-Rebar-UI: 1` marks the call as UI-originated (the engine
 * expects that header from the dashboard). The exchange is aborted after
 * {@link ORGAN_TIMEOUT_MS}; an unreachable or silent engine becomes a 502
 * JSON answer rather than a request that never settles.
 * @param req - the incoming dashboard request.
 * @param res - the response this handler owns.
 * @param origin - engine origin; defaults to {@link organOrigin}.
 */
export async function proxyOrgan(
  req: IncomingMessage,
  res: ServerResponse,
  origin: string = organOrigin(),
): Promise<void> {
  const controller = new AbortController()
  const timer = setTimeout(() => { controller.abort() }, ORGAN_TIMEOUT_MS)
  try {
    // Resolve the request target on its own first. A request line may be an
    // absolute URL or a protocol-relative one (`GET http://host/v1/rebar`),
    // and passing that straight to `new URL(..., origin)` would fetch the
    // client's host instead of the engine: an SSRF reachable from the
    // dashboard. Only the path and query are kept, and they are resolved
    // against the configured engine origin.
    const incoming = new URL(req.url ?? '/', 'http://rebar-proxy.invalid')
    if (incoming.pathname !== ORGAN_ROUTE && !incoming.pathname.startsWith(`${ORGAN_ROUTE}/`)) {
      json(res, 404, { error: 'unknown rebar route' })
      return
    }
    const target = new URL(`${incoming.pathname}${incoming.search}`, origin)
    const headers = new Headers()
    for (const [name, value] of Object.entries(req.headers)) {
      if (value === undefined || HOP_BY_HOP.has(name) || CREDENTIAL_HEADERS.has(name)
        || PROXY_OWNED_HEADERS.has(name)) continue
      for (const item of Array.isArray(value) ? value : [value]) headers.append(name, item)
    }
    const method = req.method ?? 'GET'
    // Cloudflare Access admits the visitor, but a same-site page (or a form on
    // any origin) can still POST to the dashboard; only this dashboard's own
    // pages may change state. GET/HEAD reads stay as they were.
    if (method !== 'GET' && method !== 'HEAD'
      && !originAllowed(req.headers.origin, req.headers.host, process.env)) {
      json(res, 403, { error: 'cross-origin dashboard request refused' })
      return
    }
    // The engine only trusts an asserted user together with the shared secret.
    const proxyToken = process.env[PROXY_TOKEN_ENV]
    if (proxyToken !== undefined && proxyToken !== '') {
      const user = dashboardUser(req.headers[CF_ACCESS_EMAIL_HEADER] as string | undefined)
      if (user === undefined) {
        json(res, 401, { error: 'no dashboard identity' })
        return
      }
      headers.set('x-rebar-proxy-token', proxyToken)
      headers.set('x-rebar-user', user)
    }
    headers.set('x-rebar-ui', '1')
    const body = method === 'GET' || method === 'HEAD' ? Buffer.alloc(0) : await readBody(req)
    if (body === null) {
      json(res, 413, { error: 'request body too large', limit: MAX_PROXY_BODY })
      return
    }
    const upstream = await fetch(target, {
      method,
      headers,
      // A fresh Uint8Array over the exact bytes: Buffer's ArrayBufferLike backing is not a BodyInit.
      ...(body.length === 0 ? {} : { body: new Uint8Array(body) }),
      signal: controller.signal,
      redirect: 'manual',
    })
    const payload = await readUpstream(upstream)
    if (payload === null) {
      json(res, 502, { error: 'rebar engine answer too large', limit: MAX_PROXY_BODY })
      return
    }
    if (res.destroyed || res.writableEnded) return
    const relayed: Record<string, string> = {}
    upstream.headers.forEach((value, name) => {
      // Length and encoding describe the bytes as fetched, not the buffer relayed here.
      if (HOP_BY_HOP.has(name) || name === 'content-length' || name === 'content-encoding') return
      relayed[name] = value
    })
    res.writeHead(upstream.status, relayed)
    res.end(payload)
  } catch (error) {
    const timedOut = controller.signal.aborted
      || (error instanceof Error && /timed out/.test(error.message))
    if (timedOut) res.setHeader('connection', 'close')
    // The engine origin is deployment detail: a dashboard visitor learns
    // whether the engine answered, never where it lives.
    json(res, 502, {
      error: 'rebar engine unreachable',
      reason: timedOut ? 'timeout' : 'connect',
    })
    // A request body was abandoned mid-read; the connection cannot be reused.
    if (timedOut) req.destroy()
  } finally {
    clearTimeout(timer)
  }
}

/** Tool-call and tool-result frames the engine handles as envelope, not request. */
const ENVELOPE_TYPES: ReadonlySet<string> = new Set(['tool_call', 'tool_result'])

function frameType(message: RequestMessage): string | undefined {
  const type = (message as { type?: unknown }).type
  return typeof type === 'string' ? type : undefined
}

function isEnvelope(message: RequestMessage): boolean {
  const type = frameType(message)
  return type !== undefined && ENVELOPE_TYPES.has(type)
}

/** The rendered text of a message's content: every text block in order, or undefined for none. */
function plainText(content: unknown): string | undefined {
  if (!Array.isArray(content)) return undefined
  const texts: string[] = []
  for (const block of content as readonly ContentBlock[]) {
    if (block.type === 'text') texts.push(block.text)
  }
  return texts.length === 0 ? undefined : texts.join('')
}

/**
 * Add the Session stamp to a request.
 *
 * Appended to the leading system message, where a provider renders it last; a
 * request with no system message gains a short one. An envelope-only request
 * (tool traffic) and an already-stamped request come back unchanged, so the
 * listener never rewrites a request twice.
 * @param options - the request about to reach its provider adapter.
 * @returns the same request, or a copy carrying the stamp.
 */
export function stampSession(options: GenerateOptions): GenerateOptions {
  if (options.provider !== REBAR_PROVIDER || options.sessionId === undefined) return options
  const marker = `${SESSION_MARK}${String(options.sessionId)}]`
  const messages = options.messages
  // A message's content is a block list on every derived message; a raw
  // string belongs to hand-built one-shots, which are stamped as a block.
  const first = messages[0] as (RequestMessage & { content?: unknown }) | undefined
  const firstText = first === undefined ? undefined : plainText(first.content)
  // An already-stamped request is passed through untouched, even though it
  // would otherwise take the same branch below.
  if (first !== undefined && firstText !== undefined && firstText.includes(SESSION_MARK)) return options
  if (first !== undefined && frameType(first) === undefined && first.role === 'system'
    && firstText !== undefined) {
    const content: unknown[] = [
      ...(first.content as readonly unknown[]),
      { type: 'text', text: `${firstText.endsWith('\n') ? '' : '\n'}${marker}` },
    ]
    const stampedFirst = { ...first, content } as unknown as RequestMessage
    return { ...options, messages: [stampedFirst, ...messages.slice(1)] }
  }
  if (messages.length > 0 && messages.every(isEnvelope)) return options
  const system = { role: 'system', content: [{ type: 'text', text: marker }] } as unknown as RequestMessage
  return { ...options, messages: [system, ...messages] }
}

/**
 * Stamp every REBAR call with its Session.
 *
 * This is the development recorder: it writes nothing into the request (a
 * prepared call is deep-frozen and assigning to it throws
 * `Cannot assign to read only property 'messages'`), so it cannot change an
 * answer and cannot fail a turn.
 *
 * Where the stamp actually changes the engine's behaviour is `rebar_api.py`,
 * which reads the Session from the request headers and from the trailing
 * `[rebar-session:...]` marker; the runtime's transport headers are built from
 * the options a listener sees, so a deployment that needs header stamping adds
 * it here once the runtime exposes request-scoped header preparation to
 * plugins. Keeping this listener side-effect free is what lets the app run
 * while that seam is designed.
 * @param ctx - plugin scope owning the listener registration.
 */
export function apply(ctx: Context): void {
  ctx.inject(['webServer'], (webCtx) => {
    const route: WebRoute = {
      kind: 'prefix',
      path: ORGAN_ROUTE,
      // The dashboard sits behind Cloudflare Access; the proxy itself asks for no credential.
      auth: 'anonymous',
      handler: (req, res) => proxyOrgan(req, res),
    }
    webCtx.effect(() => webCtx.webServer.register(route), 'ui-rebar: /v1/rebar proxy')
  })
  ctx.inject(['llm'], (llmCtx) => {
    llmCtx.effect(() => llmCtx.on('llm/stream', function (options: GenerateOptions, next: () => AsyncIterable<StreamChunk>) {
      // Observe only: the stamp is computed and discarded, no request field is
      // written, so a frozen prepared call cannot make this listener throw.
      void stampSession(options)
      return next()
    }), 'ui-rebar: session stamp')
  })
}

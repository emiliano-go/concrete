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

/** The local engine route this plugin stamps. */
export const REBAR_PROVIDER = 'rebar'

/** The system section that carries the session stamp; the engine reads it as metadata, not a request. */
export const SESSION_MARK = '[rebar-session:'

/** Services the stamp needs; a composition without the LLM runtime skips it. */
export const inject = ['llm']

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
  ctx.inject(['llm'], (llmCtx) => {
    llmCtx.effect(() => llmCtx.on('llm/stream', function (options: GenerateOptions, next: () => AsyncIterable<StreamChunk>) {
      // Observe only: the stamp is computed and discarded, no request field is
      // written, so a frozen prepared call cannot make this listener throw.
      void stampSession(options)
      return next()
    }), 'ui-rebar: session stamp')
  })
}

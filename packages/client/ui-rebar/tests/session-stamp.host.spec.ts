/** The host half stamps every REBAR call with its Session, so one conversation keeps one thread. */
import { Context } from '@deepseek-ai/cordis'
import { LlmAdapter, LlmRuntime, type ContentBlock, type GenerateOptions, type Message, type StreamChunk } from '@deepseek-ai/dsh-llm'
import { describe, expect, it } from 'vitest'
import { apply, inject, REBAR_PROVIDER, stampSession } from '../src/index.ts'

/** An adapter that records the request it was handed and answers nothing. */
class RecordingAdapter extends LlmAdapter {
  readonly seen: GenerateOptions[] = []

  override async * stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    this.seen.push(options)
  }
}

async function mounted() {
  const ctx = new Context()
  await ctx.plugin(LlmRuntime)
  const adapter = new RecordingAdapter()
  ctx.llm.registerAdapter([REBAR_PROVIDER], adapter)
  await ctx.plugin({ inject, apply })
  return { ctx, adapter }
}

/** One text block. */
function text(value: string): ContentBlock[] {
  return [{ type: 'text', text: value }]
}

/** A committed system-prompt message, the shape a session's derived history carries. */
function system(value: string): Message {
  return {
    id: 'm-system', role: 'system', content: text(value),
    source: { kind: 'system-prompt', sections: [], reset: true },
  } as unknown as Message
}

/** A committed user message. */
function user(value: string): Message {
  return { id: 'm-user', role: 'user', content: text(value), source: { kind: 'user' } } as unknown as Message
}

function request(overrides: Partial<GenerateOptions> = {}): GenerateOptions {
  return {
    provider: REBAR_PROVIDER,
    model: 'rebar',
    messages: [system('system prompt'), user('the second one')],
    sessionId: 'session-abc' as GenerateOptions['sessionId'],
    ...overrides,
  } as GenerateOptions
}

/** Rendered text of a message's content: every text block in order, as a provider shows it. */
function renderedText(content: unknown): string | undefined {
  if (!Array.isArray(content)) return undefined
  const texts: string[] = []
  for (const block of content as ContentBlock[]) {
    if (block.type === 'text') texts.push(block.text)
  }
  return texts.length === 0 ? undefined : texts.join('')
}

/** Deep-freeze a value and everything under it, the way a prepared call is frozen. */
function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const nested of Object.values(value as Record<string, unknown>)) deepFreeze(nested)
  }
  return value
}

async function drain(ctx: Context, options: GenerateOptions): Promise<void> {
  for await (const _chunk of ctx.llm.stream(options)) { /* drain */ }
}

describe('REBAR session stamp', () => {
  it('stamps a copy of the request the engine reads, without touching the dispatched one', async () => {
    const original = request()
    const stamped = stampSession(original)
    expect(renderedText(stamped.messages[0]?.content)).toBe('system prompt\n[rebar-session:session-abc]')
    expect(renderedText(stamped.messages[1]?.content)).toBe('the second one')
    expect(renderedText(original.messages[0]?.content)).toBe('system prompt')
    expect(stamped).not.toBe(original)
  })

  it('never throws on a deep-frozen request and leaves it untouched', async () => {
    // Regression: writing `options.messages` in place threw
    // "Cannot assign to read only property 'messages' of object '#<Object>'"
    // on a prepared, frozen call, which failed the whole turn in the app.
    const { ctx, adapter } = await mounted()
    try {
      const original = request()
      const before = renderedText(original.messages[0]?.content)
      const frozen = deepFreeze(original)
      expect(Object.isFrozen(frozen)).toBe(true)
      await expect(drain(ctx, frozen)).resolves.toBeUndefined()
      expect(renderedText(adapter.seen[0]?.messages[0]?.content)).toBe(before)
    } finally {
      await ctx.fiber.dispose()
    }
  })

  it('leaves a request with no Session untouched', async () => {
    const { ctx, adapter } = await mounted()
    try {
      const unstamped = { ...request() }
      delete (unstamped as { sessionId?: unknown }).sessionId
      await drain(ctx, unstamped)
      expect(renderedText(adapter.seen[0]?.messages[0]?.content)).toBe('system prompt')
    } finally {
      await ctx.fiber.dispose()
    }
  })

  it('never stamps a request twice', async () => {
    const { ctx } = await mounted()
    try {
      const already = request({ messages: [system('system prompt\n[rebar-session:session-abc]')] })
      const stamped = stampSession(already)
      expect(stamped).toBe(already)
    } finally {
      await ctx.fiber.dispose()
    }
  })

  it('gives a request without a system message a one-line one', async () => {
    const { ctx } = await mounted()
    try {
      const stamped = stampSession(request({ messages: [user('add milk to my list')] }))
      expect(stamped.messages).toHaveLength(2)
      expect(stamped.messages[0]?.role).toBe('system')
      expect(renderedText(stamped.messages[0]?.content)).toBe('[rebar-session:session-abc]')
      expect(renderedText(stamped.messages[1]?.content)).toBe('add milk to my list')
    } finally {
      await ctx.fiber.dispose()
    }
  })

  it('leaves a tool-envelope-only request alone', async () => {
    const { ctx } = await mounted()
    try {
      const envelope = request({ messages: [{ type: 'tool_result', content: 'ok' } as never] })
      const stamped = stampSession(envelope)
      expect(stamped).toBe(envelope)
      await drain(ctx, envelope)
    } finally {
      await ctx.fiber.dispose()
    }
  })
})

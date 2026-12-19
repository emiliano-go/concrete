/** The host half stamps every REBAR call with its Session header, so one conversation keeps one thread. */
import { Context } from '@deepseek-ai/cordis'
import type { PiAiRequestHeaderContext } from '@deepseek-ai/dsh-llm-pi-ai'
import { describe, expect, it } from 'vitest'
import { apply, REBAR_PROVIDER, SESSION_HEADER } from '../src/index.ts'

/** Routing metadata of one prepared call, as the header waterfall receives it. */
function request(overrides: Partial<PiAiRequestHeaderContext> = {}): PiAiRequestHeaderContext {
  return {
    provider: overrides.provider ?? REBAR_PROVIDER,
    model: overrides.model ?? 'rebar',
    baseURL: overrides.baseURL ?? 'http://127.0.0.1:8791/v1',
    sessionId: overrides.sessionId ?? ('session-abc' as NonNullable<PiAiRequestHeaderContext['sessionId']>),
  }
}

/** The plugin mounted on a bare context; the proxy half waits for a web server. */
async function mounted(): Promise<Context> {
  const ctx = new Context()
  await ctx.plugin({ apply })
  return ctx
}

/** Run the header waterfall as the pi-ai adapter does, and return the headers it produced. */
function stamped(
  ctx: Context,
  options: PiAiRequestHeaderContext,
  headers: Headers = new Headers(),
): Headers {
  return ctx.waterfall('llm-pi-ai/request-headers', options, headers, () => headers)
}

describe('REBAR session header', () => {
  it('names the Session on a REBAR call and keeps the headers already there', async () => {
    const ctx = await mounted()
    try {
      const headers = new Headers({ 'x-tenant': 'acme' })
      const result = stamped(ctx, request(), headers)
      expect(result.get(SESSION_HEADER)).toBe('session-abc')
      expect(result.get('x-tenant')).toBe('acme')
    } finally {
      await ctx.fiber.dispose()
    }
  })

  it('replaces a stale Session header with the one this call carries', async () => {
    const ctx = await mounted()
    try {
      const headers = new Headers({ [SESSION_HEADER]: 'an-older-session' })
      expect(stamped(ctx, request(), headers).get(SESSION_HEADER)).toBe('session-abc')
    } finally {
      await ctx.fiber.dispose()
    }
  })

  it('leaves another provider and a Session-less call alone', async () => {
    const ctx = await mounted()
    try {
      expect(stamped(ctx, request({ provider: 'deepseek' })).has(SESSION_HEADER)).toBe(false)
      const withoutSession = { ...request() }
      delete (withoutSession as { sessionId?: unknown }).sessionId
      expect(stamped(ctx, withoutSession).has(SESSION_HEADER)).toBe(false)
    } finally {
      await ctx.fiber.dispose()
    }
  })

  it('stops stamping when the plugin fiber is disposed', async () => {
    const ctx = new Context()
    const fiber = await ctx.plugin({ apply })
    await fiber.dispose()
    expect(stamped(ctx, request()).has(SESSION_HEADER)).toBe(false)
    await ctx.fiber.dispose()
  })
})

/**
 * The host half answers /v1/rebar/* for the dashboard: the widgets call
 * same-origin paths, and this route forwards them to the local engine with
 * the UI marker, the method and the body intact, and a bounded wait.
 */
import { once } from 'node:events'
import { createServer, type Server } from 'node:http'
import { connect } from 'node:net'
import type { AddressInfo } from 'node:net'
import { Context } from '@deepseek-ai/cordis'
import WebServer from '@deepseek-ai/dsh-host-webserver'
import { LlmRuntime } from '@deepseek-ai/dsh-llm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  apply, CF_ACCESS_EMAIL_HEADER, dashboardUser, DEFAULT_ORGAN_ORIGIN, inject, MAX_PROXY_BODY,
  organOrigin, ORGAN_ORIGIN_ENV, ORGAN_ROUTE, ORGAN_TIMEOUT_MS, PROXY_TOKEN_ENV,
} from '../src/index.ts'

/** One request the fake engine saw. */
interface Seen {
  readonly method: string | undefined
  readonly url: string | undefined
  readonly ui: string | undefined
  readonly user: string | undefined
  readonly proxyToken: string | undefined
  readonly body: string
}

/** Fake engines this file started, closed after each test. */
let engines: Server[] = []

afterEach(async () => {
  vi.unstubAllEnvs()
  const started = engines
  engines = []
  await Promise.all(started.map(server => new Promise<void>((resolve) => {
    server.close(() => { resolve() })
    server.closeAllConnections()
  })))
})

/** Start a fake engine on an ephemeral loopback port and return its origin. */
async function engine(onRequest: (seen: Seen, res: import('node:http').ServerResponse) => void): Promise<string> {
  const server = createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on('data', chunk => chunks.push(chunk as Buffer))
    req.on('end', () => {
      onRequest({
        method: req.method,
        url: req.url,
        ui: req.headers['x-rebar-ui'] as string | undefined,
        user: req.headers['x-rebar-user'] as string | undefined,
        proxyToken: req.headers['x-rebar-proxy-token'] as string | undefined,
        body: Buffer.concat(chunks).toString('utf8'),
      }, res)
    })
  })
  engines.push(server)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

/** Mount the host half over a real WebServer and the LLM runtime it injects. */
async function dashboard(): Promise<{ ctx: Context; origin: string }> {
  const ctx = new Context()
  await ctx.plugin(WebServer, { host: '127.0.0.1', port: 0 })
  await ctx.plugin(LlmRuntime)
  await ctx.plugin({ inject, apply })
  return { ctx, origin: ctx.webServer.getOrigin() }
}

/** Send one raw request line, bypassing fetch's own URL parsing, and return the whole answer. */
async function raw(origin: string, requestLine: string): Promise<string> {
  const url = new URL(origin)
  return await new Promise((resolve, reject) => {
    const socket = connect(Number(url.port), url.hostname, () => {
      socket.write(`${requestLine}\r\nHost: ${url.host}\r\nConnection: close\r\n\r\n`)
    })
    let answer = ''
    socket.on('data', (chunk) => { answer += String(chunk) })
    socket.on('end', () => { resolve(answer) })
    socket.on('error', reject)
  })
}

describe('the organ proxy', () => {
  it('forwards path, query, method and body, and marks the call as UI-originated', async () => {
    const seen: Seen[] = []
    const upstream = await engine((request, res) => {
      seen.push(request)
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ ok: true }))
    })
    vi.stubEnv(ORGAN_ORIGIN_ENV, upstream)
    const { ctx, origin } = await dashboard()
    try {
      const response = await fetch(`${origin}${ORGAN_ROUTE}/verify?q=chess&n=2`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-rebar-ui': '0' },
        body: JSON.stringify({ claim: 'the king moves one square' }),
      })
      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({ ok: true })
      expect(seen).toEqual([{
        method: 'POST',
        url: '/v1/rebar/verify?q=chess&n=2',
        ui: '1',
        user: undefined,
        proxyToken: undefined,
        body: '{"claim":"the king moves one square"}',
      }])
    } finally {
      await ctx.fiber.dispose()
    }
  })

  it('forwards organization paths under the same route with the asserted user', async () => {
    const seen: Seen[] = []
    const upstream = await engine((request, res) => {
      seen.push(request)
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end('{"user":"ana"}')
    })
    vi.stubEnv(ORGAN_ORIGIN_ENV, upstream)
    vi.stubEnv(PROXY_TOKEN_ENV, 'proxy-secret')
    const { ctx, origin } = await dashboard()
    try {
      const response = await fetch(`${origin}${ORGAN_ROUTE}/me`, {
        headers: { [CF_ACCESS_EMAIL_HEADER]: 'ana@example.com' },
      })
      expect(response.status).toBe(200)
      expect(seen).toEqual([{
        method: 'GET',
        url: '/v1/rebar/me',
        ui: '1',
        user: 'ana',
        proxyToken: 'proxy-secret',
        body: '',
      }])
    } finally {
      await ctx.fiber.dispose()
    }
  })

  it('forwards the profile write and the sign-in redirect the wizard uses', async () => {
    const seen: Seen[] = []
    const upstream = await engine((request, res) => {
      seen.push(request)
      if (request.url === '/v1/rebar/auth/oidc/login') {
        res.writeHead(302, { location: 'https://idp.example/login' })
        res.end()
        return
      }
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end('{"ok":true,"profile":{"id":"ana"}}')
    })
    vi.stubEnv(ORGAN_ORIGIN_ENV, upstream)
    const { ctx, origin } = await dashboard()
    try {
      const saved = await fetch(`${origin}${ORGAN_ROUTE}/me/profile`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{"display_name":"Ana Lima"}',
      })
      expect(saved.status).toBe(200)
      const login = await fetch(`${origin}${ORGAN_ROUTE}/auth/oidc/login`, { redirect: 'manual' })
      expect(login.status).toBe(302)
      expect(login.headers.get('location')).toBe('https://idp.example/login')
      expect(seen).toEqual([
        {
          method: 'POST',
          url: '/v1/rebar/me/profile',
          ui: '1',
          user: undefined,
          proxyToken: undefined,
          body: '{"display_name":"Ana Lima"}',
        },
        {
          method: 'GET',
          url: '/v1/rebar/auth/oidc/login',
          ui: '1',
          user: undefined,
          proxyToken: undefined,
          body: '',
        },
      ])
    } finally {
      await ctx.fiber.dispose()
    }
  })

  it('forwards the workspace header the dashboard selected', async () => {
    const headers: Array<Record<string, unknown>> = []
    const upstream = createServer((req, res) => {
      headers.push(req.headers)
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end('{"user":"org-acme"}')
    })
    engines.push(upstream)
    upstream.listen(0, '127.0.0.1')
    await once(upstream, 'listening')
    const origin = `http://127.0.0.1:${(upstream.address() as AddressInfo).port}`
    vi.stubEnv(ORGAN_ORIGIN_ENV, origin)
    const { ctx, origin: dashboardOrigin } = await dashboard()
    try {
      const response = await fetch(`${dashboardOrigin}${ORGAN_ROUTE}/records`, {
        headers: { 'X-Rebar-Org': 'acme' },
      })
      expect(response.status).toBe(200)
      expect(headers[0]?.['x-rebar-org']).toBe('acme')
    } finally {
      await ctx.fiber.dispose()
    }
  })

  it('forwards a pipeline write with its body and workspace header', async () => {
    const seen: Array<{
      readonly method?: string | undefined
      readonly url?: string | undefined
      readonly ui?: string | undefined
      readonly org?: string | undefined
      readonly body: string
    }> = []
    const upstream = createServer((req, res) => {
      const chunks: Buffer[] = []
      req.on('data', chunk => chunks.push(chunk as Buffer))
      req.on('end', () => {
        seen.push({
          method: req.method,
          url: req.url,
          ui: req.headers['x-rebar-ui'] as string | undefined,
          org: req.headers['x-rebar-org'] as string | undefined,
          body: Buffer.concat(chunks).toString('utf8'),
        })
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end('{"saved":true}')
      })
    })
    engines.push(upstream)
    upstream.listen(0, '127.0.0.1')
    await once(upstream, 'listening')
    const origin = `http://127.0.0.1:${(upstream.address() as AddressInfo).port}`
    vi.stubEnv(ORGAN_ORIGIN_ENV, origin)
    const { ctx, origin: dashboardOrigin } = await dashboard()
    try {
      const payload = {
        name: 'daily',
        steps: [{ id: 's1', tool: 'shopping', args: { item: 'milk' } }],
      }
      const response = await fetch(`${dashboardOrigin}${ORGAN_ROUTE}/pipelines/preview`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'X-Rebar-Org': 'acme' },
        body: JSON.stringify(payload),
      })
      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({ saved: true })
      expect(seen).toEqual([{
        method: 'POST',
        url: '/v1/rebar/pipelines/preview',
        ui: '1',
        org: 'acme',
        body: JSON.stringify(payload),
      }])
    } finally {
      await ctx.fiber.dispose()
    }
  })

  it('answers 502 JSON, without waiting for the timeout, when the engine is unreachable', async () => {
    // Bind an ephemeral port, then release it: nothing listens there afterwards.
    const probe = createServer()
    probe.listen(0, '127.0.0.1')
    await once(probe, 'listening')
    const { port } = probe.address() as AddressInfo
    await new Promise<void>((resolve) => { probe.close(() => { resolve() }) })
    const upstream = `http://127.0.0.1:${String(port)}`
    vi.stubEnv(ORGAN_ORIGIN_ENV, upstream)
    const { ctx, origin } = await dashboard()
    try {
      const started = Date.now()
      const response = await fetch(`${origin}${ORGAN_ROUTE}/proactive`)
      expect(response.status).toBe(502)
      expect(response.headers.get('content-type')).toContain('application/json')
      expect(await response.json()).toEqual({
        error: 'rebar engine unreachable',
        reason: 'connect',
      })
      expect(Date.now() - started).toBeLessThan(ORGAN_TIMEOUT_MS)
    } finally {
      await ctx.fiber.dispose()
    }
  })

  it('does not name the engine origin in a failed proxy answer', async () => {
    const upstream = 'http://127.0.0.1:1'
    vi.stubEnv(ORGAN_ORIGIN_ENV, upstream)
    const { ctx, origin } = await dashboard()
    try {
      const response = await fetch(`${origin}${ORGAN_ROUTE}/proactive`)
      const text = await response.text()
      expect(response.status).toBe(502)
      expect(text).not.toContain('127.0.0.1')
      expect(text).not.toContain(upstream)
    } finally {
      await ctx.fiber.dispose()
    }
  })

  it('defaults to the loopback engine and accepts a deployment override', () => {
    expect(organOrigin({})).toBe(DEFAULT_ORGAN_ORIGIN)
    expect(organOrigin({ [ORGAN_ORIGIN_ENV]: '  https://engine.example.com/  ' })).toBe('https://engine.example.com')
  })

  it('keeps an absolute-form or protocol-relative target on the engine origin', async () => {
    const engineSeen: string[] = []
    const upstream = await engine((request, res) => {
      engineSeen.push(request.url ?? '')
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end('{"ok":true}')
    })
    const otherSeen: string[] = []
    const other = createServer((req, res) => {
      otherSeen.push(req.url ?? '')
      res.writeHead(200)
      res.end('other')
    })
    engines.push(other)
    other.listen(0, '127.0.0.1')
    await once(other, 'listening')
    const otherPort = (other.address() as AddressInfo).port
    vi.stubEnv(ORGAN_ORIGIN_ENV, upstream)
    const { ctx, origin } = await dashboard()
    try {
      // A proxy-form request target names the host the client wants; the proxy
      // must forward only its path, never fetch that host.
      expect((await raw(origin, `GET http://127.0.0.1:${String(otherPort)}/v1/rebar/records HTTP/1.1`))
        .split('\r\n')[0]).toBe('HTTP/1.1 200 OK')
      expect((await raw(origin, `GET //127.0.0.1:${String(otherPort)}/v1/rebar/records HTTP/1.1`))
        .split('\r\n')[0]).toBe('HTTP/1.1 200 OK')
      expect(engineSeen).toEqual(['/v1/rebar/records', '/v1/rebar/records'])
      expect(otherSeen).toEqual([])
    } finally {
      await ctx.fiber.dispose()
    }
  })

  it('refuses a body over the limit instead of buffering it', async () => {
    const seen: Seen[] = []
    const upstream = await engine((request, res) => {
      seen.push(request)
      res.writeHead(200)
      res.end('{}')
    })
    vi.stubEnv(ORGAN_ORIGIN_ENV, upstream)
    const { ctx, origin } = await dashboard()
    try {
      const response = await fetch(`${origin}${ORGAN_ROUTE}/verify`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: 'x'.repeat(MAX_PROXY_BODY + 1),
      })
      expect(response.status).toBe(413)
      expect(await response.json()).toEqual({ error: 'request body too large', limit: MAX_PROXY_BODY })
      expect(seen).toEqual([])
    } finally {
      await ctx.fiber.dispose()
    }
  })

  it('asserts the Cloudflare Access user and never one the client sent', async () => {
    const seen: Seen[] = []
    const upstream = await engine((request, res) => {
      seen.push(request)
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end('{"ok":true}')
    })
    vi.stubEnv(ORGAN_ORIGIN_ENV, upstream)
    vi.stubEnv(PROXY_TOKEN_ENV, 'proxy-secret')
    const { ctx, origin } = await dashboard()
    try {
      const response = await fetch(`${origin}${ORGAN_ROUTE}/records`, {
        headers: {
          [CF_ACCESS_EMAIL_HEADER]: 'Alice@Example.com',
          // A client-supplied identity must be dropped, not forwarded.
          'x-rebar-user': 'admin',
          'x-rebar-proxy-token': 'guessed',
        },
      })
      expect(response.status).toBe(200)
      expect(seen[0]?.user).toBe('alice')
      expect(seen[0]?.proxyToken).toBe('proxy-secret')
    } finally {
      await ctx.fiber.dispose()
    }
  })

  it('never forwards dashboard credentials, and keeps the org scope header', async () => {
    const seen: Array<Record<string, unknown>> = []
    const upstream = createServer((req, res) => {
      seen.push(req.headers)
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end('{"ok":true}')
    })
    engines.push(upstream)
    upstream.listen(0, '127.0.0.1')
    await once(upstream, 'listening')
    vi.stubEnv(ORGAN_ORIGIN_ENV,
      `http://127.0.0.1:${(upstream.address() as AddressInfo).port}`)
    vi.stubEnv(PROXY_TOKEN_ENV, 'proxy-secret')
    const { ctx, origin } = await dashboard()
    try {
      const response = await fetch(`${origin}${ORGAN_ROUTE}/records`, {
        headers: {
          [CF_ACCESS_EMAIL_HEADER]: 'ana@example.com',
          cookie: 'dashboard-session=1',
          'cf-access-jwt-assertion': 'a-dashboard-only-token',
          'x-rebar-user': 'mallory',
          'x-rebar-proxy-token': 'guessed',
          'X-Rebar-Org': 'acme',
        },
      })
      expect(response.status).toBe(200)
      const sent = seen[0] ?? {}
      expect(sent['cookie']).toBeUndefined()
      expect(sent['cf-access-jwt-assertion']).toBeUndefined()
      expect(sent['x-rebar-user']).toBe('ana')
      expect(sent['x-rebar-proxy-token']).toBe('proxy-secret')
      // the workspace is a request, not an identity: the engine checks it
      expect(sent['x-rebar-org']).toBe('acme')
    } finally {
      await ctx.fiber.dispose()
    }
  })

  it('refuses a request with no Access identity when a proxy token is configured', async () => {
    const seen: Seen[] = []
    const upstream = await engine((request, res) => {
      seen.push(request)
      res.writeHead(200)
      res.end('{}')
    })
    vi.stubEnv(ORGAN_ORIGIN_ENV, upstream)
    vi.stubEnv(PROXY_TOKEN_ENV, 'proxy-secret')
    const { ctx, origin } = await dashboard()
    try {
      const response = await fetch(`${origin}${ORGAN_ROUTE}/records`)
      expect(response.status).toBe(401)
      expect(seen).toEqual([])
    } finally {
      await ctx.fiber.dispose()
    }
  })

  it('refuses an Access identity that would name an org workspace', async () => {
    const seen: Seen[] = []
    const upstream = await engine((request, res) => {
      seen.push(request)
      res.writeHead(200)
      res.end('{}')
    })
    vi.stubEnv(ORGAN_ORIGIN_ENV, upstream)
    vi.stubEnv(PROXY_TOKEN_ENV, 'proxy-secret')
    const { ctx, origin } = await dashboard()
    try {
      const response = await fetch(`${origin}${ORGAN_ROUTE}/records`, {
        headers: { [CF_ACCESS_EMAIL_HEADER]: 'org-acme@example.com' },
      })
      expect(response.status).toBe(401)
      expect(seen).toEqual([])
      // The mapping a deployment writes is held to the same rule.
      expect(dashboardUser('ana@example.com', {
        REBAR_ORGAN_USER_MAP: '{"ana@example.com":"org-acme"}',
      })).toBeUndefined()
      expect(dashboardUser('org-acme@example.com')).toBeUndefined()
    } finally {
      await ctx.fiber.dispose()
    }
  })

  it('refuses a cross-origin state change and keeps same-origin ones working', async () => {
    const seen: Seen[] = []
    const upstream = await engine((request, res) => {
      seen.push(request)
      res.writeHead(200)
      res.end('{}')
    })
    vi.stubEnv(ORGAN_ORIGIN_ENV, upstream)
    const { ctx, origin } = await dashboard()
    try {
      const crossed = await fetch(`${origin}${ORGAN_ROUTE}/connections/discover`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'https://evil.example' },
        body: '{}',
      })
      expect(crossed.status).toBe(403)
      expect(seen).toEqual([])
      const same = await fetch(`${origin}${ORGAN_ROUTE}/connections/discover`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin },
        body: '{}',
      })
      expect(same.status).toBe(200)
      expect(seen).toHaveLength(1)
    } finally {
      await ctx.fiber.dispose()
    }
  })

  it('times out a stalled request body instead of holding the handler', async () => {
    const upstream = await engine((_request, res) => {
      res.writeHead(200)
      res.end('{}')
    })
    vi.stubEnv(ORGAN_ORIGIN_ENV, upstream)
    const { ctx, origin } = await dashboard()
    const url = new URL(origin)
    const started = Date.now()
    const answer = await new Promise<string>((resolve, reject) => {
      const socket = connect(Number(url.port), url.hostname, () => {
        socket.write(`POST ${ORGAN_ROUTE}/verify HTTP/1.1\r\nHost: ${url.host}\r\n`
          + 'Content-Type: application/json\r\nContent-Length: 100\r\nConnection: close\r\n\r\n{')
      })
      let text = ''
      socket.on('data', (chunk) => { text += String(chunk) })
      socket.on('end', () => { resolve(text) })
      socket.on('error', reject)
    })
    try {
      expect(answer.split('\r\n')[0]).toContain('502')
      expect(answer).toContain('timeout')
      expect(Date.now() - started).toBeLessThan(ORGAN_TIMEOUT_MS * 3)
    } finally {
      await ctx.fiber.dispose()
    }
  })
})

describe('dashboard identity', () => {
  it('maps an Access address to a workspace user', () => {
    expect(dashboardUser('Alice@Example.com')).toBe('alice')
    expect(dashboardUser(undefined)).toBeUndefined()
    expect(dashboardUser('')).toBeUndefined()
    expect(dashboardUser('../../etc@example.com')).toBeUndefined()
  })

  it('honours an explicit address map', () => {
    expect(dashboardUser('a@corp.example', {
      REBAR_ORGAN_USER_MAP: JSON.stringify({ 'a@corp.example': 'alice' }),
    })).toBe('alice')
  })
})

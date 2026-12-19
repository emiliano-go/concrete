// @vitest-environment jsdom
/**
 * The pipeline builder against a live REBAR engine.
 *
 * This is the end-to-end wire test: a throwaway rebar-api process on a free
 * port with a temporary data root, and the real component creating a
 * pipeline from the chatbar, previewing it, saving it and running it. Nothing
 * here is a mock of the engine: the paths, the validation, the saved file and
 * the run result are the ones the backend actually serves.
 *
 * It needs a REBAR checkout and its rebar-mcp sibling. REBAR_HOME names the
 * checkout; without it the test looks for `../rebar` beside this repository
 * and skips when neither exists.
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { PipelineChip } from '../src/client/PipelineChip.tsx'
import { PipelinePanel, type PipelinePanelProps } from '../src/client/PipelinePanel.tsx'
import { PIPELINE_MODE } from '../src/client/prefs.ts'

vi.setConfig({ testTimeout: 180_000, hookTimeout: 180_000 })

const REPO = path.resolve(process.cwd())
const REBAR_HOME = process.env.REBAR_HOME
  ? path.resolve(process.env.REBAR_HOME)
  : path.join(path.dirname(REPO), 'rebar')
const MCP_HOME = process.env.REBAR_MCP_HOME
  ? path.resolve(process.env.REBAR_MCP_HOME)
  : path.join(path.dirname(REBAR_HOME), 'rebar-mcp')
const AVAILABLE = existsSync(path.join(REBAR_HOME, 'tool_system', 'rebar_api.py'))
  && existsSync(path.join(MCP_HOME, 'rebar_mcp_server'))
const KEY = 'live-pipeline-key'

/** The first free loopback port, released before the server binds it. */
async function freePort(): Promise<number> {
  const probe = createServer()
  probe.listen(0, '127.0.0.1')
  await once(probe, 'listening')
  const port = (probe.address() as { port: number }).port
  await new Promise<void>((resolve) => { probe.close(() => { resolve() }) })
  return port
}

/** Wait until the API answers its health check, or fail with its log tail. */
async function waitReady(origin: string, child: ChildProcess, log: () => string): Promise<void> {
  const deadline = Date.now() + 90_000
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`rebar-api exited ${String(child.exitCode)}\n${log()}`)
    try {
      const response = await fetch(`${origin}/healthz`)
      if (response.ok) return
    } catch {
      // not listening yet
    }
    await new Promise(resolve => setTimeout(resolve, 200))
  }
  throw new Error(`rebar-api did not become ready\n${log()}`)
}

describe.skipIf(!AVAILABLE)('the pipeline builder against a live engine', () => {
  const realFetch = globalThis.fetch
  let dataRoot = ''
  let api: ChildProcess | undefined
  let apiOrigin = ''
  let serverLog = ''

  beforeAll(async () => {
    dataRoot = mkdtempSync(path.join(tmpdir(), 'rebar-pipeline-live-'))
    const port = await freePort()
    apiOrigin = `http://127.0.0.1:${String(port)}`
    api = spawn('python3', [path.join(REBAR_HOME, 'tool_system', 'rebar_api.py')], {
      cwd: REBAR_HOME,
      env: {
        ...process.env,
        TMPDIR: process.env.TMPDIR ?? '/data/agent-work/tmp',
        REBAR_DATA_ROOT: dataRoot,
        REBAR_API_PORT: String(port),
        REBAR_API_KEY: KEY,
        REBAR_MCP_HOME: MCP_HOME,
        REBAR_TOTEM: '0',
        REBAR_TICK: '0',
        REBAR_DECODER: '0',
        REBAR_RATE_PER_MIN: '0',
        REBAR_REQUEST_TIMEOUT: '20',
        PYTHONPATH: [REBAR_HOME, path.join(REBAR_HOME, 'tool_system'), MCP_HOME].join(path.delimiter),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    api.stdout?.on('data', (chunk: Buffer) => { serverLog += String(chunk) })
    api.stderr?.on('data', (chunk: Buffer) => { serverLog += String(chunk) })
    await waitReady(apiOrigin, api, () => serverLog.slice(-3000))
    // The dashboard proxy in front of these paths injects the visitor's
    // identity; this test stands in for it and adds only that header.
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const raw = typeof input === 'string'
        ? input
        : input instanceof URL ? input.toString() : input.url
      if (!raw.startsWith('/v1/rebar/')) return await realFetch(input, init)
      const headers = new Headers(init?.headers)
      headers.set('Authorization', `Bearer ${KEY}`)
      return await realFetch(`${apiOrigin}${raw}`, { ...init, headers })
    })
  })

  afterAll(async () => {
    vi.unstubAllGlobals()
    cleanup()
    if (api !== undefined && api.exitCode === null) {
      api.kill()
      await once(api, 'exit').catch(() => undefined)
    }
    if (dataRoot !== '') rmSync(dataRoot, { recursive: true, force: true })
  })

  it('creates from the chatbar, previews, saves and runs', async () => {
    localStorage.setItem(PIPELINE_MODE, '1')
    render(
      <>
        <PipelineChip />
        <PipelinePanel {...({} as PipelinePanelProps)} />
      </>,
    )
    expect(screen.getByRole('switch', { name: 'Pipeline builder' })
      .getAttribute('aria-checked')).toBe('true')
    expect(await screen.findByText(/No pipelines yet/)).toBeTruthy()

    fireEvent.change(screen.getByLabelText('Pipeline name'),
      { target: { value: 'live-check' } })
    fireEvent.change(screen.getByLabelText('Tool'),
      { target: { value: 'shopping' } })
    fireEvent.change(screen.getByLabelText('Action'),
      { target: { value: 'create' } })
    fireEvent.change(screen.getByLabelText('Arguments (JSON object)'),
      { target: { value: '{"item":"live milk"}' } })

    fireEvent.click(screen.getByRole('button', { name: 'Validate' }))
    expect(await screen.findByText('The pipeline is valid.')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Preview (dry run)' }))
    expect(await screen.findByText(/Dry run: 1 steps/)).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Dry run' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText(/Saved live-check/)).toBeTruthy()
    expect(existsSync(path.join(dataRoot, 'users', 'default', 'pipelines',
      'live-check.yaml'))).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: 'Run now' }))
    expect(await screen.findByText(/Ran live-check/)).toBeTruthy()
    expect(await screen.findByText('Finished.')).toBeTruthy()
  })
})

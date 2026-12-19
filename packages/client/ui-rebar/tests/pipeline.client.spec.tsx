// @vitest-environment jsdom
/**
 * The pipeline builder as a person meets it: the chip that turns it on, the
 * list's loading/empty/error states, and one full draft flow (validate, dry
 * run, save, run and poll) writing the routes the engine actually serves.
 *
 * Fetch is the only thing stubbed. The component talks to the same-origin
 * `/v1/rebar` proxy in production, so a path-keyed stub is the proxy's shape;
 * a handler for a path that carries a query reads it from the second argument.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { PipelineChip } from '../src/client/PipelineChip.tsx'
import { PipelinePanel, type PipelinePanelProps } from '../src/client/PipelinePanel.tsx'
import { PIPELINE_MODE } from '../src/client/prefs.ts'

/** A readable answer without depending on jsdom's Response implementation. */
function answer(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response
}

const fetchMock = vi.fn<typeof fetch>()

/** One saved row, with only the fields a test cares about overridden. */
function rowOf(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name: 'daily', version: 1, steps: 1, schedule: null, next_run: null,
    paused: false, state: 'draft', ...overrides,
  }
}

/** The list answer for a workspace. */
function listOf(
  rows: Record<string, unknown>[] = [],
  templates: Record<string, unknown>[] = [],
): Record<string, unknown> {
  return { pipelines: rows, templates, timezone: 'UTC',
    proactiveMode: 'act', scope: { kind: 'personal' } }
}

/** One step in the engine's preview shape. */
function stepOf(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 's1', tool: 'shopping', action: 'create', depends_on: [], args: {},
    templates: [], retries: 0, on_failure: false, confirm: false,
    mutation: false, record_step: true, requires_harness: false, ...overrides,
  }
}

/** The dry run the engine returns for a sound draft. */
function previewOf(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    ok: true, violations: [], fixes: [], steps: [stepOf()], order: ['s1'],
    summary: { steps: 1, mutations: 0, destructive: [], needs_approval: false,
      scheduled: false, retrying: [], compensating: [] },
    ...overrides,
  }
}

/** One pipeline read by name. */
function detailOf(preview: Record<string, unknown> = previewOf()): Record<string, unknown> {
  return {
    pipeline: { name: 'daily', version: 1, schedule: null,
      steps: [{ id: 's1', tool: 'shopping', action: 'create', args: {} }] },
    preview, history: [], state: {}, timezone: 'UTC',
    proactiveMode: 'act', scope: { kind: 'personal' },
  }
}

/** A finished background run. */
function runOf(status = 'done'): Record<string, unknown> {
  return { id: 'r1', pipeline: 'daily', status,
    startedAt: '2026-12-18T12:00:00Z',
    finishedAt: status === 'running' ? null : '2026-12-18T12:00:01Z',
    result: status === 'done'
      ? { status: 'done', results: { s1: 'added milk' } }
      : null }
}

/** The capability answer the tool datalist reads. */
const CAPS = { tools: [{ tool: 'shopping' }, { tool: 'expenses' }] }

type Handler = Record<string, unknown>
  | ((init?: RequestInit, url?: URL) => Response | Promise<Response>)

/** Answer by exact path; a function entry receives the init and parsed URL. */
function route(routes: Readonly<Record<string, Handler>>): void {
  fetchMock.mockImplementation(async (input, init) => {
    const raw = typeof input === 'string'
      ? input
      : input instanceof URL ? input.toString() : String(input)
    const url = new URL(raw, 'http://dashboard')
    const handler = routes[url.pathname]
    if (handler === undefined) return answer({ error: { message: 'not found' } }, 404)
    if (typeof handler === 'function') return await handler(init, url)
    return answer(handler)
  })
}

/** The body of the last POST to one path. */
function bodyAt(path: string): Record<string, unknown> {
  const call = fetchMock.mock.calls.filter(
    entry => String(entry[0]).split('?')[0]?.endsWith(path)
      && entry[1]?.method === 'POST').at(-1)
  const init = call?.[1]
  if (init?.body === undefined || init.body === null) return {}
  return JSON.parse(String(init.body)) as Record<string, unknown>
}

/** The headers of the last request. */
function lastHeaders(): Record<string, string> {
  const init = fetchMock.mock.calls.at(-1)?.[1]
  return (init?.headers ?? {}) as Record<string, string>
}

/** Every path fetched so far. */
function paths(): string[] {
  return fetchMock.mock.calls.map((call) => {
    const input = call[0]
    const raw = typeof input === 'string'
      ? input
      : input instanceof URL ? input.toString() : String(input)
    return new URL(raw, 'http://dashboard').pathname
  })
}

/** Turn pipeline mode on before a render. */
function enable(): void {
  localStorage.setItem(PIPELINE_MODE, '1')
}

/** The dock slot's runtime props are not read by the builder. */
function panel() {
  return render(<PipelinePanel {...({} as PipelinePanelProps)} />)
}

beforeEach(() => {
  localStorage.clear()
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('the pipeline switch', () => {
  it('is off by default and turns the builder on as a real switch', () => {
    render(<PipelineChip />)
    const chip = screen.getByRole('switch', { name: 'Pipeline builder' })
    expect(chip.getAttribute('aria-checked')).toBe('false')
    fireEvent.click(chip)
    expect(chip.getAttribute('aria-checked')).toBe('true')
    expect(localStorage.getItem(PIPELINE_MODE)).toBe('1')
    fireEvent.click(chip)
    expect(chip.getAttribute('aria-checked')).toBe('false')
    expect(localStorage.getItem(PIPELINE_MODE)).toBe('0')
  })

  it('leaves the composer alone while it is off: the panel renders nothing and asks nothing', () => {
    panel()
    expect(screen.queryByRole('region', { name: 'Pipeline builder' })).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('the pipeline builder', () => {
  it('says it is loading, then offers the empty state', async () => {
    enable()
    let release: ((value: Response) => void) | undefined
    route({
      '/v1/rebar/pipelines': () => new Promise<Response>((resolve) => { release = resolve }),
      '/v1/rebar/capabilities': CAPS,
    })
    panel()
    expect(screen.getByRole('region', { name: 'Pipeline builder' })).toBeTruthy()
    expect(screen.getByRole('status').textContent).toContain('Loading pipelines')
    release?.(answer(listOf()))
    expect(await screen.findByText(/No pipelines yet/)).toBeTruthy()
  })

  it('names an unreachable engine and recovers on retry', async () => {
    enable()
    let fail = true
    fetchMock.mockImplementation(async (input) => {
      const raw = typeof input === 'string' ? input : String(input)
      const path = new URL(raw, 'http://dashboard').pathname
      if (path === '/v1/rebar/pipelines' && fail) throw new Error('engine offline')
      if (path === '/v1/rebar/pipelines') return answer(listOf())
      if (path === '/v1/rebar/capabilities') return answer(CAPS)
      return answer({ error: { message: 'not found' } }, 404)
    })
    panel()
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('engine offline')
    fail = false
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => { expect(screen.queryByRole('alert')).toBeNull() })
    expect(await screen.findByText(/No pipelines yet/)).toBeTruthy()
  })

  it('runs the whole chatbar flow: validate, dry run, save, run, poll', async () => {
    enable()
    route({
      '/v1/rebar/pipelines': (init, url) => {
        if (init?.method === 'POST') {
          return answer({ ok: true, pipeline: { name: 'daily', steps: [] },
            path: 'daily.yaml', preview: previewOf(),
            proactive: { registered: false } })
        }
        return url?.searchParams.get('name') ? answer(detailOf()) : answer(listOf())
      },
      '/v1/rebar/capabilities': CAPS,
      '/v1/rebar/pipelines/preview': { ok: true, pipeline: { name: 'daily', steps: [] },
        preview: previewOf(), violations: [], fixes: [] },
      '/v1/rebar/pipelines/run': { run: runOf('running'), pipeline: 'daily' },
      '/v1/rebar/pipelines/runs/r1': { run: runOf() },
    })
    panel()
    await screen.findByText(/No pipelines yet/)

    fireEvent.change(screen.getByLabelText('Pipeline name'), { target: { value: 'daily' } })
    fireEvent.change(screen.getByLabelText('Tool'), { target: { value: 'shopping' } })
    fireEvent.change(screen.getByLabelText('Action'), { target: { value: 'create' } })

    fireEvent.click(screen.getByRole('button', { name: 'Validate' }))
    expect(await screen.findByText('The pipeline is valid.')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Preview (dry run)' }))
    expect(await screen.findByText(/Dry run: 1 steps/)).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Dry run' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText(/Saved daily/)).toBeTruthy()
    expect(bodyAt('/v1/rebar/pipelines').steps).toEqual([
      expect.objectContaining({ id: 's1', tool: 'shopping', action: 'create' }),
    ])

    fireEvent.click(screen.getByRole('button', { name: 'Run now' }))
    expect(await screen.findByText(/Run started for daily/)).toBeTruthy()
    expect(await screen.findByText('Finished.', {}, { timeout: 4000 })).toBeTruthy()
    expect(screen.getByText('added milk')).toBeTruthy()
  })

  it('stops a malformed argument box before it reaches the engine', async () => {
    enable()
    route({
      '/v1/rebar/pipelines': listOf(),
      '/v1/rebar/capabilities': CAPS,
    })
    panel()
    await screen.findByText(/No pipelines yet/)
    fireEvent.change(screen.getByLabelText('Arguments (JSON object)'),
      { target: { value: '{not json' } })
    fireEvent.click(screen.getByRole('button', { name: 'Validate' }))
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('not valid JSON')
    expect(paths()).not.toContain('/v1/rebar/pipelines/preview')
  })

  it('asks before running a pipeline whose saved steps change data', async () => {
    enable()
    route({
      '/v1/rebar/pipelines': (_init, url) => url?.searchParams.get('name')
        ? answer(detailOf(previewOf({
          steps: [stepOf({ action: 'delete', mutation: true, confirm: true })],
          summary: { steps: 1, mutations: 1, destructive: ['s1'],
            needs_approval: true, scheduled: false, retrying: [],
            compensating: [] },
        })))
        : answer(listOf([rowOf({ name: 'cleanup' })])),
      '/v1/rebar/capabilities': CAPS,
      '/v1/rebar/pipelines/run': { run: runOf('running'), pipeline: 'cleanup' },
    })
    panel()
    fireEvent.change(await screen.findByLabelText('Pipeline name'),
      { target: { value: 'cleanup' } })
    fireEvent.click(screen.getByRole('button', { name: 'Run now' }))

    const dialog = await screen.findByRole('alertdialog')
    expect(dialog.textContent).toContain('s1')
    expect(dialog.textContent).toContain('shopping')
    fireEvent.click(screen.getByRole('button', { name: 'Run it' }))
    await waitFor(() => {
      expect(bodyAt('/v1/rebar/pipelines/run')).toMatchObject({ approved: true })
    })
  })

  it('pauses a scheduled saved pipeline from its row', async () => {
    enable()
    route({
      '/v1/rebar/pipelines': listOf([rowOf({
        schedule: { every: 'day', at: '09:00', timezone: 'UTC' },
        state: 'scheduled', next_run: '2026-12-19T12:00:00+00:00',
      })]),
      '/v1/rebar/capabilities': CAPS,
      '/v1/rebar/pipelines/pause': {
        paused: true, state: { state: 'paused' }, pipeline: { name: 'daily' },
      },
    })
    panel()
    fireEvent.click(await screen.findByRole('button', { name: 'Pause daily' }))
    expect(await screen.findByText('daily paused.')).toBeTruthy()
    const pause = fetchMock.mock.calls.filter(
      call => String(call[0]).endsWith('/pause')).at(-1)
    expect(JSON.parse(String(pause?.[1]?.body))).toEqual({ name: 'daily', paused: true })
  })

  it('confirms a delete, and Escape cancels it without writing', async () => {
    enable()
    route({
      '/v1/rebar/pipelines': listOf([rowOf()]),
      '/v1/rebar/capabilities': CAPS,
      '/v1/rebar/pipelines/delete': { deleted: 'daily' },
    })
    panel()
    fireEvent.click(await screen.findByRole('button', { name: 'Delete daily' }))
    const dialog = await screen.findByRole('alertdialog')
    fireEvent.keyDown(dialog, { key: 'Escape' })
    await waitFor(() => { expect(screen.queryByRole('alertdialog')).toBeNull() })
    expect(paths()).not.toContain('/v1/rebar/pipelines/delete')

    fireEvent.click(screen.getByRole('button', { name: 'Delete daily' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }))
    await waitFor(() => { expect(paths()).toContain('/v1/rebar/pipelines/delete') })
    expect(bodyAt('/v1/rebar/pipelines/delete')).toEqual({ name: 'daily' })
  })

  it('sends the selected organisation header and lists its pipelines', async () => {
    enable()
    localStorage.setItem('dsh.rebar.scope', 'org')
    localStorage.setItem('dsh.rebar.org', 'acme')
    route({
      '/v1/rebar/pipelines': listOf(),
      '/v1/rebar/capabilities': CAPS,
      '/v1/rebar/orgs': { orgs: [{ id: 'acme', name: 'Acme', role: 'member',
        memberCount: 2, mode: true }] },
    })
    panel()
    await screen.findByText(/No pipelines yet/)
    await waitFor(() => {
      expect(lastHeaders()['X-Rebar-Org']).toBe('acme')
    })
    expect((screen.getByRole('radio', { name: 'Organization' }) as HTMLInputElement).checked).toBe(true)
  })

  it('loads a creation recipe into the draft without saving', async () => {
    enable()
    route({
      '/v1/rebar/pipelines': listOf([], [{ name: 'daily_query',
        description: 'ask one tool every day',
        params: { tool: { description: 'tool', default: 'shopping' } } }]),
      '/v1/rebar/capabilities': CAPS,
      '/v1/rebar/pipelines/preview': { ok: true, dry_run: true,
        pipeline: { name: 'daily_query', steps: [
          { id: 's1', tool: 'shopping', action: 'query', args: {} }] },
        preview: previewOf() },
    })
    panel()
    await screen.findByText(/No pipelines yet/)
    fireEvent.change(screen.getByLabelText('Recipe'),
      { target: { value: 'daily_query' } })
    fireEvent.click(screen.getByRole('button', { name: 'Load recipe into draft' }))
    expect(await screen.findByText(/Loaded the daily_query recipe/)).toBeTruthy()
    expect((screen.getByLabelText('Tool') as HTMLInputElement).value).toBe('shopping')
    expect(fetchMock.mock.calls.some(call => call[1]?.method === 'POST'
      && !String(call[0]).endsWith('/preview'))).toBe(false)
  })

  it('gives every control an accessible name', async () => {
    enable()
    route({
      '/v1/rebar/pipelines': listOf(),
      '/v1/rebar/capabilities': CAPS,
    })
    panel()
    await screen.findByText(/No pipelines yet/)
    fireEvent.click(screen.getByLabelText('Run this pipeline on a schedule'))
    for (const name of ['Pipeline name', 'Recipe', 'Tool', 'Action',
      'Arguments (JSON object)', 'Depends on (step ids, comma separated)',
      'Repeat', 'Timezone (IANA)']) {
      expect(screen.getByLabelText(name)).toBeTruthy()
    }
    expect(screen.getByRole('button', { name: 'Add step' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Run now' })).toBeTruthy()
  })
})

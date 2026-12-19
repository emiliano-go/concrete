// @vitest-environment jsdom
/**
 * The proactive panel as a person meets it: what it shows while loading, when
 * the organ refuses, which button writes which route, and whether a control
 * that cannot change anything says so instead of silently doing nothing.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ProactiveWidget } from '../src/client/ProactiveWidget.tsx'

/** A readable answer without depending on jsdom's Response implementation. */
function answer(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response
}

const fetchMock = vi.fn<typeof fetch>()

/** The panel's shape, with one of everything a control can act on. */
function stateOf(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    mode: 'act',
    recording: true,
    cards: [],
    pipelines: [],
    journalEntries: 2,
    tasks: [{
      id: 't1',
      name: 'Hourly brief',
      trigger: { type: 'time' },
      triggers: [{ type: 'time' }],
      recipe: { kind: 'brief' },
      enabled: true,
      requires_approval: true,
      approved: false,
      schedule: { every: 'day', at: '09:00', timezone: 'America/Montevideo' },
      timezone: 'America/Montevideo',
      next_run: '2026-12-19T12:00:00+00:00',
      due: true,
      needs_approval: true,
      state: 'awaiting_approval',
      history: [],
    }],
    brief: {
      generated_at: '2026-12-18T12:00:00+00:00',
      sections: {
        needs_attention: [{
          id: 'task:t1',
          title: 'Hourly brief',
          detail: 'requires approval',
          date: '2026-12-18T12:00:00+00:00',
          source: 'task:t1',
          reason: 'requires approval',
        }],
        upcoming: [],
        waiting: [],
        suggestions: [],
      },
      counts: { needs_attention: 1 },
    },
    notifications: [{
      id: 'n1',
      title: 'Task needs approval: Hourly brief',
      detail: 'Approve this task before running it.',
      status: 'awaiting_approval',
      at: '2026-12-18T12:00:00+00:00',
    }],
    notificationsAll: [],
    feedback: {},
    quietHours: {
      enabled: false, start: '22:00', end: '07:00', timezone: 'UTC',
    },
    quietNow: false,
    timezone: 'America/Montevideo',
    scope: { kind: 'personal', user: 'default', settings: 'workspace' },
    canManage: true,
    ...overrides,
  }
}

/**
 * Answer by exact path; a function entry receives the request init so a test
 * can read the body that was sent.
 */
function route(routes: Readonly<Record<string, unknown>>): void {
  fetchMock.mockImplementation(async (input, init) => {
    const url = typeof input === 'string' ? input : String(input)
    const path = new URL(url, 'http://dashboard').pathname
    const handler = routes[path]
    if (handler === undefined) return answer({ error: { message: 'not found' } }, 404)
    if (typeof handler === 'function') {
      return (handler as (init?: RequestInit) => Response)(init)
    }
    return answer(handler)
  })
}

/** The JSON body of the last request, for a write a test just triggered. */
function lastBody(): Record<string, unknown> {
  const call = fetchMock.mock.calls.at(-1)
  const init = call?.[1]
  if (init?.body === undefined || init.body === null) return {}
  return JSON.parse(String(init.body)) as Record<string, unknown>
}

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('the proactive panel', () => {
  it('says it is loading before the organ answers', () => {
    fetchMock.mockImplementation(() => new Promise<Response>(() => {}))
    render(<ProactiveWidget />)
    expect(screen.getByRole('status').textContent).toContain('Loading proactive activity')
  })

  it('names a failure, offers a retry, and recovers', async () => {
    fetchMock.mockRejectedValueOnce(new Error('engine offline'))
    route({ '/v1/rebar/proactive': stateOf() })
    render(<ProactiveWidget />)
    expect((await screen.findByRole('alert')).textContent).toContain('engine offline')
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => {
      expect(screen.queryByRole('alert')).toBeNull()
    })
    expect(screen.getAllByText('Hourly brief').length).toBeGreaterThan(0)
  })

  it('tells a permission refusal from an ordinary error', async () => {
    fetchMock.mockRejectedValueOnce(new Error('the access policy denies admin:proactive_tasks'))
    render(<ProactiveWidget />)
    expect((await screen.findByRole('alert')).textContent).toContain('cannot change proactive settings')
  })

  it('labels every surface and disables writes without permission', async () => {
    route({ '/v1/rebar/proactive': stateOf({ canManage: false }) })
    render(<ProactiveWidget />)
    expect(await screen.findByRole('heading', { name: 'Proactive' })).toBeTruthy()
    expect(screen.getByLabelText('Proactive mode')).toBeTruthy()
    expect(screen.getByText(/cannot change proactive settings/)).toBeTruthy()
    const mode = screen.getByLabelText('Proactive mode')
    expect((mode as HTMLSelectElement).disabled).toBe(true)
    const approve = screen.getByRole('button', { name: 'Approve Hourly brief' })
    expect((approve as HTMLButtonElement).disabled).toBe(true)
  })

  it('approves a task through its own route', async () => {
    route({
      '/v1/rebar/proactive': stateOf(),
      '/v1/rebar/proactive/tasks/approve': stateOf({
        tasks: [{ ...(stateOf().tasks as Record<string, unknown>[])[0], approved: true, needs_approval: false, state: 'active' }],
      }),
    })
    render(<ProactiveWidget />)
    fireEvent.click(await screen.findByRole('button', { name: 'Approve Hourly brief' }))
    await waitFor(() => { expect(lastBody()).toEqual({ id: 't1', approved: true }) })
  })

  it('pauses and resumes a task through the cancel route', async () => {
    route({
      '/v1/rebar/proactive': stateOf(),
      '/v1/rebar/proactive/tasks/cancel': stateOf({
        tasks: [{ ...(stateOf().tasks as Record<string, unknown>[])[0], enabled: false, state: 'paused', paused_reason: 'cancelled' }],
      }),
    })
    render(<ProactiveWidget />)
    fireEvent.click(await screen.findByRole('button', { name: 'Pause Hourly brief' }))
    await waitFor(() => { expect(lastBody()).toEqual({ id: 't1', enabled: false }) })
    fireEvent.click(await screen.findByRole('button', { name: 'Resume Hourly brief' }))
    await waitFor(() => { expect(lastBody()).toEqual({ id: 't1', enabled: true }) })
  })

  it('runs a task now and shows the schedule with its zone', async () => {
    route({
      '/v1/rebar/proactive': stateOf({
        tasks: [{ ...(stateOf().tasks as Record<string, unknown>[])[0], approved: true, needs_approval: false }],
      }),
      '/v1/rebar/proactive/tasks/run': stateOf(),
    })
    render(<ProactiveWidget />)
    expect(await screen.findByText(/daily 09:00 · America\/Montevideo/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Run Hourly brief now' }))
    await waitFor(() => { expect(lastBody()).toEqual({ id: 't1' }) })
  })

  it('edits a task through the same form that creates one', async () => {
    route({
      '/v1/rebar/proactive': stateOf(),
      '/v1/rebar/proactive/tasks': stateOf(),
    })
    render(<ProactiveWidget />)
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Hourly brief' }))
    const name = screen.getByLabelText('Task name')
    expect((name as HTMLInputElement).value).toBe('Hourly brief')
    fireEvent.change(name, { target: { value: 'Renamed brief' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save task' }))
    await waitFor(() => {
      const body = lastBody()
      expect(body.id).toBe('t1')
      expect(body.name).toBe('Renamed brief')
      expect((body.trigger as Record<string, unknown>).type).toBe('time')
    })
  })

  it('creates a task from the empty form', async () => {
    route({
      '/v1/rebar/proactive': stateOf({ tasks: [] }),
      '/v1/rebar/proactive/tasks': stateOf(),
    })
    render(<ProactiveWidget />)
    fireEvent.click(await screen.findByRole('button', { name: 'New task' }))
    fireEvent.change(screen.getByLabelText('Task name'), { target: { value: 'Morning brief' } })
    fireEvent.change(screen.getByLabelText('At (HH:MM)'), { target: { value: '08:30' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create task' }))
    await waitFor(() => {
      const body = lastBody()
      expect(body.id).toBeUndefined()
      expect(body.name).toBe('Morning brief')
      expect(body.trigger).toMatchObject({
        type: 'time', schedule: { every: 'day', at: '08:30' },
      })
    })
  })

  it('marks one notification read', async () => {
    route({
      '/v1/rebar/proactive': stateOf(),
      '/v1/rebar/proactive/notifications/read': stateOf({ notifications: [] }),
    })
    render(<ProactiveWidget />)
    fireEvent.click(await screen.findByRole('button', { name: 'Mark Task needs approval: Hourly brief read' }))
    await waitFor(() => { expect(lastBody()).toEqual({ ids: ['n1'] }) })
  })

  it('acknowledges a notification', async () => {
    route({
      '/v1/rebar/proactive': stateOf(),
      '/v1/rebar/proactive/notifications/ack': stateOf({ notifications: [] }),
    })
    render(<ProactiveWidget />)
    fireEvent.click(await screen.findByRole('button', { name: 'Acknowledge Task needs approval: Hourly brief' }))
    await waitFor(() => { expect(lastBody()).toEqual({ id: 'n1' }) })
  })

  it('dismisses a notification', async () => {
    route({
      '/v1/rebar/proactive': stateOf(),
      '/v1/rebar/proactive/notifications/ack': stateOf({ notifications: [] }),
    })
    render(<ProactiveWidget />)
    fireEvent.click(await screen.findByRole('button', { name: 'Dismiss Task needs approval: Hourly brief' }))
    await waitFor(() => { expect(lastBody()).toEqual({ id: 'n1', dismiss: true }) })
  })

  it('records useful and not-useful feedback on a brief item', async () => {
    route({
      '/v1/rebar/proactive': stateOf(),
      '/v1/rebar/proactive/feedback': stateOf(),
    })
    render(<ProactiveWidget />)
    fireEvent.click(await screen.findByRole('button', { name: 'Mark Hourly brief useful' }))
    await waitFor(() => {
      expect(lastBody()).toMatchObject({ item_id: 'task:t1', signal: 'useful' })
    })
    fireEvent.click(screen.getByRole('button', { name: 'Mark Hourly brief not useful' }))
    await waitFor(() => {
      expect(lastBody()).toMatchObject({ item_id: 'task:t1', signal: 'not_useful' })
    })
  })

  it('keeps the quiet-hours edit on screen when the write is refused', async () => {
    route({
      '/v1/rebar/proactive': stateOf(),
      '/v1/rebar/proactive/settings': (init?: RequestInit) => (init?.method === 'POST'
        ? answer({ error: { message: 'admin only' } }, 403)
        : answer(stateOf())),
    })
    render(<ProactiveWidget />)
    fireEvent.click(await screen.findByLabelText('Hold non-urgent notifications'))
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '23:00' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save quiet hours' }))
    expect(await screen.findByText(/admin only/)).toBeTruthy()
    expect((screen.getByLabelText('From') as HTMLInputElement).value).toBe('23:00')
  })

  it('saves quiet hours as one settings write', async () => {
    route({
      '/v1/rebar/proactive': stateOf(),
      '/v1/rebar/proactive/settings': stateOf({
        quietHours: { enabled: true, start: '23:00', end: '06:00', timezone: 'UTC' },
      }),
    })
    render(<ProactiveWidget />)
    fireEvent.click(await screen.findByLabelText('Hold non-urgent notifications'))
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '23:00' } })
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '06:00' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save quiet hours' }))
    await waitFor(() => {
      expect(lastBody()).toEqual({ quiet_hours: {
        enabled: true, start: '23:00', end: '06:00', timezone: 'UTC',
      } })
    })
  })
})

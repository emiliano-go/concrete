/**
 * Proactive overview: brief, tasks, approvals, notifications, and patterns.
 */
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { ORGAN_ORIGIN, ORGAN_UI_HEADERS } from './organ.ts'
import css from './Pages.module.css'

interface ProactiveStep {
  readonly tool: string
  readonly action: string
}

interface ProactiveCard {
  readonly id: string
  readonly steps: readonly ProactiveStep[]
  readonly count: number
  readonly success_rate: number
  readonly confidence: string
  readonly state: string
  readonly last_seen?: string | null
  readonly pipeline?: string | null
  readonly approved?: boolean
  readonly scheduled?: boolean
  readonly last_run?: string | null
  readonly schedule?: { readonly every?: string; readonly at?: string; readonly timezone?: string } | null
  readonly typical_hour?: string | null
  readonly recurrence?: string | null
}

interface BriefItem {
  readonly id: string
  readonly title: string
  readonly detail: string
  readonly date?: string
  readonly source: string
  readonly reason: string
}

interface Brief {
  readonly generated_at?: string
  readonly sections: {
    readonly needs_attention: readonly BriefItem[]
    readonly upcoming: readonly BriefItem[]
    readonly waiting: readonly BriefItem[]
    readonly suggestions: readonly BriefItem[]
  }
  readonly counts: Readonly<Record<string, number>>
}

interface ProactiveTask {
  readonly id: string
  readonly name: string
  readonly trigger: { readonly type: string; readonly tool?: string; readonly connection?: string }
  readonly triggers?: readonly { readonly type: string; readonly tool?: string; readonly connection?: string }[]
  readonly recipe: { readonly kind: string; readonly name?: string; readonly text?: string }
  readonly enabled: boolean
  readonly requires_approval: boolean
  readonly approved: boolean
  readonly last_run?: string | null
  readonly last_status?: string | null
  readonly paused_reason?: string
  readonly last_answer?: string | null
  readonly last_reasoning?: string | null
  readonly history?: readonly { readonly at: string; readonly mode: string; readonly status: string; readonly answer?: string }[]
}

interface ProactiveNotification {
  readonly id: string
  readonly title: string
  readonly detail: string
  readonly status: string
  readonly at: string
}

interface ProactiveState {
  readonly mode: 'observe' | 'prepare' | 'act'
  readonly recording: boolean
  readonly cards: readonly ProactiveCard[]
  readonly pipelines: readonly string[]
  readonly journalEntries: number
  readonly tasks: readonly ProactiveTask[]
  readonly brief: Brief
  readonly notifications: readonly ProactiveNotification[]
}

const EMPTY_BRIEF: Brief = {
  sections: { needs_attention: [], upcoming: [], waiting: [], suggestions: [] },
  counts: {},
}

const EMPTY: ProactiveState = {
  mode: 'observe', recording: false, cards: [], pipelines: [], journalEntries: 0,
  tasks: [], brief: EMPTY_BRIEF, notifications: [],
}

const LOCAL_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
const DAILY_AT = '09:00'
const DAILY_LABEL = new Intl.DateTimeFormat(undefined, {
  hour: 'numeric', minute: '2-digit',
}).format(new Date(2000, 0, 1, 9, 0))
const DEFAULT_TASK_SCHEDULE = JSON.stringify({
  every: 'day', at: DAILY_AT, timezone: LOCAL_ZONE,
})

async function readJson<T>(response: Response): Promise<T> {
  const body = await response.json() as T & { readonly error?: string }
  if (!response.ok) throw new Error(body.error ?? `the organ answered http ${response.status}`)
  return body
}

async function loadProactive(): Promise<ProactiveState> {
  return readJson<ProactiveState>(
    await fetch(`${ORGAN_ORIGIN}/v1/rebar/proactive`, { cache: 'no-store', headers: ORGAN_UI_HEADERS }))
}

function stepsText(card: ProactiveCard): string {
  return card.steps.map(step => `${step.tool}.${step.action}`).join(' → ')
}

function dateText(value: string | null | undefined): string {
  if (value === null || value === undefined || value === '') return ''
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return value
  return new Intl.DateTimeFormat(undefined, {
    month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  }).format(parsed)
}

function triggerText(task: ProactiveTask): string {
  const triggers = task.triggers ?? [task.trigger]
  return triggers.map((trigger) => {
    if (trigger.type === 'record') return `on ${trigger.tool} change`
    if (trigger.type === 'mcp') return `on ${trigger.connection} update`
    if (trigger.type === 'api') return 'manually / API'
    return 'on schedule'
  }).join(' + ')
}

function BriefRows({
  items,
  post,
}: {
  readonly items: readonly BriefItem[]
  readonly post: (path: string, body: Record<string, unknown>) => Promise<void>
}) {
  return (
    <div className={css.proactiveBriefList}>
      {items.map(item => (
        <div key={item.id} className={css.proactiveBriefItem}>
          <div className={css.proactiveBriefMain}>
            <span className={css.connectionCardTitle}>{item.title}</span>
            <span className={css.proactiveMeta}>
              {item.detail}{item.date ? ` · ${dateText(item.date)}` : ''} · {item.reason}
            </span>
          </div>
          <div className={css.proactiveItemActions}>
            <button
              type="button"
              className={css.proactiveMiniButton}
              onClick={() => { void post('/v1/rebar/proactive/feedback', {
                item_id: item.id, signal: 'useful', category: item.reason,
              }) }}
            >
              Useful
            </button>
            <button
              type="button"
              className={css.proactiveMiniButton}
              onClick={() => { void post('/v1/rebar/proactive/feedback', {
                item_id: item.id, signal: 'dismiss', category: item.reason,
              }) }}
            >
              Dismiss
            </button>
            <button
              type="button"
              className={css.proactiveMiniButton}
              onClick={() => { void post('/v1/rebar/proactive/feedback', {
                item_id: item.id, signal: 'snooze', category: item.reason,
              }) }}
            >
              Snooze
            </button>
          </div>
        </div>
      ))}
    </div>
  )
}

/** Proactive suggestions, brief, tasks, and coordinator queue on Today. */
export function ProactiveWidget() {
  const [state, setState] = useState<ProactiveState | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [taskOpen, setTaskOpen] = useState(false)
  const [taskName, setTaskName] = useState('')
  const [taskTrigger, setTaskTrigger] = useState<'time' | 'record' | 'mcp' | 'api'>('time')
  const [taskSchedule, setTaskSchedule] = useState(DEFAULT_TASK_SCHEDULE)
  const [taskTool, setTaskTool] = useState('shopping')
  const [taskConnection, setTaskConnection] = useState('')
  const [taskRecipe, setTaskRecipe] = useState<'brief' | 'pipeline' | 'ask'>('brief')
  const [taskPipeline, setTaskPipeline] = useState('')
  const [taskPrompt, setTaskPrompt] = useState('')
  const [taskError, setTaskError] = useState('')

  const refresh = useCallback(async (): Promise<void> => {
    try {
      setState(await loadProactive())
      setError('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }, [])

  useEffect(() => {
    void refresh()
    const onFocus = (): void => { void refresh() }
    window.addEventListener('focus', onFocus)
    return () => { window.removeEventListener('focus', onFocus) }
  }, [refresh])

  const post = useCallback(async (path: string, body: Record<string, unknown>): Promise<void> => {
    setBusy(true)
    setError('')
    try {
      const response = await fetch(`${ORGAN_ORIGIN}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...ORGAN_UI_HEADERS },
        body: JSON.stringify(body),
      })
      setState(await readJson<ProactiveState>(response))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }, [])

  const saveTask = async (event: FormEvent): Promise<void> => {
    event.preventDefault()
    setTaskError('')
    let trigger: Record<string, unknown> = { type: taskTrigger }
    try {
      if (taskTrigger === 'time') {
        trigger = { type: 'time', schedule: JSON.parse(taskSchedule) as Record<string, unknown> }
      } else if (taskTrigger === 'record') {
        trigger = { type: 'record', tool: taskTool }
      } else if (taskTrigger === 'mcp') {
        trigger = { type: 'mcp', connection: taskConnection }
      } else {
        trigger = { type: 'api' }
      }
    } catch {
      setTaskError('Schedule must be valid JSON, e.g. {"every":"day","at":"09:00"}.')
      return
    }
    const recipe = taskRecipe === 'brief'
      ? { kind: 'brief' }
      : taskRecipe === 'pipeline'
        ? { kind: 'pipeline', name: taskPipeline }
        : { kind: 'ask', text: taskPrompt, requires_approval: true }
    setBusy(true)
    try {
      const response = await fetch(`${ORGAN_ORIGIN}/v1/rebar/proactive/tasks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...ORGAN_UI_HEADERS },
        body: JSON.stringify({ name: taskName, trigger, recipe }),
      })
      setState(await readJson<ProactiveState>(response))
      setTaskName('')
      setTaskOpen(false)
    } catch (cause) {
      setTaskError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  const data = state ?? EMPTY
  const brief = data.brief ?? EMPTY_BRIEF
  const attention = brief.sections.needs_attention
  const upcoming = brief.sections.upcoming
  const waiting = brief.sections.waiting
  return (
    <section className={css.block}>
      <div className={css.blockHead}>
        <h2 className={css.h2}>Proactive</h2>
        <span className={css.blockCount}>
          {data.mode} · {data.notifications.length} waiting · {data.tasks.length} tasks
        </span>
      </div>
      <div className={css.panel}>
        <div className={css.proactiveControls}>
          <label className={css.proactiveControl}>
            <span>Mode</span>
            <select
              className={css.boardInput}
              aria-label="Proactive mode"
              disabled={state === null || busy}
              value={data.mode}
              onChange={(event) => { void post('/v1/rebar/proactive/settings', { mode: event.target.value }) }}
            >
              <option value="observe">Observe</option>
              <option value="prepare">Prepare</option>
              <option value="act">Act</option>
            </select>
          </label>
          <button
            type="button"
            className={css.ghostButton}
            disabled={state === null || busy}
            onClick={() => { void post('/v1/rebar/proactive/settings', { record: !data.recording }) }}
          >
            {data.recording ? 'Recording on' : 'Record turns'}
          </button>
          <button
            type="button"
            className={css.ghostButton}
            disabled={state === null || busy}
            onClick={() => { void post('/v1/rebar/proactive/tick', {}) }}
          >
            Run tick
          </button>
          {data.notifications.length > 0 ? (
            <button
              type="button"
              className={css.ghostButton}
              disabled={busy}
              onClick={() => { void post('/v1/rebar/proactive/notifications/read', {}) }}
            >
              Mark notifications read
            </button>
          ) : null}
          <span className={css.proactiveFootnote}>
            {data.journalEntries} journal entries
          </span>
        </div>
        {error === '' ? null : <p className={css.inlineError}>{error}</p>}

        {attention.length === 0 && upcoming.length === 0 && waiting.length === 0 ? null : (
          <div className={css.proactiveBrief}>
            {attention.length > 0 ? (
              <div className={css.proactiveBriefSection}>
                <h3 className={css.proactiveBriefTitle}>Needs attention</h3>
                <BriefRows items={attention} post={post} />
              </div>
            ) : null}
            {upcoming.length > 0 ? (
              <div className={css.proactiveBriefSection}>
                <h3 className={css.proactiveBriefTitle}>Upcoming</h3>
                <BriefRows items={upcoming} post={post} />
              </div>
            ) : null}
            {waiting.length > 0 ? (
              <div className={css.proactiveBriefSection}>
                <h3 className={css.proactiveBriefTitle}>Waiting on you</h3>
                <BriefRows items={waiting} post={post} />
              </div>
            ) : null}
          </div>
        )}

        <div className={css.proactiveTasksSection}>
          <div className={css.proactiveTasksHead}>
            <h3 className={css.proactiveBriefTitle}>Scheduled &amp; event tasks</h3>
            <button
              type="button"
              className={css.proactiveMiniButton}
              onClick={() => { setTaskOpen(open => !open); setTaskError('') }}
            >
              {taskOpen ? 'Cancel' : 'New task'}
            </button>
          </div>
          {data.tasks.length === 0 && !taskOpen ? (
            <p className={css.proactiveMeta}>No proactive tasks yet.</p>
          ) : null}
          {data.tasks.map(task => (
            <div key={task.id} className={css.proactiveTaskRow}>
              <div className={css.proactiveBriefMain}>
                <span className={css.connectionCardTitle}>{task.name}</span>
                <span className={css.proactiveMeta}>
                  {triggerText(task)} · {task.recipe.kind}
                  {task.paused_reason ? ` · ${task.paused_reason}` : ''}
                  {task.last_status ? ` · ${task.last_status}` : ''}
                </span>
                {task.last_answer ? (
                  <span className={css.proactiveMeta}>{task.last_answer}</span>
                ) : null}
                {task.last_reasoning ? (
                  <details className={css.proactiveReasoning}>
                    <summary>Reasoning path</summary>
                    <pre>{task.last_reasoning}</pre>
                  </details>
                ) : null}
                {(task.history?.length ?? 0) > 0 ? (
                  <details className={css.proactiveReasoning}>
                    <summary>Run history ({task.history?.length})</summary>
                    <pre>{task.history?.slice().reverse().map(run =>
                      `${dateText(run.at)} · ${run.mode} · ${run.status}${run.answer ? ` · ${run.answer}` : ''}`,
                    ).join('\n')}</pre>
                  </details>
                ) : null}
              </div>
              <div className={css.proactiveItemActions}>
                {task.requires_approval && !task.approved ? (
                  <button
                    type="button"
                    className={css.proactiveMiniButton}
                    disabled={busy}
                    onClick={() => { void post('/v1/rebar/proactive/tasks/approve', { id: task.id, approved: true }) }}
                  >
                    Approve
                  </button>
                ) : null}
                <button
                  type="button"
                  className={css.proactiveMiniButton}
                  disabled={busy || (task.requires_approval && !task.approved)}
                  onClick={() => { void post('/v1/rebar/proactive/tasks/run', { id: task.id }) }}
                >
                  Run now
                </button>
                <button
                  type="button"
                  className={css.proactiveMiniButton}
                  disabled={busy}
                  onClick={() => { void post('/v1/rebar/proactive/tasks/delete', { id: task.id }) }}
                >
                  Delete
                </button>
              </div>
            </div>
          ))}
          {taskOpen ? (
            <form className={css.proactiveTaskForm} onSubmit={saveTask}>
              <label className={css.canvasField}>
                <span>Task name</span>
                <input className={css.boardInput} value={taskName} onChange={(event) => { setTaskName(event.target.value) }} required />
              </label>
              <label className={css.canvasField}>
                <span>Trigger</span>
                <select className={css.boardInput} value={taskTrigger} onChange={(event) => { setTaskTrigger(event.target.value as 'time' | 'record' | 'mcp' | 'api') }}>
                  <option value="time">Schedule</option>
                  <option value="record">Record change</option>
                  <option value="mcp">MCP connection update</option>
                  <option value="api">Manual / API</option>
                </select>
              </label>
              {taskTrigger === 'time' ? (
                <label className={css.canvasField}>
                  <span>Schedule JSON</span>
                  <input className={css.boardInput} value={taskSchedule} onChange={(event) => { setTaskSchedule(event.target.value) }} />
                </label>
              ) : taskTrigger === 'record' ? (
                <label className={css.canvasField}>
                  <span>Record tool</span>
                  <input className={css.boardInput} value={taskTool} onChange={(event) => { setTaskTool(event.target.value) }} />
                </label>
              ) : taskTrigger === 'mcp' ? (
                <label className={css.canvasField}>
                  <span>Connection id</span>
                  <input
                    className={css.boardInput}
                    value={taskConnection}
                    onChange={(event) => { setTaskConnection(event.target.value) }}
                  />
                </label>
              ) : null}
              <label className={css.canvasField}>
                <span>Recipe</span>
                <select className={css.boardInput} value={taskRecipe} onChange={(event) => { setTaskRecipe(event.target.value as 'brief' | 'pipeline' | 'ask') }}>
                  <option value="brief">Build brief</option>
                  <option value="pipeline">Run pipeline</option>
                  <option value="ask">Ask model (reasoning path)</option>
                </select>
              </label>
              {taskRecipe === 'pipeline' ? (
                <label className={css.canvasField}>
                  <span>Pipeline name</span>
                  <input
                    className={css.boardInput}
                    value={taskPipeline}
                    onChange={(event) => { setTaskPipeline(event.target.value) }}
                    required
                  />
                </label>
              ) : taskRecipe === 'ask' ? (
                <label className={css.canvasField}>
                  <span>Prompt</span>
                  <textarea className={css.boardTextarea} rows={2} value={taskPrompt} onChange={(event) => { setTaskPrompt(event.target.value) }} placeholder="e.g. summarize my overdue meetings" required />
                </label>
              ) : null}
              {taskError === '' ? null : <p className={css.inlineError}>{taskError}</p>}
              <button type="submit" className={css.primaryButton} disabled={busy}>Save task</button>
            </form>
          ) : null}
        </div>

        {data.cards.length === 0 ? (
          <div className={css.emptyBlock}>
            <p className={css.emptyText}>
              {data.recording
                ? 'Recording is on. Recurring patterns will appear here after three similar turns.'
                : 'Turn on recording to detect recurring workflows.'}
            </p>
            {data.recording ? null : (
              <button
                type="button"
                className={css.emptyAction}
                disabled={state === null || busy}
                onClick={() => { void post('/v1/rebar/proactive/settings', { record: true }) }}
              >
                Record turns
              </button>
            )}
          </div>
        ) : (
          <div className={css.proactiveList}>
            {data.cards.map(card => (
              <article key={card.id} className={css.proactiveCard}>
                <div className={css.proactiveCardTop}>
                  <div>
                    <h3 className={css.connectionCardTitle}>{stepsText(card)}</h3>
                    <span className={css.proactiveMeta}>
                      {card.count} times · {Math.round(card.success_rate * 100)}% success
                      {card.typical_hour ? ` · around ${card.typical_hour}` : ''}
                      {card.recurrence ? ` · ${card.recurrence}` : ''}
                      {card.last_seen ? ` · last ${dateText(card.last_seen)}` : ''}
                    </span>
                  </div>
                  <span className={css.proactiveBadge}>{card.state}</span>
                </div>
                <div className={css.proactiveActions}>
                  {card.scheduled ? (
                    <span className={css.proactiveMeta}>
                      Scheduled{card.pipeline ? ` · ${card.pipeline}` : ''}
                      {card.schedule?.timezone ? ` · ${card.schedule.timezone}` : ''}
                      {card.last_run ? ` · last run ${dateText(card.last_run)}` : ''}
                    </span>
                  ) : card.approved || card.state === 'approved' ? (
                    <button
                      type="button"
                      className={css.ghostButton}
                      disabled={busy}
                      onClick={() => { void post('/v1/rebar/proactive/schedule', {
                        id: card.id,
                        schedule: { every: 'day', at: DAILY_AT, timezone: LOCAL_ZONE },
                      }) }}
                    >
                      Schedule daily {DAILY_LABEL} · {LOCAL_ZONE}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className={css.ghostButton}
                      disabled={busy}
                      onClick={() => { void post('/v1/rebar/proactive/approve', { id: card.id }) }}
                    >
                      Approve
                    </button>
                  )}
                  {card.pipeline && !card.scheduled ? (
                    <span className={css.proactiveMeta}>Pipeline: {card.pipeline}</span>
                  ) : null}
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </section>
  )
}

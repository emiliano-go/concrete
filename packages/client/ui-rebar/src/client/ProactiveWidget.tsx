/**
 * Proactive overview: brief, tasks, approvals, notifications, quiet hours.
 *
 * Every control is one of the organ's own routes, so the page never invents
 * a state the engine cannot store. Reads and writes go through the dashboard
 * proxy at the same origin; a deployment without the proxy fails here with a
 * readable error rather than a blank panel.
 */
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { ORGAN_ORIGIN, ORGAN_UI_HEADERS } from './organ.ts'
import css from './Pages.module.css'

/** One step of a recurring pattern. */
interface ProactiveStep {
  readonly tool: string
  readonly action: string
}

/** A schedule as the organ stores it; the zone is always resolved. */
interface ProactiveSchedule {
  readonly every?: string
  readonly at?: string
  readonly hours?: number
  readonly cron?: string
  readonly timezone?: string
}

/** A detected workflow the person may approve and schedule. */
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
  readonly schedule?: ProactiveSchedule | null
  readonly typical_hour?: string | null
  readonly recurrence?: string | null
}

/** One cited item in the brief. */
interface BriefItem {
  readonly id: string
  readonly title: string
  readonly detail: string
  readonly date?: string
  readonly source: string
  readonly reason: string
}

/** The brief grouped by what it asks of the reader. */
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

/** A standing task, as the organ serves it with its resolved view. */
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
  readonly schedule?: ProactiveSchedule | null
  readonly timezone?: string
  readonly next_run?: string | null
  readonly due?: boolean
  readonly needs_approval?: boolean
  readonly state?: string
  readonly consecutive_failures?: number
}

/** One coordinator notification. */
interface ProactiveNotification {
  readonly id: string
  readonly title: string
  readonly detail: string
  readonly status: string
  readonly at: string
  readonly read?: boolean
  readonly acknowledged?: boolean
  readonly quiet_until?: string | null
}

/** Quiet hours as stored in the workspace settings. */
interface QuietHours {
  readonly enabled: boolean
  readonly start: string
  readonly end: string
  readonly timezone: string
}

/** What the organ answers for the proactive panel. */
interface ProactiveState {
  readonly mode: 'observe' | 'prepare' | 'act'
  readonly recording: boolean
  readonly cards: readonly ProactiveCard[]
  readonly pipelines: readonly string[]
  readonly journalEntries: number
  readonly tasks: readonly ProactiveTask[]
  readonly brief: Brief
  readonly notifications: readonly ProactiveNotification[]
  readonly notificationsAll?: readonly ProactiveNotification[]
  readonly feedback?: Readonly<Record<string, {
    readonly signal?: string
    readonly category?: string
    readonly at?: string
    readonly until?: string
  }>>
  readonly quietHours?: QuietHours
  readonly quietNow?: boolean
  readonly timezone?: string
  readonly serverTime?: string
  readonly scope?: { readonly kind?: string; readonly user?: string; readonly settings?: string }
  readonly canManage?: boolean
}

/** What a task form is editing: nothing, a new task, or one existing id. */
interface TaskDraft {
  readonly id: string
  readonly name: string
  readonly trigger: 'time' | 'record' | 'mcp' | 'api'
  readonly every: 'day' | 'week' | 'interval_hours'
  readonly at: string
  readonly hours: string
  readonly timezone: string
  readonly tool: string
  readonly connection: string
  readonly recipe: 'brief' | 'pipeline' | 'ask'
  readonly pipeline: string
  readonly prompt: string
  readonly requiresApproval: boolean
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
const DEFAULT_QUIET: QuietHours = {
  enabled: false, start: '22:00', end: '07:00', timezone: LOCAL_ZONE,
}

/** A new-task draft, defaulting to a daily brief at nine in the reader's zone. */
function emptyDraft(): TaskDraft {
  return {
    id: '', name: '', trigger: 'time', every: 'day', at: DAILY_AT, hours: '24',
    timezone: LOCAL_ZONE, tool: 'shopping', connection: '', recipe: 'brief',
    pipeline: '', prompt: '', requiresApproval: false,
  }
}

/** The draft for an existing task, so "Edit" opens the same form filled in. */
function draftOf(task: ProactiveTask): TaskDraft {
  const trigger = task.triggers?.[0] ?? task.trigger
  const schedule = task.schedule ?? {}
  const every = schedule.every === 'week' || schedule.every === 'interval_hours'
    ? schedule.every
    : 'day'
  return {
    ...emptyDraft(),
    id: task.id,
    name: task.name,
    trigger: (trigger.type === 'record' || trigger.type === 'mcp' || trigger.type === 'api'
      ? trigger.type
      : 'time'),
    every,
    at: schedule.at ?? DAILY_AT,
    hours: String(schedule.hours ?? 24),
    timezone: schedule.timezone ?? task.timezone ?? LOCAL_ZONE,
    tool: trigger.tool ?? 'shopping',
    connection: trigger.connection ?? '',
    recipe: task.recipe.kind === 'pipeline' || task.recipe.kind === 'ask'
      ? task.recipe.kind
      : 'brief',
    pipeline: task.recipe.name ?? '',
    prompt: task.recipe.text ?? '',
    requiresApproval: task.requires_approval,
  }
}

/** Read a JSON answer, turning the organ's error shape into a message. */
async function readJson<T>(response: Response): Promise<T> {
  let body: (T & { readonly error?: unknown }) | null = null
  try {
    body = await response.json() as T & { readonly error?: unknown }
  } catch {
    body = null
  }
  if (!response.ok) {
    const raw = body?.error
    const detail = typeof raw === 'string'
      ? raw
      : (raw !== null && typeof raw === 'object' && typeof (raw as { message?: unknown }).message === 'string'
        ? String((raw as { message?: string }).message)
        : '')
    throw new Error(detail === '' ? `the organ answered http ${response.status}` : detail)
  }
  if (body === null) throw new Error('the organ sent no JSON')
  return body
}

/** A sentence that tells a permission refusal from an ordinary failure. */
function describeError(message: string): string {
  if (/403|forbidden|denied|admin|permission/i.test(message)) {
    return `${message} · Your account can read this page but cannot change proactive settings.`
  }
  return message
}

/** Load the whole panel in one read. */
async function loadProactive(): Promise<ProactiveState> {
  return readJson<ProactiveState>(
    await fetch(`${ORGAN_ORIGIN}/v1/rebar/proactive`, { cache: 'no-store', headers: ORGAN_UI_HEADERS }))
}

/** The steps of a pattern as one line. */
function stepsText(card: ProactiveCard): string {
  return card.steps.map(step => `${step.tool}.${step.action}`).join(' → ')
}

/** An instant as a local date and time, or the original text when unparsable. */
function dateText(value: string | null | undefined): string {
  if (value === null || value === undefined || value === '') return ''
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return value
  return new Intl.DateTimeFormat(undefined, {
    month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  }).format(parsed)
}

/** What makes a task fire, in words. */
function triggerText(task: ProactiveTask): string {
  const triggers = task.triggers ?? [task.trigger]
  return triggers.map((trigger) => {
    if (trigger.type === 'record') return `on ${trigger.tool} change`
    if (trigger.type === 'mcp') return `on ${trigger.connection} update`
    if (trigger.type === 'api') return 'manually / API'
    return 'on schedule'
  }).join(' + ')
}

/** A schedule in words, always naming the zone it is a wall clock in. */
function scheduleText(schedule: ProactiveSchedule | null | undefined, fallbackZone?: string): string {
  if (!schedule) return 'no schedule'
  const zone = schedule.timezone ?? fallbackZone ?? LOCAL_ZONE
  if (schedule.cron) return `cron ${schedule.cron} · ${zone}`
  if (schedule.every === 'interval_hours') return `every ${schedule.hours ?? 24}h · ${zone}`
  if (schedule.every === 'week') return `weekly ${schedule.at ?? ''} · ${zone}`.trim()
  if (schedule.at) return `daily ${schedule.at} · ${zone}`
  return `every ${schedule.every ?? 'day'} · ${zone}`
}

/** The state badge for a task, from what the organ resolved. */
function taskState(task: ProactiveTask): string {
  if (task.state) return task.state
  if (task.enabled === false) return 'paused'
  if (task.needs_approval ?? (task.requires_approval && !task.approved)) return 'awaiting approval'
  return 'active'
}

/** The label of the pause/resume control. */
function pauseLabel(task: ProactiveTask): string {
  return task.enabled === false ? 'Resume' : 'Pause'
}

/** Brief rows with feedback controls. */
function BriefRows({
  items,
  feedback,
  canManage,
  busy,
  onFeedback,
}: {
  readonly items: readonly BriefItem[]
  readonly feedback: ProactiveState['feedback']
  readonly canManage: boolean
  readonly busy: boolean
  readonly onFeedback: (item: BriefItem, signal: string) => Promise<void>
}) {
  if (items.length === 0) return <p className={css.proactiveMeta}>Nothing here right now.</p>
  return (
    <div className={css.proactiveBriefList} role="list">
      {items.map((item) => {
        const said = feedback?.[item.id]?.signal ?? ''
        return (
          <div key={item.id} className={css.proactiveBriefItem} role="listitem">
            <div className={css.proactiveBriefMain}>
              <span className={css.connectionCardTitle}>{item.title}</span>
              <span className={css.proactiveMeta}>
                {item.detail}{item.date ? ` · ${dateText(item.date)}` : ''} · {item.reason}
                {said === '' ? '' : ` · you said ${said.replace('_', ' ')}`}
              </span>
            </div>
            <div className={css.proactiveItemActions}>
              <button
                type="button"
                className={css.proactiveMiniButton}
                aria-label={`Mark ${item.title} useful`}
                disabled={!canManage || busy}
                onClick={() => { void onFeedback(item, 'useful') }}
              >
                Useful
              </button>
              <button
                type="button"
                className={css.proactiveMiniButton}
                aria-label={`Mark ${item.title} not useful`}
                disabled={!canManage || busy}
                onClick={() => { void onFeedback(item, 'not_useful') }}
              >
                Not useful
              </button>
              <button
                type="button"
                className={css.proactiveMiniButton}
                aria-label={`Snooze ${item.title} for a day`}
                disabled={!canManage || busy}
                onClick={() => { void onFeedback(item, 'snooze') }}
              >
                Snooze
              </button>
            </div>
          </div>
        )
      })}
    </div>
  )
}

/** Proactive suggestions, brief, tasks, notifications and quiet hours. */
export function ProactiveWidget() {
  const [state, setState] = useState<ProactiveState | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [draft, setDraft] = useState<TaskDraft | null>(null)
  const [taskError, setTaskError] = useState('')
  const [quietDraft, setQuietDraft] = useState<QuietHours | null>(null)
  const [confirmDelete, setConfirmDelete] = useState('')

  const refresh = useCallback(async (): Promise<void> => {
    try {
      setState(await loadProactive())
      setError('')
    } catch (cause) {
      setError(describeError(cause instanceof Error ? cause.message : String(cause)))
    }
  }, [])

  useEffect(() => {
    void refresh()
    const onFocus = (): void => { void refresh() }
    window.addEventListener('focus', onFocus)
    return () => { window.removeEventListener('focus', onFocus) }
  }, [refresh])

  /** One write; every route answers the whole panel again. */
  const post = useCallback(async (path: string, body: Record<string, unknown>): Promise<boolean> => {
    setBusy(true)
    setError('')
    try {
      const response = await fetch(`${ORGAN_ORIGIN}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...ORGAN_UI_HEADERS },
        body: JSON.stringify(body),
      })
      setState(await readJson<ProactiveState>(response))
      return true
    } catch (cause) {
      setError(describeError(cause instanceof Error ? cause.message : String(cause)))
      return false
    } finally {
      setBusy(false)
    }
  }, [])

  const data = state ?? EMPTY
  const brief = data.brief ?? EMPTY_BRIEF
  const tasks = data.tasks ?? []
  const cards = data.cards ?? []
  const notifications = data.notifications ?? []
  const held = (data.notificationsAll ?? []).filter(note =>
    note.read !== true && note.quiet_until !== null && note.quiet_until !== undefined
    && !notifications.some(visible => visible.id === note.id))
  const canManage = data.canManage !== false
  const quiet = quietDraft ?? data.quietHours ?? DEFAULT_QUIET
  const loading = state === null && error === ''
  const zone = data.timezone ?? LOCAL_ZONE

  const saveTask = async (event: FormEvent): Promise<void> => {
    event.preventDefault()
    if (draft === null) return
    setTaskError('')
    const schedule: ProactiveSchedule = draft.every === 'interval_hours'
      ? { every: 'interval_hours', hours: Number(draft.hours) || 24, timezone: draft.timezone }
      : { every: draft.every, at: draft.at, timezone: draft.timezone }
    const trigger = draft.trigger === 'time'
      ? { type: 'time', schedule }
      : draft.trigger === 'record'
        ? { type: 'record', tool: draft.tool }
        : draft.trigger === 'mcp'
          ? { type: 'mcp', connection: draft.connection }
          : { type: 'api' }
    const recipe = draft.recipe === 'brief'
      ? { kind: 'brief' }
      : draft.recipe === 'pipeline'
        ? { kind: 'pipeline', name: draft.pipeline }
        : { kind: 'ask', text: draft.prompt, requires_approval: true }
    const body: Record<string, unknown> = {
      name: draft.name, trigger, recipe,
      requires_approval: draft.requiresApproval,
    }
    if (draft.id !== '') body.id = draft.id
    setBusy(true)
    try {
      const response = await fetch(`${ORGAN_ORIGIN}/v1/rebar/proactive/tasks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...ORGAN_UI_HEADERS },
        body: JSON.stringify(body),
      })
      setState(await readJson<ProactiveState>(response))
      setDraft(null)
    } catch (cause) {
      setTaskError(describeError(cause instanceof Error ? cause.message : String(cause)))
    } finally {
      setBusy(false)
    }
  }

  const saveQuiet = async (): Promise<void> => {
    // Keep the edit when the write is refused: dropping it would put the old
    // value back under the error and lose what the reader typed.
    if (await post('/v1/rebar/proactive/settings', { quiet_hours: quiet })) setQuietDraft(null)
  }

  const sendFeedback = useCallback(async (item: BriefItem, signal: string): Promise<void> => {
    await post('/v1/rebar/proactive/feedback', {
      item_id: item.id, signal, category: item.reason,
    })
  }, [post])

  const removeTask = async (task: ProactiveTask): Promise<void> => {
    if (confirmDelete !== task.id) {
      setConfirmDelete(task.id)
      return
    }
    setConfirmDelete('')
    await post('/v1/rebar/proactive/tasks/delete', { id: task.id })
  }

  return (
    <section className={css.block} aria-labelledby="proactive-heading" aria-busy={busy || loading}>
      <div className={css.blockHead}>
        <h2 className={css.h2} id="proactive-heading">Proactive</h2>
        <span className={css.blockCount}>
          {data.mode} · {notifications.length} waiting · {tasks.length} tasks
        </span>
      </div>
      <div className={css.panel}>
        {loading ? (
          <p className={css.proactiveMeta} role="status" aria-live="polite">
            Loading proactive activity…
          </p>
        ) : null}
        {error === '' ? null : (
          <div className={css.proactiveControls}>
            <p className={css.inlineError} role="alert">{error}</p>
            <button
              type="button"
              className={css.ghostButton}
              disabled={busy}
              onClick={() => { void refresh() }}
            >
              Try again
            </button>
          </div>
        )}

        <div className={css.proactiveControls}>
          <label className={css.proactiveControl}>
            <span>Mode</span>
            <select
              className={css.boardInput}
              aria-label="Proactive mode"
              disabled={state === null || busy || !canManage}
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
            aria-pressed={data.recording}
            disabled={state === null || busy || !canManage}
            onClick={() => { void post('/v1/rebar/proactive/settings', { record: !data.recording }) }}
          >
            {data.recording ? 'Recording on' : 'Record turns'}
          </button>
          <button
            type="button"
            className={css.ghostButton}
            disabled={state === null || busy || !canManage}
            onClick={() => { void post('/v1/rebar/proactive/tick', {}) }}
          >
            Run tick
          </button>
          <span className={css.proactiveFootnote}>
            {data.journalEntries} journal entries · {zone}
          </span>
        </div>

        {canManage ? null : (
          <p className={css.proactiveMeta} role="status">
            Your account can read this page but cannot change proactive settings.
          </p>
        )}
        <p className={css.proactiveMeta}>
          Personal workspace{data.scope?.user ? ` · ${data.scope.user}` : ''}
          {data.scope?.settings === 'organisation' ? ' · organisation settings' : ' · workspace settings'}
        </p>

        <fieldset className={css.proactiveTasksSection}>
          <legend className={css.proactiveBriefTitle}>
            Quiet hours{data.quietNow ? ' · quiet now' : ''}
          </legend>
          <label className={css.proactiveControl}>
            <input
              type="checkbox"
              checked={quiet.enabled}
              disabled={busy || !canManage}
              onChange={(event) => { setQuietDraft({ ...quiet, enabled: event.target.checked }) }}
            />
            <span>Hold non-urgent notifications</span>
          </label>
          <div className={css.proactiveControls}>
            <label className={css.proactiveControl}>
              <span>From</span>
              <input
                type="time"
                className={css.boardInput}
                value={quiet.start}
                disabled={busy || !canManage}
                onChange={(event) => { setQuietDraft({ ...quiet, start: event.target.value }) }}
              />
            </label>
            <label className={css.proactiveControl}>
              <span>To</span>
              <input
                type="time"
                className={css.boardInput}
                value={quiet.end}
                disabled={busy || !canManage}
                onChange={(event) => { setQuietDraft({ ...quiet, end: event.target.value }) }}
              />
            </label>
            <label className={css.proactiveControl}>
              <span>Zone</span>
              <input
                className={css.boardInput}
                value={quiet.timezone}
                disabled={busy || !canManage}
                onChange={(event) => { setQuietDraft({ ...quiet, timezone: event.target.value }) }}
              />
            </label>
            <button
              type="button"
              className={css.ghostButton}
              disabled={busy || !canManage}
              onClick={() => { void saveQuiet() }}
            >
              Save quiet hours
            </button>
          </div>
          <p className={css.proactiveMeta}>
            Approval requests always come through; a held note appears once the window ends.
          </p>
        </fieldset>

        <div className={css.proactiveBriefSection}>
          <div className={css.proactiveTasksHead}>
            <h3 className={css.proactiveBriefTitle}>
              Notifications ({notifications.length})
            </h3>
            {notifications.length > 0 ? (
              <button
                type="button"
                className={css.proactiveMiniButton}
                disabled={busy || !canManage}
                onClick={() => { void post('/v1/rebar/proactive/notifications/ack', {}) }}
              >
                Acknowledge all
              </button>
            ) : null}
          </div>
          {data.quietNow && held.length > 0 ? (
            <p className={css.proactiveMeta}>
              {held.length} notification{held.length === 1 ? '' : 's'} held for quiet hours until{' '}
              {dateText(held[0]?.quiet_until ?? '')}.
            </p>
          ) : null}
          {notifications.length === 0 ? (
            <p className={css.proactiveMeta}>
              {data.quietNow ? 'Quiet hours are on; nothing needs you right now.' : 'No unread notifications.'}
            </p>
          ) : (
            <div className={css.proactiveBriefList} role="list">
              {notifications.map(note => (
                <div key={note.id} className={css.proactiveBriefItem} role="listitem">
                  <div className={css.proactiveBriefMain}>
                    <span className={css.connectionCardTitle}>{note.title}</span>
                    <span className={css.proactiveMeta}>
                      {note.detail}{note.detail ? ' · ' : ''}{note.status} · {dateText(note.at)}
                    </span>
                  </div>
                  <div className={css.proactiveItemActions}>
                    <button
                      type="button"
                      className={css.proactiveMiniButton}
                      aria-label={`Mark ${note.title} read`}
                      disabled={busy || !canManage}
                      onClick={() => { void post('/v1/rebar/proactive/notifications/read', { ids: [note.id] }) }}
                    >
                      Mark read
                    </button>
                    <button
                      type="button"
                      className={css.proactiveMiniButton}
                      aria-label={`Acknowledge ${note.title}`}
                      disabled={busy || !canManage}
                      onClick={() => { void post('/v1/rebar/proactive/notifications/ack', { id: note.id }) }}
                    >
                      Ack
                    </button>
                    <button
                      type="button"
                      className={css.proactiveMiniButton}
                      aria-label={`Dismiss ${note.title}`}
                      disabled={busy || !canManage}
                      onClick={() => { void post('/v1/rebar/proactive/notifications/ack', { id: note.id, dismiss: true }) }}
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {brief.sections.needs_attention.length === 0 && brief.sections.upcoming.length === 0
          && brief.sections.waiting.length === 0 ? (
            <p className={css.proactiveMeta}>The brief is clear: nothing needs attention or is coming up.</p>
          ) : (
            <div className={css.proactiveBrief}>
              <div className={css.proactiveBriefSection}>
                <h3 className={css.proactiveBriefTitle}>Needs attention</h3>
                <BriefRows
                  items={brief.sections.needs_attention}
                  feedback={data.feedback}
                  canManage={canManage}
                  busy={busy}
                  onFeedback={sendFeedback}
                />
              </div>
              <div className={css.proactiveBriefSection}>
                <h3 className={css.proactiveBriefTitle}>Upcoming</h3>
                <BriefRows
                  items={brief.sections.upcoming}
                  feedback={data.feedback}
                  canManage={canManage}
                  busy={busy}
                  onFeedback={sendFeedback}
                />
              </div>
              <div className={css.proactiveBriefSection}>
                <h3 className={css.proactiveBriefTitle}>Waiting on you</h3>
                <BriefRows
                  items={brief.sections.waiting}
                  feedback={data.feedback}
                  canManage={canManage}
                  busy={busy}
                  onFeedback={sendFeedback}
                />
              </div>
            </div>
          )}

        <div className={css.proactiveTasksSection}>
          <div className={css.proactiveTasksHead}>
            <h3 className={css.proactiveBriefTitle}>Scheduled &amp; event tasks</h3>
            <button
              type="button"
              className={css.proactiveMiniButton}
              disabled={!canManage}
              onClick={() => { setDraft(draft === null ? emptyDraft() : null); setTaskError('') }}
            >
              {draft === null ? 'New task' : 'Cancel form'}
            </button>
          </div>
          {tasks.length === 0 && draft === null ? (
            <p className={css.proactiveMeta}>No proactive tasks yet. Create one to run a brief or a pipeline on a schedule.</p>
          ) : null}
          {tasks.map(task => (
            <div key={task.id} className={css.proactiveTaskRow}>
              <div className={css.proactiveBriefMain}>
                <span className={css.connectionCardTitle}>{task.name}</span>
                <span className={css.proactiveMeta}>
                  {triggerText(task)} · {scheduleText(task.schedule, task.timezone)}
                  {task.recipe.kind ? ` · ${task.recipe.kind}` : ''}
                </span>
                <span className={css.proactiveMeta}>
                  {taskState(task)}
                  {task.next_run ? ` · next ${dateText(task.next_run)}` : ''}
                  {task.due ? ' · due now' : ''}
                  {task.last_status ? ` · last ${task.last_status}` : ''}
                </span>
                {task.paused_reason ? <span className={css.proactiveMeta}>{task.paused_reason}</span> : null}
                {task.last_answer ? <span className={css.proactiveMeta}>{task.last_answer}</span> : null}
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
                    aria-label={`Approve ${task.name}`}
                    disabled={busy || !canManage}
                    onClick={() => { void post('/v1/rebar/proactive/tasks/approve', { id: task.id, approved: true }) }}
                  >
                    Approve
                  </button>
                ) : null}
                {task.requires_approval && task.approved ? (
                  <button
                    type="button"
                    className={css.proactiveMiniButton}
                    aria-label={`Revoke approval for ${task.name}`}
                    disabled={busy || !canManage}
                    onClick={() => { void post('/v1/rebar/proactive/tasks/approve', { id: task.id, approved: false }) }}
                  >
                    Revoke
                  </button>
                ) : null}
                <button
                  type="button"
                  className={css.proactiveMiniButton}
                  aria-label={`Run ${task.name} now`}
                  disabled={busy || !canManage || (task.requires_approval && !task.approved)}
                  onClick={() => { void post('/v1/rebar/proactive/tasks/run', { id: task.id }) }}
                >
                  Run now
                </button>
                <button
                  type="button"
                  className={css.proactiveMiniButton}
                  aria-label={`${pauseLabel(task)} ${task.name}`}
                  disabled={busy || !canManage}
                  onClick={() => { void post('/v1/rebar/proactive/tasks/cancel', { id: task.id, enabled: task.enabled === false }) }}
                >
                  {pauseLabel(task)}
                </button>
                <button
                  type="button"
                  className={css.proactiveMiniButton}
                  aria-label={`Edit ${task.name}`}
                  disabled={busy || !canManage}
                  onClick={() => { setDraft(draftOf(task)); setTaskError('') }}
                >
                  Edit
                </button>
                <button
                  type="button"
                  className={css.proactiveMiniButton}
                  aria-label={confirmDelete === task.id ? `Confirm delete ${task.name}` : `Delete ${task.name}`}
                  disabled={busy || !canManage}
                  onClick={() => { void removeTask(task) }}
                >
                  {confirmDelete === task.id ? 'Confirm delete' : 'Delete'}
                </button>
              </div>
            </div>
          ))}
          {draft === null ? null : (
            <form onSubmit={(event) => { void saveTask(event) }}>
              <fieldset className={css.proactiveTaskForm}>
                <legend className={css.proactiveBriefTitle}>
                  {draft.id === '' ? 'New proactive task' : `Edit task ${draft.id}`}
                </legend>
                <label className={css.canvasField}>
                  <span>Task name</span>
                  <input
                    className={css.boardInput}
                    value={draft.name}
                    onChange={(event) => { setDraft({ ...draft, name: event.target.value }) }}
                    required
                  />
                </label>
                <label className={css.canvasField}>
                  <span>Trigger</span>
                  <select
                    className={css.boardInput}
                    value={draft.trigger}
                    onChange={(event) => { setDraft({ ...draft, trigger: event.target.value as TaskDraft['trigger'] }) }}
                  >
                    <option value="time">Schedule</option>
                    <option value="record">Record change</option>
                    <option value="mcp">MCP connection update</option>
                    <option value="api">Manual / API</option>
                  </select>
                </label>
                {draft.trigger === 'time' ? (
                  <>
                    <label className={css.canvasField}>
                      <span>Repeat</span>
                      <select
                        className={css.boardInput}
                        value={draft.every}
                        onChange={(event) => { setDraft({ ...draft, every: event.target.value as TaskDraft['every'] }) }}
                      >
                        <option value="day">Every day</option>
                        <option value="week">Every week</option>
                        <option value="interval_hours">Every few hours</option>
                      </select>
                    </label>
                    {draft.every === 'interval_hours' ? (
                      <label className={css.canvasField}>
                        <span>Hours between runs</span>
                        <input
                          className={css.boardInput}
                          inputMode="numeric"
                          value={draft.hours}
                          onChange={(event) => { setDraft({ ...draft, hours: event.target.value }) }}
                        />
                      </label>
                    ) : (
                      <label className={css.canvasField}>
                        <span>At (HH:MM)</span>
                        <input
                          type="time"
                          className={css.boardInput}
                          value={draft.at}
                          onChange={(event) => { setDraft({ ...draft, at: event.target.value }) }}
                        />
                      </label>
                    )}
                    <label className={css.canvasField}>
                      <span>Timezone</span>
                      <input
                        className={css.boardInput}
                        value={draft.timezone}
                        onChange={(event) => { setDraft({ ...draft, timezone: event.target.value }) }}
                      />
                    </label>
                  </>
                ) : draft.trigger === 'record' ? (
                  <label className={css.canvasField}>
                    <span>Record tool</span>
                    <input
                      className={css.boardInput}
                      value={draft.tool}
                      onChange={(event) => { setDraft({ ...draft, tool: event.target.value }) }}
                    />
                  </label>
                ) : draft.trigger === 'mcp' ? (
                  <label className={css.canvasField}>
                    <span>Connection id</span>
                    <input
                      className={css.boardInput}
                      value={draft.connection}
                      onChange={(event) => { setDraft({ ...draft, connection: event.target.value }) }}
                    />
                  </label>
                ) : null}
                <label className={css.canvasField}>
                  <span>Recipe</span>
                  <select
                    className={css.boardInput}
                    value={draft.recipe}
                    onChange={(event) => { setDraft({ ...draft, recipe: event.target.value as TaskDraft['recipe'] }) }}
                  >
                    <option value="brief">Build brief</option>
                    <option value="pipeline">Run pipeline</option>
                    <option value="ask">Ask model (reasoning path)</option>
                  </select>
                </label>
                {draft.recipe === 'pipeline' ? (
                  <label className={css.canvasField}>
                    <span>Pipeline name</span>
                    <input
                      className={css.boardInput}
                      value={draft.pipeline}
                      onChange={(event) => { setDraft({ ...draft, pipeline: event.target.value }) }}
                      required
                    />
                  </label>
                ) : draft.recipe === 'ask' ? (
                  <label className={css.canvasField}>
                    <span>Prompt</span>
                    <textarea
                      className={css.boardTextarea}
                      rows={2}
                      value={draft.prompt}
                      onChange={(event) => { setDraft({ ...draft, prompt: event.target.value }) }}
                      placeholder="e.g. summarize my overdue meetings"
                      required
                    />
                  </label>
                ) : null}
                <label className={css.proactiveControl}>
                  <input
                    type="checkbox"
                    checked={draft.requiresApproval}
                    onChange={(event) => { setDraft({ ...draft, requiresApproval: event.target.checked }) }}
                  />
                  <span>Require approval before each run</span>
                </label>
                {taskError === '' ? null : <p className={css.inlineError} role="alert">{taskError}</p>}
                <button type="submit" className={css.primaryButton} disabled={busy}>
                  {draft.id === '' ? 'Create task' : 'Save task'}
                </button>
              </fieldset>
            </form>
          )}
        </div>

        {cards.length === 0 ? (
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
                disabled={state === null || busy || !canManage}
                onClick={() => { void post('/v1/rebar/proactive/settings', { record: true }) }}
              >
                Record turns
              </button>
            )}
          </div>
        ) : (
          <div className={css.proactiveList}>
            {cards.map(card => (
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
                      {` · ${scheduleText(card.schedule)}`}
                      {card.last_run ? ` · last run ${dateText(card.last_run)}` : ''}
                    </span>
                  ) : card.approved || card.state === 'approved' ? (
                    <button
                      type="button"
                      className={css.ghostButton}
                      disabled={busy || !canManage}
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
                      disabled={busy || !canManage}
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

/**
 * The overview: a Personal BI cockpit for today's agenda, personal metrics,
 * tracked spending/tasks, proactive briefs, and quick-ask entry points.
 *
 * Every figure comes straight from the Host and organ sources — nothing is
 * invented or passed through a model on load. Layout visibility, ordering,
 * and above/below-the-fold placement persist in `localStorage`.
 */
import { useCallback, useMemo, useState, type ReactNode } from 'react'
import {
  IconClockOutlineRegular, IconDataOutlineRegular, IconDatabaseOutlineRegular, IconPluginPinwheelOutlineRegular,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import { toolName, words } from './labels.ts'
import { CODE_GROUP_TITLE, CODE_TOOLS } from './codeTools.ts'
import { MATH_GROUP_TITLE, MATH_TOOLS } from './mathTools.ts'
import type { OrganMemory, OrganTool } from './organ.ts'
import { sendDraft } from './pagesBridge.ts'
import { closePage, openPage, type RebarRoute } from './pagesRoute.ts'
import { TOOL_PICKER, usePref } from './prefs.ts'
import { useSource, type SourceState } from './sources.ts'
import { DASHBOARD_WIDGETS } from './dashboardWidgets.tsx'
import { PersonalOcrCard } from './PersonalOcrCard.tsx'
import {
  loadDashboardLayout,
  moveWidget,
  resetDashboardLayout,
  saveDashboardLayout,
  toggleWidgetVisibility,
  toggleWidgetZone,
  type DashboardLayout,
  type DashboardWidgetConfig,
  type DashboardWidgetId,
  type DashboardZone,
} from './dashboardLayout.ts'
import css from './Pages.module.css'

/** One thing on today's list. */
interface Pending {
  readonly key: string
  readonly clock: string
  readonly text: string
  readonly tag: string
  readonly trail: string
}

/** A surface, and where its page lives. */
interface Tile {
  readonly name: string
  readonly route: RebarRoute
  readonly source: string
  readonly icon: ReactNode
  /** What the count counts, when it is not records. */
  readonly unit?: 'tool'
}

/** One quick-ask spotlight prompt. */
interface SpotlightPrompt {
  readonly id: string
  readonly prompt: string
  readonly category: string
}

/** One row in the personal spending or tracked-records breakdown. */
interface BreakdownRow {
  readonly name: string
  readonly label: string
  readonly count: number
  readonly amount: number | null
  readonly share: number
}

/** The doors for local surfaces and connected tools. */
const TILES: readonly Tile[] = [
  { name: 'Tools', source: 'records', unit: 'tool', route: { kind: 'tools' }, icon: <IconDatabaseOutlineRegular size={16} /> },
  { name: 'Calendar', source: 'schedule', route: { kind: 'calendar' }, icon: <IconClockOutlineRegular size={16} /> },
  { name: 'Models', source: 'models', route: { kind: 'native', page: 'models' }, icon: <IconDataOutlineRegular size={16} /> },
  { name: 'Plugins', source: 'plugins', route: { kind: 'native', page: 'plugins' }, icon: <IconPluginPinwheelOutlineRegular size={16} /> },
]

/** High-signal quick-ask prompts for the Spotlight launcher. */
const SPOTLIGHT_PROMPTS: readonly SpotlightPrompt[] = [
  { id: 'spend', prompt: 'How much did I spend this month?', category: 'Spending' },
  { id: 'due', prompt: "What's due this week?", category: 'Schedule' },
  { id: 'docs', prompt: 'Search my documents', category: 'Knowledge' },
  { id: 'disk', prompt: 'Check disk space', category: 'System' },
]

/** States the Host has already finished with, so they are not pending. */
const SETTLED = /done|complete|cancel|skip|closed|failed/i

/** Tracked tables that hold tasks or reminders. */
const TASK_TABLE = /^(tasks?|todos?|reminders?|checklist|action_items?)$/i

/** Format a number with up to 2 decimals. */
const NUMBER_FMT = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 })

/** Format a monetary figure cleanly with two decimal places. */
function formatMoney(value: number): string {
  return `$${new Intl.NumberFormat(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value)}`
}

/** Two digits, always. */
function pad(value: number): string {
  return value < 10 ? `0${value}` : String(value)
}

/** The day and clock an instant falls on, in the reader's own zone. */
function place(instant: unknown): { readonly day: string; readonly clock: string } | null {
  if (typeof instant !== 'string' && typeof instant !== 'number') return null
  const at = new Date(instant)
  if (Number.isNaN(at.getTime())) return null
  return {
    day: `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`,
    clock: `${pad(at.getHours())}:${pad(at.getMinutes())}`,
  }
}

/** Today, in the reader's own clock. */
function readToday(): { readonly day: string; readonly phrase: string } {
  const now = new Date()
  return {
    day: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
    phrase: new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long' }).format(now),
  }
}

/** Extract valid OrganTool tables from the records source. */
function asTools(rows: readonly unknown[]): readonly OrganTool[] {
  const tools: OrganTool[] = []
  for (const row of rows) {
    if (typeof row !== 'object' || row === null) continue
    const table = row as Partial<OrganTool>
    if (typeof table.name !== 'string' || !Array.isArray(table.records)) continue
    tools.push({
      name: table.name,
      fields: Array.isArray(table.fields) ? table.fields : [],
      actions: Array.isArray(table.actions) ? table.actions : [],
      count: typeof table.count === 'number' ? table.count : table.records.length,
      money: typeof table.money === 'object' && table.money !== null ? table.money : {},
      records: table.records,
    })
  }
  return tools
}

/** Extract OrganMemory from the memory source. */
function asMemory(rows: readonly unknown[]): OrganMemory | null {
  const first = rows[0]
  if (typeof first !== 'object' || first === null) return null
  const answer = first as Partial<OrganMemory>
  if (!Array.isArray(answer.items)) return null
  return {
    store: answer.store ?? '',
    user: answer.user ?? '',
    total: answer.total ?? 0,
    past: answer.past ?? 0,
    classes: answer.classes ?? {},
    items: answer.items,
    error: answer.error ?? '',
  }
}

/** The Host's schedule records that are still open today. */
function fromSchedule(rows: readonly unknown[], day: string): Pending[] {
  const found: Pending[] = []
  rows.forEach((row, index) => {
    if (typeof row !== 'object' || row === null) return
    const record = row as {
      readonly id?: unknown
      readonly title?: unknown
      readonly kind?: unknown
      readonly status?: unknown
      readonly scheduledAt?: unknown
    }
    const at = place(record.scheduledAt)
    if (at === null || at.day !== day) return
    const status = typeof record.status === 'string' ? record.status : ''
    if (SETTLED.test(status)) return
    const named = typeof record.title === 'string' && record.title !== ''
    found.push({
      key: `schedule-${typeof record.id === 'string' ? record.id : index}`,
      clock: at.clock,
      text: named ? record.title as string : 'Untitled reminder',
      tag: typeof record.kind === 'string' ? record.kind : 'reminder',
      trail: status,
    })
  })
  return found
}

/** The meetings the organ holds today. */
function fromMeetings(rows: readonly unknown[], day: string): Pending[] {
  const found: Pending[] = []
  rows.forEach((row, index) => {
    if (typeof row !== 'object' || row === null) return
    const record = row as {
      readonly id?: unknown
      readonly title?: unknown
      readonly date?: unknown
      readonly time?: unknown
      readonly who?: unknown
    }
    if (typeof record.date !== 'string' || !record.date.startsWith(day)) return
    const named = typeof record.title === 'string' && record.title !== ''
    found.push({
      key: `meeting-${typeof record.id === 'string' ? record.id : index}`,
      clock: typeof record.time === 'string' ? record.time.slice(0, 5) : '',
      text: named ? record.title as string : 'Meeting',
      tag: 'meeting',
      trail: typeof record.who === 'string' ? record.who : '',
    })
  })
  return found
}

/** One list out of two stores: by the clock, then by the words. */
function ordered(items: readonly Pending[]): Pending[] {
  const seen = new Set<string>()
  const kept: Pending[] = []
  for (const item of items) {
    const key = `${item.clock}|${item.text}|${item.trail}`
    if (seen.has(key)) continue
    seen.add(key)
    kept.push(item)
  }
  kept.sort((left, right) => {
    if (left.clock !== right.clock) return left.clock < right.clock ? -1 : 1
    return left.text.localeCompare(right.text)
  })
  return kept
}

/** One thing that has not happened yet. */
interface Upcoming {
  readonly key: string
  readonly clock: string
  readonly text: string
  readonly tag: string
  readonly kind: 'meeting' | 'reminder'
  readonly stamp: string
}

/** How a day reads when it is not today. */
function dayLabel(day: string, todayDay: string): string {
  const at = new Date(`${day}T00:00:00`)
  const base = new Date(`${todayDay}T00:00:00`)
  const shift = Math.round((at.getTime() - base.getTime()) / 86_400_000)
  if (shift === 1) return 'tomorrow'
  if (shift > 1 && shift < 7) {
    const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'short' }).format(at)
    const number = new Intl.DateTimeFormat(undefined, { day: 'numeric' }).format(at)
    return `${weekday} ${number}`
  }
  return new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' }).format(at)
}

/** What comes after today, soonest first. */
function upcoming(
  schedule: readonly unknown[],
  meetings: readonly unknown[],
  todayDay: string,
  limit: number,
): Upcoming[] {
  const found: Upcoming[] = []
  schedule.forEach((row, index) => {
    if (typeof row !== 'object' || row === null) return
    const record = row as {
      readonly id?: unknown
      readonly title?: unknown
      readonly status?: unknown
      readonly scheduledAt?: unknown
    }
    const at = place(record.scheduledAt)
    if (at === null || at.day <= todayDay) return
    const status = typeof record.status === 'string' ? record.status : ''
    if (SETTLED.test(status)) return
    found.push({
      key: `next-schedule-${typeof record.id === 'string' ? record.id : index}`,
      clock: at.clock,
      text: typeof record.title === 'string' && record.title !== '' ? record.title : 'Untitled reminder',
      tag: dayLabel(at.day, todayDay),
      kind: 'reminder',
      stamp: `${at.day} ${at.clock}`,
    })
  })
  meetings.forEach((row, index) => {
    if (typeof row !== 'object' || row === null) return
    const record = row as {
      readonly id?: unknown
      readonly title?: unknown
      readonly date?: unknown
      readonly time?: unknown
      readonly who?: unknown
    }
    if (typeof record.date !== 'string') return
    const day = record.date.slice(0, 10)
    if (day <= todayDay) return
    const clock = typeof record.time === 'string' ? record.time.slice(0, 5) : ''
    found.push({
      key: `next-meeting-${typeof record.id === 'string' ? record.id : index}`,
      clock,
      text: typeof record.title === 'string' && record.title !== '' ? record.title : 'Meeting',
      tag: dayLabel(day, todayDay),
      kind: 'meeting',
      stamp: `${day} ${clock}`,
    })
  })
  const seen = new Set<string>()
  const kept: Upcoming[] = []
  for (const item of found) {
    const key = `${item.stamp}|${item.text}`
    if (seen.has(key)) continue
    seen.add(key)
    kept.push(item)
  }
  kept.sort((left, right) => {
    if (left.stamp !== right.stamp) return left.stamp < right.stamp ? -1 : 1
    return left.text.localeCompare(right.text)
  })
  return kept.slice(0, limit)
}

/** Count open schedule reminders + open rows in tracked task tables. */
function countOpenTasks(scheduleRows: readonly unknown[], tools: readonly OrganTool[]): number {
  let count = 0
  for (const row of scheduleRows) {
    if (typeof row !== 'object' || row === null) continue
    const record = row as { readonly status?: unknown; readonly scheduledAt?: unknown }
    if (place(record.scheduledAt) === null) continue
    const status = typeof record.status === 'string' ? record.status : ''
    if (!SETTLED.test(status)) count += 1
  }
  for (const table of tools) {
    if (!TASK_TABLE.test(table.name)) continue
    for (const row of table.records) {
      if (typeof row !== 'object' || row === null) continue
      const record = row as Record<string, unknown>
      if (record.done === true || record.completed === true) continue
      const status = typeof record.status === 'string' ? record.status : ''
      if (SETTLED.test(status)) continue
      count += 1
    }
  }
  return count
}

/** Summarise spending tables (those with money totals) and top tracked tables. */
function computeBreakdown(tools: readonly OrganTool[]): {
  readonly spendingTotal: number
  readonly spendingEntries: number
  readonly spendingTool: string | null
  readonly hasMoney: boolean
  readonly rows: readonly BreakdownRow[]
} {
  const monetary: Array<{ name: string; label: string; count: number; amount: number }> = []
  let spendingTotal = 0
  let spendingEntries = 0
  for (const table of tools) {
    const sum = Object.values(table.money).reduce((acc, val) => acc + (Number.isFinite(val) ? val : 0), 0)
    if (sum > 0) {
      monetary.push({ name: table.name, label: toolName(table.name), count: table.count, amount: sum })
      spendingTotal += sum
      spendingEntries += table.count
    }
  }
  if (monetary.length > 0) {
    monetary.sort((a, b) => b.amount - a.amount)
    const maxAmount = monetary[0]?.amount ?? 1
    return {
      spendingTotal,
      spendingEntries,
      spendingTool: monetary[0]?.name ?? null,
      hasMoney: true,
      rows: monetary.slice(0, 5).map(entry => ({
        name: entry.name,
        label: entry.label,
        count: entry.count,
        amount: entry.amount,
        share: Math.max(6, Math.round((entry.amount / maxAmount) * 100)),
      })),
    }
  }
  const populated = tools.filter(table => table.count > 0).sort((a, b) => b.count - a.count)
  const maxCount = populated[0]?.count ?? 1
  return {
    spendingTotal: 0,
    spendingEntries: 0,
    spendingTool: null,
    hasMoney: false,
    rows: populated.slice(0, 5).map(table => ({
      name: table.name,
      label: toolName(table.name),
      count: table.count,
      amount: null,
      share: Math.max(8, Math.round((table.count / maxCount) * 100)),
    })),
  }
}

/** What a tile's badge says. */
function countOf(status: string, count: number, unit?: 'tool'): string {
  if (status === 'error') return 'no answer'
  if (status !== 'ready') return 'reading'
  const one = unit === 'tool' ? '1 tool' : '1 entry'
  const many = unit === 'tool' ? `${count} tools` : `${count} entries`
  return count === 1 ? one : many
}

/** One line saying what could not be read, when anything could not. */
function troubleOf(states: readonly SourceState[]): string {
  const reasons = new Set<string>()
  for (const state of states) {
    if (state.status === 'error') reasons.add(state.reason)
    if (state.status === 'waiting') reasons.add('the Host has not offered its data yet')
  }
  if (reasons.size === 0) return ''
  return `Not everything could be read: ${[...reasons].join('; ')}.`
}

/** What the block's count says. */
function markOf(count: number): string {
  if (count === 0) return 'nothing scheduled'
  if (count === 1) return '1 item'
  return `${count} items`
}

/** Where an entry came from, and who it is with. */
function tagOf(item: Pending): string {
  if (item.trail === '') return item.tag
  return `${item.tag} · ${item.trail}`
}

/** Put a prompt in the composer and return to chat. */
function launchPrompt(prompt: string): void {
  if (sendDraft(prompt)) closePage()
}

/** Put the first words of a reminder in the composer. */
function askForReminder(): void {
  launchPrompt('Remind me to ')
}

/** Today's list, or the empty state with the one action that fills it. */
function PendingList({ items }: { readonly items: readonly Pending[] }) {
  if (items.length === 0) {
    return (
      <div className={css.emptyBlock}>
        <p className={css.emptyText}>Nothing is pending today.</p>
        <button type="button" className={css.emptyAction} onClick={askForReminder}>
          Ask for a reminder
        </button>
      </div>
    )
  }
  return (
    <ul className={css.rows}>
      {items.map(item => (
        <li key={item.key} className={`${css.row} ${css.actionableRow}`}>
          <span className={css.rowWhen}>{item.clock === '' ? 'all day' : item.clock}</span>
          <span className={css.rowMain}>{item.text}</span>
          <span className={css.rowTag}>{tagOf(item)}</span>
          <button
            type="button"
            className={css.rowActionBtn}
            onClick={() => { launchPrompt(`Help me with: ${item.text}`) }}
            aria-label={`Ask about ${item.text}`}
          >
            Ask
          </button>
        </li>
      ))}
    </ul>
  )
}

/** One surface door row. */
function Tile({ tile }: { readonly tile: Tile }) {
  const { rows, status } = useSource(tile.source)
  return (
    <button type="button" className={css.door} onClick={() => { openPage(tile.route) }}>
      <span className={css.doorIcon} aria-hidden="true">{tile.icon}</span>
      <span className={css.doorText}>
        <span className={css.doorName}>{tile.name}</span>
      </span>
      <span className={css.doorCount}>{countOf(status, rows.length, tile.unit)}</span>
      <span className={css.doorArrow} aria-hidden="true">
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
          <path
            d="M3.5 1.5 7 5l-3.5 3.5"
            stroke="currentColor"
            strokeWidth="1.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
    </button>
  )
}

/** Inline slide-down customization drawer for toggling, ordering, and pinning modules. */
function DashboardCustomizer({
  layout,
  onToggleVisibility,
  onMove,
  onToggleZone,
  onReset,
  onClose,
}: {
  readonly layout: DashboardLayout
  readonly onToggleVisibility: (id: DashboardWidgetId) => void
  readonly onMove: (id: DashboardWidgetId, direction: 'up' | 'down') => void
  readonly onToggleZone: (id: DashboardWidgetId) => void
  readonly onReset: () => void
  readonly onClose: () => void
}) {
  const visibleCount = layout.filter(item => item.visible).length
  const aboveCount = layout.filter(item => item.visible && item.zone === 'above').length

  return (
    <section
      id="rebar-dashboard-customizer"
      className={css.customizerPanel}
      aria-label="Customize dashboard layout"
    >
      <div className={css.customizerHead}>
        <div className={css.customizerTitleGroup}>
          <h2 className={css.customizerTitle}>Customize dashboard</h2>
          <span className={css.customizerMeta}>
            {visibleCount} of {layout.length} visible · {aboveCount} above fold
          </span>
        </div>
        <div className={css.customizerHeadActions}>
          <button type="button" className={css.customizerReset} onClick={onReset}>
            Reset layout
          </button>
          <button type="button" className={css.customizerDone} onClick={onClose}>
            Done
          </button>
        </div>
      </div>

      <ul className={css.customizerList}>
        {layout.map((widget, index) => (
          <li
            key={widget.id}
            className={widget.visible ? css.customizerRow : `${css.customizerRow} ${css.customizerRowMuted}`}
          >
            <button
              type="button"
              role="switch"
              aria-checked={widget.visible}
              aria-label={`Show ${widget.label}`}
              className={widget.visible ? `${css.switch} ${css.switchOn}` : css.switch}
              onClick={() => { onToggleVisibility(widget.id) }}
            >
              <span className={css.switchDot} aria-hidden />
            </button>

            <div className={css.customizerInfo}>
              <span className={css.customizerName}>{widget.label}</span>
              <span className={css.customizerDesc}>{widget.description}</span>
            </div>

            <div className={css.customizerControls}>
              <button
                type="button"
                className={widget.zone === 'above' ? `${css.zoneChip} ${css.zoneChipAbove}` : css.zoneChip}
                onClick={() => { onToggleZone(widget.id) }}
                aria-label={widget.zone === 'above'
                  ? `Move ${widget.label} below the fold`
                  : `Pin ${widget.label} above the fold`}
                title={widget.zone === 'above' ? 'Move below the fold' : 'Pin above the fold'}
              >
                {widget.zone === 'above' ? 'Above fold' : 'Below fold'}
              </button>

              <button
                type="button"
                className={css.orderBtn}
                disabled={index === 0}
                onClick={() => { onMove(widget.id, 'up') }}
                aria-label={`Move ${widget.label} up`}
                title="Move up"
              >
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                  <path d="M2.5 7.5 6 4l3.5 3.5" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>

              <button
                type="button"
                className={css.orderBtn}
                disabled={index === layout.length - 1}
                onClick={() => { onMove(widget.id, 'down') }}
                aria-label={`Move ${widget.label} down`}
                title="Move down"
              >
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                  <path d="M2.5 4.5 6 8l3.5-3.5" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Group consecutive card-width modules into 2-column bands while keeping full-width modules standalone. */
function segmentZone(widgets: readonly DashboardWidgetConfig[]): Array<
  | { readonly kind: 'full'; readonly widget: DashboardWidgetConfig }
  | { readonly kind: 'cards'; readonly widgets: readonly DashboardWidgetConfig[] }
> {
  const segments: Array<
    | { readonly kind: 'full'; readonly widget: DashboardWidgetConfig }
    | { readonly kind: 'cards'; readonly widgets: DashboardWidgetConfig[] }
  > = []

  for (const widget of widgets) {
    if (widget.span === 'full') {
      segments.push({ kind: 'full', widget })
      continue
    }
    const last = segments[segments.length - 1]
    if (last !== undefined && last.kind === 'cards') {
      last.widgets.push(widget)
    } else {
      segments.push({ kind: 'cards', widgets: [widget] })
    }
  }
  return segments
}

/** The overview page: Personal BI Command Deck. */
export function PagesHub() {
  const today = readToday()
  const [picker, setPicker] = usePref(TOOL_PICKER, false)
  const [layout, setLayout] = useState<DashboardLayout>(() => loadDashboardLayout())
  const [customizing, setCustomizing] = useState(false)
  const openSetup = useCallback(() => { openPage({ kind: 'onboarding' }) }, [])

  const updateLayout = useCallback((transform: (current: DashboardLayout) => DashboardLayout) => {
    setLayout((current) => {
      const next = transform(current)
      saveDashboardLayout(next)
      return next
    })
  }, [])

  const handleToggleVisibility = useCallback((id: DashboardWidgetId) => {
    updateLayout(current => toggleWidgetVisibility(current, id))
  }, [updateLayout])

  const handleMove = useCallback((id: DashboardWidgetId, direction: 'up' | 'down') => {
    updateLayout(current => moveWidget(current, id, direction))
  }, [updateLayout])

  const handleToggleZone = useCallback((id: DashboardWidgetId) => {
    updateLayout(current => toggleWidgetZone(current, id))
  }, [updateLayout])

  const handleResetLayout = useCallback(() => {
    setLayout(resetDashboardLayout())
  }, [])

  const handleCloseCustomizer = useCallback(() => {
    setCustomizing(false)
  }, [])

  const schedule = useSource('schedule')
  const meetings = useSource('meetings')
  const records = useSource('records')
  const memory = useSource('memory')

  const tools = useMemo(() => asTools(records.rows), [records.rows])
  const mem = useMemo(() => asMemory(memory.rows), [memory.rows])

  const items = useMemo(
    () => ordered([...fromSchedule(schedule.rows, today.day), ...fromMeetings(meetings.rows, today.day)]),
    [schedule.rows, meetings.rows, today.day],
  )
  const next = useMemo(
    () => upcoming(schedule.rows, meetings.rows, today.day, 4),
    [schedule.rows, meetings.rows, today.day],
  )
  const breakdown = useMemo(() => computeBreakdown(tools), [tools])
  const openTaskTotal = useMemo(() => countOpenTasks(schedule.rows, tools), [schedule.rows, tools])
  const meetingCount = useMemo(() => {
    const todayMeetings = fromMeetings(meetings.rows, today.day).length
    const futureMeetings = upcoming([], meetings.rows, today.day, 99).length
    return todayMeetings + futureMeetings
  }, [meetings.rows, today.day])

  const totalRecords = useMemo(() => tools.reduce((sum, table) => sum + table.count, 0), [tools])
  const totalMemory = mem?.total ?? 0
  const knowledgeTotal = totalMemory + totalRecords
  const nextMeetingHint = items[0]?.clock
    ? `Today · ${items[0].clock}`
    : next[0]
      ? `${next[0].tag}${next[0].clock ? ` · ${next[0].clock}` : ''}`
      : 'Clear ahead'

  const primaryWidgets = useMemo(
    () => DASHBOARD_WIDGETS.filter(widget => widget.column === 'primary'),
    [],
  )
  const secondaryWidgets = useMemo(
    () => DASHBOARD_WIDGETS.filter(widget => widget.column === 'secondary'),
    [],
  )

  const trouble = troubleOf([schedule, meetings])

  const aboveWidgets = useMemo(
    () => layout.filter(widget => widget.visible && widget.zone === 'above'),
    [layout],
  )
  const belowWidgets = useMemo(
    () => layout.filter(widget => widget.visible && widget.zone === 'below'),
    [layout],
  )
  const hiddenCount = useMemo(
    () => layout.filter(widget => !widget.visible).length,
    [layout],
  )

  const renderWidget = (widget: DashboardWidgetConfig): ReactNode => {
    switch (widget.id) {
      case 'kpi_strip':
        return (
          <section
            key={widget.id}
            data-widget-id={widget.id}
            data-widget-zone={widget.zone}
            className={css.kpiStrip}
            aria-label="Personal KPI metrics"
          >
            <button
              type="button"
              className={css.kpiCard}
              onClick={() => {
                openPage(breakdown.spendingTool !== null
                  ? { kind: 'tool', tool: breakdown.spendingTool }
                  : { kind: 'tracked' })
              }}
            >
              <span className={css.kpiLabel}>Spending &amp; Invoices</span>
              <span className={css.kpiValue}>
                {breakdown.hasMoney ? formatMoney(breakdown.spendingTotal) : '—'}
              </span>
              <span className={css.kpiSub}>
                {breakdown.hasMoney
                  ? `${NUMBER_FMT.format(breakdown.spendingEntries)} tracked ${breakdown.spendingEntries === 1 ? 'entry' : 'entries'}`
                  : 'No expenses logged'}
              </span>
            </button>

            <button
              type="button"
              className={css.kpiCard}
              onClick={() => { openPage({ kind: 'calendar' }) }}
            >
              <span className={css.kpiLabel}>Open Tasks</span>
              <span className={css.kpiValue}>{NUMBER_FMT.format(openTaskTotal)}</span>
              <span className={css.kpiSub}>
                {items.length === 0 ? 'All clear today' : `${items.length} due today`}
              </span>
            </button>

            <button
              type="button"
              className={css.kpiCard}
              onClick={() => { openPage({ kind: 'calendar' }) }}
            >
              <span className={css.kpiLabel}>Next Meeting</span>
              <span className={css.kpiValue}>{NUMBER_FMT.format(meetingCount)}</span>
              <span className={css.kpiSub}>{nextMeetingHint}</span>
            </button>

            <button
              type="button"
              className={css.kpiCard}
              onClick={() => { openPage({ kind: 'memory' }) }}
            >
              <span className={css.kpiLabel}>Indexed Knowledge</span>
              <span className={css.kpiValue}>{NUMBER_FMT.format(knowledgeTotal)}</span>
              <span className={css.kpiSub}>
                {`${NUMBER_FMT.format(totalMemory)} ${totalMemory === 1 ? 'memory' : 'memories'} · ${NUMBER_FMT.format(totalRecords)} ${totalRecords === 1 ? 'record' : 'records'}`}
              </span>
            </button>
          </section>
        )

      case 'next_meeting': {
        const hero = next[0] ?? null
        const following = next.slice(1, 3)
        return (
          <section
            key={widget.id}
            data-widget-id={widget.id}
            data-widget-zone={widget.zone}
            className={css.bentoBlock}
          >
            <div className={css.blockHead}>
              <div className={css.blockTitleGroup}>
                <h2 className={css.h2}>Next Meeting &amp; Schedule</h2>
                {hero !== null ? <span className={css.blockBadge}>Next</span> : null}
              </div>
              <button
                type="button"
                className={css.linkChip}
                onClick={() => { openPage({ kind: 'calendar' }) }}
              >
                Open calendar
              </button>
            </div>
            <div className={css.panel}>
              {hero === null ? (
                <div className={css.emptyBlock}>
                  <p className={css.emptyText}>
                    {items.length > 0 ? 'Schedule is clear after today.' : 'No upcoming meetings scheduled.'}
                  </p>
                  <button
                    type="button"
                    className={css.emptyAction}
                    onClick={() => { launchPrompt('Schedule a meeting for ') }}
                  >
                    Schedule a meeting
                  </button>
                </div>
              ) : (
                <>
                  <div className={css.nextHero}>
                    <div className={css.nextHeroMeta}>
                      <span className={css.nextHeroClock}>
                        {hero.clock === '' ? 'All day' : hero.clock}
                      </span>
                      <span className={css.nextHeroTag}>{hero.tag}</span>
                      <button
                        type="button"
                        className={css.rowActionBtn}
                        onClick={() => { launchPrompt(`Prepare for: ${hero.text}`) }}
                        aria-label={`Prepare for ${hero.text}`}
                      >
                        Prep
                      </button>
                    </div>
                    <p className={css.nextHeroTitle}>{hero.text}</p>
                  </div>
                  {following.length === 0 ? null : (
                    <ul className={css.rows}>
                      {following.map(item => (
                        <li key={item.key} className={css.row}>
                          <span className={css.rowWhen}>{item.clock === '' ? 'all day' : item.clock}</span>
                          <span className={css.rowMain}>{item.text}</span>
                          <span className={css.rowTag}>{item.tag}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </div>
          </section>
        )
      }

      case 'pending_agenda':
        return (
          <section
            key={widget.id}
            data-widget-id={widget.id}
            data-widget-zone={widget.zone}
            className={css.bentoBlock}
          >
            <div className={css.blockHead}>
              <div className={css.blockTitleGroup}>
                <h2 className={css.h2}>Pending &amp; Actionable</h2>
                <span className={css.blockCount}>{markOf(items.length)}</span>
              </div>
              <button type="button" className={css.linkChip} onClick={askForReminder}>
                + Reminder
              </button>
            </div>
            <div className={css.panel}>
              <PendingList items={items} />
            </div>
            {trouble === '' ? null : <p className={css.note}>{trouble}</p>}
          </section>
        )

      case 'quick_ask':
        return (
          <section
            key={widget.id}
            data-widget-id={widget.id}
            data-widget-zone={widget.zone}
            className={css.bentoBlock}
          >
            <div className={css.blockHead}>
              <h2 className={css.h2}>Quick Ask</h2>
              <span className={css.blockCount}>Spotlight</span>
            </div>
            <div className={css.spotlightStrip}>
              {SPOTLIGHT_PROMPTS.map(item => (
                <button
                  key={item.id}
                  type="button"
                  className={css.spotlightChip}
                  onClick={() => { launchPrompt(item.prompt) }}
                >
                  <span className={css.spotlightHint}>{item.category}</span>
                  <span className={css.spotlightLabel}>{item.prompt}</span>
                  <span className={css.spotlightArrow} aria-hidden="true">
                    <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                      <path
                        d="M2.5 6h7M6.5 3l3 3-3 3"
                        stroke="currentColor"
                        strokeWidth="1.3"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </span>
                </button>
              ))}
            </div>
          </section>
        )

      case 'spending_breakdown':
        return (
          <section
            key={widget.id}
            data-widget-id={widget.id}
            data-widget-zone={widget.zone}
            className={css.bentoBlock}
          >
            <div className={css.blockHead}>
              <h2 className={css.h2}>
                {breakdown.hasMoney ? 'Spending & Tracked Breakdown' : 'Tracked Records Breakdown'}
              </h2>
              <button
                type="button"
                className={css.linkChip}
                onClick={() => { openPage({ kind: 'tracked' }) }}
              >
                All tables
              </button>
            </div>
            <div className={css.panel}>
              {breakdown.rows.length === 0 ? (
                <div className={css.emptyBlock}>
                  <p className={css.emptyText}>No tracked spending or task records yet.</p>
                  <button
                    type="button"
                    className={css.emptyAction}
                    onClick={() => { launchPrompt('Log an expense of ') }}
                  >
                    Log an expense
                  </button>
                </div>
              ) : (
                <ul className={css.distList}>
                  {breakdown.rows.map(row => (
                    <li key={row.name} className={css.distItem}>
                      <button
                        type="button"
                        className={css.distRow}
                        onClick={() => { openPage({ kind: 'tool', tool: row.name }) }}
                      >
                        <div className={css.distHead}>
                          <span className={css.distName}>{row.label}</span>
                          <span className={css.distMeta}>
                            <span className={css.distCount}>
                              {row.count} {row.count === 1 ? 'entry' : 'entries'}
                            </span>
                            {row.amount !== null ? (
                              <span className={css.distMoney}>{formatMoney(row.amount)}</span>
                            ) : null}
                          </span>
                        </div>
                        <div className={css.distTrack} aria-hidden="true">
                          <div className={css.distFill} style={{ width: `${row.share}%` }} />
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        )

      case 'proactive_brief':
        return (
          <div
            key={widget.id}
            data-widget-id={widget.id}
            data-widget-zone={widget.zone}
            className={css.widgetStack}
          >
            {primaryWidgets.map((entry) => {
              const Widget = entry.component
              return <Widget key={entry.id} />
            })}
          </div>
        )

      case 'tools_sources':
        return (
          <section
            key={widget.id}
            data-widget-id={widget.id}
            data-widget-zone={widget.zone}
            className={css.bentoBlock}
          >
            <div className={css.blockHead}>
              <h2 className={css.h2}>Connected Sources &amp; Tools</h2>
            </div>
            <div className={css.panel}>
              {TILES.map(tile => (
                <Tile key={tile.name} tile={tile} />
              ))}
            </div>
            <div className={css.toolLinksPanel}>
              <div className={css.linkRow}>
                <span className={css.linkGroupTitle}>{MATH_GROUP_TITLE}</span>
                {MATH_TOOLS.map(tool => (
                  <button
                    key={tool.name}
                    type="button"
                    className={css.linkChip}
                    onClick={() => { openPage({ kind: 'math', name: tool.name }) }}
                  >
                    {words(tool.name)}
                  </button>
                ))}
              </div>
              <div className={css.linkRow}>
                <span className={css.linkGroupTitle}>{CODE_GROUP_TITLE}</span>
                {CODE_TOOLS.map(tool => (
                  <button
                    key={tool.name}
                    type="button"
                    className={css.linkChip}
                    onClick={() => { openPage({ kind: 'code', name: tool.name }) }}
                  >
                    {words(tool.name)}
                  </button>
                ))}
              </div>
            </div>
          </section>
        )

      case 'secondary_widgets':
        return (
          <div
            key={widget.id}
            data-widget-id={widget.id}
            data-widget-zone={widget.zone}
            className={css.widgetStack}
          >
            {secondaryWidgets.map((entry) => {
              const Widget = entry.component
              return <Widget key={entry.id} />
            })}
          </div>
        )

      case 'workspace_controls':
        return (
          <section
            key={widget.id}
            data-widget-id={widget.id}
            data-widget-zone={widget.zone}
            className={css.bentoBlock}
          >
            <div className={css.blockHead}>
              <h2 className={css.h2}>Workspace &amp; Composer</h2>
            </div>
            <div className={css.panel}>
              <button type="button" className={css.door} onClick={openSetup}>
                <span className={css.doorText}>
                  <span className={css.doorName}>First-login setup</span>
                </span>
                <span className={css.doorCount}>name, workspace, defaults</span>
              </button>
              <div className={`${css.pref} ${css.prefDivider}`}>
                <span className={css.prefName}>Tool picker</span>
                <span className={css.prefSay}>
                  {picker
                    ? 'On. The composer offers a list of shipped phrases.'
                    : 'Off. Type what you want and the model routes it.'}
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={picker}
                  aria-label="Tool picker in the composer"
                  className={picker ? `${css.switch} ${css.switchOn}` : css.switch}
                  onClick={() => { setPicker(!picker) }}
                >
                  <span className={css.switchDot} aria-hidden />
                </button>
              </div>
            </div>
            <p className={css.note}>Read only. The switch only changes what this browser draws.</p>
          </section>
        )
    }
  }

  const renderZone = (widgets: readonly DashboardWidgetConfig[], zone: DashboardZone): ReactNode => {
    const segments = segmentZone(widgets)
    return segments.map((segment, index) => {
      if (segment.kind === 'full') return renderWidget(segment.widget)
      return (
        <div
          key={`${zone}-cards-${index}`}
          className={zone === 'above' ? css.nowGrid : css.belowGrid}
        >
          {segment.widgets.map(renderWidget)}
        </div>
      )
    })
  }

  return (
    <div className={`${css.sheet} ${css.hubSheet}`}>
      {/* Compact single-row Command Deck Header */}
      <div className={css.hubHeader}>
        <h1 className={css.hubTitle}>{today.phrase}</h1>
        <div className={css.hubHeaderActions}>
          <button
            type="button"
            className={css.enginePill}
            onClick={() => { openPage({ kind: 'native', page: 'models' }) }}
            title="Concrete — reinforced by Rebar · View local engine and model configuration"
          >
            <span className={css.engineDot} aria-hidden="true" />
            <span className={css.engineText}>ModernBERT CQ3 · 64.8 MB · Rust · 0% Cloud</span>
          </button>
          <button
            type="button"
            className={customizing ? `${css.customizeBtn} ${css.customizeBtnActive}` : css.customizeBtn}
            aria-expanded={customizing}
            aria-controls="rebar-dashboard-customizer"
            onClick={() => { setCustomizing(open => !open) }}
          >
            <svg width="13" height="13" viewBox="0 0 14 14" fill="none" aria-hidden="true">
              <path
                d="M2.25 4h9.5M2.25 7h9.5M2.25 10h9.5"
                stroke="currentColor"
                strokeWidth="1.25"
                strokeLinecap="round"
              />
              <circle cx="5" cy="4" r="1.25" fill="currentColor" />
              <circle cx="9.25" cy="7" r="1.25" fill="currentColor" />
              <circle cx="6.25" cy="10" r="1.25" fill="currentColor" />
            </svg>
            <span>Customize</span>
            {hiddenCount > 0 ? <span className={css.customizeBadge}>{hiddenCount} hidden</span> : null}
          </button>
        </div>
      </div>

      {/* Inline Slide-Down Customization Drawer */}
      {customizing ? (
        <DashboardCustomizer
          layout={layout}
          onToggleVisibility={handleToggleVisibility}
          onMove={handleMove}
          onToggleZone={handleToggleZone}
          onReset={handleResetLayout}
          onClose={handleCloseCustomizer}
        />
      ) : null}

      {aboveWidgets.length === 0 && belowWidgets.length === 0 ? (
        <div className={css.panel}>
          <div className={css.emptyBlock}>
            <p className={css.emptyText}>All dashboard modules are hidden.</p>
            <button type="button" className={css.emptyAction} onClick={handleResetLayout}>
              Reset layout
            </button>
          </div>
        </div>
      ) : (
        <>
          {aboveWidgets.length > 0 ? (
            <div className={css.aboveFoldZone} data-dashboard-zone="above">
              {renderZone(aboveWidgets, 'above')}
            </div>
          ) : null}

          {aboveWidgets.length > 0 && belowWidgets.length > 0 ? (
            <div className={css.foldDivider} aria-hidden="true">
              <span className={css.foldDividerLine} />
              <span className={css.foldDividerLabel}>Deeper BI &amp; Workspace</span>
              <span className={css.foldDividerLine} />
            </div>
          ) : null}

          {belowWidgets.length > 0 ? (
            <div className={css.belowFoldZone} data-dashboard-zone="below">
              {renderZone(belowWidgets, 'below')}
              <PersonalOcrCard />
            </div>
          ) : (
            <PersonalOcrCard />
          )}
        </>
      )}
    </div>
  )
}

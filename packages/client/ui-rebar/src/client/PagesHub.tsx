/**
 * The overview: what is pending today, and where everything else lives.
 *
 * A dashboard earns its place by answering one question on sight. That question
 * is "what is on for today", so the meetings the organ keeps and the schedule
 * records the harness will run share one list, ordered by the clock. The Host
 * surfaces sit underneath as doors, because a reader who wants the calendar
 * should not have to read the calendar to find it.
 */
import { useCallback, useMemo, type ReactNode } from 'react'
import {
  IconClockOutlineRegular, IconDataOutlineRegular, IconDatabaseOutlineRegular, IconPluginPinwheelOutlineRegular,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import { words } from './labels.ts'
import { CODE_GROUP_TITLE, CODE_TOOLS } from './codeTools.ts'
import { MATH_GROUP_TITLE, MATH_TOOLS } from './mathTools.ts'
import { sendDraft } from './pagesBridge.ts'
import { closePage, openPage, type RebarRoute } from './pagesRoute.ts'
import { TOOL_PICKER, usePref } from './prefs.ts'
import { useSource, type SourceState } from './sources.ts'
import { DASHBOARD_WIDGETS } from './dashboardWidgets.tsx'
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

/** The doors under the list, in the order a day is usually read. */
const TILES: readonly Tile[] = [
  { name: 'Tools', source: 'records', unit: 'tool', route: { kind: 'tools' }, icon: <IconDatabaseOutlineRegular size={18} /> },
  { name: 'Calendar', source: 'schedule', route: { kind: 'calendar' }, icon: <IconClockOutlineRegular size={18} /> },
  { name: 'Models', source: 'models', route: { kind: 'native', page: 'models' }, icon: <IconDataOutlineRegular size={18} /> },
  { name: 'Plugins', source: 'plugins', route: { kind: 'native', page: 'plugins' }, icon: <IconPluginPinwheelOutlineRegular size={18} /> },
]

/** States the Host has already finished with, so they are not pending. */
const SETTLED = /done|complete|cancel|skip|closed|failed/i

/**
 * Two digits, always.
 * @param value - the number.
 * @returns it, padded.
 */
function pad(value: number): string {
  return value < 10 ? `0${value}` : String(value)
}

/**
 * The day and clock an instant falls on, in the reader's own zone.
 * @param instant - the instant the Host sent.
 * @returns both, or null when it will not parse.
 */
function place(instant: unknown): { readonly day: string; readonly clock: string } | null {
  if (typeof instant !== 'string' && typeof instant !== 'number') return null
  const at = new Date(instant)
  if (Number.isNaN(at.getTime())) return null
  return {
    day: `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`,
    clock: `${pad(at.getHours())}:${pad(at.getMinutes())}`,
  }
}

/**
 * Today, in the reader's own clock.
 * @returns the ISO day, and the phrase to head the page with.
 */
function readToday(): { readonly day: string; readonly phrase: string } {
  const now = new Date()
  return {
    day: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
    phrase: new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long' }).format(now),
  }
}

/**
 * The Host's schedule records that are still open today.
 * @param rows - the schedule catalogue.
 * @param day - today's ISO day.
 * @returns one entry per record that has not settled.
 */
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

/**
 * The meetings the organ holds today.
 * @param rows - the meetings table.
 * @param day - today's ISO day.
 * @returns one entry per meeting.
 */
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

/**
 * One list out of two stores: by the clock, then by the words.
 *
 * The same meeting written twice is not two meetings, so a row that repeats an
 * earlier one exactly is shown once.
 * @param items - every entry found.
 * @returns the entries in the order they happen.
 */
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
  readonly stamp: string
}

/**
 * How a day reads when it is not today.
 * @param day - the ISO day.
 * @param todayDay - today's ISO day.
 * @returns "tomorrow", a weekday inside the week, or a short date.
 */
function dayLabel(day: string, todayDay: string): string {
  const at = new Date(`${day}T00:00:00`)
  const base = new Date(`${todayDay}T00:00:00`)
  const shift = Math.round((at.getTime() - base.getTime()) / 86_400_000)
  if (shift === 1) return 'tomorrow'
  if (shift > 1 && shift < 7) {
    // Composed rather than formatted: a locale may put the number first, and a
    // list of "11 Fri" reads worse than "Fri 11" down a column.
    const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'short' }).format(at)
    const number = new Intl.DateTimeFormat(undefined, { day: 'numeric' }).format(at)
    return `${weekday} ${number}`
  }
  return new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' }).format(at)
}

/**
 * What comes after today, soonest first.
 *
 * A page that only knows about today goes blank at six in the evening, so the
 * next few entries from the same two stores sit under the day's list. Nothing
 * is invented here: a record is either stored with a later day or it is not.
 * @param schedule - the schedule catalogue.
 * @param meetings - the organ's meeting table.
 * @param todayDay - today's ISO day.
 * @param limit - how many entries to show.
 * @returns the next entries, in order.
 */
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

/**
 * What a tile's badge says.
 * @param status - what its source is doing.
 * @param count - how many rows it has.
 * @returns the badge text.
 */
function countOf(status: string, count: number, unit?: 'tool'): string {
  if (status === 'error') return 'no answer'
  if (status !== 'ready') return 'reading'
  const one = unit === 'tool' ? '1 tool' : '1 entry'
  const many = unit === 'tool' ? `${count} tools` : `${count} entries`
  return count === 1 ? one : many
}

/**
 * One line saying what could not be read, when anything could not.
 * @param states - the sources the list draws on.
 * @returns the sentence, or an empty string when everything answered.
 */
function troubleOf(states: readonly SourceState[]): string {
  const reasons = new Set<string>()
  for (const state of states) {
    if (state.status === 'error') reasons.add(state.reason)
    if (state.status === 'waiting') reasons.add('the Host has not offered its data yet')
  }
  if (reasons.size === 0) return ''
  return `Not everything could be read: ${[...reasons].join('; ')}.`
}

/**
 * What the block's count says.
 * @param count - how many entries there are.
 * @returns the count as a phrase.
 */
function markOf(count: number): string {
  if (count === 0) return 'nothing scheduled'
  if (count === 1) return '1 item'
  return `${count} items`
}

/**
 * Where an entry came from, and who it is with.
 * @param item - the entry.
 * @returns the tag and the person, joined when both are known.
 */
function tagOf(item: Pending): string {
  if (item.trail === '') return item.tag
  return `${item.tag} · ${item.trail}`
}

/**
 * Put the first words of a reminder in the composer, so a quiet day is a
 * starting point rather than a dead end.
 */
function askForReminder(): void {
  if (sendDraft('Remind me to ')) closePage()
}

/**
 * Today's list, or the empty state with the one action that fills it.
 * @param props - the entries to draw.
 * @returns the rows.
 */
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
        <li key={item.key} className={css.row}>
          <span className={css.rowWhen}>{item.clock === '' ? 'all day' : item.clock}</span>
          <span className={css.rowMain}>{item.text}</span>
          <span className={css.rowTag}>{tagOf(item)}</span>
        </li>
      ))}
    </ul>
  )
}

/**
 * One door.
 * @param props - the surface and where it leads.
 * @returns the tile.
 */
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

/** The overview page. */
export function PagesHub() {
  const today = readToday()
  const [picker, setPicker] = usePref(TOOL_PICKER, false)
  const openSetup = useCallback(() => { openPage({ kind: 'onboarding' }) }, [])
  const schedule = useSource('schedule')
  const meetings = useSource('meetings')
  const items = useMemo(
    () => ordered([...fromSchedule(schedule.rows, today.day), ...fromMeetings(meetings.rows, today.day)]),
    [schedule.rows, meetings.rows, today.day],
  )
  const next = useMemo(
    () => upcoming(schedule.rows, meetings.rows, today.day, 3),
    [schedule.rows, meetings.rows, today.day],
  )
  const trouble = troubleOf([schedule, meetings])
  return (
    <div className={css.sheet}>
      <h1 className={css.h1}>{today.phrase}</h1>

      <section className={css.block}>
        <div className={css.blockHead}>
          <h2 className={css.h2}>Pending</h2>
          <span className={css.blockCount}>{markOf(items.length)}</span>
        </div>
        <div className={css.panel}>
          <PendingList items={items} />
        </div>
        {trouble === '' ? null : <p className={css.note}>{trouble}</p>}
      </section>

      {next.length === 0 ? null : (
        <section className={css.block}>
          <div className={css.blockHead}>
            <h2 className={css.h2}>Next</h2>
          </div>
          <div className={css.panel}>
            <ul className={css.rows}>
              {next.map(item => (
                <li key={item.key} className={css.row}>
                  <span className={css.rowWhen}>{item.clock}</span>
                  <span className={css.rowMain}>{item.text}</span>
                  <span className={css.rowTag}>{item.tag}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      {DASHBOARD_WIDGETS.map((widget) => {
        const Widget = widget.component
        return <Widget key={widget.id} />
      })}

      <section className={css.block}>
        <div className={css.blockHead}>
          <h2 className={css.h2}>Everything else</h2>
        </div>
        <div className={css.panel}>
          {TILES.map(tile => (
            <Tile key={tile.name} tile={tile} />
          ))}
        </div>
        <div className={css.linkRow}>
          <span>{MATH_GROUP_TITLE}</span>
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
          <span>{CODE_GROUP_TITLE}</span>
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
      </section>

      <section className={css.block}>
        <div className={css.blockHead}>
          <h2 className={css.h2}>Setup</h2>
        </div>
        <div className={css.panel}>
          <button type="button" className={css.door} onClick={openSetup}>
            <span className={css.doorText}>
              <span className={css.doorName}>First-login setup</span>
            </span>
            <span className={css.doorCount}>name, workspace, defaults</span>
          </button>
        </div>
      </section>

      {/* The one switch on a read-only layer: it changes what this browser
          draws, never what the organ keeps. */}
      <section className={css.block}>
        <div className={css.blockHead}>
          <h2 className={css.h2}>Composer</h2>
        </div>
        <div className={css.panel}>
          <div className={css.pref}>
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
      </section>

      <p className={css.note}>Read only. The switch only changes what this browser draws.</p>
    </div>
  )
}

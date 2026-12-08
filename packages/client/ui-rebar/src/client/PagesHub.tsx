/**
 * The overview: what is pending today, and where everything else lives.
 *
 * A dashboard earns its place by answering one question on sight. That question
 * is "what is on for today", so the meetings the organ keeps and the schedule
 * records the harness will run share one list, ordered by the clock. The Host
 * surfaces sit underneath as doors, because a reader who wants the calendar
 * should not have to read the calendar to find it.
 */
import { useMemo } from 'react'
import { words } from './labels.ts'
import { MATH_GROUP_TITLE, MATH_TOOLS } from './mathTools.ts'
import { openPage, type RebarRoute } from './pagesRoute.ts'
import { useSource, type SourceState } from './sources.ts'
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
  readonly note: string
  readonly route: RebarRoute
  readonly source: string
}

/** The doors under the list, in the order a day is usually read. */
const TILES: readonly Tile[] = [
  {
    name: 'Calendar',
    note: 'Every task and reminder the Host will run, on the day it runs.',
    source: 'schedule',
    route: { kind: 'calendar' },
  },
  {
    name: 'Models',
    note: 'The providers and models this app can reach, as it lists them.',
    source: 'models',
    route: { kind: 'native', page: 'models' },
  },
  {
    name: 'Plugins',
    note: 'The bundles loaded into this app and what each one is doing.',
    source: 'plugins',
    route: { kind: 'native', page: 'plugins' },
  },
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

/**
 * What a tile's badge says.
 * @param status - what its source is doing.
 * @param count - how many rows it has.
 * @returns the badge text.
 */
function countOf(status: string, count: number): string {
  if (status === 'ready') return count === 1 ? '1 entry' : `${count} entries`
  if (status === 'error') return 'no answer'
  return 'reading'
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
 * Today's list.
 * @param props - the entries to draw.
 * @returns the list, or the empty state.
 */
function PendingList({ items }: { readonly items: readonly Pending[] }) {
  if (items.length === 0) return <p className={css.empty}>Nothing is pending today.</p>
  return (
    <ul className={css.events}>
      {items.map((item) => (
        <li key={item.key} className={css.event}>
          <span className={css.eventWhen}>{item.clock === '' ? 'all day' : item.clock}</span>
          <span className={css.eventMain}>
            {item.text}
            <span className={css.eventTool}>{item.tag}</span>
            {item.trail === '' ? null : <span className={css.eventTool}>{item.trail}</span>}
          </span>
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
    <button type="button" className={css.card} onClick={() => { openPage(tile.route) }}>
      <span className={css.cardTop}>
        <span className={css.cardName}>{tile.name}</span>
        <span className={css.count}>{countOf(status, rows.length)}</span>
      </span>
      <span className={css.cardSample}>{tile.note}</span>
    </button>
  )
}

/** The overview page. */
export function PagesHub() {
  const today = readToday()
  const schedule = useSource('schedule')
  const meetings = useSource('meetings')
  const items = useMemo(
    () => ordered([...fromSchedule(schedule.rows, today.day), ...fromMeetings(meetings.rows, today.day)]),
    [schedule.rows, meetings.rows, today.day],
  )
  const trouble = troubleOf([schedule, meetings])
  return (
    <div className={css.sheet}>
      <p className={css.kicker}>{today.phrase}</p>
      <div className={css.headRow}>
        <h1 className={css.h1}>Overview</h1>
        <span className={css.count}>{items.length === 0 ? 'clear' : `${items.length} pending`}</span>
      </div>
      <p className={css.lede}>What the Host has for you today, then the surfaces behind it.</p>

      <section>
        <h2 className={css.h2}>Pending for today</h2>
        <div className={css.panel}>
          <PendingList items={items} />
        </div>
        {trouble === '' ? null : <p className={css.note}>{trouble}</p>}
      </section>

      <section>
        <h2 className={css.h2}>Everything else</h2>
        <div className={css.grid}>
          {TILES.map((tile) => (
            <Tile key={tile.name} tile={tile} />
          ))}
        </div>
        <div className={css.linkRow}>
          <span>{MATH_GROUP_TITLE}</span>
          {MATH_TOOLS.map((tool) => (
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
      </section>

      <p className={css.note}>Reading only. Nothing on these pages changes the Host.</p>
    </div>
  )
}

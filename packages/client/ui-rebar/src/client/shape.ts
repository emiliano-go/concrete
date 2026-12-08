/**
 * A record said as a line.
 *
 * The archive hands over fields and values. A reader wants to know what the
 * model wrote down, when it happens, what it is worth and whether it is
 * settled. This module answers those four questions from whatever the tool
 * actually stores, so a page reads as a list of the model's doings rather than
 * a database dump.
 *
 * Nothing here invents a value. A tool with no date stores no date, and a row
 * missing one simply has no when; the field table is the place that says how
 * many are filled.
 */
import { fieldKind, LABEL_KEYS, rowLabel, type Archive, type Row, type ToolData } from './pagesData.ts'
import { title, words } from './labels.ts'

/** One record, reduced to what a line needs. */
export interface Line {
  readonly key: string
  /** What the record is, in the model's own words. */
  readonly label: string
  /** The day it belongs to, `yyyy-mm-dd`, or '' when it has none. */
  readonly day: string
  /** The time of day, `hh:mm`, or '' when it has none. */
  readonly clock: string
  /** Money it carries, or null where the tool stores none. */
  readonly amount: number | null
  /** Settled flag, or null where the tool has no such field. */
  readonly settled: boolean | null
  /** Everything else worth reading, already as text. */
  readonly rest: readonly string[]
}

/** One dated record, with the tool it came from. */
export interface Event {
  readonly tool: string
  readonly line: Line
}

/** A day of the agenda. */
export interface Day {
  readonly day: string
  readonly events: readonly Event[]
}

/** A tool whose rows repeat at a time of day rather than on a date. */
export interface Daily {
  readonly tool: string
  readonly lines: readonly Line[]
}

/** Field names that mean a moment, before the kind is consulted. */
const DAY_NAMES = ['date', 'due', 'renewal', 'birthday', 'applied', 'when']
/** Field names that mean a time of day. */
const CLOCK_NAMES = ['time', 'at']
/** Field names that mean money. */
const AMOUNT_NAMES = ['amount', 'value', 'price', 'cost']
/** Field names that mean settled. */
const SETTLED_NAMES = ['done', 'bought', 'paid']

/**
 * The first field that means a thing, by name, then by what it holds.
 * @param tool - the tool whose fields to search.
 * @param names - field names that mean it outright.
 * @param kinds - field kinds from `fieldKind` that mean it too.
 * @returns the field name, or '' when the tool has no such field.
 */
function pick(tool: ToolData, names: readonly string[], kinds: readonly string[]): string {
  for (const name of names) {
    if (tool.fields.includes(name)) return name
  }
  for (const field of tool.fields) {
    if (kinds.includes(fieldKind(tool, field))) return field
  }
  return ''
}

/**
 * The field that carries the day a record belongs to.
 * @param tool - the tool.
 * @returns the field name, or '' when nothing is dated.
 */
export function dayField(tool: ToolData): string {
  return pick(tool, DAY_NAMES, ['date'])
}

/**
 * The field that carries the time of day.
 * @param tool - the tool.
 * @returns the field name, or ''.
 */
export function clockField(tool: ToolData): string {
  return pick(tool, CLOCK_NAMES, ['time'])
}

/**
 * The field that carries money.
 * @param tool - the tool.
 * @returns the field name, or ''.
 */
export function amountField(tool: ToolData): string {
  return pick(tool, AMOUNT_NAMES, ['money'])
}

/**
 * The field that carries the settled flag.
 * @param tool - the tool.
 * @returns the field name, or ''.
 */
export function settledField(tool: ToolData): string {
  return pick(tool, SETTLED_NAMES, ['yes-no'])
}

/** A day as `yyyy-mm-dd`, or '' when the value is not a day. */
const DAY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})/

/**
 * Read a stored value as a day.
 * @param value - whatever the row holds.
 * @returns `yyyy-mm-dd`, or '' when it is not a date.
 */
export function dayOf(value: unknown): string {
  if (typeof value !== 'string') return ''
  const match = DAY_PATTERN.exec(value.trim())
  if (match === null) return ''
  return `${match[1]}-${match[2]}-${match[3]}`
}

/**
 * Read a stored value as a time of day.
 * @param value - whatever the row holds.
 * @returns `hh:mm`, or '' when it is not a time.
 */
export function clockOf(value: unknown): string {
  if (typeof value !== 'string') return ''
  const match = /^(\d{1,2}):(\d{2})/.exec(value.trim())
  if (match === null) return ''
  return `${match[1]?.padStart(2, '0')}:${match[2]}`
}

/** Month names, spelled out so the page reads the same in every locale. */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** Weekday names, in the order `Date.getDay` returns them. */
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/**
 * A day as the page says it.
 * @param day - `yyyy-mm-dd`.
 * @returns something like `Thu 11 Dec`, or the input when it will not parse.
 */
export function dayText(day: string): string {
  if (day === '') return ''
  const at = new Date(`${day}T00:00:00`)
  if (Number.isNaN(at.getTime())) return day
  return `${WEEKDAYS[at.getDay()]} ${at.getDate()} ${MONTHS[at.getMonth()]}`
}

/**
 * The day as a word, when a word is clearer than a date.
 * @param day - `yyyy-mm-dd`.
 * @param today - today, as `yyyy-mm-dd`.
 * @returns `Today`, `Tomorrow`, or the plain date.
 */
export function dayWord(day: string, today: string): string {
  if (day === '') return ''
  if (day === today) return 'Today'
  const at = new Date(`${day}T00:00:00`)
  const now = new Date(`${today}T00:00:00`)
  if (Number.isNaN(at.getTime()) || Number.isNaN(now.getTime())) return dayText(day)
  const gap = Math.round((at.getTime() - now.getTime()) / 86_400_000)
  if (gap === 1) return 'Tomorrow'
  if (gap === -1) return 'Yesterday'
  return dayText(day)
}

/**
 * Today, by the reader's own clock.
 * @returns `yyyy-mm-dd` in local time.
 */
export function todayIso(): string {
  const now = new Date()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const date = String(now.getDate()).padStart(2, '0')
  return `${now.getFullYear()}-${month}-${date}`
}

/**
 * When a record happens, as one phrase.
 * @param line - the line.
 * @returns `Thu 11 Dec 14:00`, or just one half of that, or ''.
 */
export function lineWhen(line: Line): string {
  if (line.day === '' && line.clock === '') return ''
  if (line.day === '') return line.clock
  if (line.clock === '') return dayText(line.day)
  return `${dayText(line.day)} ${line.clock}`
}

/**
 * One row as a line.
 * @param tool - the tool the row belongs to.
 * @param row - the row.
 * @param index - its position, for a stable key when it has no id.
 * @returns the line.
 */
/**
 * The field the line's own name came from.
 * @param row - the row.
 * @returns the field name, or '' when no field named it.
 */
function labelFieldFor(row: Row): string {
  for (const key of LABEL_KEYS) {
    const value = row[key]
    if (typeof value === 'string' && value.trim() !== '') return key
    if (typeof value === 'number') return key
  }
  return ''
}

export function lineFor(tool: ToolData, row: Row, index: number): Line {
  const dayName = dayField(tool)
  const clockName = clockField(tool)
  const amountName = amountField(tool)
  const settledName = settledField(tool)
  const labelName = labelFieldFor(row)
  const skip = new Set(
    [dayName, clockName, amountName, settledName, labelName].filter((name) => name !== ''),
  )
  const rest: string[] = []
  for (const field of tool.fields) {
    if (skip.has(field)) continue
    const value = row[field]
    if (value === undefined || value === null || value === '') continue
    rest.push(`${words(field)}: ${String(value)}`)
    if (rest.length === 3) break
  }
  const raw = row[amountName]
  return {
    key: String(row.id ?? index),
    label: title(rowLabel(row)),
    day: dayOf(row[dayName]),
    clock: clockOf(row[clockName]),
    amount: typeof raw === 'number' ? raw : null,
    settled: typeof row[settledName] === 'boolean' ? row[settledName] : null,
    rest,
  }
}

/**
 * A tool's records as lines, settled ones last and dated ones in order.
 * @param tool - the tool.
 * @returns the lines.
 */
export function linesFor(tool: ToolData): Line[] {
  const lines = tool.records.map((row, index) => lineFor(tool, row, index))
  const dated = lines.some((line) => line.day !== '')
  const settled = lines.some((line) => line.settled !== null)
  const byDay = (a: Line, b: Line): number => (a.day === b.day
    ? a.clock.localeCompare(b.clock)
    : a.day.localeCompare(b.day))
  const bySettled = (a: Line, b: Line): number => Number(a.settled ?? false) - Number(b.settled ?? false)
  return [...lines].sort((a, b) => {
    const open = settled ? bySettled(a, b) : 0
    if (open !== 0) return open
    return dated ? byDay(a, b) : 0
  })
}

/**
 * Every dated record in the archive, as days in calendar order.
 *
 * Days from today forward come first and ascending, because that is the part
 * of a calendar anyone acts on. Days already past follow, descending, so the
 * most recent is nearest the reader.
 * @param archive - the whole archive.
 * @param today - today, as `yyyy-mm-dd`.
 * @returns the days, and the tools that only repeat at a time of day.
 */
export function agenda(archive: Archive, today: string): { days: Day[]; daily: Daily[] } {
  const byDay = new Map<string, Event[]>()
  const daily: Daily[] = []
  for (const [name, tool] of Object.entries(archive.tools)) {
    const lines = linesFor(tool)
    const dated = lines.filter((line) => line.day !== '')
    for (const line of dated) {
      const bucket = byDay.get(line.day)
      const event: Event = { tool: name, line }
      if (bucket === undefined) byDay.set(line.day, [event])
      else bucket.push(event)
    }
    const repeating = lines.filter((line) => line.day === '' && line.clock !== '')
    if (repeating.length > 0) daily.push({ tool: name, lines: repeating })
  }
  const ahead = [...byDay.keys()].filter((day) => day >= today).sort((a, b) => a.localeCompare(b))
  const behind = [...byDay.keys()].filter((day) => day < today).sort((a, b) => b.localeCompare(a))
  const days = [...ahead, ...behind].map((day) => ({ day, events: byDay.get(day) ?? [] }))
  return { days, daily }
}

/**
 * The arithmetic a month view needs, kept out of the component so it can be
 * reasoned about and tested on its own.
 */

/** Month names, spelled out so the header reads the same in every locale. */
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

/** The weekdays the grid labels its columns with, Monday first. */
export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const

/**
 * A number as two digits, because every date here is written `yyyy-mm-dd`.
 * @param value - the number.
 * @returns the number, padded to two digits.
 */
export function pad(value: number): string {
  return `${value}`.padStart(2, '0')
}

/**
 * A local date as `yyyy-mm-dd`, without drifting through UTC.
 * @param date - the date.
 * @returns the day, in the reader's own zone.
 */
export function isoOf(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/**
 * A month as `yyyy-mm`, named.
 * @param prefix - the month.
 * @returns something like `December 2026`.
 */
export function monthTitle(prefix: string): string {
  const month = Number(prefix.slice(5, 7))
  const name = MONTHS[month - 1]
  if (name === undefined) return prefix
  return `${name} ${prefix.slice(0, 4)}`
}

/**
 * The days a month draws, Monday first, as whole weeks.
 *
 * Every week holds seven days so the columns line up, which means the first and
 * last week can reach into the months on either side. A week that holds nothing
 * of this month is dropped rather than drawn empty.
 * @param prefix - the month as `yyyy-mm`.
 * @returns one array of seven `yyyy-mm-dd` days per week.
 */
export function monthGrid(prefix: string): string[][] {
  const year = Number(prefix.slice(0, 4))
  const month = Number(prefix.slice(5, 7)) - 1
  const first = new Date(year, month, 1)
  const lead = (first.getDay() + 6) % 7
  const cursor = new Date(year, month, 1 - lead)
  const weeks: string[][] = []
  for (let week = 0; week < 6; week += 1) {
    const days: string[] = []
    for (let index = 0; index < 7; index += 1) {
      days.push(isoOf(cursor))
      cursor.setDate(cursor.getDate() + 1)
    }
    weeks.push(days)
  }
  return weeks.filter((week) => week.some((day) => day.startsWith(prefix)))
}

/**
 * The month before or after one.
 * @param prefix - the month as `yyyy-mm`.
 * @param delta - months to move, negative for earlier.
 * @returns the month it lands on, as `yyyy-mm`.
 */
export function shiftMonth(prefix: string, delta: number): string {
  const year = Number(prefix.slice(0, 4))
  const month = Number(prefix.slice(5, 7)) - 1
  const moved = new Date(year, month + delta, 1)
  return `${moved.getFullYear()}-${pad(moved.getMonth() + 1)}`
}

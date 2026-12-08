/**
 * Dates, said the way the pages say them.
 *
 * Kept apart from the pages so the wording is tested once: the same day reads
 * the same on the calendar and in a list.
 */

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
 * @returns `Today`, `Tomorrow`, `Yesterday`, or the plain date.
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

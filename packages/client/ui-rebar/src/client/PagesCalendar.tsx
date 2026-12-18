/**
 * The Host's calendar.
 *
 * Every square comes from the schedule catalogue the harness itself keeps: the
 * tasks and reminders the Host will run, on the day they next run. Nothing here
 * comes from a conversation, and a record whose instant will not parse is left
 * out rather than placed on a guess.
 */
import { useMemo, useState } from 'react'
import { title } from './labels.ts'
import { WEEKDAYS, monthGrid, monthTitle, shiftMonth } from './month.ts'
import { dayText, dayWord, todayIso } from './shape.ts'
import { useSource } from './sources.ts'
import css from './Pages.module.css'

/** What a schedule record must offer to be drawn. */
interface ScheduleRow {
  readonly id?: unknown
  readonly title?: unknown
  readonly kind?: unknown
  readonly status?: unknown
  readonly scheduledAt?: unknown
}

/** One entry, placed on the calendar. */
interface Task {
  readonly key: string
  readonly title: string
  readonly kind: string
  readonly status: string
  readonly day: string
  readonly clock: string
}

const KINDS: Record<string, string> = {
  after: 'Once',
  at: 'Once',
  every: 'Repeating',
  daily: 'Daily',
  weekly: 'Weekly',
  cron: 'Cron',
  rrule: 'Repeating',
}

function pad(value: number): string {
  return value < 10 ? `0${value}` : String(value)
}

function label(value: unknown, fallback: string): string {
  return typeof value === 'string' && value !== '' ? value : fallback
}

/**
 * Place one schedule record, in the reader's own time zone.
 * @param row - the record as the Host sent it.
 * @param index - where it sits, for records with no id.
 * @returns the task, or null when it carries no usable instant.
 */
function toTask(row: unknown, index: number): Task | null {
  if (typeof row !== 'object' || row === null) return null
  const record = row as ScheduleRow
  if (typeof record.scheduledAt !== 'string') return null
  const when = new Date(record.scheduledAt)
  if (Number.isNaN(when.getTime())) return null
  const day = `${when.getFullYear()}-${pad(when.getMonth() + 1)}-${pad(when.getDate())}`
  return {
    key: label(record.id, `row ${index + 1}`),
    title: title(label(record.title, 'Untitled task')),
    kind: KINDS[label(record.kind, '')] ?? title(label(record.kind, 'Task')),
    status: title(label(record.status, 'Unknown')),
    day,
    clock: `${pad(when.getHours())}:${pad(when.getMinutes())}`,
  }
}

/**
 * One square's chips.
 * @param tasks - everything on that day, already ordered.
 * @returns up to two objects and a count of the rest.
 */
function chipsOf(tasks: readonly Task[]): { shown: readonly Task[]; rest: number } {
  return { shown: tasks.slice(0, 2), rest: Math.max(0, tasks.length - 2) }
}

/**
 * What a square says when it holds more than it can show.
 * @param rest - how many are hidden.
 * @returns the label, or an empty string.
 */
function moreText(rest: number): string {
  if (rest === 0) return ''
  return `+${rest} more`
}

/**
 * How many entries a day holds.
 * @param count - the number.
 * @returns the sentence.
 */
function entriesText(count: number): string {
  return count === 1 ? '1 entry' : `${count} entries`
}

function DayCell({
  day,
  month,
  tasks,
  chosen,
  today,
  onPick,
}: {
  readonly day: string
  readonly month: string
  readonly tasks: readonly Task[]
  readonly chosen: string
  readonly today: string
  readonly onPick: (day: string) => void
}) {
  const outside = day.startsWith(month) ? '' : css.calOut
  const isToday = day === today ? css.calToday : ''
  const isChosen = day === chosen ? css.calChosen : ''
  const chips = chipsOf(tasks)
  return (
    <button
      type="button"
      className={`${css.calCell} ${outside} ${isToday} ${isChosen}`}
      aria-label={`${dayText(day)}${tasks.length === 0 ? '' : `, ${entriesText(tasks.length)}`}`}
      onClick={() => { onPick(day) }}
    >
      <span className={css.calDay}>{Number(day.slice(8))}</span>
      {chips.shown.map(task => (
        <span key={task.key} className={css.calEvent}>
          {task.clock} {task.title}
        </span>
      ))}
      {chips.rest === 0 ? null : <span className={css.calMore}>{moreText(chips.rest)}</span>}
    </button>
  )
}

function DayList({ tasks }: { readonly tasks: readonly Task[] }) {
  if (tasks.length === 0) {
    return <p className={css.empty} data-state="empty">Nothing is scheduled for this day.</p>
  }
  return (
    <ul className={css.events}>
      {tasks.map(task => (
        <li key={task.key} className={css.event}>
          <span className={css.eventWhen}>{task.clock}</span>
          <span className={css.eventMain}>
            {task.title}
            <span className={css.eventTool}>{task.kind}</span>
          </span>
          <span className={css.eventAmount}>{task.status}</span>
        </li>
      ))}
    </ul>
  )
}

function Month({ tasks, today }: { readonly tasks: readonly Task[]; readonly today: string }) {
  const [month, setMonth] = useState(today.slice(0, 7))
  const [chosen, setChosen] = useState(today)
  const byDay = useMemo(() => {
    const map = new Map<string, Task[]>()
    for (const task of tasks) {
      const list = map.get(task.day)
      if (list === undefined) map.set(task.day, [task])
      else list.push(task)
    }
    for (const list of map.values()) list.sort((left, right) => left.clock.localeCompare(right.clock))
    return map
  }, [tasks])
  const weeks = monthGrid(month)
  const chosenTasks = byDay.get(chosen) ?? []
  return (
    <div className={css.calPanel}>
      <div className={css.calBar}>
        <span className={css.calTitle}>{monthTitle(month)}</span>
        <span className={css.spacer} />
        <button type="button" className={css.calStep} onClick={() => { setMonth(shiftMonth(month, -1)) }} aria-label="Previous month">Previous</button>
        <button type="button" className={css.calStep} onClick={() => { setMonth(today.slice(0, 7)); setChosen(today) }}>Today</button>
        <button type="button" className={css.calStep} onClick={() => { setMonth(shiftMonth(month, 1)) }} aria-label="Next month">Next</button>
      </div>
      <div className={css.calHead}>
        {WEEKDAYS.map(name => (
          <span key={name} className={css.calHeadCell}>{name}</span>
        ))}
      </div>
      <div className={css.calGrid}>
        {weeks.map(week => (
          week.map(day => (
            <DayCell
              key={day}
              day={day}
              month={month}
              tasks={byDay.get(day) ?? []}
              chosen={chosen}
              today={today}
              onPick={setChosen}
            />
          ))
        ))}
      </div>
      <section className={css.day}>
        <header className={css.dayRow}>
          <h2 className={css.dayHead}>{dayWord(chosen, today)}</h2>
          <span className={css.dayCount}>{entriesText(chosenTasks.length)}</span>
        </header>
        <DayList tasks={chosenTasks} />
      </section>
    </div>
  )
}

function notice(status: string, reason: string): string {
  if (status === 'waiting') return 'The Host has not offered its calendar to this page yet.'
  if (status === 'loading') return 'Reading the Host calendar.'
  if (status === 'error') return `The Host would not read its calendar (${reason}).`
  return 'The Host has nothing scheduled.'
}

/** The calendar page. */
export function PagesCalendar() {
  const today = todayIso()
  const { rows, status, reason } = useSource('schedule')
  const tasks: Task[] = []
  rows.forEach((row, index) => {
    const task = toTask(row, index)
    if (task !== null) tasks.push(task)
  })
  return (
    <div className={css.sheet}>
      <div className={css.pageHead}>
        <div>
          <h1 className={css.h1}>Calendar</h1>
          <p className={css.pageSub}>{entriesText(tasks.length)} from the Host. Times in your time zone.</p>
        </div>
      </div>
      <div className={css.stats}>
        <div className={css.stat}>
          <span className={css.statValue}>{tasks.length}</span>
          <span className={css.statLabel}>Scheduled entries</span>
        </div>
        <div className={css.stat}>
          <span className={css.statValue}>{tasks.filter(task => task.day === today).length}</span>
          <span className={css.statLabel}>Today</span>
        </div>
        <div className={css.stat}>
          <span className={css.statValue}>{new Set(tasks.map(task => task.day)).size}</span>
          <span className={css.statLabel}>Days with entries</span>
        </div>
      </div>
      {status === 'ready'
        ? <Month tasks={tasks} today={today} />
        : <p className={css.empty} data-state={status}>{notice(status, reason)}</p>}
    </div>
  )
}

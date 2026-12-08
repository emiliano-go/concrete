import { useMemo, useState } from 'react'

import { title } from './labels.ts'
import { monthGrid, monthTitle, pad, shiftMonth, WEEKDAYS } from './month.ts'
import { useSchedule, type ScheduleState } from './scheduleSource.ts'
import { dayText, dayWord, todayIso } from './shape.ts'
import css from './Pages.module.css'

/** One scheduled thing, reduced to what a square and a row need. */
interface Task {
  readonly id: string
  readonly label: string
  readonly kind: string
  readonly status: string
  /** The day it next runs, `yyyy-mm-dd` in the reader's own zone. */
  readonly day: string
  /** The time it next runs, `hh:mm`. */
  readonly clock: string
}

/**
 * The Host's calendar.
 *
 * Every task and reminder the harness holds, on the day it next runs. This page
 * reads the Host's schedule catalogue, so nothing here came out of a
 * conversation and nothing is inferred: an entry without a readable instant is
 * left out rather than guessed at.
 */
export function PagesCalendar() {
  const today = todayIso()
  const state = useSchedule()
  const tasks = state.entries.map(toTask).filter((task) => task.day !== '')
  return (
    <div className={css.sheet}>
      <p className={css.kicker}>The harness, scheduled</p>
      <h1 className={css.h1}>Calendar</h1>
      <p className={css.lede}>
        Every task and reminder the Host holds, on the day it next runs. None of
        this comes from a conversation: it is the schedule the harness keeps.
      </p>
      {state.status === 'ready'
        ? <Month tasks={tasks} today={today} />
        : <p className={css.empty}>{notice(state)}</p>}
    </div>
  )
}

/**
 * A month of the Host calendar, with the chosen day below it.
 * @param props - the tasks and today.
 */
function Month({ tasks, today }: { tasks: readonly Task[]; today: string }) {
  const [month, setMonth] = useState(() => today.slice(0, 7))
  const [chosen, setChosen] = useState(today)
  const byDay = useMemo(() => {
    const map = new Map<string, Task[]>()
    for (const task of tasks) {
      const bucket = map.get(task.day)
      if (bucket === undefined) map.set(task.day, [task])
      else bucket.push(task)
    }
    return map
  }, [tasks])
  const weeks = monthGrid(month)
  return (
    <>
      <div className={css.calBar}>
        <h2 className={css.calMonth}>{monthTitle(month)}</h2>
        <div className={css.calNav}>
          <button
            type="button"
            className={css.calStep}
            onClick={() => { setMonth(shiftMonth(month, -1)) }}
          >
            Previous
          </button>
          <button
            type="button"
            className={css.calStep}
            onClick={() => { setMonth(today.slice(0, 7)); setChosen(today) }}
          >
            Today
          </button>
          <button
            type="button"
            className={css.calStep}
            onClick={() => { setMonth(shiftMonth(month, 1)) }}
          >
            Next
          </button>
        </div>
      </div>
      <div className={css.calGrid}>
        {WEEKDAYS.map((name) => <span key={name} className={css.calHead}>{name}</span>)}
        {weeks.map((week) => week.map((day) => (
          <DayCell
            key={day}
            day={day}
            month={month}
            today={today}
            chosen={chosen}
            tasks={byDay.get(day) ?? []}
            onPick={setChosen}
          />
        )))}
      </div>
      <DayTasks day={chosen} today={today} tasks={byDay.get(chosen) ?? []} />
    </>
  )
}

/**
 * One square of the month.
 * @param props - the day, its month, and what runs on it.
 */
function DayCell({ day, month, today, chosen, tasks, onPick }: {
  day: string
  month: string
  today: string
  chosen: string
  tasks: readonly Task[]
  onPick: (day: string) => void
}) {
  const outside = day.startsWith(month) ? '' : css.calOut
  const isToday = day === today ? css.calToday : ''
  const isChosen = day === chosen ? css.calChosen : ''
  const more = tasks.length > 2 ? `+${tasks.length - 2}` : ''
  return (
    <button
      type="button"
      className={`${css.calCell} ${outside} ${isToday} ${isChosen}`}
      onClick={() => { onPick(day) }}
      aria-label={dayWords(day, tasks.length)}
    >
      <span className={css.calDay}>{Number(day.slice(8, 10))}</span>
      {tasks.slice(0, 2).map((task) => (
        <span key={task.id} className={css.calEvent}>{chipOf(task)}</span>
      ))}
      <span className={css.calMore}>{more}</span>
    </button>
  )
}

/**
 * The chosen day, as a list of what runs.
 * @param props - the day, today, and its tasks.
 */
function DayTasks({ day, today, tasks }: {
  day: string
  today: string
  tasks: readonly Task[]
}) {
  if (tasks.length === 0) {
    return (
      <section className={css.day}>
        <header className={css.dayRow}>
          <h2 className={css.dayHead}>{dayWord(day, today)}</h2>
        </header>
        <p className={css.empty}>Nothing is scheduled for this day.</p>
      </section>
    )
  }
  return (
    <section className={css.day}>
      <header className={css.dayRow}>
        <h2 className={css.dayHead}>{dayWord(day, today)}</h2>
        <span className={css.dayCount}>{entriesText(tasks.length)}</span>
      </header>
      <ul className={css.events}>
        {tasks.map((task) => (
          <li key={task.id} className={css.event}>
            <span className={css.eventWhen}>{task.clock}</span>
            <span className={css.eventMain}>
              {task.label}
              <span className={css.eventTool}>{task.kind}</span>
            </span>
            <span className={css.eventAmount}>{task.status}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

/**
 * One schedule entry as a task.
 * @param entry - the catalogue entry.
 * @returns the task, with '' day and clock when its instant will not parse.
 */
function toTask(entry: {
  readonly id: string
  readonly title: string
  readonly kind: string
  readonly scheduledAt: string
  readonly status: string
}): Task {
  const at = new Date(entry.scheduledAt)
  const readable = !Number.isNaN(at.getTime())
  return {
    id: entry.id,
    label: title(entry.title),
    kind: kindWord(entry.kind),
    status: statusWord(entry.status),
    day: readable ? `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}` : '',
    clock: readable ? `${pad(at.getHours())}:${pad(at.getMinutes())}` : '',
  }
}

/** The words a rule goes by. */
const KINDS: Record<string, string> = {
  after: 'Once',
  at: 'Once',
  every: 'Repeating',
  daily: 'Daily',
  weekly: 'Weekly',
  cron: 'Cron',
  rrule: 'Repeating',
}

/**
 * A rule as a word.
 * @param kind - the stored discriminator.
 * @returns the word to draw.
 */
function kindWord(kind: string): string {
  return KINDS[kind] ?? title(kind)
}

/**
 * A task's status as a word.
 * @param status - the stored status.
 * @returns the word to draw.
 */
function statusWord(status: string): string {
  return title(status)
}

/**
 * What the page says before it can draw a month.
 * @param state - the read state.
 * @returns the sentence.
 */
function notice(state: ScheduleState): string {
  if (state.status === 'error') return `The Host would not read its calendar (${state.reason}).`
  if (state.status === 'ready') return 'The Host has nothing scheduled.'
  if (state.status === 'loading') return 'Reading the Host calendar.'
  return 'The Host has not offered its calendar to this page yet.'
}

/**
 * A task as a chip: the time first, then what it is.
 * @param task - the task.
 * @returns the chip text.
 */
function chipOf(task: Task): string {
  return `${task.clock} ${task.label}`
}

/**
 * What a square says to a screen reader.
 * @param day - the day.
 * @param count - how many tasks it holds.
 * @returns the sentence.
 */
function dayWords(day: string, count: number): string {
  const base = dayText(day)
  if (count === 0) return base
  if (count === 1) return `${base}, 1 entry`
  return `${base}, ${count} entries`
}

/**
 * How many tasks a day holds, in words.
 * @param count - the count.
 * @returns the phrase.
 */
function entriesText(count: number): string {
  if (count === 1) return '1 entry'
  return `${count} entries`
}

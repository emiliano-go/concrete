import { useMemo, useState } from 'react'

import { title, words } from './labels.ts'
import { monthGrid, monthTitle, shiftMonth, WEEKDAYS } from './month.ts'
import { money, type Archive, type Loaded } from './pagesData.ts'
import { agenda, dayText, dayWord, todayIso, type Daily, type Event, type Line } from './shape.ts'
import css from './Pages.module.css'

/**
 * The calendar.
 *
 * One month laid out as a grid, with the chosen day underneath it. Only dated
 * records have a square to sit on. A tool whose rows repeat at a time of day,
 * which is how meds are stored, has no day of its own, so it is listed once
 * below the grid rather than drawn on thirty-one squares.
 */
export function PagesCalendar({ archive }: { archive: Loaded<Archive> }) {
  const today = todayIso()
  const plan = archive.data === null ? null : agenda(archive.data, today)
  let why = 'Nothing dated has been stored yet.'
  if (archive.busy) why = 'Reading the archive.'
  if (archive.error !== '') why = `The model is not answering (${archive.error}).`
  return (
    <div className={css.sheet}>
      <p className={css.kicker}>What is scheduled</p>
      <h1 className={css.h1}>Calendar</h1>
      <p className={css.lede}>
        Every dated record the model kept, on the month it falls in. Pick a day
        to read it.
      </p>
      {plan === null ? <p className={css.empty}>{why}</p> : null}
      {plan === null ? null : <Month plan={plan} today={today} />}
    </div>
  )
}

/**
 * A month of the archive: the grid, the chosen day, and the tools that only
 * repeat.
 * @param props - the plan and today.
 */
function Month({ plan, today }: { plan: ReturnType<typeof agenda>; today: string }) {
  const [month, setMonth] = useState(() => today.slice(0, 7))
  const [chosen, setChosen] = useState(today)
  const byDay = useMemo(() => {
    const map = new Map<string, Event[]>()
    for (const day of plan.days) map.set(day.day, [...day.events])
    return map
  }, [plan])
  const weeks = monthGrid(month)
  const chosenEvents = byDay.get(chosen) ?? []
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
            events={byDay.get(day) ?? []}
            onPick={setChosen}
          />
        )))}
      </div>
      <DayEvents day={chosen} today={today} events={chosenEvents} />
      {plan.daily.length === 0 ? null : <DailyList groups={plan.daily} />}
    </>
  )
}

/**
 * One square of the month.
 * @param props - the day, the month it belongs to, and what is on it.
 */
function DayCell({ day, month, today, chosen, events, onPick }: {
  day: string
  month: string
  today: string
  chosen: string
  events: readonly Event[]
  onPick: (day: string) => void
}) {
  const outside = day.startsWith(month) ? '' : css.calOut
  const isToday = day === today ? css.calToday : ''
  const isChosen = day === chosen ? css.calChosen : ''
  const shown = events.slice(0, 2)
  const more = events.length > 2 ? `+${events.length - 2}` : ''
  return (
    <button
      type="button"
      className={`${css.calCell} ${outside} ${isToday} ${isChosen}`}
      onClick={() => { onPick(day) }}
      aria-label={dayWords(day, events.length)}
    >
      <span className={css.calDay}>{Number(day.slice(8, 10))}</span>
      {shown.map((event) => (
        <span key={`${event.tool}-${event.line.key}`} className={css.calEvent}>{chipOf(event)}</span>
      ))}
      <span className={css.calMore}>{more}</span>
    </button>
  )
}

/**
 * The chosen day, as a list.
 * @param props - the day, today, and its events.
 */
function DayEvents({ day, today, events }: {
  day: string
  today: string
  events: readonly Event[]
}) {
  if (events.length === 0) {
    return (
      <section className={css.day}>
        <header className={css.dayRow}>
          <h2 className={css.dayHead}>{dayWord(day, today)}</h2>
        </header>
        <p className={css.empty}>Nothing stored for this day.</p>
      </section>
    )
  }
  return (
    <section className={css.day}>
      <header className={css.dayRow}>
        <h2 className={css.dayHead}>{dayWord(day, today)}</h2>
        <span className={css.dayCount}>{entriesText(events.length)}</span>
      </header>
      <ul className={css.events}>
        {groupEvents(events).map((group) => (
          <li key={group.key} className={css.event}>
            <span className={css.eventWhen}>{group.clock}</span>
            <span className={css.eventMain}>
              {group.label}
              <span className={css.eventTool}>{group.tool}</span>
            </span>
            <span className={css.eventAmount}>{trailOf(group)}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

/**
 * The tools that repeat at a time of day rather than on a date.
 * @param props - the groups.
 */
function DailyList({ groups }: { groups: readonly Daily[] }) {
  return (
    <section className={css.dailyBlock}>
      <header className={css.dayRow}>
        <h2 className={css.dayHead}>Every Day</h2>
        <span className={css.dayCount}>Not dated, only timed</span>
      </header>
      {groups.map((group) => <DailyRow key={group.tool} group={group} />)}
    </section>
  )
}

/**
 * One repeating tool.
 * @param props - the group.
 */
function DailyRow({ group }: { group: Daily }) {
  return (
    <div className={css.dailyRow}>
      <span className={css.dailyTool}>{words(group.tool)}</span>
      <span className={css.dailyTimes}>{distinctTimes(group.lines).join(' · ')}</span>
    </div>
  )
}

/**
 * Records that say the same thing, counted once.
 *
 * The archive holds twenty identical meetings on one day. Drawing twenty
 * identical lines says nothing a count does not say better, and the count is
 * the honest reading: this is what was stored, however many times.
 */
interface EventGroup {
  readonly key: string
  readonly label: string
  readonly tool: string
  readonly clock: string
  readonly count: number
  readonly amount: number | null
}

/**
 * Fold a day's events into one row per distinct record.
 * @param events - the day's events.
 * @returns the groups, in the order they first appear.
 */
function groupEvents(events: readonly Event[]): EventGroup[] {
  const seen = new Map<string, EventGroup>()
  for (const event of events) {
    const key = `${event.tool}|${event.line.label}|${event.line.clock}`
    const held = seen.get(key)
    if (held === undefined) {
      const group: EventGroup = {
        key,
        label: title(event.line.label),
        tool: words(event.tool),
        clock: event.line.clock,
        count: 1,
        amount: event.line.amount,
      }
      seen.set(key, group)
      continue
    }
    seen.set(key, { ...held, count: held.count + 1 })
  }
  return [...seen.values()]
}

/**
 * The figure at the end of a grouped row: money if it carries any, otherwise
 * how many times the record was stored.
 * @param group - the group.
 * @returns the text, or ''.
 */
function trailOf(group: EventGroup): string {
  if (group.amount !== null) return money(group.amount)
  if (group.count > 1) return `${group.count} times`
  return ''
}

/**
 * A record as a chip on its square: the time first, then what it is.
 * @param event - the event.
 * @returns the chip text.
 */
function chipOf(event: Event): string {
  const label = title(event.line.label)
  if (event.line.clock === '') return label
  return `${event.line.clock} ${label}`
}

/**
 * What a square says to a screen reader.
 * @param day - the day.
 * @param count - how many events it holds.
 * @returns the sentence.
 */
function dayWords(day: string, count: number): string {
  const base = dayText(day)
  if (count === 0) return base
  if (count === 1) return `${base}, 1 entry`
  return `${base}, ${count} entries`
}

/**
 * How many events a day holds, in words.
 * @param count - the count.
 * @returns the phrase.
 */
function entriesText(count: number): string {
  if (count === 1) return '1 entry'
  return `${count} entries`
}

/**
 * The times a repeating tool uses, each said once.
 * @param lines - the tool's lines.
 * @returns the distinct times, in the order they were stored.
 */
function distinctTimes(lines: readonly Line[]): string[] {
  const seen = new Set<string>()
  for (const line of lines) seen.add(clockText(line.clock, line.settled))
  return [...seen]
}

/**
 * A repeating time, and whether it is done.
 * @param clock - `hh:mm`.
 * @param settled - the stored flag, or null.
 * @returns the phrase.
 */
function clockText(clock: string, settled: boolean | null): string {
  if (settled === true) return `${clock} done`
  return clock
}

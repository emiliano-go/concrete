/**
 * The calendar: every dated record in the archive, in one agenda.
 *
 * Rebar keeps no calendar tool. It keeps dates: a meeting has one, an invoice
 * and an issue have a due date, a book is due, a subscription renews, a contact
 * has a birthday, a trip has a day. Read together they are the thing a reader
 * actually wants, which is what is coming up. Tools that only repeat at a time
 * of day, like meds, are the daily block underneath.
 */
import type { Archive, Loaded } from './pagesData.ts'
import { agenda, dayWord, todayIso, type Daily, type Day } from './shape.ts'
import css from './Pages.module.css'

/**
 * One day of the agenda.
 * @param props - the day and today's date, for the words Today and Tomorrow.
 * @returns the day's heading and its entries.
 */
function DayBlock({ day, today }: { day: Day; today: string }) {
  const count = day.events.length === 1 ? '1 entry' : `${day.events.length} entries`
  return (
    <section className={css.day}>
      <header className={css.dayRow}>
        <h2 className={css.dayHead}>{dayWord(day.day, today)}</h2>
        <span className={css.dayCount}>{count}</span>
      </header>
      <ul className={css.events}>
        {day.events.map((event) => (
          <li key={`${event.tool}-${event.line.key}`} className={css.event}>
            <span className={css.eventWhen}>{event.line.clock}</span>
            <span className={css.eventMain}>
              {event.line.label}
              <span className={css.eventTool}>{event.tool}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

/**
 * A tool that repeats at a time of day rather than on a date.
 * @param props - the tool and its times.
 * @returns one row: the tool, then its times.
 */
function DailyBlock({ group }: { group: Daily }) {
  const times = group.lines
    .map((line) => `${line.clock}${line.settled === true ? ' done' : ''}`)
    .join(' · ')
  return (
    <div className={css.dailyRow}>
      <span className={css.dailyTool}>{group.tool}</span>
      <span className={css.dailyTimes}>{times}</span>
    </div>
  )
}

/**
 * The calendar page.
 * @param props - the archive and its loading state.
 * @returns the agenda, or the reason there is none.
 */
export function PagesCalendar({ archive }: { archive: Loaded<Archive> }) {
  const today = todayIso()
  const plan = archive.data === null ? null : agenda(archive.data, today)
  const why = archive.busy
    ? 'Reading the archive…'
    : `The model is not answering (${archive.error}), so there is nothing to date.`
  return (
    <div className={css.sheet}>
      <p className={css.kicker}>what is scheduled</p>
      <h1 className={css.h1}>Calendar</h1>
      <p className={css.lede}>
        Every dated record the model kept, read together: meetings, invoice and
        issue dues, book deadlines, subscription renewals, birthdays, trips. The
        daily block underneath is the tools that repeat at a time of day.
      </p>
      {plan === null ? <p className={css.empty}>{why}</p> : null}
      {plan === null ? null : (
        <div className={css.agenda}>
          {plan.days.map((day) => <DayBlock key={day.day} day={day} today={today} />)}
        </div>
      )}
      {plan === null || plan.daily.length === 0 ? null : (
        <section className={css.dailyBlock}>
          <header className={css.dayRow}>
            <h2 className={css.dayHead}>Every day</h2>
            <span className={css.dayCount}>not dated, only timed</span>
          </header>
          {plan.daily.map((group) => <DailyBlock key={group.tool} group={group} />)}
        </section>
      )}
      {plan !== null && plan.days.length === 0 ? (
        <p className={css.empty}>Nothing dated has been stored yet.</p>
      ) : null}
    </div>
  )
}

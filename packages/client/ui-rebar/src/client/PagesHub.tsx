/**
 * The overview: every tool rebar has, one card each, one click from its page.
 *
 * The cards are drawn from the shipped tool list rather than from the archive,
 * so the pages stay reachable while the model is restarting and a tool with
 * nothing stored yet is still visible instead of silently missing.
 */
import { routeHash } from './pagesRoute.ts'
import { titleCase, words } from './labels.ts'
import {
  money,
  sampleFor,
  toolTotal,
  type Archive,
  type Loaded,
} from './pagesData.ts'
import { TOOL_GROUPS } from './tools.ts'
import { MATH_GROUP_TITLE, MATH_TOOLS } from './mathTools.ts'
import css from './Pages.module.css'

/** A card's count, in the live colour only when there is something in it. */
const countClass = (count: number) =>
  (count > 0 ? `${css.count} ${css.countLive}` : css.count)

/**
 * Everything the model keeps, grouped the way the composer groups it.
 * @param props - the archive, once loaded.
 * @returns the overview page.
 */
export function PagesHub({ archive }: { archive: Loaded<Archive> }) {
  const data = archive.data
  const known = new Set(TOOL_GROUPS.flatMap((group) => group.tools.map((tool) => tool.name)))
  const extra = data === null
    ? []
    : Object.keys(data.tools).filter((name) => !known.has(name)).sort()

  const inUse = data === null
    ? 0
    : Object.values(data.tools).filter((tool) => tool.count > 0).length
  const spend = data === null
    ? 0
    : Object.values(data.tools).reduce((sum, tool) => sum + toolTotal(tool), 0)

  return (
    <div className={css.sheet}>
      <p className={css.kicker}>Rebar, up close</p>
      <h1 className={css.h1}>Everything the model keeps</h1>
      <p className={css.lede}>
        rebar answers from records it owns rather than from memory of the
        conversation. Each tool below has its own page: the fields it stores,
        the phrase that reaches it, and every row that is in it right now.
      </p>

      <div className={css.stats}>
        <div className={css.stat}>
          <span className={css.statValue}>{data === null ? '-' : data.total}</span>
          <span className={css.statLabel}>Records</span>
        </div>
        <div className={css.stat}>
          <span className={css.statValue}>
            {data === null
              ? TOOL_GROUPS.reduce((n, g) => n + g.tools.length, 0)
              : `${inUse} of ${Object.keys(data.tools).length}`}
          </span>
          <span className={css.statLabel}>Tools in use</span>
        </div>
        <div className={css.stat}>
          <span className={css.statValue}>{data === null ? '-' : money(spend)}</span>
          <span className={css.statLabel}>Tracked spend</span>
        </div>
      </div>

      {archive.error !== '' ? (
        <p className={css.error}>
          The model is not answering ({archive.error}). These pages still open,
          but a page with no data in it means the archive was unreachable, not
          that the tool is empty.
        </p>
      ) : null}

      {TOOL_GROUPS.map((group) => (
        <section key={group.title}>
          <h2 className={css.h2}>{titleCase(group.title)}</h2>
          <div className={css.grid}>
            {group.tools.map((entry) => {
              const tool = data?.tools[entry.name]
              const count = tool?.count ?? 0
              const total = tool === undefined ? 0 : toolTotal(tool)
              return (
                <a
                  key={entry.name}
                  className={css.card}
                  href={routeHash({ kind: 'tool', name: entry.name })}
                  aria-label={`Open the ${words(entry.name)} page`}
                >
                  <span className={css.cardTop}>
                    <span className={css.cardName}>{words(entry.name)}</span>
                    <span className={countClass(count)}>{count}</span>
                  </span>
                  <span className={css.cardFields}>
                    {entry.fields.slice(0, 5).map((field) => (
                      <span key={field} className={css.field}>{words(field)}</span>
                    ))}
                  </span>
                  <span className={css.cardSample}>{entry.sample}</span>
                  {total > 0 ? (
                    <span className={css.cardMoney}>{money(total)} tracked</span>
                  ) : null}
                  <span className={css.cardGo}>Open page</span>
                </a>
              )
            })}
          </div>
        </section>
      ))}

      <section>
        <h2 className={css.h2}>{MATH_GROUP_TITLE}</h2>
        <div className={css.grid}>
          {MATH_TOOLS.map((entry) => (
            <a
              key={entry.name}
              className={css.card}
              href={routeHash({ kind: 'tool', name: entry.name })}
              aria-label={`Open the ${words(entry.name)} page`}
            >
              <span className={css.cardTop}>
                <span className={css.cardName}>{words(entry.name)}</span>
              </span>
              <span className={css.cardFields}>
                {entry.args.length === 0 ? (
                  <span className={css.field}>no arguments</span>
                ) : entry.args.slice(0, 5).map((arg) => (
                  <span key={arg.name} className={css.field}>{arg.name}</span>
                ))}
              </span>
              <span className={css.cardSample}>{entry.role}</span>
              <span className={css.cardGo}>Open page</span>
            </a>
          ))}
        </div>
        <p className={css.hint}>
          These run the math server rather than keeping records, so a page here
          says what the call answers instead of what is stored.
        </p>
      </section>

      {extra.length > 0 ? (
        <section>
          <h2 className={css.h2}>Other</h2>
          <div className={css.grid}>
            {extra.map((name) => {
              const tool = data?.tools[name]
              return (
                <a
                  key={name}
                  className={css.card}
                  href={routeHash({ kind: 'tool', name })}
                  aria-label={`Open the ${words(name)} page`}
                >
                  <span className={css.cardTop}>
                    <span className={css.cardName}>{words(name)}</span>
                    <span className={countClass(tool?.count ?? 0)}>{tool?.count ?? 0}</span>
                  </span>
                  <span className={css.cardSample}>
                    {sampleFor(name) === '' ? 'kept by the model' : sampleFor(name)}
                  </span>
                  <span className={css.cardGo}>Open page</span>
                </a>
              )
            })}
          </div>
        </section>
      ) : null}

      <p className={css.h2}>Reading, not editing</p>
      <p className={css.lede}>
        Every page here reads. Nothing on them writes to the archive, because a
        second way in would be a second thing to validate. To change anything,
        say it in the conversation: the model checks the turn, then records it.
        The <strong>Records</strong> page shows all of it in one place, and{' '}
        <strong>Health</strong> shows what the model reports about itself.
      </p>
    </div>
  )
}

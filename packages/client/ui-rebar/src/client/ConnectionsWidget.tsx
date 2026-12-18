/**
 * Dashboard display for generic MCP-backed connections.
 */
import { IconRightUpOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { useConnections, type DashboardConnectionItem } from './connections.ts'
import { externalHref } from './links.ts'
import { openPage } from './pagesRoute.ts'
import css from './Pages.module.css'

function dateText(value: string): string {
  if (value === '') return ''
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return value
  return new Intl.DateTimeFormat(undefined, {
    month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  }).format(parsed)
}

function linkFor(item: DashboardConnectionItem) {
  const href = externalHref(item.url)
  if (href === undefined) return null
  return (
    <a className={css.iconLink} href={href} target="_blank" rel="noreferrer" aria-label={`Open ${item.title}`}>
      <IconRightUpOutlineRegular size={14} />
    </a>
  )
}

/** Render one connection's cached items in the chosen widget shape. */
export function ConnectionItems({
  widget,
  items,
}: {
  readonly widget: 'list' | 'cards' | 'calendar' | 'stats'
  readonly items: readonly DashboardConnectionItem[]
}) {
  if (widget === 'cards') {
    return (
      <div className={css.connectionCards}>
        {items.map((item, index) => (
          <article key={`${item.id}-${index}`} className={css.connectionCard}>
            <div className={css.connectionCardTop}>
              <span className={css.connectionCardTitle}>{item.title}</span>
              {linkFor(item)}
            </div>
            {item.subtitle === '' ? null : <p className={css.connectionCardSub}>{item.subtitle}</p>}
            <div className={css.connectionCardMeta}>
              {item.date === '' ? null : <span>{dateText(item.date)}</span>}
              {item.amount === null ? null : <span className={css.connectionAmount}>{item.amount}</span>}
            </div>
          </article>
        ))}
      </div>
    )
  }
  if (widget === 'stats') {
    const total = items.reduce((sum, item) => sum + (item.amount ?? 0), 0)
    const dated = items.map(item => item.date).filter(value => value !== '').sort()
    return (
      <div className={css.stats}>
        <div className={css.stat}>
          <span className={css.statValue}>{items.length}</span>
          <span className={css.statLabel}>Items</span>
        </div>
        {total === 0 ? null : (
          <div className={css.stat}>
            <span className={css.statValue}>{Number.isInteger(total) ? total : total.toFixed(2)}</span>
            <span className={css.statLabel}>Total</span>
          </div>
        )}
        {dated.length === 0 ? null : (
          <div className={css.stat}>
            <span className={css.statValue}>{dateText(dated[dated.length - 1] ?? '')}</span>
            <span className={css.statLabel}>Latest</span>
          </div>
        )}
      </div>
    )
  }
  return (
    <ul className={css.rows}>
      {items.map((item, index) => widget === 'calendar' ? (
        <li key={`${item.id}-${index}`} className={css.row}>
          <span className={css.rowWhen}>{dateText(item.date) || '—'}</span>
          <span className={css.rowMain}>
            {item.title}
            {item.subtitle === '' ? null : <span className={css.rowNote}>{item.subtitle}</span>}
          </span>
          {linkFor(item)}
        </li>
      ) : (
        <li key={`${item.id}-${index}`} className={css.connectionListItem}>
          <span className={css.rowMain}>
            {item.title}
            {item.subtitle === '' ? null : <span className={css.rowNote}>{item.subtitle}</span>}
          </span>
          <span className={css.connectionRowMeta}>
            {item.date === '' ? null : <span className={css.rowTag}>{dateText(item.date)}</span>}
            {linkFor(item)}
          </span>
        </li>
      ))}
    </ul>
  )
}

/** One Today-page section per configured connection. */
export function ConnectionsWidget() {
  const state = useConnections()
  if (state.connections.length === 0) return null
  return (
    <>
      {state.feed.map(entry => (
        <section key={entry.id} className={css.block}>
          <div className={css.blockHead}>
            <h2 className={css.h2}>{entry.title}</h2>
            <span className={css.blockCount}>
              {entry.error !== '' ? 'error' : entry.items.length === 0 ? 'empty' : `${entry.items.length} items`}
            </span>
          </div>
          <div className={css.panel}>
            {entry.error !== '' && entry.items.length === 0 ? (
              <div className={css.emptyBlock}>
                <p className={css.emptyText}>{entry.error}</p>
                <button type="button" className={css.emptyAction} onClick={() => { openPage({ kind: 'connections' }) }}>
                  Open connections
                </button>
              </div>
            ) : entry.items.length === 0 ? (
              <div className={css.emptyBlock}>
                <p className={css.emptyText}>Nothing returned right now.</p>
                <button type="button" className={css.emptyAction} onClick={() => { openPage({ kind: 'connections' }) }}>
                  Open connection
                </button>
              </div>
            ) : (
              <ConnectionItems widget={entry.widget} items={entry.items} />
            )}
          </div>
          {entry.error !== '' && entry.items.length > 0 ? <p className={css.note}>{entry.error}</p> : null}
        </section>
      ))}
    </>
  )
}

/** Dashboard overview widget for the connected Canvas feed. */
import { IconRightUpOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { useCanvas } from './canvas.ts'
import { externalHref } from './links.ts'
import { openPage } from './pagesRoute.ts'
import css from './Pages.module.css'

function dueText(iso: string): string {
  if (iso === '') return 'No due date'
  const when = new Date(iso)
  if (Number.isNaN(when.getTime())) return iso
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  }).format(when)
}

/** Canvas upcoming work on the Today page. */
export function CanvasWidget() {
  const state = useCanvas()
  const connected = state.connection?.connected === true
  const items = state.items.slice(0, 5)
  const count = connected
    ? (items.length === 0 ? 'nothing due' : items.length === 1 ? '1 upcoming' : `${items.length} upcoming`)
    : 'not connected'
  return (
    <section className={css.block}>
      <div className={css.blockHead}>
        <h2 className={css.h2}>Canvas</h2>
        <span className={css.blockCount}>{count}</span>
      </div>
      <div className={css.panel}>
        {connected ? (
          items.length === 0 ? (
            <div className={css.emptyBlock}>
              <p className={css.emptyText}>{state.feedError === '' ? 'Nothing due in Canvas right now.' : state.feedError}</p>
              <button type="button" className={css.emptyAction} onClick={() => { openPage({ kind: 'canvas' }) }}>
                Open Canvas
              </button>
            </div>
          ) : (
            <ul className={css.rows}>
              {items.map(item => (
                <li key={`${item.id}-${item.title}`} className={css.row}>
                  <span className={css.rowWhen}>{dueText(item.dueAt)}</span>
                  <span className={css.rowMain}>
                    {item.title}
                    {item.courseName === '' ? null : <span className={css.rowNote}>{item.courseName}</span>}
                  </span>
                  {externalHref(item.url) === undefined ? null : (
                    <a className={css.iconLink} href={externalHref(item.url)} target="_blank" rel="noreferrer" aria-label={`Open ${item.title} in Canvas`}>
                      <IconRightUpOutlineRegular size={14} />
                    </a>
                  )}
                </li>
              ))}
            </ul>
          )
        ) : (
          <div className={css.emptyBlock}>
            <p className={css.emptyText}>Connect Canvas to show upcoming coursework here.</p>
            <button type="button" className={css.emptyAction} onClick={() => { openPage({ kind: 'canvas' }) }}>
              Connect Canvas
            </button>
          </div>
        )}
      </div>
    </section>
  )
}

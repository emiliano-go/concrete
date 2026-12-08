/**
 * The page layer: rebar's surfaces, each at its own address.
 *
 * The layer sits above the frame because that is what makes a page a page: the
 * transcript is not narrowed to a column beside it, and closing returns to the
 * conversation exactly as it was. Every page is reachable by hash, so a link
 * can be shared and the back button does what it says.
 */
import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { closePage, openPage, useRebarRoute, type RebarRoute } from './pagesRoute.ts'
import { useArchive, type Archive, type Loaded } from './pagesData.ts'
import { PagesHub } from './PagesHub.tsx'
import { PagesCalendar } from './PagesCalendar.tsx'
import { PagesTool } from './PagesTool.tsx'
import { PagesRecords } from './PagesRecords.tsx'
import { PagesHealth } from './PagesHealth.tsx'
import { PagesMath } from './PagesMath.tsx'
import { mathTool } from './mathTools.ts'
import css from './Pages.module.css'

/** A tab's classes, with the active one marked. */
const tabClass = (on: boolean) => (on ? `${css.tab} ${css.tabOn}` : css.tab)

/**
 * The page layer, rendered only while an address names one of its pages.
 *
 * The page is portalled to the document body rather than left in the overlay
 * host it is registered in: that host is one stacking context inside the frame,
 * and the frame already draws bars above it. Portalling puts the page in the
 * root context, where a page really is on top of the application.
 */
export function RebarPages() {
  const route = useRebarRoute()
  if (route === null) return null
  return createPortal(<Layer route={route} />, document.body)
}

/**
 * The layer itself, with the archive fetched once for every page under it.
 * @param props - the page the address names.
 * @returns the frame, its bar and the page inside it.
 */
function Layer({ route }: { route: RebarRoute }) {
  const archive = useArchive()
  const body = useRef<HTMLDivElement | null>(null)
  const root = useRef<HTMLDivElement | null>(null)
  const name = route.kind === 'tool' ? route.name : ''
  const math = route.kind === 'tool' ? mathTool(route.name) : null

  // A page opens focused, so Tab moves through the page and not the transcript
  // it is covering.
  useEffect(() => {
    root.current?.focus()
  }, [])

  // Escape leaves the layer, the same way it leaves every other full surface.
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') closePage()
    }
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('keydown', onKey) }
  }, [])

  // A new page starts at its own top, not wherever the last one was scrolled.
  useEffect(() => {
    body.current?.scrollTo({ top: 0 })
  }, [route.kind, name])

  const archived: Loaded<Archive> = archive

  return (
    <div className={css.page} role="region" aria-label="rebar" ref={root} tabIndex={-1}>
      <header className={css.top}>
        <div className={css.brandRow}>
          <span className={css.mark} aria-hidden="true" />
          <span className={css.brand}>rebar</span>
        </div>
        <nav className={css.nav} aria-label="rebar pages">
          <button
            type="button"
            className={tabClass(route.kind === 'hub')}
            onClick={() => { openPage({ kind: 'hub' }) }}
          >
            Overview
          </button>
          <button
            type="button"
            className={tabClass(route.kind === 'calendar')}
            onClick={() => { openPage({ kind: 'calendar' }) }}
          >
            Calendar
          </button>
          <button
            type="button"
            className={tabClass(route.kind === 'records')}
            onClick={() => { openPage({ kind: 'records' }) }}
          >
            Records
          </button>
          <button
            type="button"
            className={tabClass(route.kind === 'health')}
            onClick={() => { openPage({ kind: 'health' }) }}
          >
            Health
          </button>
        </nav>
        <span className={css.spacer} />
        {archive.data !== null && (
          <span className={css.pill}>
            <span className={css.dot} aria-hidden="true" />
            {archive.data.total} saved
          </span>
        )}
        {archive.data === null && archive.error !== '' && (
          <span className={css.pill}>
            <span className={`${css.dot} ${css.dotBad}`} aria-hidden="true" />
            no answer
          </span>
        )}
        <button
          type="button"
          className={css.close}
          onClick={closePage}
          title="Back to the conversation"
        >
          Back to chat
        </button>
      </header>

      <div className={css.body} ref={body}>
        {route.kind === 'hub' ? <PagesHub archive={archived} /> : null}
        {route.kind === 'calendar' ? <PagesCalendar archive={archived} /> : null}
        {route.kind === 'tool' && math === null
          ? <PagesTool archive={archived} name={route.name} />
          : null}
        {math === null ? null : <PagesMath tool={math} />}
        {route.kind === 'records' ? <PagesRecords archive={archived} /> : null}
        {route.kind === 'health' ? <PagesHealth /> : null}
        {route.kind === 'missing' ? (
          <div className={css.sheet}>
            <p className={css.kicker}>not a page</p>
            <h1 className={css.h1}>There is nothing at that address</h1>
            <p className={css.lede}>
              The link points at <code>{route.path}</code>, which is not one of
              these pages. The overview lists everything that is.
            </p>
            <p style={{ marginTop: 18 }}>
              <button
                type="button"
                className={`${css.action} ${css.primary}`}
                onClick={() => { openPage({ kind: 'hub' }) }}
              >
                Go to the overview
              </button>
            </p>
          </div>
        ) : null}
      </div>
    </div>
  )
}

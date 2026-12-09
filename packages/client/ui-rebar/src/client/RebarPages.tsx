/**
 * The page layer: the Host's surfaces, each at its own address.
 *
 * The layer sits above the frame because that is what makes a page a page: the
 * transcript is not narrowed to a column beside it, and closing returns to the
 * conversation exactly as it was. Every page is reachable by hash, so a link
 * can be shared and the back button does what it says.
 */
import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { closePage, openOverviewOnBoot, openPage, useRebarRoute, type NativePage, type RebarRoute } from './pagesRoute.ts'
import { PagesHub } from './PagesHub.tsx'
import { PagesTracked, PagesTrackedTool } from './PagesTracked.tsx'
import { PagesCalendar } from './PagesCalendar.tsx'
import { PagesCapabilities } from './PagesCapabilities.tsx'
import { PagesMemory } from './PagesMemory.tsx'
import { PagesNative } from './PagesNative.tsx'
import { PagesMath } from './PagesMath.tsx'
import { mathTool } from './mathTools.ts'
import css from './Pages.module.css'

/** A tab's classes, with the active one marked. */
const tabClass = (on: boolean) => (on ? `${css.tab} ${css.tabOn}` : css.tab)

/** What each Host surface is called. The page says nothing else about it. */
const NATIVE_HEADINGS: Record<NativePage, string> = {
  models: 'Models',
  plugins: 'Plugins',
}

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

  // The app opens on the overview, so a load or a reload shows what is on today
  // before the transcript. Closing the layer leaves the reader in the chat until
  // the next load, which is the point of a landing page.
  useEffect(() => {
    openOverviewOnBoot()
  }, [])

  if (route === null) return null
  return createPortal(<Layer route={route} />, document.body)
}

/**
 * A math tool's page, or the truth when the address names one that is not shipped.
 * @param props - the tool name the address carries.
 * @returns the tool page or a short refusal.
 */
function MathPage({ name }: { readonly name: string }) {
  const tool = mathTool(name)
  if (tool !== null) return <PagesMath tool={tool} />
  return (
    <div className={css.sheet}>
      <h1 className={css.h1}>No tool called {name}</h1>
      <p className={css.hint}>The overview lists the ones this build ships.</p>
    </div>
  )
}

/**
 * The layer itself.
 * @param props - the page the address names.
 * @returns the frame, its bar and the page inside it.
 */
function Layer({ route }: { route: RebarRoute }) {
  const body = useRef<HTMLDivElement | null>(null)
  const root = useRef<HTMLDivElement | null>(null)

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
  }, [route])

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
            Today
          </button>
          <button
            type="button"
            className={tabClass(route.kind === 'tracked' || route.kind === 'tool')}
            onClick={() => { openPage({ kind: 'tracked' }) }}
          >
            Tracked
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
            className={tabClass(route.kind === 'capabilities')}
            onClick={() => { openPage({ kind: 'capabilities' }) }}
          >
            Capabilities
          </button>
          <button
            type="button"
            className={tabClass(route.kind === 'memory')}
            onClick={() => { openPage({ kind: 'memory' }) }}
          >
            Memory
          </button>
          <button
            type="button"
            className={tabClass(route.kind === 'native' && route.page === 'models')}
            onClick={() => { openPage({ kind: 'native', page: 'models' }) }}
          >
            Models
          </button>
          <button
            type="button"
            className={tabClass(route.kind === 'native' && route.page === 'plugins')}
            onClick={() => { openPage({ kind: 'native', page: 'plugins' }) }}
          >
            Plugins
          </button>
        </nav>
        <span className={css.spacer} />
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
        {route.kind === 'hub' ? <PagesHub /> : null}
        {route.kind === 'calendar' ? <PagesCalendar /> : null}
        {route.kind === 'capabilities' ? <PagesCapabilities /> : null}
        {route.kind === 'memory' ? <PagesMemory /> : null}
        {route.kind === 'tracked' ? <PagesTracked /> : null}
        {route.kind === 'tool' ? <PagesTrackedTool tool={route.tool} /> : null}
        {route.kind === 'native' ? (
          <PagesNative
            name={route.page}
            heading={NATIVE_HEADINGS[route.page]}
          />
        ) : null}
        {route.kind === 'math' ? <MathPage name={route.name} /> : null}
        {route.kind === 'missing' ? (
          <div className={css.sheet}>
            <h1 className={css.h1}>Nothing at this address</h1>
            <p className={css.hint}>
              <code>{route.path}</code> is not one of these pages.
            </p>
            <p style={{ marginTop: 16 }}>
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

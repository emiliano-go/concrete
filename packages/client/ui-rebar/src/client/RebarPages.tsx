/**
 * The dashboard: the Host's surfaces, each at its own address.
 *
 * It is a main panel, so it lives in the chat space beside the sidebar rather
 * than covering the frame. Every page is reachable by hash, so a link can be
 * shared and the back button does what it says.
 */
import { useCallback, useEffect, useRef } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { closePage, enterPages, exitPages, openPage, useRebarRoute, type RebarRoute } from './pagesRoute.ts'
import { PagesTracked, PagesTrackedTool } from './PagesTracked.tsx'
import { PagesCapabilities } from './PagesCapabilities.tsx'
import { PagesCode } from './PagesCode.tsx'
import { PagesMath } from './PagesMath.tsx'
import { codeTool } from './codeTools.ts'
import { mathTool } from './mathTools.ts'
import { DASHBOARD_MODULES } from './dashboardModules.tsx'
import { OnboardingWizard } from './OnboardingWizard.tsx'
import {
  autoOpened,
  markAutoOpened,
  readDone,
  readSkipped,
  shouldAutoOpen,
} from './onboarding.ts'
import { PagesOrg } from './PagesOrg.tsx'
import { useOrgIdentity } from './useOrg.ts'
import { WorkspaceSwitcher } from './WorkspaceSwitcher.tsx'
import css from './Pages.module.css'

/** A tab's classes, with the active one marked. */
const tabClass = (on: boolean) => (on ? `${css.tab} ${css.tabOn}` : css.tab)

/** The dashboard main panel, rendered while the address names one of its pages. */
export function RebarPages() {
  const route = useRebarRoute()

  if (route === null) return null
  return <Layer route={route} />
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
 * A code tool's page, or the truth when the address names one that is not shipped.
 * @param props - the tool name the address carries.
 * @returns the tool page or a short refusal.
 */
function CodePage({ name }: { readonly name: string }) {
  const tool = codeTool(name)
  if (tool !== null) return <PagesCode tool={tool} />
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
  const closeOnboarding = useCallback(() => { openPage({ kind: 'hub' }) }, [])
  // The identity is read once here and shared by the chrome switcher and the
  // organization page, so a switch made in one is the switch the other sees.
  const org = useOrgIdentity()
  // The automatic open happens once per tab: a reader who chose "Later" is
  // not asked again on every page change, and a finished setup never reopens.
  const autoOpenChecked = useRef(false)
  useEffect(() => {
    if (autoOpenChecked.current || org.status !== 'ready') return
    autoOpenChecked.current = true
    if (!shouldAutoOpen(org.identity?.onboarding ?? null, route.kind, {
      skipped: readSkipped(),
      done: readDone(),
      opened: autoOpened(),
    })) return
    markAutoOpened()
    openPage({ kind: 'onboarding' })
  }, [org.status, org.identity, route.kind])

  // Entering the layer replaces the chat and collapses the sidebar to its
  // rail; leaving restores the sidebar exactly as it was found.
  useEffect(() => {
    enterPages()
    return () => { exitPages() }
  }, [])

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
    <div className={css.page} role="region" aria-label="Rebar dashboard" ref={root} tabIndex={-1}>
      <div className={css.chrome}>
        <header className={css.top}>
          <div className={css.titleGroup}>
            <h1 className={css.pageTitle}>Dashboard</h1>
          </div>
          <div className={css.topActions}>
            <WorkspaceSwitcher org={org} />
            <Button variant="outline" size="sm" className={css.close} onClick={closePage}>
              <svg width="13" height="13" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                <path
                  d="M8.75 3.5 5.25 7l3.5 3.5"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <span>Back to chat</span>
            </Button>
          </div>
        </header>
        <nav className={css.nav} aria-label="dashboard pages">
          {DASHBOARD_MODULES.map(module => (
            <button
              key={module.id}
              type="button"
              className={tabClass(module.matches(route))}
              aria-current={module.matches(route) ? 'page' : undefined}
              onClick={() => { openPage(module.route) }}
            >
              {module.title}
            </button>
          ))}
        </nav>
      </div>

      <div className={css.body} ref={body}>
        {DASHBOARD_MODULES.filter(module => module.owns(route) && module.page !== undefined).map((module) => {
          const Page = module.page
          if (Page === undefined) return null
          return <Page key={module.id} />
        })}
        {route.kind === 'org' ? <PagesOrg org={org} /> : null}
        {route.kind === 'onboarding' ? (
          <OnboardingWizard
            onClose={closeOnboarding}
            onFinished={org.reload}
          />
        ) : null}
        {route.kind === 'capabilities' ? <PagesCapabilities /> : null}
        {route.kind === 'tracked' ? <PagesTracked /> : null}
        {route.kind === 'tool' ? <PagesTrackedTool tool={route.tool} /> : null}
        {route.kind === 'math' ? <MathPage name={route.name} /> : null}
        {route.kind === 'code' ? <CodePage name={route.name} /> : null}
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

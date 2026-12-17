/**
 * Keeps the dashboard main panel and the rebar hash route in step.
 *
 * The dashboard is a main panel, so the sidebar remains beside it. The hash
 * still addresses each page; this controller selects the panel for a rebar
 * route, returns to the conversation when the route clears, and clears the
 * route when another main panel is selected from the sidebar.
 */
import { useEffect, useRef } from 'react'
import {
  closePage, DASHBOARD_PANEL_ID, openOverviewOnBoot, openPage, parseRoute, subscribeRebarRoute,
} from './pagesRoute.ts'

/** Layout actions the route controller needs. */
export interface RebarRouteSyncProps {
  readonly layout: {
    readonly selectPanel: (panelId: string | null) => void
    readonly activePanelId: () => string | null
    readonly subscribePanel: (listener: () => void) => () => void
  }
}

/**
 * Mount the route/panel bridge; it renders nothing.
 * @param props - the layout face bound by the plugin entry.
 * @returns null.
 */
export function RebarRouteSync({ layout }: RebarRouteSyncProps): null {
  const face = useRef(layout)
  face.current = layout
  useEffect(() => {
    const current = face.current
    let syncing = false
    const routed = (): boolean => parseRoute(window.location.hash) !== null
    const syncFromRoute = (): void => {
      if (syncing) return
      syncing = true
      try {
        const active = current.activePanelId()
        if (routed()) {
          if (active !== DASHBOARD_PANEL_ID) current.selectPanel(DASHBOARD_PANEL_ID)
        } else if (active === DASHBOARD_PANEL_ID) {
          current.selectPanel(null)
        }
      } finally {
        syncing = false
      }
    }
    const syncFromPanel = (): void => {
      if (syncing) return
      syncing = true
      try {
        const active = current.activePanelId()
        if (active === DASHBOARD_PANEL_ID && !routed()) {
          openPage({ kind: 'hub' })
        } else if (active !== DASHBOARD_PANEL_ID && routed()) {
          closePage()
        }
      } finally {
        syncing = false
      }
    }
    const offRoute = subscribeRebarRoute(syncFromRoute)
    const offPanel = current.subscribePanel(syncFromPanel)
    // Landing opens the overview in the chat space; the layout default leaves
    // the sidebar expanded, and the dashboard mounts collapsed.
    openOverviewOnBoot()
    syncFromRoute()
    return () => {
      offRoute()
      offPanel()
    }
  }, [])
  return null
}

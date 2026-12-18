/**
 * The dashboard's page modules.
 *
 * Every dashboard page is a module with a title, a route and a matching rule.
 * Adding a new dashboard surface means adding one entry here; the tab bar and
 * page renderer pick it up automatically. Overview widgets have their own
 * registry in dashboardWidgets.tsx.
 */
import type { ComponentType } from 'react'
import { PagesCanvas } from './PagesCanvas.tsx'
import { PagesCalendar } from './PagesCalendar.tsx'
import { PagesConnections } from './PagesConnections.tsx'
import { PagesHub } from './PagesHub.tsx'
import { PagesMemory } from './PagesMemory.tsx'
import { PagesNative } from './PagesNative.tsx'
import { PagesTools } from './PagesTools.tsx'
import { ModelSettings } from './ModelSettings.tsx'
import type { RebarRoute } from './pagesRoute.ts'

/** One addressable dashboard page. */
export interface DashboardModule {
  readonly id: string
  readonly title: string
  readonly order: number
  readonly route: RebarRoute
  /** Whether this module is the active tab for the route. */
  readonly matches: (route: RebarRoute) => boolean
  /** Whether this module renders the page body for the route. */
  readonly owns: (route: RebarRoute) => boolean
  /**
   * The page body. Omitted when the frame must render it itself because it
   * needs the workspace controller, as the organization page does.
   */
  readonly page?: ComponentType
}

function ModelsPage() {
  return <PagesNative name="models" heading="Models" before={<ModelSettings />} />
}

function PluginsPage() {
  return <PagesNative name="plugins" heading="Plugins" />
}

/** Every page module, in the order the dashboard tabs show them. */
export const DASHBOARD_MODULES: readonly DashboardModule[] = [
  {
    id: 'hub',
    title: 'Today',
    order: 0,
    route: { kind: 'hub' },
    matches: route => route.kind === 'hub',
    owns: route => route.kind === 'hub',
    page: PagesHub,
  },
  {
    id: 'tools',
    title: 'Tools',
    order: 10,
    route: { kind: 'tools' },
    matches: route => route.kind === 'tools' || route.kind === 'tracked'
      || route.kind === 'tool' || route.kind === 'capabilities',
    owns: route => route.kind === 'tools',
    page: PagesTools,
  },
  {
    id: 'calendar',
    title: 'Calendar',
    order: 20,
    route: { kind: 'calendar' },
    matches: route => route.kind === 'calendar',
    owns: route => route.kind === 'calendar',
    page: PagesCalendar,
  },
  {
    id: 'memory',
    title: 'Memory',
    order: 30,
    route: { kind: 'memory' },
    matches: route => route.kind === 'memory',
    owns: route => route.kind === 'memory',
    page: PagesMemory,
  },
  {
    id: 'org',
    title: 'Organization',
    order: 35,
    route: { kind: 'org' },
    matches: route => route.kind === 'org',
    owns: () => false,
    // Rendered by RebarPages, which owns the workspace controller the page
    // reads; the frame passes it down instead of hiding it in a module global.
  },
  {
    id: 'canvas',
    title: 'Canvas',
    order: 40,
    route: { kind: 'canvas' },
    matches: route => route.kind === 'canvas',
    owns: route => route.kind === 'canvas',
    page: PagesCanvas,
  },
  {
    id: 'connections',
    title: 'Connections',
    order: 45,
    route: { kind: 'connections' },
    matches: route => route.kind === 'connections',
    owns: route => route.kind === 'connections',
    page: PagesConnections,
  },
  {
    id: 'models',
    title: 'Models',
    order: 50,
    route: { kind: 'native', page: 'models' },
    matches: route => route.kind === 'native' && route.page === 'models',
    owns: route => route.kind === 'native' && route.page === 'models',
    page: ModelsPage,
  },
  {
    id: 'plugins',
    title: 'Plugins',
    order: 60,
    route: { kind: 'native', page: 'plugins' },
    matches: route => route.kind === 'native' && route.page === 'plugins',
    owns: route => route.kind === 'native' && route.page === 'plugins',
    page: PluginsPage,
  },
]

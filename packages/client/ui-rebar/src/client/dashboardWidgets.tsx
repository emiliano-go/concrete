/**
 * Overview widgets: each contributes one section to the Today page.
 */
import type { ComponentType } from 'react'
import { CanvasWidget } from './CanvasWidget.tsx'
import { ConnectionsWidget } from './ConnectionsWidget.tsx'
import { ProactiveWidget } from './ProactiveWidget.tsx'

/** One overview widget. */
export interface DashboardWidget {
  readonly id: string
  readonly order: number
  readonly component: ComponentType
}

/** Every overview widget, in display order. */
export const DASHBOARD_WIDGETS: readonly DashboardWidget[] = [
  { id: 'canvas', order: 10, component: CanvasWidget },
  { id: 'connections', order: 20, component: ConnectionsWidget },
  { id: 'proactive', order: 30, component: ProactiveWidget },
]

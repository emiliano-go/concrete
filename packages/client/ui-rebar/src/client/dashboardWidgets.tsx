/**
 * Overview widgets: each contributes one section to the Today page.
 */
import type { ComponentType } from 'react'
import { CanvasWidget } from './CanvasWidget.tsx'
import { ConnectionsWidget } from './ConnectionsWidget.tsx'
import { ProactiveWidget } from './ProactiveWidget.tsx'

/** One overview widget. */
interface DashboardWidget {
  readonly id: string
  readonly order: number
  readonly column: 'primary' | 'secondary'
  readonly component: ComponentType
}

/** Every overview widget, in display order. */
export const DASHBOARD_WIDGETS: readonly DashboardWidget[] = [
  { id: 'proactive', order: 10, column: 'primary', component: ProactiveWidget },
  { id: 'canvas', order: 20, column: 'secondary', component: CanvasWidget },
  { id: 'connections', order: 30, column: 'secondary', component: ConnectionsWidget },
]

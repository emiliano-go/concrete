/**
 * Persisted layout configuration for the Rebar Personal BI Dashboard.
 *
 * Stores module visibility, ordering, and fold placement (`above` vs `below`)
 * under a namespaced `localStorage` key, with safe fallbacks when storage is
 * unavailable (SSR, private mode, or test sandboxes).
 */

/** Namespaced browser storage key for the dashboard layout. */
export const DASHBOARD_LAYOUT_KEY = 'rebar.dashboard.layout.v1'

/** Every customizable module on the Today Personal BI Dashboard. */
export type DashboardWidgetId =
  | 'kpi_strip'
  | 'next_meeting'
  | 'pending_agenda'
  | 'quick_ask'
  | 'spending_breakdown'
  | 'proactive_brief'
  | 'tools_sources'
  | 'secondary_widgets'
  | 'workspace_controls'

/** Whether a module renders in the above-the-fold command deck or below the fold. */
export type DashboardZone = 'above' | 'below'

/** Configuration for one dashboard module. */
export interface DashboardWidgetConfig {
  readonly id: DashboardWidgetId
  readonly label: string
  readonly description: string
  readonly visible: boolean
  readonly zone: DashboardZone
  /** Layout width hint: full-row strip vs two-column grid card. */
  readonly span: 'full' | 'card'
}

/** Ordered list of all dashboard module configurations. */
export type DashboardLayout = readonly DashboardWidgetConfig[]

/** Minimal persisted entry written to `localStorage`. */
interface PersistedWidgetEntry {
  readonly id: DashboardWidgetId
  readonly visible: boolean
  readonly zone: DashboardZone
}

/**
 * Default dashboard layout:
 * - Above the fold: compact KPI strip + 2-column "Now" deck (Next Meeting & Pending)
 * - Below the fold: Quick Ask spotlight, Spending breakdown, Proactive brief,
 *   Connected sources & tools, Canvas/Connections, and Workspace controls.
 */
export const DEFAULT_DASHBOARD_LAYOUT: DashboardLayout = [
  {
    id: 'kpi_strip',
    label: 'KPI Metrics Strip',
    description: 'Spending, open tasks, next meeting, and indexed knowledge',
    visible: true,
    zone: 'above',
    span: 'full',
  },
  {
    id: 'next_meeting',
    label: 'Next Meeting & Schedule',
    description: 'Highlighted upcoming meeting and next scheduled items',
    visible: true,
    zone: 'above',
    span: 'card',
  },
  {
    id: 'pending_agenda',
    label: 'Pending & Actionable',
    description: 'Today’s open tasks, reminders, and due items',
    visible: true,
    zone: 'above',
    span: 'card',
  },
  {
    id: 'quick_ask',
    label: 'Quick Ask Spotlight',
    description: 'One-click prompts for spending, schedule, docs, and system',
    visible: true,
    zone: 'below',
    span: 'full',
  },
  {
    id: 'spending_breakdown',
    label: 'Spending & Tracked Breakdown',
    description: 'Expense totals and tracked table distribution bars',
    visible: true,
    zone: 'below',
    span: 'card',
  },
  {
    id: 'proactive_brief',
    label: 'Proactive Brief',
    description: 'Agentic daily brief, follow-ups, and scheduled runs',
    visible: true,
    zone: 'below',
    span: 'card',
  },
  {
    id: 'tools_sources',
    label: 'Connected Sources & Tools',
    description: 'Local surfaces, math tools, and code tools',
    visible: true,
    zone: 'below',
    span: 'card',
  },
  {
    id: 'secondary_widgets',
    label: 'Canvas & Connections',
    description: 'Connected coursework and external MCP feeds',
    visible: true,
    zone: 'below',
    span: 'card',
  },
  {
    id: 'workspace_controls',
    label: 'Workspace & Composer',
    description: 'First-login setup and composer tool picker toggle',
    visible: true,
    zone: 'below',
    span: 'card',
  },
]

const DEFAULT_BY_ID = new Map<DashboardWidgetId, DashboardWidgetConfig>(
  DEFAULT_DASHBOARD_LAYOUT.map(item => [item.id, item]),
)

function cloneDefault(): DashboardLayout {
  return DEFAULT_DASHBOARD_LAYOUT.map(item => ({ ...item }))
}

function resolveStorage(
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null,
): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null {
  if (storage !== undefined) return storage
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null
    return window.localStorage
  } catch {
    return null
  }
}

function isZone(value: unknown): value is DashboardZone {
  return value === 'above' || value === 'below'
}

/**
 * Load the persisted dashboard layout, merging safely with `DEFAULT_DASHBOARD_LAYOUT`.
 * Unknown or duplicate IDs are discarded, missing new modules are appended with defaults,
 * and corrupt or unavailable storage falls back cleanly to defaults.
 */
export function loadDashboardLayout(
  storage?: Pick<Storage, 'getItem'> | null,
): DashboardLayout {
  const target = storage === undefined ? resolveStorage() : storage
  if (target === null) return cloneDefault()
  try {
    const raw = target.getItem(DASHBOARD_LAYOUT_KEY)
    if (raw === null || raw.trim() === '') return cloneDefault()
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return cloneDefault()

    const seen = new Set<DashboardWidgetId>()
    const merged: DashboardWidgetConfig[] = []

    for (const entry of parsed) {
      if (typeof entry !== 'object' || entry === null) continue
      const candidate = entry as Partial<PersistedWidgetEntry>
      if (typeof candidate.id !== 'string') continue
      const base = DEFAULT_BY_ID.get(candidate.id as DashboardWidgetId)
      if (base === undefined || seen.has(base.id)) continue
      seen.add(base.id)
      merged.push({
        ...base,
        visible: typeof candidate.visible === 'boolean' ? candidate.visible : base.visible,
        zone: isZone(candidate.zone) ? candidate.zone : base.zone,
      })
    }

    if (merged.length === 0) return cloneDefault()

    for (const item of DEFAULT_DASHBOARD_LAYOUT) {
      if (!seen.has(item.id)) merged.push({ ...item })
    }
    return merged
  } catch {
    return cloneDefault()
  }
}

/**
 * Persist a dashboard layout to `localStorage`.
 * Returns `true` if persisted, or `false` when storage is unavailable or refuses writes.
 */
export function saveDashboardLayout(
  layout: DashboardLayout,
  storage?: Pick<Storage, 'setItem'> | null,
): boolean {
  const target = storage === undefined ? resolveStorage() : storage
  if (target === null) return false
  try {
    const payload: PersistedWidgetEntry[] = layout.map(item => ({
      id: item.id,
      visible: item.visible,
      zone: item.zone,
    }))
    target.setItem(DASHBOARD_LAYOUT_KEY, JSON.stringify(payload))
    return true
  } catch {
    return false
  }
}

/**
 * Clear persisted layout overrides and return a fresh copy of `DEFAULT_DASHBOARD_LAYOUT`.
 */
export function resetDashboardLayout(
  storage?: Pick<Storage, 'removeItem'> | null,
): DashboardLayout {
  const target = storage === undefined ? resolveStorage() : storage
  if (target !== null) {
    try {
      target.removeItem(DASHBOARD_LAYOUT_KEY)
    } catch {
      // Storage refused removal; still return defaults for the active session.
    }
  }
  return cloneDefault()
}

/** Return a new layout with the specified module's visibility toggled. */
export function toggleWidgetVisibility(
  layout: DashboardLayout,
  id: DashboardWidgetId,
): DashboardLayout {
  return layout.map(item => (item.id === id ? { ...item, visible: !item.visible } : item))
}

/** Return a new layout with the specified module shifted one slot up or down. */
export function moveWidget(
  layout: DashboardLayout,
  id: DashboardWidgetId,
  direction: 'up' | 'down',
): DashboardLayout {
  const index = layout.findIndex(item => item.id === id)
  if (index === -1) return [...layout]
  const targetIndex = direction === 'up' ? index - 1 : index + 1
  if (targetIndex < 0 || targetIndex >= layout.length) return [...layout]
  const next = [...layout]
  const current = next[index]
  const swap = next[targetIndex]
  if (current === undefined || swap === undefined) return next
  next[index] = swap
  next[targetIndex] = current
  return next
}

/** Return a new layout with the specified module moved between `above` and `below` the fold. */
export function toggleWidgetZone(
  layout: DashboardLayout,
  id: DashboardWidgetId,
): DashboardLayout {
  return layout.map(item => (
    item.id === id
      ? { ...item, zone: item.zone === 'above' ? 'below' : 'above' }
      : item
  ))
}

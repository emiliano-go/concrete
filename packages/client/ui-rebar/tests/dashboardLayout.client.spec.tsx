// @vitest-environment jsdom
/**
 * Unit and UI tests for the customizable Rebar Personal BI Dashboard layout.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import {
  DASHBOARD_LAYOUT_KEY,
  DEFAULT_DASHBOARD_LAYOUT,
  loadDashboardLayout,
  moveWidget,
  resetDashboardLayout,
  saveDashboardLayout,
  toggleWidgetVisibility,
  toggleWidgetZone,
} from '../src/client/dashboardLayout.ts'
import { PagesHub } from '../src/client/PagesHub.tsx'
import { setSource } from '../src/client/sources.ts'

afterEach(() => {
  cleanup()
  window.localStorage.clear()
  setSource('schedule', undefined)
  setSource('meetings', undefined)
  setSource('plugins', undefined)
  setSource('records', undefined)
  setSource('memory', undefined)
})

describe('dashboardLayout pure helpers', () => {
  it('places critical personal info above the fold and deeper BI below the fold by default', () => {
    const aboveIds = DEFAULT_DASHBOARD_LAYOUT.filter(w => w.zone === 'above').map(w => w.id)
    const belowIds = DEFAULT_DASHBOARD_LAYOUT.filter(w => w.zone === 'below').map(w => w.id)
    expect(aboveIds).toEqual(['kpi_strip', 'next_meeting', 'pending_agenda'])
    expect(belowIds).toEqual([
      'quick_ask',
      'spending_breakdown',
      'proactive_brief',
      'tools_sources',
      'secondary_widgets',
      'workspace_controls',
    ])
    expect(DEFAULT_DASHBOARD_LAYOUT.every(w => w.visible)).toBe(true)
  })

  it('toggles visibility without mutating the input array', () => {
    const next = toggleWidgetVisibility(DEFAULT_DASHBOARD_LAYOUT, 'quick_ask')
    expect(next.find(w => w.id === 'quick_ask')?.visible).toBe(false)
    expect(DEFAULT_DASHBOARD_LAYOUT.find(w => w.id === 'quick_ask')?.visible).toBe(true)
    const restored = toggleWidgetVisibility(next, 'quick_ask')
    expect(restored.find(w => w.id === 'quick_ask')?.visible).toBe(true)
  })

  it('moves modules up and down and clamps at array boundaries', () => {
    const movedUp = moveWidget(DEFAULT_DASHBOARD_LAYOUT, 'pending_agenda', 'up')
    expect(movedUp.map(w => w.id).slice(0, 3)).toEqual(['kpi_strip', 'pending_agenda', 'next_meeting'])

    const movedDown = moveWidget(DEFAULT_DASHBOARD_LAYOUT, 'kpi_strip', 'down')
    expect(movedDown.map(w => w.id).slice(0, 3)).toEqual(['next_meeting', 'kpi_strip', 'pending_agenda'])

    const clampedTop = moveWidget(DEFAULT_DASHBOARD_LAYOUT, 'kpi_strip', 'up')
    expect(clampedTop.map(w => w.id)).toEqual(DEFAULT_DASHBOARD_LAYOUT.map(w => w.id))

    const lastId = DEFAULT_DASHBOARD_LAYOUT[DEFAULT_DASHBOARD_LAYOUT.length - 1]!.id
    const clampedBottom = moveWidget(DEFAULT_DASHBOARD_LAYOUT, lastId, 'down')
    expect(clampedBottom.map(w => w.id)).toEqual(DEFAULT_DASHBOARD_LAYOUT.map(w => w.id))
  })

  it('toggles module fold zone between above and below', () => {
    const pinnedAbove = toggleWidgetZone(DEFAULT_DASHBOARD_LAYOUT, 'quick_ask')
    expect(pinnedAbove.find(w => w.id === 'quick_ask')?.zone).toBe('above')

    const movedBelow = toggleWidgetZone(pinnedAbove, 'quick_ask')
    expect(movedBelow.find(w => w.id === 'quick_ask')?.zone).toBe('below')
  })

  it('round-trips layout changes through localStorage under the namespaced key', () => {
    let layout = toggleWidgetVisibility(DEFAULT_DASHBOARD_LAYOUT, 'workspace_controls')
    layout = toggleWidgetZone(layout, 'spending_breakdown')
    layout = moveWidget(layout, 'pending_agenda', 'up')

    expect(saveDashboardLayout(layout)).toBe(true)
    expect(window.localStorage.getItem(DASHBOARD_LAYOUT_KEY)).not.toBeNull()

    const loaded = loadDashboardLayout()
    expect(loaded.map(w => w.id)).toEqual(layout.map(w => w.id))
    expect(loaded.find(w => w.id === 'workspace_controls')?.visible).toBe(false)
    expect(loaded.find(w => w.id === 'spending_breakdown')?.zone).toBe('above')
  })

  it('falls back safely when storage is null, corrupt, or throws', () => {
    expect(loadDashboardLayout(null).map(w => w.id)).toEqual(DEFAULT_DASHBOARD_LAYOUT.map(w => w.id))

    const throwingStorage = {
      getItem: () => { throw new Error('denied') },
      setItem: () => { throw new Error('quota') },
      removeItem: () => { throw new Error('denied') },
    }
    expect(loadDashboardLayout(throwingStorage).map(w => w.id)).toEqual(DEFAULT_DASHBOARD_LAYOUT.map(w => w.id))
    expect(saveDashboardLayout(DEFAULT_DASHBOARD_LAYOUT, throwingStorage)).toBe(false)
    expect(resetDashboardLayout(throwingStorage).map(w => w.id)).toEqual(DEFAULT_DASHBOARD_LAYOUT.map(w => w.id))

    window.localStorage.setItem(DASHBOARD_LAYOUT_KEY, '{not valid json')
    expect(loadDashboardLayout().map(w => w.id)).toEqual(DEFAULT_DASHBOARD_LAYOUT.map(w => w.id))
  })

  it('drops unknown/duplicate IDs and appends newly added default modules', () => {
    window.localStorage.setItem(DASHBOARD_LAYOUT_KEY, JSON.stringify([
      { id: 'pending_agenda', visible: true, zone: 'above' },
      { id: 'pending_agenda', visible: false, zone: 'below' },
      { id: 'unknown_widget', visible: true, zone: 'above' },
      { id: 'kpi_strip', visible: false, zone: 'below' },
    ]))
    const loaded = loadDashboardLayout()
    expect(loaded[0]?.id).toBe('pending_agenda')
    expect(loaded[0]?.visible).toBe(true)
    expect(loaded[1]?.id).toBe('kpi_strip')
    expect(loaded[1]?.visible).toBe(false)
    expect(loaded[1]?.zone).toBe('below')
    expect(loaded).toHaveLength(DEFAULT_DASHBOARD_LAYOUT.length)
  })
})

describe('PagesHub customization UI', () => {
  it('renders the above-the-fold command deck and below-the-fold BI zone by default', () => {
    const { container } = render(<PagesHub />)
    const above = container.querySelector('[data-dashboard-zone="above"]')
    const below = container.querySelector('[data-dashboard-zone="below"]')

    expect(above?.querySelector('[data-widget-id="kpi_strip"]')).not.toBeNull()
    expect(above?.querySelector('[data-widget-id="next_meeting"]')).not.toBeNull()
    expect(above?.querySelector('[data-widget-id="pending_agenda"]')).not.toBeNull()

    expect(below?.querySelector('[data-widget-id="quick_ask"]')).not.toBeNull()
    expect(below?.querySelector('[data-widget-id="spending_breakdown"]')).not.toBeNull()
  })

  it('opens the inline customization drawer and persists hide, pin, reorder, and reset', () => {
    const { container, unmount } = render(<PagesHub />)

    const customizeBtn = screen.getByRole('button', { name: /Customize/i })
    expect(customizeBtn.getAttribute('aria-expanded')).toBe('false')

    fireEvent.click(customizeBtn)
    expect(customizeBtn.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByText('Customize dashboard')).toBeTruthy()

    // Hide Spending & Tracked Breakdown
    fireEvent.click(screen.getByRole('switch', { name: 'Show Spending & Tracked Breakdown' }))
    expect(container.querySelector('[data-widget-id="spending_breakdown"]')).toBeNull()

    // Pin Quick Ask Spotlight above the fold
    fireEvent.click(screen.getByRole('button', { name: 'Pin Quick Ask Spotlight above the fold' }))
    const above = container.querySelector('[data-dashboard-zone="above"]')
    expect(above?.querySelector('[data-widget-id="quick_ask"]')).not.toBeNull()

    // Move Pending & Actionable up ahead of Next Meeting & Schedule
    fireEvent.click(screen.getByRole('button', { name: 'Move Pending & Actionable up' }))
    const aboveIds = [...(container.querySelectorAll('[data-dashboard-zone="above"] [data-widget-id]'))]
      .map(el => el.getAttribute('data-widget-id'))
    expect(aboveIds.indexOf('pending_agenda')).toBeLessThan(aboveIds.indexOf('next_meeting'))

    // Remount and verify persistence from localStorage
    unmount()
    const remounted = render(<PagesHub />)
    expect(remounted.container.querySelector('[data-widget-id="spending_breakdown"]')).toBeNull()
    expect(remounted.container.querySelector('[data-dashboard-zone="above"] [data-widget-id="quick_ask"]')).not.toBeNull()

    // Open drawer and click Reset layout
    fireEvent.click(screen.getByRole('button', { name: /Customize/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Reset layout' }))

    expect(remounted.container.querySelector('[data-dashboard-zone="below"] [data-widget-id="spending_breakdown"]')).not.toBeNull()
    expect(remounted.container.querySelector('[data-dashboard-zone="below"] [data-widget-id="quick_ask"]')).not.toBeNull()
    expect(window.localStorage.getItem(DASHBOARD_LAYOUT_KEY)).toBeNull()
  })
})

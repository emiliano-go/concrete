// @vitest-environment jsdom
/**
 * The page layer reads the Host and draws only what it is given.
 *
 * These tests stand in for the Host by publishing readers, which is exactly the
 * seam the plugin uses, so nothing here depends on a model or a network.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { CALENDAR_HASH, parseRoute, routeHash } from '../src/client/pagesRoute.ts'
import { PagesCalendar } from '../src/client/PagesCalendar.tsx'
import { PagesHub } from '../src/client/PagesHub.tsx'
import { PagesNative } from '../src/client/PagesNative.tsx'
import { setSource } from '../src/client/sources.ts'
import { title, words } from '../src/client/labels.ts'
import { monthGrid, monthTitle, shiftMonth } from '../src/client/month.ts'

/** One schedule record, shaped the way the Host sends it. */
const TASK = {
  id: 'schedule-1',
  title: 'nightly digest',
  kind: 'daily',
  status: 'active',
  scheduledAt: '2026-12-08T12:00:00.000Z',
}

afterEach(() => {
  cleanup()
  setSource('schedule', undefined)
  setSource('plugins', undefined)
})

describe('the address book', () => {
  it('round-trips every page it knows', () => {
    const routes = [
      { kind: 'hub' } as const,
      { kind: 'calendar' } as const,
      { kind: 'native', page: 'models' } as const,
      { kind: 'native', page: 'plugins' } as const,
      { kind: 'math', name: 'math_ask' } as const,
    ]
    for (const route of routes) expect(parseRoute(routeHash(route))).toEqual(route)
  })

  it('names an address it does not have instead of guessing', () => {
    expect(parseRoute('#/rebar/nope')).toEqual({ kind: 'missing', path: '/rebar/nope' })
  })

  it('leaves hashes that are not pages alone', () => {
    expect(parseRoute('#/elsewhere')).toBeNull()
    expect(CALENDAR_HASH).toBe('#/rebar/calendar')
  })
})

describe('the month grid', () => {
  it('draws Monday-first weeks that include the month', () => {
    const weeks = monthGrid('2026-12')
    expect(weeks.every((week) => week.length === 7)).toBe(true)
    expect(weeks[0]?.[0]).toBe('2026-11-30')
    expect(weeks.flat()).toContain('2026-12-08')
    expect(weeks.flat()).not.toContain('2027-01-04')
  })

  it('steps a month at a time over a year boundary', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01')
    expect(shiftMonth('2026-01', -1)).toBe('2025-12')
    expect(monthTitle('2026-12')).toBe('December 2026')
  })
})

describe('the calendar page', () => {
  it('draws what the Host holds, and nothing else', async () => {
    setSource('schedule', async () => [TASK])
    render(<PagesCalendar />)
    expect(await screen.findByText('Calendar')).toBeTruthy()
    expect((await screen.findAllByText(/Nightly digest/)).length).toBeGreaterThan(0)
  })

  it('says plainly that the Host has offered nothing yet', async () => {
    render(<PagesCalendar />)
    expect(await screen.findByText(/has not offered its calendar/)).toBeTruthy()
  })

  it('leaves out a record whose instant will not parse', async () => {
    setSource('schedule', async () => [{ ...TASK, scheduledAt: 'not a time' }])
    render(<PagesCalendar />)
    expect(await screen.findByText('Nothing is scheduled for this day.')).toBeTruthy()
    expect(screen.queryByText(/Nightly digest/)).toBeNull()
  })
})

describe('a native surface', () => {
  it('draws the fields the Host returned, under the name the row gives itself', async () => {
    setSource('plugins', async () => [{ name: 'ui-rebar', version: '1.0.0' }])
    render(<PagesNative name="plugins" kicker="Plugins" heading="Plugins" lede="Bundles." />)
    const [named] = await screen.findAllByText('ui-rebar')
    const card = named?.closest('article')
    expect(card?.textContent).toContain('version')
    expect(card?.textContent).toContain('1.0.0')
  })

  it('counts what it drew', async () => {
    setSource('plugins', async () => [{ name: 'one' }, { name: 'two' }])
    render(<PagesNative name="plugins" kicker="Plugins" heading="Plugins" lede="Bundles." />)
    expect(await screen.findByText(/2 entries/)).toBeTruthy()
  })
})

describe('the overview', () => {
  it('offers a page per native surface and per math tool', async () => {
    setSource('schedule', async () => [TASK])
    setSource('plugins', async () => [{ name: 'ui-rebar' }])
    render(<PagesHub />)
    expect(await screen.findByText('Calendar')).toBeTruthy()
    expect(screen.getByText('Models')).toBeTruthy()
    expect(screen.getByText('Plugins')).toBeTruthy()
    expect(screen.getByText('Math Ask')).toBeTruthy()
  })
})

describe('display names', () => {
  it('capitalises a stored key without touching the rest', () => {
    expect(title('lunch')).toBe('Lunch')
    expect(words('math_prove')).toBe('Math Prove')
    expect(words('crm')).toBe('Crm')
  })
})

// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { HUB_HASH, parseRoute, RECORDS_HASH, routeHash } from '../src/client/pagesRoute.ts'
import { PagesHub } from '../src/client/PagesHub.tsx'
import { PagesTool } from '../src/client/PagesTool.tsx'
import { PagesRecords } from '../src/client/PagesRecords.tsx'
import { TOOL_GROUPS } from '../src/client/tools.ts'
import { MATH_GROUP_TITLE, MATH_TOOLS, mathTool } from '../src/client/mathTools.ts'
import { PagesMath } from '../src/client/PagesMath.tsx'
import { PagesCalendar } from '../src/client/PagesCalendar.tsx'
import { agenda, dayOf } from '../src/client/shape.ts'
import type { Archive, Loaded } from '../src/client/pagesData.ts'

afterEach(cleanup)

/** A small archive with one list and one money tool. */
const ARCHIVE: Archive = {
  user: 'default',
  total: 3,
  tools: {
    shopping: {
      fields: ['item', 'qty', 'bought'],
      actions: ['create', 'edit', 'delete', 'query'],
      count: 2,
      money: {},
      records: [
        { id: 's1', item: 'milk', qty: 2, bought: false },
        { id: 's2', item: 'olive oil', qty: 1, bought: true },
      ],
    },
    expenses: {
      fields: ['item', 'amount', 'date'],
      actions: ['create', 'query'],
      count: 1,
      money: { '2026-12': 25 },
      records: [{ id: 'e1', item: 'lunch', amount: 25, date: '2026-12-08' }],
    },
  },
}

/** The archive as the pages receive it. */
function loaded(data: Archive | null, error = ''): Loaded<Archive> {
  return { data, error, busy: false, reload: () => undefined }
}

describe('pagesRoute', () => {
  it('names the pages it owns and ignores every other hash', () => {
    expect(parseRoute('#/rebar')).toEqual({ kind: 'hub' })
    expect(parseRoute('#/rebar/records')).toEqual({ kind: 'records' })
    expect(parseRoute('#/rebar/health')).toEqual({ kind: 'health' })
    expect(parseRoute('#/rebar/tools/shopping')).toEqual({ kind: 'tool', name: 'shopping' })
    expect(parseRoute('#/rebar/nope/deep')).toEqual({ kind: 'missing', path: '/rebar/nope/deep' })
    expect(parseRoute('')).toBeNull()
    expect(parseRoute('#/settings')).toBeNull()
  })

  it('round-trips every page through its own hash', () => {
    for (const route of [
      { kind: 'hub' } as const,
      { kind: 'records' } as const,
      { kind: 'health' } as const,
      { kind: 'tool', name: 'olive oil' } as const,
    ]) {
      expect(parseRoute(routeHash(route))).toEqual(route)
    }
    expect(HUB_HASH).toBe('#/rebar')
    expect(RECORDS_HASH).toBe('#/rebar/records')
  })
})

describe('PagesHub', () => {
  it('offers every shipped tool, including the ones with nothing stored', () => {
    render(<PagesHub archive={loaded(ARCHIVE)} />)
    const links = screen.getAllByRole('link')
    const shipped = TOOL_GROUPS.reduce((sum, group) => sum + group.tools.length, 0)
    // One door per shipped tool, and every door is that tool's own route.
    expect(links.length).toBeGreaterThanOrEqual(shipped)
    const hrefs = links.map((link) => link.getAttribute('href'))
    for (const group of TOOL_GROUPS) {
      for (const tool of group.tools) {
        expect(hrefs).toContain(`#/rebar/tools/${tool.name}`)
      }
    }
    expect(screen.getByText('expenses')).toBeTruthy()
    expect(screen.getByText('meetings')).toBeTruthy()
    expect(screen.getByText('Everything the model keeps')).toBeTruthy()
  })

  it('says the archive is unreachable rather than that it is empty', () => {
    render(<PagesHub archive={loaded(null, 'the model answered 500')} />)
    expect(screen.getByText(/not answering/i).textContent).toContain('500')
    // The tools are still listed, so their pages stay reachable.
    expect(screen.getByText('shopping')).toBeTruthy()
  })
})

describe('PagesTool', () => {
  it('shows the stored row as a line, with its money and its day', () => {
    render(<PagesTool archive={loaded(ARCHIVE)} name="expenses" />)
    // The schema still says what each field holds; the line shows the value.
    expect(screen.getByText('money')).toBeTruthy()
    expect(screen.getAllByText('$25.00').length).toBeGreaterThan(0)
    expect(screen.getByText('lunch')).toBeTruthy()
    // The date is read as a day, not echoed back as an ISO string.
    expect(screen.getAllByText(/Tue 8 Dec 2026-12-08|Tue 8 Dec/).length).toBeGreaterThan(0)
    expect(screen.queryByText('2026-12-08')).toBeNull()
  })

  it('draws a stored boolean as done or open, not as true or false', () => {
    render(<PagesTool archive={loaded(ARCHIVE)} name="shopping" />)
    const text = screen.getAllByRole('listitem').map((item) => item.textContent ?? '').join(' ')
    expect(text).toContain('open')
    expect(text).toContain('done')
    expect(text).not.toContain('true')
    expect(text).not.toContain('false')
  })

  it('says a tool it does not know is unknown, and names it', () => {
    render(<PagesTool archive={loaded(ARCHIVE)} name="telepathy" />)
    expect(screen.getByText(/no tool called telepathy/i)).toBeTruthy()
  })
})

describe('PagesCalendar', () => {
  it('draws every dated record on one agenda', () => {
    render(<PagesCalendar archive={loaded(ARCHIVE)} />)
    expect(screen.getByText('Calendar')).toBeTruthy()
    expect(screen.getByText('lunch')).toBeTruthy()
  })

  it('reads a day only from something that is a day', () => {
    expect(dayOf('2026-12-11')).toBe('2026-12-11')
    expect(dayOf('2026-12-11T14:00:00')).toBe('2026-12-11')
    expect(dayOf('14:00')).toBe('')
    expect(dayOf('')).toBe('')
  })

  it('puts dated records on their own day, and the undated nowhere', () => {
    const plan = agenda(ARCHIVE, '2026-12-08')
    expect(plan.days.map((day) => day.day)).toEqual(['2026-12-08'])
    expect(plan.days[0]?.events[0]?.line.label).toBe('lunch')
    // shopping has no date field with a day in it, so it never reaches the agenda
    expect(plan.days[0]?.events.length).toBe(1)
  })
})

describe('PagesRecords', () => {
  it('narrows every tool at once from one box', () => {
    render(<PagesRecords archive={loaded(ARCHIVE)} />)
    expect(screen.getByText('lunch')).toBeTruthy()
    const box = screen.getByLabelText('Search every record')
    fireEvent.change(box, { target: { value: 'olive' } })
    expect(screen.queryByText('lunch')).toBeNull()
    expect(screen.getByText('olive oil')).toBeTruthy()
  })
})

describe('math pages', () => {
  it('answers at a tool route, since math tools are tools', () => {
    expect(parseRoute('#/rebar/tools/math_ladder')).toEqual({
      kind: 'tool',
      name: 'math_ladder',
    })
    expect(mathTool('math_ladder')?.args[0]?.name).toBe('statement')
    expect(mathTool('telepathy')).toBeNull()
  })

  it('gives a math tool its arguments and its limits', () => {
    const ladder = mathTool('math_ladder')
    if (ladder === null) throw new Error('math_ladder is missing from the catalogue')
    render(<PagesMath tool={ladder} />)
    expect(screen.getByRole('heading', { name: 'math_ladder' })).toBeTruthy()
    expect(screen.getByText('statement')).toBeTruthy()
    expect(screen.getByText('required')).toBeTruthy()
    expect(screen.getByText(/stronger of the two ways to prove/i)).toBeTruthy()
  })

  it('lists every math tool beside the record tools', () => {
    render(<PagesHub archive={loaded(ARCHIVE)} />)
    expect(screen.getByText(MATH_GROUP_TITLE)).toBeTruthy()
    for (const tool of MATH_TOOLS) {
      expect(screen.getByText(tool.name)).toBeTruthy()
    }
  })

  it('gives every tool the catalogues know a route of its own', () => {
    const names = [
      ...TOOL_GROUPS.flatMap((group) => group.tools.map((tool) => tool.name)),
      ...MATH_TOOLS.map((tool) => tool.name),
    ]
    const hashes = new Set<string>()
    for (const name of names) {
      const hash = routeHash({ kind: 'tool', name })
      expect(parseRoute(hash)).toEqual({ kind: 'tool', name })
      hashes.add(hash)
    }
    expect(hashes.size).toBe(names.length)
    expect(names.length).toBeGreaterThanOrEqual(20)
  })
})

describe('an archive that outruns the catalogue', () => {
  it('still shows a tool the server serves under its own heading', () => {
    const extra: Archive = {
      ...ARCHIVE,
      tools: {
        ...ARCHIVE.tools,
        triangle_probe: {
          fields: ['a', 'b', 'angle'],
          actions: ['query'],
          count: 1,
          money: {},
          records: [{ id: 't1', a: 3, b: 4, angle: 90 }],
        },
      },
    }
    render(<PagesHub archive={loaded(extra)} />)
    expect(screen.getByText('Other')).toBeTruthy()
    expect(screen.getByText('triangle_probe')).toBeTruthy()
    expect(parseRoute(routeHash({ kind: 'tool', name: 'triangle_probe' })))
      .toEqual({ kind: 'tool', name: 'triangle_probe' })
  })
})

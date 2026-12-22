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
import { PagesCapabilities } from '../src/client/PagesCapabilities.tsx'
import { PagesCode } from '../src/client/PagesCode.tsx'
import { PagesMemory } from '../src/client/PagesMemory.tsx'
import { PagesHub } from '../src/client/PagesHub.tsx'
import { PagesNative } from '../src/client/PagesNative.tsx'
import { PagesTracked, PagesTrackedTool } from '../src/client/PagesTracked.tsx'
import { CODE_TOOLS } from '../src/client/codeTools.ts'
import { setSource } from '../src/client/sources.ts'
import { writeScope, writeSelectedOrg } from '../src/client/orgScope.ts'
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
  setSource('meetings', undefined)
  setSource('plugins', undefined)
  setSource('records', undefined)
  setSource('capabilities', undefined)
  setSource('memory', undefined)
})

describe('the address book', () => {
  it('round-trips every page it knows', () => {
    const routes = [
      { kind: 'hub' } as const,
      { kind: 'calendar' } as const,
      { kind: 'capabilities' } as const,
      { kind: 'memory' } as const,
      { kind: 'org' } as const,
      { kind: 'tracked' } as const,
      { kind: 'tool', tool: 'expenses' } as const,
      { kind: 'native', page: 'models' } as const,
      { kind: 'native', page: 'plugins' } as const,
      { kind: 'math', name: 'math_ask' } as const,
      { kind: 'code', name: 'code_review' } as const,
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

  it('keeps a malformed encoded segment instead of throwing', () => {
    // A truncated or hand-edited URL is ordinary address-bar chaos.
    expect(() => parseRoute('#/rebar/math/%E0%A4%A')).not.toThrow()
    expect(parseRoute('#/rebar/math/%E0%A4%A')).toEqual({ kind: 'math', name: '%E0%A4%A' })
    expect(parseRoute('#/rebar/tracked/%')).toEqual({ kind: 'tool', tool: '%' })
    expect(() => parseRoute('#/rebar/code/%E0%A4%A')).not.toThrow()
    expect(parseRoute('#/rebar/code/%E0%A4%A')).toEqual({ kind: 'code', name: '%E0%A4%A' })
  })
})

describe('the month grid', () => {
  it('draws Monday-first weeks that include the month', () => {
    const weeks = monthGrid('2026-12')
    expect(weeks.every(week => week.length === 7)).toBe(true)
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
    render(<PagesNative name="plugins" heading="Plugins" />)
    const [named] = await screen.findAllByText('ui-rebar')
    const card = named?.closest('article')
    expect(card?.textContent).toContain('version')
    expect(card?.textContent).toContain('1.0.0')
  })

  it('counts what it drew', async () => {
    setSource('plugins', async () => [{ name: 'one' }, { name: 'two' }])
    render(<PagesNative name="plugins" heading="Plugins" />)
    expect(await screen.findByText(/2 entries/)).toBeTruthy()
  })
})

describe('page state marks', () => {
  it('marks a read still in flight, so it does not read as an empty page', async () => {
    render(<PagesCalendar />)
    const waiting = await screen.findByText(/has not offered its calendar/)
    expect(waiting.getAttribute('data-state')).toBe('waiting')
  })

  it('marks a failed read as an error instead of drawing it as emptiness', async () => {
    setSource('schedule', async () => { throw new Error('offline') })
    render(<PagesCalendar />)
    const failed = await screen.findByText(/would not read its calendar/)
    expect(failed.getAttribute('data-state')).toBe('error')
  })
})

describe('the overview', () => {
  it('offers a page per native surface and per math or code tool', async () => {
    setSource('schedule', async () => [TASK])
    setSource('plugins', async () => [{ name: 'ui-rebar' }])
    render(<PagesHub />)
    expect(await screen.findByText('Calendar')).toBeTruthy()
    expect(screen.getByText('Models')).toBeTruthy()
    expect(screen.getByText('Plugins')).toBeTruthy()
    expect(screen.getByText('Math Ask')).toBeTruthy()
    expect(screen.getByText('Code Review')).toBeTruthy()
  })

  it('renders the personal BI KPI strip, local engine status, breakdown and quick-ask spotlight', async () => {
    setSource('records', async () => [
      { name: 'expenses', fields: ['item', 'amount'], actions: ['create'], count: 3, money: { amount: 142.5 }, records: [] },
    ])
    setSource('memory', async () => [{ store: '/mem', user: 'u', total: 5, past: 0, classes: { documentary: 2 }, items: [], error: '' }])
    render(<PagesHub />)
    expect(await screen.findByText('ModernBERT CQ3 · 64.8 MB · Rust · 0% Cloud')).toBeTruthy()
    expect(screen.getByText('Spending & Invoices')).toBeTruthy()
    expect(screen.getByText('Indexed Knowledge')).toBeTruthy()
    expect(screen.getAllByText(/\$142\.5/).length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText(/3 records/)).toBeTruthy()
    expect(screen.getByText('Expenses')).toBeTruthy()
    expect(screen.getByText('How much did I spend this month?')).toBeTruthy()
    expect(screen.getByText("What's due this week?")).toBeTruthy()
    expect(screen.getByText('Search my documents')).toBeTruthy()
    expect(screen.getByText('Check disk space')).toBeTruthy()
  })
})

describe('a code tool page', () => {
  it('draws its arguments and its honest limits', () => {
    const review = CODE_TOOLS.find(tool => tool.name === 'code_review')
    expect(review).toBeDefined()
    render(<PagesCode tool={review!} />)
    expect(screen.getByText('Code Review')).toBeTruthy()
    expect(screen.getByText('path')).toBeTruthy()
    expect(screen.getByText(/Nothing here edits/)).toBeTruthy()
  })
})

describe('pending for today', () => {
  const now = new Date()
  const pad = (value: number) => (value < 10 ? `0${value}` : String(value))
  const day = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`

  it('puts a meeting and an open reminder in the order they happen', async () => {
    setSource('schedule', async () => [
      { id: 'a', title: 'send the form', kind: 'at', status: 'active', scheduledAt: `${day}T18:00:00` },
      { id: 'b', title: 'posted the form', kind: 'at', status: 'completed', scheduledAt: `${day}T09:00:00` },
      { id: 'c', title: 'renew the passport', kind: 'at', status: 'active', scheduledAt: '2030-01-01T09:00:00' },
    ])
    setSource('meetings', async () => [
      { id: 'm', title: 'meeting with Ana', date: day, time: '14:00', who: 'ana' },
    ])
    render(<PagesHub />)
    const meeting = await screen.findByText(/meeting with Ana/)
    const reminder = screen.getByText(/send the form/)
    expect(screen.getByText('2 items')).toBeTruthy()
    // The meeting is at 14:00 and the reminder at 18:00, so the meeting is first.
    expect(meeting.compareDocumentPosition(reminder) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('leaves out what has settled and shows a later day below', async () => {
    setSource('schedule', async () => [
      { id: 'b', title: 'posted the form', kind: 'at', status: 'completed', scheduledAt: `${day}T09:00:00` },
      { id: 'c', title: 'renew the passport', kind: 'at', status: 'active', scheduledAt: '2030-01-01T09:00:00' },
    ])
    setSource('meetings', async () => [
      { id: 'm', title: 'meeting with Ana', date: '2030-01-01', time: '14:00' },
    ])
    render(<PagesHub />)
    expect(await screen.findByText('Nothing is pending today.')).toBeTruthy()
    expect(screen.getByText('nothing scheduled')).toBeTruthy()
    expect(screen.getByText('Ask for a reminder')).toBeTruthy()
    // Settled work is gone from both lists.
    expect(screen.queryByText(/posted the form/)).toBeNull()
    // A later day is not pending, but it is what comes after today.
    expect(screen.getByText('Next')).toBeTruthy()
    expect(screen.getByText('renew the passport')).toBeTruthy()
    expect(screen.getByText('meeting with Ana')).toBeTruthy()
  })

  it('shows the same meeting once when the organ stored it twice', async () => {
    setSource('schedule', async () => [])
    setSource('meetings', async () => [
      { id: 'm1', title: 'meeting with Ana', date: day, time: '14:00', who: 'ana' },
      { id: 'm2', title: 'meeting with Ana', date: day, time: '14:00', who: 'ana' },
    ])
    render(<PagesHub />)
    expect(await screen.findAllByText(/meeting with Ana/)).toHaveLength(1)
    expect(screen.getByText('1 item')).toBeTruthy()
  })
})

describe('a tracked table', () => {
  const EXPENSES = {
    name: 'expenses',
    fields: ['item', 'amount', 'date'],
    actions: ['create', 'query'],
    count: 2,
    money: { amount: 37.5 },
    records: [
      { id: 'e1', item: 'lunch', amount: 12.5, date: '2026-12-08' },
      { id: 'e2', item: 'taxi', amount: 25, date: '2026-12-07' },
    ],
  }

  it('offers every tool with the count the organ gave', async () => {
    setSource('records', async () => [EXPENSES])
    render(<PagesTracked />)
    expect(await screen.findByText('Expenses')).toBeTruthy()
    expect(screen.getByText('2')).toBeTruthy()
    expect(screen.getByText(/2 records across 1 tool/)).toBeTruthy()
  })

  it('draws the rows under the field names the organ spells', async () => {
    setSource('records', async () => [EXPENSES])
    render(<PagesTrackedTool tool="expenses" />)
    expect(await screen.findByText('lunch')).toBeTruthy()
    expect(screen.getByText('item')).toBeTruthy()
    expect(screen.getByText('amount')).toBeTruthy()
    expect(screen.getByText('taxi')).toBeTruthy()
    expect(screen.getByText(/2 records/)).toBeTruthy()
  })

  it('says so when the organ has no such table', async () => {
    setSource('records', async () => [])
    render(<PagesTrackedTool tool="expenses" />)
    expect(await screen.findByText(/Nothing stored here yet/)).toBeTruthy()
  })
})

describe('the capabilities page', () => {
  const EXPENSES = {
    tool: 'expenses',
    level: 'store',
    description: 'What was paid, one row per payment.',
    actions: ['create', 'query'],
    privileges: ['read', 'local_write', 'destructive'],
    answers: {
      lookup: true,
      count: true,
      sum: true,
      extreme: null,
      write: true,
      forget: true,
      when: 'date',
    },
    declared: true,
  }

  it('draws the declaration the registry serves, in its own words', async () => {
    setSource('capabilities', async () => [EXPENSES])
    render(<PagesCapabilities />)
    expect(await screen.findByText('expenses')).toBeTruthy()
    expect(screen.getByText('store')).toBeTruthy()
    expect(screen.getByText('read, local_write, destructive')).toBeTruthy()
    expect(screen.getByText('lookup, count, sum, write, forget')).toBeTruthy()
    expect(screen.getByText('date')).toBeTruthy()
    expect(screen.getByText(/1 tool, 1 declared/)).toBeTruthy()
  })

  it('says so when the organ declared nothing', async () => {
    setSource('capabilities', async () => [])
    render(<PagesCapabilities />)
    expect(await screen.findByText(/declared nothing/)).toBeTruthy()
  })

  it('does not draw a row that names no tool as a declaration', async () => {
    setSource('capabilities', async () => [{ nope: true }])
    render(<PagesCapabilities />)
    expect(await screen.findByText(/declared nothing/)).toBeTruthy()
  })
})

describe('the memory page', () => {
  const FACT = {
    id: 'm1',
    class: 'factual',
    type: 'observation',
    title: 'rebar fact: wifi (user:default)',
    statement: "default's wifi is net5",
    tags: ['rebar', 'memory:factual'],
    confidence: 0.9,
    createdAt: '2026-12-08T20:58:56Z',
    verifiedAt: '',
    evidence: [],
  }
  const DOCUMENT = {
    id: 'm2',
    class: 'documentary',
    type: 'observation',
    title: 'rebar document: manual.pdf',
    statement: 'The manual says the plate is ABC123.',
    tags: ['rebar', 'memory:documentary'],
    confidence: 0.8,
    createdAt: '2026-12-08T21:00:00Z',
    verifiedAt: '',
    evidence: ['/home/default/data/documents/notes/manual.pdf'],
  }
  const REMEMBERED = {
    store: '/home/default/.rebar/memory',
    user: 'default',
    total: 2,
    past: 1,
    classes: { factual: 1, episodic: 0, procedural: 0, documentary: 1 },
    items: [FACT, DOCUMENT],
    error: '',
  }

  it('draws each claim under the system it was filed under', async () => {
    setSource('memory', async () => [REMEMBERED])
    render(<PagesMemory />)
    expect(await screen.findByText("default's wifi is net5")).toBeTruthy()
    expect(screen.getByText('The manual says the plate is ABC123.')).toBeTruthy()
    expect(screen.getByText(/2 remembered things/)).toBeTruthy()
    expect(screen.getByText(/\/home\/default\/\.rebar\/memory/)).toBeTruthy()
    expect(screen.getByText(/1 claim is set aside as no longer true/)).toBeTruthy()
    expect(screen.getByText(/factual · observation · confidence 0.9/)).toBeTruthy()
    expect(screen.getByText(/confidence 0.8 · 1 source/)).toBeTruthy()
  })

  it('says a system is empty rather than leaving it out', async () => {
    setSource('memory', async () => [REMEMBERED])
    render(<PagesMemory />)
    expect(await screen.findByText('episodic')).toBeTruthy()
    expect(screen.getByText('procedural')).toBeTruthy()
    expect(screen.getByText('Nothing episodic is remembered.')).toBeTruthy()
    expect(screen.getByText('Nothing procedural is remembered.')).toBeTruthy()
  })

  it('repeats the organ when the store could not be read', async () => {
    setSource('memory', async () => [{
      ...REMEMBERED,
      total: 0,
      items: [],
      classes: { factual: 0, episodic: 0, procedural: 0, documentary: 0 },
      error: 'the memory mirror is off, so nothing is written or read',
    }])
    render(<PagesMemory />)
    expect(await screen.findByText('the memory mirror is off, so nothing is written or read')).toBeTruthy()
  })

  it('re-reads when the workspace switches, so the old scope never stays on screen', async () => {
    let reads = 0
    setSource('memory', async () => {
      reads += 1
      return [{ ...REMEMBERED, items: [{ ...FACT, statement: reads === 1 ? 'first scope claim' : 'second scope claim' }] }]
    })
    render(<PagesMemory />)
    expect(await screen.findByText('first scope claim')).toBeTruthy()
    writeSelectedOrg('acme')
    writeScope('org')
    expect(await screen.findByText('second scope claim')).toBeTruthy()
    expect(screen.queryByText('first scope claim')).toBeNull()
    window.localStorage.clear()
  })

  it('says so when the answer carries no memory', async () => {
    setSource('memory', async () => [{ nope: true }])
    render(<PagesMemory />)
    expect(await screen.findByText(/answered with no memory in it/)).toBeTruthy()
  })
})

describe('display names', () => {
  it('capitalises a stored key without touching the rest', () => {
    expect(title('lunch')).toBe('Lunch')
    expect(words('math_prove')).toBe('Math Prove')
    expect(words('code_review')).toBe('Code Review')
    expect(words('crm')).toBe('Crm')
  })
})

/**
 * The organ's own records, read straight from loopback.
 *
 * The tracked tables belong to the rebar organ rather than to the harness, so
 * the pages ask the organ directly. The read is one GET of a read-only
 * endpoint: nothing here writes, and a page that cannot reach the organ says so
 * rather than drawing an empty table.
 *
 * A read carries the reader's scope (`X-Rebar-Org` when the shared side is
 * selected), so records, memory and pages can be asked about the organisation
 * instead of the person. An engine that does not know the header answers
 * exactly as before, from the person's workspace.
 */
import { orgScopeHeaders } from './orgScope.ts'

/**
 * Where the organ answers, relative to the page that is asking.
 *
 * The dashboard is reached over https on a public hostname, and a page served
 * over https may not call `http://127.0.0.1` at all: the browser cancels the
 * request and the widget reports a bare NetworkError. A relative base asks the
 * same origin that served the page, so the deployment's own proxy decides where
 * those paths go and the dashboard works over http, https and the tunnel alike.
 */
export const ORGAN_ORIGIN = ''
const ORGAN = ORGAN_ORIGIN
/** Marks requests from the loopback dashboard; never an auth secret alone. */
export const ORGAN_UI_HEADERS = { 'X-Rebar-UI': '1' } as const

/** The dashboard mark plus the workspace the reader selected, if any. */
function organHeaders(): Record<string, string> {
  return { ...ORGAN_UI_HEADERS, ...orgScopeHeaders() }
}

/** How long the organ is given before the page gives up on it. */
const PATIENCE_MS = 4000

/** One table the organ keeps: the tool, what it stores, and the rows it holds. */
export interface OrganTool {
  /** Registry name, exactly as the organ spells it. */
  readonly name: string
  /** Fields the tool stores, in registry order. */
  readonly fields: readonly string[]
  /** What a caller may do to the table. */
  readonly actions: readonly string[]
  /** How many rows it holds. */
  readonly count: number
  /** Money the organ totalled, by field. */
  readonly money: Readonly<Record<string, number>>
  /** The rows themselves, exactly as the organ sent them. */
  readonly records: readonly unknown[]
}

/**
 * A signal that gives up after a few seconds.
 * @param given - a caller's own signal, which wins when it is there.
 * @returns the signal to pass to the read.
 */
function patience(given?: AbortSignal): AbortSignal | undefined {
  if (given !== undefined) return given
  if (typeof AbortSignal.timeout !== 'function') return undefined
  return AbortSignal.timeout(PATIENCE_MS)
}

/**
 * The records answer, fetched once per read.
 * @param signal - optional caller signal.
 * @returns the body, with its table map when it has one.
 */
async function readBody(signal?: AbortSignal): Promise<{ readonly tools?: Record<string, unknown> }> {
  const timer = patience(signal)
  const response = await fetch(
    `${ORGAN}/v1/rebar/records`,
    timer === undefined ? { headers: organHeaders() } : { signal: timer, headers: organHeaders() },
  )
  if (!response.ok) throw new Error(`the organ answered http ${response.status}`)
  return await response.json() as { readonly tools?: Record<string, unknown> }
}

/**
 * The strings inside an answer, in order.
 * @param value - whatever the organ put there.
 * @returns the strings, and nothing else.
 */
function stringsOf(value: unknown): readonly string[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === 'string')
}

/**
 * The money an answer reported, by field.
 * @param value - whatever the organ put there.
 * @returns the finite amounts it named.
 */
function moneyOf(value: unknown): Record<string, number> {
  if (typeof value !== 'object' || value === null) return {}
  const kept: Record<string, number> = {}
  for (const [key, amount] of Object.entries(value as Record<string, unknown>)) {
    if (typeof amount === 'number' && Number.isFinite(amount)) kept[key] = amount
  }
  return kept
}

/**
 * One table from the organ's answer.
 * @param name - the tool name.
 * @param value - its table, or something else.
 * @returns the table, with whatever was actually there.
 */
function toolOf(name: string, value: unknown): OrganTool {
  if (typeof value !== 'object' || value === null) {
    return { name, fields: [], actions: [], count: 0, money: {}, records: [] }
  }
  const table = value as {
    readonly fields?: unknown
    readonly actions?: unknown
    readonly count?: unknown
    readonly money?: unknown
    readonly records?: unknown
  }
  const records = Array.isArray(table.records) ? table.records : []
  const count = typeof table.count === 'number' && Number.isFinite(table.count)
    ? table.count
    : records.length
  return {
    name,
    fields: stringsOf(table.fields),
    actions: stringsOf(table.actions),
    count,
    money: moneyOf(table.money),
    records,
  }
}

/**
 * Read the meetings the organ holds.
 * @param signal - optional caller signal.
 * @returns the meeting rows, or none when the organ has no table for them.
 */
export async function readMeetings(signal?: AbortSignal): Promise<readonly unknown[]> {
  const body = await readBody(signal)
  const table = body.tools?.['meetings']
  if (typeof table !== 'object' || table === null) return []
  const records = (table as { readonly records?: unknown }).records
  return Array.isArray(records) ? records : []
}

/**
 * Read every table the organ keeps.
 * @param signal - optional caller signal.
 * @returns one entry per tool, in name order.
 */
export async function readTools(signal?: AbortSignal): Promise<readonly OrganTool[]> {
  const body = await readBody(signal)
  const tools = body.tools
  if (typeof tools !== 'object' || tools === null) return []
  const rows: OrganTool[] = []
  for (const [name, value] of Object.entries(tools)) rows.push(toolOf(name, value))
  return rows.sort((a, b) => a.name.localeCompare(b.name))
}

/**
 * One declared capability, exactly as the organ serves it.
 *
 * Nothing here is derived: the level, the privileges and the answers are the
 * registry's own words, carried through so a page can show the contract the
 * policy enforces instead of a description of it.
 */
export interface OrganCapability {
  /** Registry name, exactly as the organ spells it. */
  readonly tool: string
  /** Whether the tool stores records or seeks sources. */
  readonly level: string
  /** The tool's own sentence about what it holds. */
  readonly description: string
  /** What a caller may do to the table. */
  readonly actions: readonly string[]
  /** What the capability policy will let it do. */
  readonly privileges: readonly string[]
  /** The question shapes the tool declares it can take. */
  readonly answers: Readonly<Record<string, unknown>>
  /** Whether this is a declaration rather than a render of its fields. */
  readonly declared: boolean
}

/**
 * One row, with the fields a page needs and nothing invented.
 * @param value - whatever the organ put in the tools list.
 * @returns the capability, or null when the row is not one.
 */
function capabilityOf(value: unknown): OrganCapability | null {
  if (typeof value !== 'object' || value === null) return null
  const row = value as Record<string, unknown>
  const tool = typeof row.tool === 'string' ? row.tool : ''
  if (tool === '') return null
  const answers = typeof row.answers === 'object' && row.answers !== null
    ? row.answers as Record<string, unknown>
    : {}
  return {
    tool,
    level: typeof row.level === 'string' ? row.level : '',
    description: typeof row.description === 'string' ? row.description : '',
    actions: stringsOf(row.actions),
    privileges: stringsOf(row.privileges),
    answers,
    declared: row.declared === true,
  }
}

/**
 * Read the capability contract the organ serves.
 * @param signal - optional caller signal.
 * @returns one entry per tool, in name order.
 */
export async function readCapabilities(signal?: AbortSignal): Promise<readonly OrganCapability[]> {
  const timer = patience(signal)
  const response = await fetch(
    `${ORGAN}/v1/rebar/capabilities`,
    timer === undefined ? { headers: organHeaders() } : { signal: timer, headers: organHeaders() },
  )
  if (!response.ok) throw new Error(`the organ answered http ${response.status}`)
  const body = await response.json() as { readonly tools?: unknown }
  if (!Array.isArray(body.tools)) return []
  const rows: OrganCapability[] = []
  for (const value of body.tools) {
    const row = capabilityOf(value)
    if (row !== null) rows.push(row)
  }
  return rows.sort((a, b) => a.tool.localeCompare(b.tool))
}

/** One remembered thing, as the organ reads it out of the store. */
export interface OrganMemoryItem {
  readonly id: string
  /**
   * Which of the four systems it was filed under: factual, episodic, procedural
   * or documentary. The organ calls this field `class`, and the page keeps that
   * name rather than renaming what it was given.
   */
  readonly class: string
  readonly type: string
  readonly title: string
  readonly statement: string
  readonly tags: readonly string[]
  /** The confidence the store recorded for the claim, when it recorded one. */
  readonly confidence: number | null
  readonly createdAt: string
  readonly verifiedAt: string
  /** The files or records this claim came from, as paths. */
  readonly evidence: readonly string[]
}

/** What the organ remembers, and which store it read to say so. */
export interface OrganMemory {
  /** The store the answer came from, so a page can name it. */
  readonly store: string
  readonly user: string
  readonly total: number
  /** How many claims are set aside as no longer true. */
  readonly past: number
  /** Counts per system, present even when a system holds nothing. */
  readonly classes: Readonly<Record<string, number>>
  readonly items: readonly OrganMemoryItem[]
  /** Why the store could not be read, when it could not. */
  readonly error: string
}

/**
 * A string from an answer.
 * @param value - whatever the organ sent.
 * @returns the string, or an empty one.
 */
function strOf(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

/**
 * A count from an answer.
 * @param value - whatever the organ sent.
 * @returns the figure, or zero.
 */
function countOf(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

/**
 * One remembered thing, or null when the row is not one.
 * @param value - one entry of the organ's list.
 * @returns the item, read field by field.
 */
function memoryItemOf(value: unknown): OrganMemoryItem | null {
  if (typeof value !== 'object' || value === null) return null
  const row = value as Record<string, unknown>
  const item: OrganMemoryItem = {
    id: strOf(row.id),
    class: strOf(row.class),
    type: strOf(row.type),
    title: strOf(row.title),
    statement: strOf(row.statement),
    tags: stringsOf(row.tags),
    confidence: typeof row.confidence === 'number' ? row.confidence : null,
    createdAt: strOf(row.createdAt),
    verifiedAt: strOf(row.verifiedAt),
    evidence: stringsOf(row.evidence),
  }
  if (item.id === '' && item.statement === '' && item.title === '') return null
  return item
}

/**
 * Read what the organ remembers.
 *
 * The answer is one object rather than a list: the store it came from, the four
 * system counts, and the number of claims set aside all belong to the answer and
 * not to a row, so it is published as a single row and the page reads it whole.
 * @param signal - optional caller signal.
 * @returns the answer as one row, or nothing when the organ sent none.
 */
export async function readMemory(signal?: AbortSignal): Promise<readonly OrganMemory[]> {
  const timer = patience(signal)
  const response = await fetch(
    `${ORGAN}/v1/rebar/memory`,
    timer === undefined ? { headers: organHeaders() } : { signal: timer, headers: organHeaders() },
  )
  if (!response.ok) throw new Error(`the organ answered http ${response.status}`)
  const body = await response.json() as Record<string, unknown>
  const classes: Record<string, number> = {}
  if (typeof body.classes === 'object' && body.classes !== null) {
    for (const [name, count] of Object.entries(body.classes)) {
      if (typeof count === 'number') classes[name] = count
    }
  }
  const items: OrganMemoryItem[] = []
  if (Array.isArray(body.items)) {
    for (const value of body.items) {
      const item = memoryItemOf(value)
      if (item !== null) items.push(item)
    }
  }
  return [{
    store: strOf(body.store),
    user: strOf(body.user),
    total: countOf(body.total),
    past: countOf(body.past),
    classes,
    items,
    error: strOf(body.error),
  }]
}

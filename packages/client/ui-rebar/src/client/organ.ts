/**
 * The organ's own records, read straight from loopback.
 *
 * The tracked tables belong to the rebar organ rather than to the harness, so
 * the pages ask the organ directly. The read is one GET of a read-only
 * endpoint: nothing here writes, and a page that cannot reach the organ says so
 * rather than drawing an empty table.
 */

/** Where the organ answers on this machine. */
const ORGAN = 'http://127.0.0.1:8791'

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
    timer === undefined ? undefined : { signal: timer },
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

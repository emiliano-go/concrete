/**
 * A math call as its row draws it.
 *
 * The server answers twice: an argument rendered as prose, and — when the tool
 * advertises structured output — the same argument as data. The row reads the
 * data for the facts it states at a glance and leaves the prose to the markdown
 * body, so nothing here decides what happened by reading a sentence back. A
 * call recorded before the server advertised that output carries no data, and
 * the row then shows the prose alone rather than guessing at a verdict.
 */

/** How a call ended: closed, still open, or never read as a claim at all. */
export type MathVerdict = 'closed' | 'open' | 'refused'

/** One rung of the tactic ladder, as the search left it. */
export interface MathRung {
  /** The rung's name, as the ladder lists it. */
  readonly name: string
  /** Whether this rung closed the statement. */
  readonly ok: boolean
  /** Why it did not, in Lean's words; empty when it did. */
  readonly detail: string
}

/** What a math call established, in the terms its row states it. */
export interface MathOutcome {
  /** How the call ended, or null when the call recorded no verdict. */
  readonly verdict: MathVerdict | null
  /** The rung or proof that closed it; empty when nothing did. */
  readonly rung: string
  /** The route that closed it, such as `retrieval`; empty when a rung did. */
  readonly via: string
  /** Seconds the judgement took, or null when the call recorded no duration. */
  readonly seconds: number | null
  /** The reading's family, such as `integral` or `equation`; empty when absent. */
  readonly family: string
  /** The rungs the ladder tried, in order; empty when the call was not one. */
  readonly rungs: readonly MathRung[]
  /** The words a refusal could not read; empty when the call read everything. */
  readonly unresolved: readonly string[]
  /** The shape a refusal reached for, such as `integral`; empty when none. */
  readonly shape: string
  /** The part that shape still needed, in the server's words; empty when none. */
  readonly needs: string
}

/** A call that recorded no data still draws, so its outcome is every field empty. */
const NOTHING: MathOutcome = {
  verdict: null,
  rung: '',
  via: '',
  seconds: null,
  family: '',
  rungs: [],
  unresolved: [],
  shape: '',
  needs: '',
}

/**
 * A JSON object, or null for anything else.
 * @param value - a value from the call's metadata, of unknown shape.
 * @returns the value as a record, or null when it is not one.
 */
function record(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object') return null
  if (value === null) return null
  if (Array.isArray(value)) return null
  return value as Record<string, unknown>
}

/**
 * A string, or '' for a value that is not one.
 * @param value - a field of unknown type.
 * @returns the field when it is a string, else ''.
 */
function text(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

/**
 * An array, or an empty one for a value that is not one.
 * @param value - a field of unknown type.
 * @returns the field when it is an array, else [].
 */
function list(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : []
}

/**
 * The rungs a ladder tried.
 * @param value - the `rungs` field, of unknown shape.
 * @returns one entry per rung that names itself, in the order it was tried.
 */
function rungsOf(value: unknown): readonly MathRung[] {
  return list(value).flatMap((entry) => {
    const rung = record(entry)
    if (rung === null) return []
    const name = text(rung.name)
    if (name === '') return []
    const errors = list(rung.errors).map(text).filter(message => message !== '')
    return [{ name, ok: rung.ok === true, detail: errors[0] ?? '' }]
  })
}

/** The three words the server states its verdict in, and the only ones taken. */
const VERDICTS: readonly MathVerdict[] = ['closed', 'open', 'refused']

/**
 * How a payload says it ended.
 * @param data - the whole structured result, or the slice the server nominated.
 * @returns the verdict, or null when the payload states none.
 */
function verdictOf(data: Record<string, unknown>): MathVerdict | null {
  // A server that nominates a slice states the verdict itself; the derivation
  // below is for a call recorded before it did, and for a tool that reports
  // `solved` alone. An unknown word in `verdict` is not trusted as one.
  const stated = text(data.verdict)
  const known = VERDICTS.find(verdict => verdict === stated)
  if (known !== undefined) return known
  if (data.solved === true) return 'closed'
  if (data.solved === false) return 'open'
  if (list(data.unknown).length > 0) return 'refused'
  return null
}

/**
 * The family the catalogue read the sentence as, such as `integral`.
 * @param data - the whole structured result, or the slice the server nominated.
 * @returns the family; empty when the call recorded none.
 */
function familyOf(data: Record<string, unknown>): string {
  const stated = text(data.family)
  if (stated !== '') return stated
  const summary = record(data.trace_summary)
  if (summary === null) return ''
  return text(summary.kind)
}

/**
 * Read a math tool's structured result into what the row states.
 * @param meta - the call's presentation metadata, as the row received it.
 * @returns the facts the row can state; all empty when the call recorded none.
 */
export function readOutcome(meta: unknown): MathOutcome {
  const data = record(meta)
  if (data === null) return NOTHING
  return {
    verdict: verdictOf(data),
    rung: text(data.rung),
    via: text(data.via),
    seconds: typeof data.seconds === 'number' ? data.seconds : null,
    family: familyOf(data),
    rungs: rungsOf(data.rungs),
    unresolved: list(data.unknown).map(text).filter(word => word !== ''),
    shape: text(data.shape),
    needs: text(data.needs),
  }
}

/**
 * The badge over a result: the verdict, then what closed it and what it cost.
 * @param outcome - the call's outcome.
 * @returns the words joined for display, or '' when there is no verdict.
 */
export function verdictLine(outcome: MathOutcome): string {
  if (outcome.verdict === null) return ''
  const parts: string[] = [outcome.verdict]
  if (outcome.rung !== '') parts.push(outcome.rung)
  if (outcome.via !== '') parts.push(outcome.via)
  if (outcome.family !== '') parts.push(outcome.family)
  if (outcome.seconds !== null) parts.push(`${outcome.seconds.toFixed(1)} s`)
  return parts.join(' · ')
}

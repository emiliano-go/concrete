/**
 * A code call as its row draws it.
 *
 * The server answers twice: the text a person reads, and — when the tool
 * advertises structured output — the same facts as data. The row reads the data
 * for what it can state at a glance (a verdict, the files touched, the findings
 * a review reported, the symbols an outline listed) and leaves the prose to the
 * markdown body. Every field is optional, so a call recorded without data draws
 * its prose alone rather than guessing at a verdict.
 */
import { list, record, text } from './jsonValue.ts'

/** How a code call ended: fine, worth a look, or failed. */
export type CodeVerdict = 'ok' | 'attention' | 'failed'

/** One finding a review reported. */
export interface CodeFinding {
  /** The file it is about; empty when the finding names none. */
  readonly path: string
  /** The line it is on, or null when the finding names none. */
  readonly line: number | null
  /** How serious it is, in the server's word; empty when it states none. */
  readonly severity: string
  /** What is wrong, in a sentence. */
  readonly message: string
}

/** What a code call established, in the terms its row states it. */
export interface CodeOutcome {
  /** How the call ended, or null when it recorded no verdict. */
  readonly verdict: CodeVerdict | null
  /** The server's own sentence about the result; empty when it wrote none. */
  readonly summary: string
  /** The files the call read or wrote; empty when it named none. */
  readonly files: readonly string[]
  /** The findings a review reported, in order; empty for the other tools. */
  readonly findings: readonly CodeFinding[]
  /** The symbols an outline listed; empty for the other tools. */
  readonly symbols: readonly string[]
}

/** A call that recorded no data still draws, so its outcome is every field empty. */
const NOTHING: CodeOutcome = {
  verdict: null,
  summary: '',
  files: [],
  findings: [],
  symbols: [],
}

/** The three words the server states a verdict in, and the only ones taken. */
const VERDICTS: readonly CodeVerdict[] = ['ok', 'attention', 'failed']

/**
 * How a payload says it ended.
 * @param data - the structured result, of unknown shape.
 * @returns the verdict, or null when the payload states none.
 */
function verdictOf(data: Record<string, unknown>): CodeVerdict | null {
  const stated = text(data.verdict)
  const known = VERDICTS.find(verdict => verdict === stated)
  if (known !== undefined) return known
  if (data.ok === true) return 'ok'
  if (data.ok === false) return 'failed'
  if (list(data.findings).length > 0) return 'attention'
  return null
}

/**
 * The findings a review reported.
 * @param value - the `findings` field, of unknown shape.
 * @returns one entry per finding that names a file or says something.
 */
function findingsOf(value: unknown): readonly CodeFinding[] {
  return list(value).flatMap((entry) => {
    const finding = record(entry)
    if (finding === null) return []
    const path = text(finding.path) || text(finding.file)
    const message = text(finding.message) || text(finding.detail)
    if (path === '' && message === '') return []
    const line = typeof finding.line === 'number' ? finding.line : null
    return [{ path, line, severity: text(finding.severity), message }]
  })
}

/**
 * Names from a field that holds strings or objects that name something.
 * @param value - a field such as `files` or `symbols`, of unknown shape.
 * @returns the names, in order, with empties dropped.
 */
function namesOf(value: unknown): readonly string[] {
  return list(value).flatMap((entry) => {
    if (typeof entry === 'string') return entry === '' ? [] : [entry]
    const item = record(entry)
    if (item === null) return []
    const name = text(item.path) || text(item.name) || text(item.file)
    return name === '' ? [] : [name]
  })
}

/**
 * Read a code tool's structured result into what the row states.
 * @param meta - the call's presentation metadata, as the row received it.
 * @returns the facts the row can state; all empty when the call recorded none.
 */
export function readCodeOutcome(meta: unknown): CodeOutcome {
  const data = record(meta)
  if (data === null) return NOTHING
  let files = namesOf(data.files)
  if (files.length === 0) {
    // A call that names no list still names the one file it touched.
    const single = text(data.path) || text(data.file)
    if (single !== '') files = [single]
  }
  return {
    verdict: verdictOf(data),
    summary: text(data.summary) || text(data.message),
    files,
    findings: findingsOf(data.findings),
    symbols: namesOf(data.symbols),
  }
}

/**
 * The badge over a result: the verdict, then how much it covers.
 * @param outcome - the call's outcome.
 * @returns the words joined for display, or '' when there is no verdict.
 */
export function codeVerdictLine(outcome: CodeOutcome): string {
  if (outcome.verdict === null) return ''
  const parts: string[] = [outcome.verdict]
  const { findings, files, symbols } = outcome
  if (findings.length > 0) parts.push(`${findings.length} finding${findings.length === 1 ? '' : 's'}`)
  if (files.length > 0) parts.push(`${files.length} file${files.length === 1 ? '' : 's'}`)
  if (symbols.length > 0) parts.push(`${symbols.length} symbol${symbols.length === 1 ? '' : 's'}`)
  return parts.join(' · ')
}

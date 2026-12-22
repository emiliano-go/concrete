/**
 * REBAR trace payload: the fenced ```rebar-trace JSON block the model rides on
 * reasoning_content. The readable text above the fence stays for plain
 * OpenAI consumers; a native harness parses the structured block.
 */

/** One decision event: routing, abstention, repair proposal, gate verdict, replay outcome. */
export interface RebarTraceEvent {
  readonly step?: string
  readonly verdict?: string
  readonly text?: string
  readonly proposal?: string
  readonly reason?: string
  readonly detail?: string
  readonly note?: string
  readonly tool?: string
  readonly action?: string
  /** File changes this step made, when the organ records them. */
  readonly diffs?: readonly RebarTraceDiff[]
  readonly [key: string]: unknown
}

/** One UI affordance the model's gates understand. */
export interface RebarUiAffordance {
  readonly kind?: string
  readonly label?: string
  readonly send?: string
  readonly path?: string
  readonly detail?: string
  readonly [key: string]: unknown
}

/** What the turn was trying to do, in the user's own words plus the route. */
interface RebarTraceGoal {
  readonly text?: string | undefined
  readonly understood_as?: string | undefined
  readonly status?: string | undefined
  readonly basis?: string | undefined
}

/** One high-level stage the turn actually took. */
export interface RebarTraceOutlineEntry {
  readonly label?: string
  readonly status?: string
  readonly ms?: number
}

/** One pipeline step, already labelled and classified by the backend. */
interface RebarTraceStep {
  readonly index?: number
  readonly step?: string
  readonly label?: string
  readonly status?: string
  readonly summary?: string
  readonly verdict?: string
  readonly tool?: string
  readonly action?: string
  readonly ms?: number
  readonly diffs?: readonly RebarTraceDiff[]
  readonly [key: string]: unknown
}

/**
 * One file change a trace carries, in the shared diff card's vocabulary:
 * the path as the tool recorded it, the prior content (null when the file did
 * not exist) and the content after the change.
 */
export interface RebarTraceDiff {
  readonly path: string
  readonly oldText: string | null
  readonly newText: string
}

/** One source the answer was built from. */
export interface RebarTraceEvidence {
  readonly kind?: string
  readonly label?: string
  readonly ref?: string
}

/** How sure the turn is, and whether that is measured or unknown. */
interface RebarTraceUncertainty {
  readonly level?: string | undefined
  readonly basis?: string | undefined
  readonly reason?: string | undefined
}

/** What was checked before the answer, and what never ran. */
interface RebarTraceVerification {
  readonly outcome?: string | undefined
  readonly detail?: string | undefined
}

/** The outcome this trace led to. */
interface RebarTraceAnswer {
  readonly status?: string | undefined
  readonly summary?: string | undefined
  readonly anchor?: string | undefined
}

/** Parsed REBAR trace: ordered events plus affordances and the document
 *  the backend builds beside them. Every document field is optional: an
 *  older organ sends only events and ui, and must render as before. */
export interface RebarTrace {
  readonly events: readonly RebarTraceEvent[]
  readonly ui: readonly RebarUiAffordance[]
  readonly schema?: string
  readonly about?: string
  readonly goal?: RebarTraceGoal
  readonly outline?: readonly RebarTraceOutlineEntry[]
  readonly steps?: readonly RebarTraceStep[]
  readonly evidence?: readonly RebarTraceEvidence[]
  readonly assumptions?: readonly string[]
  readonly uncertainty?: RebarTraceUncertainty
  readonly verification?: RebarTraceVerification
  readonly answer?: RebarTraceAnswer
  /** File changes the document records outside its events. */
  readonly diffs?: readonly RebarTraceDiff[]
  readonly omitted_steps?: number
  readonly omitted_note?: string
}

const FENCE = /```rebar-trace[^\n]*\n([\s\S]*?)\n```/
const FENCE_BLOCK = /```rebar-trace[^\n]*\n[\s\S]*?\n```/g

/**
 * The model's own reasoning: the readable text around the trace fence.
 *
 * A trace turn writes its summary above the payload, and the flowchart used to
 * replace the whole channel, so that text never reached the screen. It is
 * Markdown the harness renders, which is what typesets the TeX a math turn
 * writes while it works.
 */
export function readableReasoning(raw: string | undefined): string {
  if (raw === undefined) return ''
  return raw.replace(FENCE_BLOCK, '').trim()
}

/** Extract the REBAR trace payload from reasoning text; undefined when absent or unreadable. */
export function parseLoomTrace(raw: string | undefined): RebarTrace | undefined {
  if (raw === undefined || raw === '') return undefined
  const fence = raw.match(FENCE)
  if (fence === null || fence[1] === undefined) return undefined
  let value: unknown
  try {
    value = JSON.parse(fence[1])
  } catch {
    return undefined
  }
  if (typeof value !== 'object' || value === null) return undefined
  const record = value as Record<string, unknown>
  if (!Array.isArray(record.events) || record.events.length === 0) return undefined
  const events = record.events.map(normalizedRecord).filter((event): event is RebarTraceEvent => event !== undefined)
  if (events.length === 0) return undefined
  return {
    events,
    ui: Array.isArray(record.ui) ? (record.ui as readonly RebarUiAffordance[]) : [],
    ...documentFields(record),
  }
}

function textField(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined
}

function objectField(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined
}

/** Strip a unified-diff path prefix and any trailing timestamp column. */
function diffPath(value: string): string {
  const path = (value.trim().split('\t')[0] ?? '').trim()
  return path === '/dev/null' ? '' : path.replace(/^[ab]\//, '')
}

/**
 * Read a unified diff into one card hunk. The old and new sides are rebuilt
 * from the hunk lines (context belongs to both sides); a `/dev/null` header
 * means that side did not exist. A patch with no file header or no hunk lines
 * is not a change and is dropped.
 */
function unifiedDiff(text: string): RebarTraceDiff | undefined {
  let from = ''
  let to = ''
  let inHunk = false
  const oldLines: string[] = []
  const newLines: string[] = []
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith('--- ')) {
      from = diffPath(line.slice(4))
      inHunk = false
      continue
    }
    if (line.startsWith('+++ ')) {
      to = diffPath(line.slice(4))
      inHunk = false
      continue
    }
    if (line.startsWith('@@')) {
      inHunk = true
      continue
    }
    if (!inHunk || line.startsWith('\\')) continue
    if (line.startsWith('+')) newLines.push(line.slice(1))
    else if (line.startsWith('-')) oldLines.push(line.slice(1))
    else if (line.startsWith(' ') || line === '') {
      oldLines.push(line.slice(1))
      newLines.push(line.slice(1))
    }
  }
  const path = to !== '' ? to : from
  if (path === '' || (oldLines.length === 0 && newLines.length === 0)) return undefined
  return { path, oldText: from === '' ? null : oldLines.join('\n'), newText: newLines.join('\n') }
}

/**
 * Read one file change from the document's diff vocabulary: the shared card
 * shape (`path`/`oldText`/`newText`), a unified patch string, or an object
 * carrying a patch under `patch`/`diff`.
 */
function diffEntry(value: unknown): RebarTraceDiff | undefined {
  if (typeof value === 'string') return unifiedDiff(value)
  const record = objectField(value)
  if (record === undefined) return undefined
  const path = textField(record.path) ?? textField(record.file) ?? textField(record.filename)
  const newText = typeof record.newText === 'string' ? record.newText
    : typeof record.new === 'string' ? record.new
      : typeof record.after === 'string' ? record.after : undefined
  if (path !== undefined && newText !== undefined) {
    const oldText = typeof record.oldText === 'string' ? record.oldText
      : typeof record.old === 'string' ? record.old
        : typeof record.before === 'string' ? record.before : null
    return { path, oldText, newText }
  }
  const patch = textField(record.patch) ?? textField(record.diff)
  return patch === undefined ? undefined : unifiedDiff(patch)
}

/** Every well-formed change in an array (or one value), or undefined when none is usable. */
function diffField(value: unknown): RebarTraceDiff[] | undefined {
  const entries = Array.isArray(value) ? value : [value]
  const out = entries
    .map(diffEntry)
    .filter((entry): entry is RebarTraceDiff => entry !== undefined)
  return out.length === 0 ? undefined : out
}

/** A change carried under one event's own payload (`data`, `result`, or `tool`). */
function nestedDiffs(record: Record<string, unknown>): RebarTraceDiff[] | undefined {
  for (const key of ['data', 'result', 'tool']) {
    const nested = objectField(record[key])
    if (nested === undefined) continue
    const diffs = diffField(nested.diffs) ?? diffField(nested.diff)
    if (diffs !== undefined) return diffs
  }
  return undefined
}

/** One recorded object with its diff fields normalized, keeping every other field. */
function normalizedRecord(value: unknown): Record<string, unknown> | undefined {
  const record = objectField(value)
  if (record === undefined) return undefined
  const diffs = diffField(record.diffs) ?? diffField(record.diff) ?? nestedDiffs(record)
  return diffs === undefined ? record : { ...record, diffs }
}

/** The goal, field by field: each value is read only at its declared type,
 *  so a malformed member is dropped while the rest of the object survives. */
function goalField(value: unknown): RebarTraceGoal | undefined {
  const record = objectField(value)
  if (record === undefined) return undefined
  return {
    text: textField(record.text),
    understood_as: textField(record.understood_as),
    status: textField(record.status),
    basis: textField(record.basis),
  }
}

function uncertaintyField(value: unknown): RebarTraceUncertainty | undefined {
  const record = objectField(value)
  if (record === undefined) return undefined
  return {
    level: textField(record.level),
    basis: textField(record.basis),
    reason: textField(record.reason),
  }
}

function verificationField(value: unknown): RebarTraceVerification | undefined {
  const record = objectField(value)
  if (record === undefined) return undefined
  return {
    outcome: textField(record.outcome),
    detail: textField(record.detail),
  }
}

function answerField(value: unknown): RebarTraceAnswer | undefined {
  const record = objectField(value)
  if (record === undefined) return undefined
  return {
    status: textField(record.status),
    summary: textField(record.summary),
    anchor: textField(record.anchor),
  }
}

/** The optional document fields, read only when they have the right shape.
 *  A malformed field is dropped rather than crashing the whole trace: the
 *  events are still readable without it. */
function documentFields(record: Record<string, unknown>): Partial<RebarTrace> {
  // the fields are assembled one by one, so the accumulator drops the
  // interface's readonly modifiers; the returned shape keeps them
  const out: { -readonly [K in keyof RebarTrace]?: RebarTrace[K] } = {}
  const schema = textField(record.schema)
  if (schema !== undefined) out.schema = schema
  const about = textField(record.about)
  if (about !== undefined) out.about = about
  const goal = goalField(record.goal)
  if (goal !== undefined) out.goal = goal
  if (Array.isArray(record.outline)) out.outline = record.outline
  if (Array.isArray(record.steps)) {
    out.steps = record.steps.map(normalizedRecord).filter((step): step is RebarTraceStep => step !== undefined)
  }
  if (Array.isArray(record.evidence)) out.evidence = record.evidence
  if (Array.isArray(record.assumptions)) {
    out.assumptions = record.assumptions.filter((a): a is string => typeof a === 'string')
  }
  const uncertainty = uncertaintyField(record.uncertainty)
  if (uncertainty !== undefined) out.uncertainty = uncertainty
  const verification = verificationField(record.verification)
  if (verification !== undefined) out.verification = verification
  const answer = answerField(record.answer)
  if (answer !== undefined) out.answer = answer
  const diffs = diffField(record.diffs) ?? diffField(record.diff)
  if (diffs !== undefined) out.diffs = diffs
  if (typeof record.omitted_steps === 'number') out.omitted_steps = record.omitted_steps
  const omittedNote = textField(record.omitted_note)
  if (omittedNote !== undefined) out.omitted_note = omittedNote
  return out
}

/**
 * Every file change the trace carries, in document order and without repeats:
 * the document's own diffs first, then event and step diffs. A step and its
 * event commonly repeat the same change, so identity is path plus both sides.
 * @param trace - parsed trace.
 * @returns the changes the diff section draws; empty when the trace carries none.
 */
export function traceDiffs(trace: RebarTrace): RebarTraceDiff[] {
  const seen = new Set<string>()
  const out: RebarTraceDiff[] = []
  const add = (diff: RebarTraceDiff): void => {
    const key = `${diff.path}\u0000${diff.oldText ?? ''}\u0000${diff.newText}`
    if (seen.has(key)) return
    seen.add(key)
    out.push(diff)
  }
  for (const diff of trace.diffs ?? []) add(diff)
  for (const event of trace.events) for (const diff of event.diffs ?? []) add(diff)
  for (const step of trace.steps ?? []) for (const diff of step.diffs ?? []) add(diff)
  return out
}

/** Verdict tone class for one event. A document step's status is the
 *  backend's own classification and wins over guessing from the verdict. */
export function toneOf(event: RebarTraceEvent, status?: string): 'ok' | 'stop' | 'wait' | 'info' {
  if (status === 'done') return 'ok'
  if (status === 'failed' || status === 'blocked') return 'stop'
  if (status === 'waiting') return 'wait'
  const verdict = String(event.verdict ?? '')
  if (/^(done|ok|answered|complete)/i.test(verdict)) return 'ok'
  if (/(abstain|rejected|error|conflict|declined)/i.test(verdict)) return 'stop'
  if (/(pending_confirm|proposed|no proposal|disabled|paused)/i.test(verdict)) return 'wait'
  return 'info'
}

/** Tone for the turn as a whole, from the answer status. */
export function answerTone(status: string | undefined): 'ok' | 'stop' | 'wait' | 'info' {
  if (status === 'done') return 'ok'
  if (status === 'abstain' || status === 'failed') return 'stop'
  if (status === 'pending_confirm') return 'wait'
  return 'info'
}

/** Tone for a verification outcome. */
export function verificationTone(outcome: string | undefined): 'ok' | 'stop' | 'wait' | 'info' {
  if (outcome === 'passed') return 'ok'
  if (outcome === 'failed') return 'stop'
  if (outcome === 'gated') return 'wait'
  return 'info'
}

const HEADING = 'How I decided your last message:'
const NUMBERED = /^\s*(\d+)\.\s+([a-z][a-z-]*)(?::\s*(.*))?$/

/**
 * Fallback trace parser for the readable reasoning text the model writes above
 * the fence. Used when the ```rebar-trace block is absent or unreadable, so a
 * REBAR turn always renders the flowchart instead of the plain thinking box.
 * Returns undefined for reasoning that is not a REBAR decision summary.
 */
export function parseTraceText(raw: string | undefined): RebarTrace | undefined {
  if (raw === undefined || !raw.includes(HEADING)) return undefined
  const events: RebarTraceEvent[] = []
  for (const line of raw.split(/\r?\n/)) {
    const m = NUMBERED.exec(line)
    if (m === null) continue
    const step = m[2] ?? '?'
    const rest = (m[3] ?? '').trim()
    if (step === 'you') {
      events.push({ step, text: rest.replace(/^"|"$/g, '') })
      continue
    }
    // format_trace writes: "verdict - tool shopping - reason no_match -
    // - detail line - (note) - 34ms"; the proposal rides a quoted string.
    const bits = rest.split(' - ')
    const record: Record<string, unknown> = { step, verdict: bits[0]?.trim() ?? '' }
    for (const bit of bits.slice(1)) {
      const timing = /^(\d+)ms$/.exec(bit)
      const kv = /^([a-z]+):?\s+(.+)$/.exec(bit)
      const quoted = /^"([^"]*)"$/.exec(bit)
      const detail = /^-\s+(.*)$/.exec(bit)
      const note = /^\((.*)\)$/.exec(bit)
      if (timing !== null) record['ms'] = Number(timing[1])
      else if (quoted !== null && record['proposal'] === undefined) record['proposal'] = quoted[1]
      else if (detail !== null) record['detail'] = detail[1]
      else if (note !== null) record['note'] = note[1]
      else if (kv !== null) {
        const key = kv[1]
        const value = kv[2]
        if (key !== undefined && value !== undefined
          && ['tool', 'action', 'reason'].includes(key)) record[key] = value
      }
    }
    events.push(record as RebarTraceEvent)
  }
  return events.length === 0 ? undefined : { events, ui: [] }
}

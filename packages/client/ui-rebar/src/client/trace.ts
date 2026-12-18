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
export interface RebarTraceGoal {
  readonly text?: string | undefined
  readonly understood_as?: string | undefined
  readonly status?: string | undefined
  readonly basis?: string | undefined
}

/** One high-level stage the turn actually took. */
export interface RebarTraceOutlineEntry {
  readonly label?: string
  readonly status?: string
}

/** One pipeline step, already labelled and classified by the backend. */
export interface RebarTraceStep {
  readonly index?: number
  readonly step?: string
  readonly label?: string
  readonly status?: string
  readonly summary?: string
  readonly verdict?: string
  readonly tool?: string
  readonly action?: string
  readonly ms?: number
  readonly [key: string]: unknown
}

/** One source the answer was built from. */
export interface RebarTraceEvidence {
  readonly kind?: string
  readonly label?: string
  readonly ref?: string
}

/** How sure the turn is, and whether that is measured or unknown. */
export interface RebarTraceUncertainty {
  readonly level?: string | undefined
  readonly basis?: string | undefined
  readonly reason?: string | undefined
}

/** What was checked before the answer, and what never ran. */
export interface RebarTraceVerification {
  readonly outcome?: string | undefined
  readonly detail?: string | undefined
}

/** The outcome this trace led to. */
export interface RebarTraceAnswer {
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
  return {
    events: record.events as readonly RebarTraceEvent[],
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
  if (Array.isArray(record.steps)) out.steps = record.steps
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
  if (typeof record.omitted_steps === 'number') out.omitted_steps = record.omitted_steps
  const omittedNote = textField(record.omitted_note)
  if (omittedNote !== undefined) out.omitted_note = omittedNote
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

/** One-line summary of an event for the flowchart node body. */
export function eventSummary(event: RebarTraceEvent): string {
  const verdict = String(event.verdict ?? '')
  const extra = String(event.proposal ?? event.text ?? event.reason ?? event.detail ?? event.note ?? '')
  if (extra === '') return verdict
  return `${verdict}${verdict === '' ? '' : ' - '}${extra}`.trim()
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

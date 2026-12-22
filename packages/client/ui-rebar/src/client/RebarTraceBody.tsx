/**
 * REBAR decision-trace flowchart: the native replacement for thinking blocks.
 * The model's reasoning channel carries the full decision pipeline as a
 * structured trace; this body renders it as a vertical flowchart with
 * verdict-colored nodes, and surfaces the model's own affordances - gate
 * buttons that draft their command into the composer, and cited sources.
 *
 * The trace is a payload inside the reasoning, not the whole of it: the text
 * the model wrote around the fence is shown above the flowchart as Markdown,
 * and every node body goes through the same Markdown body, so a formula a
 * decision carries is typeset instead of printed as TeX source.
 *
 * Non-REBAR reasoning keeps the official Markdown body untouched.
 */
import { memo, useCallback, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { InputActions } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { PropsRenderFactories, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import { DiffBlock } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { AnswerChips } from './AnswerChips.tsx'
import { useGateVanish } from './gateState.ts'
import { markGateAnswer } from './gateAnswer.ts'
import { REBAR_DIFF_LABELS } from './diffLabels.ts'
import { externalHref } from './links.ts'
import { answerTone, parseLoomTrace, parseTraceText, readableReasoning, toneOf, traceDiffs, verificationTone, type RebarTrace, type RebarTraceEvent, type RebarTraceEvidence, type RebarUiAffordance } from './trace.ts'
import css from './RebarTrace.module.css'

/** Body lines a trace diff shows before its own fold control takes over. */
const TRACE_DIFF_MAX_LINES = 12

/**
 * How a step names itself on screen.
 *
 * The trace payload carries the pipeline's own vocabulary - `you`, `route`,
 * `doorman` - which reads as internal slang in a customer-facing row. Each
 * known step gets the word a person would use; an unknown step keeps its own
 * name with its first letter raised, so a new pipeline stage still shows up
 * without waiting for this table.
 */
const STEP_LABELS: Readonly<Record<string, string>> = {
  you: 'You',
  route: 'Route',
  doorman: 'Doorman',
  decoder: 'Decoder',
  'intent decoder': 'Intent decoder',
  retrieve: 'Retrieve',
  rerank: 'Rerank',
  extract: 'Extract',
  ground: 'Ground',
  nli: 'Verify',
  abstain: 'Abstain',
  repair: 'Repair',
  gate: 'Gate',
  verify: 'Verify',
  contract: 'Contract',
  web: 'Web',
  docs: 'Docs',
}

/** The screen name for one step: a known label, or the step with a capital first letter. */
export function stepLabel(step: string): string {
  const known = STEP_LABELS[step.trim().toLowerCase()]
  if (known !== undefined) return known
  if (step === '') return ''
  return step.charAt(0).toUpperCase() + step.slice(1)
}

type ReasoningBodyProps = PropsRuntime<'conversation.chat.reasoning.body'>
  & PropsRenderFactories

/** Renders one Markdown fragment through the Chat body the harness already ships. */
type MarkdownRenderer = (text: string, running: boolean) => ReactNode

export const RebarTraceBody = memo(function RebarTraceBody({
  rawText, text, running, renderFactorySlot, inputActions, useInput,
}: ReasoningBodyProps) {
  const trace = useMemo(() => parseLoomTrace(rawText) ?? parseTraceText(rawText), [rawText])
  const thinking = useMemo(() => readableReasoning(rawText), [rawText])
  const draft = useInput(state => state.draft)
  const renderMarkdown = useCallback<MarkdownRenderer>(
    (value, live) => renderFactorySlot('conversation.chat.reasoning.content', { text: value, running: live }),
    [renderFactorySlot],
  )
  if (trace === undefined) {
    // Not a readable trace (yet). When the turn has settled, keep the
    // official thinking Markdown body untouched.
    if (!running) return renderMarkdown(text, running)
    // While a turn runs, the payload is still partial: the ```rebar-trace
    // fence only closes at the end, so the flowchart cannot exist yet. Show
    // the readable text so far plus a working indicator, so the reasoning
    // row is alive instead of a static (or empty) block.
    return (
      <div className={css.flow} data-rebar-waiting>
        {text.trim() === '' ? undefined : (
          <div className={css.thinking} data-rebar-thinking>
            {renderMarkdown(text, running)}
          </div>
        )}
        <WorkingIndicator />
      </div>
    )
  }
  return (
    <RebarTraceFlow
      trace={trace} thinking={thinking} running={running} draft={draft}
      renderMarkdown={renderMarkdown} inputActions={inputActions}
    />
  )
})

function RebarTraceFlow({ trace, thinking, running, draft, renderMarkdown, inputActions }: {
  trace: RebarTrace
  thinking: string
  running: boolean
  draft: string
  renderMarkdown: MarkdownRenderer
  inputActions: InputActions | undefined
}) {
  const events = trace.events
  const goal = trace.goal
  const outline = trace.outline ?? []
  const answer = trace.answer
  const verification = trace.verification
  const uncertainty = trace.uncertainty
  const assumptions = trace.assumptions ?? []
  const evidence = useMemo(() => unclaimedEvidence(trace), [trace])
  const diffs = useMemo(() => traceDiffs(trace), [trace])
  const diffHunks = useMemo(
    () => diffs.map(({ path, oldText, newText }) => ({ path, oldText, newText })),
    [diffs],
  )
  const stepByIndex = useMemo(
    () => new Map((trace.steps ?? []).map(step => [step.index, step])),
    [trace.steps],
  )
  const totalMs = useMemo(() => {
    const outlineMs = outline.reduce((sum, entry) => sum + (typeof entry.ms === 'number' && Number.isFinite(entry.ms) && entry.ms > 0 ? entry.ms : 0), 0)
    if (outlineMs > 0) return Math.round(outlineMs)
    const eventMs = events.reduce((sum, event) => sum + (typeof event.ms === 'number' && Number.isFinite(event.ms) && event.ms > 0 ? event.ms : 0), 0)
    return eventMs > 0 ? Math.round(eventMs) : undefined
  }, [outline, events])
  const anchorId = 'rebar-answer-' + useId().replace(/[^A-Za-z0-9_-]/g, '')
  return (
    <div className={css.flow} data-rebar-trace data-running={running || undefined}>
      {thinking === '' ? undefined : (
        <div className={css.thinking} data-rebar-thinking>
          {renderMarkdown(thinking, running)}
        </div>
      )}
      <div className={css.title}>
        <span>Decision trace</span>
        {totalMs === undefined ? undefined : (
          <span className={css.timingBadge} data-rebar-timing>{totalMs}ms</span>
        )}
        {running ? <WorkingDots /> : undefined}
      </div>
      {goal === undefined ? undefined : (
        <div className={css.header} data-rebar-goal>
          <div className={css.goalRow}>
            <span className={css.goalText} title={goal.basis}>{goal.text}</span>
            {goal.status === undefined ? undefined : (
              <span
                className={`${css.pill} ${css[answerTone(goal.status)]}`}
                data-tone={answerTone(goal.status)}
              >{goal.status}</span>
            )}
          </div>
          {goal.understood_as === undefined ? undefined : (
            <div className={css.understood}>Read as: {goal.understood_as}</div>
          )}
        </div>
      )}
      {outline.length === 0 ? undefined : <Outline entries={outline} />}
      <Disclosure
        title="Steps" meta={`${events.length}`}
        kind="steps"
        open={running || events.length <= 8}
      >
        <ol className={css.nodes}>
          {events.map((event, index) => (
            <FlowNode
              key={index} event={event} index={index}
              label={stepByIndex.get(index + 1)?.label}
              status={stepByIndex.get(index + 1)?.status}
              last={index === events.length - 1}
              live={running && index === events.length - 1}
              renderMarkdown={renderMarkdown}
            />
          ))}
        </ol>
        {trace.omitted_note === undefined ? undefined : (
          <div className={css.sectionMeta}>{trace.omitted_note}</div>
        )}
      </Disclosure>
      {diffHunks.length === 0 ? undefined : (
        <div className={css.diffSection} data-rebar-diff>
          <div className={css.diffTitle}>
            Changes
            <span className={css.sectionMeta}>
              {diffHunks.length === 1 ? '1 file' : `${diffHunks.length} files`}
            </span>
          </div>
          <DiffBlock
            diffs={diffHunks}
            labels={REBAR_DIFF_LABELS}
            maxLines={TRACE_DIFF_MAX_LINES}
            className={css.diffBlock}
          />
        </div>
      )}
      {evidence.length === 0 ? undefined : (
        <Disclosure title="Evidence" meta={`${evidence.length}`} kind="evidence">
          <div className={css.evidenceList}>
            {evidence.map((item, index) => {
              const ref = item.ref ?? ''
              const label = item.label ?? ref
              return /^https?:\/\//.test(ref)
                ? <a key={index} className={css.evidence} href={ref} target="_blank" rel="noreferrer noopener">{label}</a>
                : <span key={index} className={css.evidence} title={ref}>{label}</span>
            })}
          </div>
        </Disclosure>
      )}
      {assumptions.length === 0 && uncertainty === undefined ? undefined : (
        <Disclosure
          title="Assumptions & uncertainty"
          meta={uncertainty?.level}
          kind="assumptions"
          open={uncertainty?.level === 'high'}
        >
          {uncertainty === undefined ? undefined : (
            <div className={css.uncertainty} data-rebar-uncertainty data-basis={uncertainty.basis}>
              <span
                className={`${css.pill} ${css[uncertaintyTone(uncertainty.level)]}`}
                data-tone={uncertaintyTone(uncertainty.level)}
              >{uncertainty.level}</span>
              <span className={css.sectionMeta}>{uncertainty.basis === 'measured' ? 'measured' : 'not measured'}</span>
              <span>{uncertainty.reason}</span>
            </div>
          )}
          {assumptions.length === 0 ? undefined : (
            <ul className={css.assumptionList}>
              {assumptions.map((assumption, index) => (
                <li key={index} className={css.assumption}>{assumption}</li>
              ))}
            </ul>
          )}
        </Disclosure>
      )}
      {verification === undefined ? undefined : (
        <div className={css.verifyRow} data-rebar-verification={verification.outcome}>
          <span className={css.step}>Verification</span>
          <span
            className={`${css.verdict} ${css[verificationTone(verification.outcome)]}`}
            data-tone={verificationTone(verification.outcome)}
          >
            {verification.outcome}
          </span>
          {verification.detail === undefined ? undefined : (
            <span className={css.nodeBody}>{verification.detail}</span>
          )}
        </div>
      )}
      {answer === undefined ? undefined : (
        <AnswerRow answer={answer} anchorId={anchorId} />
      )}
      {trace.about === undefined ? undefined : (
        <div className={css.about} data-rebar-about>{trace.about}</div>
      )}
      {trace.ui.length > 0 && <Affordances ui={trace.ui} inputActions={inputActions} draft={draft} />}
    </div>
  )
}

/** Evidence the cite chips do not already show: one source, one row. */
function unclaimedEvidence(trace: RebarTrace): readonly RebarTraceEvidence[] {
  const claimed = new Set(
    trace.ui.filter(item => item.kind === 'cite')
      .map(item => item.path ?? item.label ?? ''),
  )
  return (trace.evidence ?? []).filter(item => !claimed.has(item.ref ?? item.label ?? ''))
}

function uncertaintyTone(level: string | undefined): 'ok' | 'stop' | 'wait' | 'info' {
  if (level === 'low') return 'ok'
  if (level === 'high') return 'stop'
  if (level === 'medium') return 'wait'
  return 'info'
}

/** The stages this turn took, as a compact path with optional per-stage timings. */
function Outline({ entries }: {
  entries: readonly { label?: string | undefined; status?: string | undefined; ms?: number | undefined }[]
}) {
  return (
    <div className={css.outline} data-rebar-outline>
      {entries.map((entry, index) => (
        <span key={index} className={css.outlineStage} data-status={entry.status}>
          {index === 0 ? undefined : <span className={css.outlineSep} aria-hidden>→</span>}
          <span className={`${css.outlineDot} ${css[toneOf({}, entry.status)]}`} aria-hidden />
          <span>{entry.label}</span>
          {typeof entry.ms === 'number' && Number.isFinite(entry.ms) && entry.ms >= 0 ? (
            <span className={css.outlineMs}>{Math.round(entry.ms)}ms</span>
          ) : undefined}
        </span>
      ))}
    </div>
  )
}

/** A section that starts open when the data needs attention and then
 *  belongs to the reader: a streaming re-render never snaps it shut. */
function Disclosure({ title, meta, kind, open = false, children }: {
  title: string
  meta?: string | undefined
  kind?: string | undefined
  open?: boolean | undefined
  children: ReactNode
}) {
  const [expanded, setExpanded] = useState(open)
  useEffect(() => { if (open) setExpanded(true) }, [open])
  return (
    <details
      className={css.section}
      data-rebar-section={kind}
      open={expanded}
      onToggle={(event) => { setExpanded(event.currentTarget.open) }}
    >
      <summary className={css.sectionTitle}>
        {title}
        {meta === undefined || meta === '' ? undefined : <span className={css.sectionMeta}>{meta}</span>}
      </summary>
      {children}
    </details>
  )
}

/** The outcome row, and the link to the answer it belongs to.
 *
 *  The trace renders inside the reasoning disclosure, above the answer
 *  text. The anchor is the no-script fallback (it points at this row);
 *  with DOM access the click walks to the answer block that follows the
 *  reasoning and scrolls it into view, so the link goes somewhere useful
 *  in a real transcript and nowhere harmful in a bare render. */
function AnswerRow({ answer, anchorId }: {
  answer: { status?: string | undefined; summary?: string | undefined }
  anchorId: string
}) {
  const rowRef = useRef<HTMLDivElement | null>(null)
  const jump = useCallback((event: React.MouseEvent<HTMLAnchorElement>) => {
    const row = rowRef.current
    if (row === null) return
    event.preventDefault()
    const reasoning = row.closest('[data-variant="think"]')
    let target: Element | null = null
    // the answer text is the reasoning row's following sibling; without a
    // reasoning wrapper, start from this trace's own container
    const traceRoot = row.closest('[data-rebar-trace]')
    const start = reasoning !== null
      ? reasoning.nextElementSibling
      : (traceRoot === null ? null : traceRoot.nextElementSibling)
    for (let el = start; el !== null; el = el.nextElementSibling) {
      if ((el.textContent ?? '').trim() !== '') { target = el; break }
    }
    const destination = (target ?? row) as HTMLElement
    if (typeof destination.scrollIntoView === 'function') {
      destination.scrollIntoView({ block: 'nearest' })
    }
  }, [])
  return (
    <div className={css.answerRow} id={anchorId} ref={rowRef} data-rebar-answer>
      <span className={css.step}>Answer</span>
      <span
        className={`${css.verdict} ${css[answerTone(answer.status)]}`}
        data-tone={answerTone(answer.status)}
      >
        {answer.summary ?? answer.status}
      </span>
      <a className={css.answerLink} href={`#${anchorId}`} onClick={jump}>Jump to answer</a>
    </div>
  )
}

function FlowNode({ event, index, label, status, last, live, renderMarkdown }: {
  event: RebarTraceEvent
  index: number
  /** The backend document's label and status for this step, when sent. */
  label?: string | undefined
  status?: string | undefined
  last: boolean
  /** The last step while the turn is still running: it breathes, so a reader
   *  can see the pipeline is working rather than stalled. */
  live: boolean
  renderMarkdown: MarkdownRenderer
}) {
  const tone = toneOf(event, status)
  const step = label ?? stepLabel(String(event.step ?? ''))
  const verdict = String(event.verdict ?? '')
  const body = String(event.proposal ?? event.text ?? event.detail ?? event.note ?? event.reason ?? '')
  const chips: Array<[string, string]> = []
  if (event.tool !== undefined) chips.push(['tool', String(event.tool)])
  if (event.action !== undefined) chips.push(['action', String(event.action)])
  // The reason is prose and the body already says it; a chip that repeats the
  // sentence below it costs a line and teaches nothing.
  if (typeof event.ms === 'number') chips.push(['', `${event.ms}ms`])
  return (
    <li
      className={`${css.node} ${last ? css.last : ''} ${live ? css.live : ''}`}
      data-live={live || undefined}
      data-status={status}
      data-tone={tone}
      style={{ '--trace-delay': index } as CSSProperties}
    >
      <div className={css.rail}>
        <span className={`${css.dot} ${css[tone]}`} aria-hidden />
        {last ? undefined : <span className={css.line} aria-hidden />}
      </div>
      <div className={css.body}>
        <div className={css.stepRow}>
          <span className={css.step}>{step}</span>
          {verdict === '' ? undefined : <span className={`${css.verdict} ${css[tone]}`}>{verdict}</span>}
        </div>
        {chips.length === 0 ? undefined : (
          <div className={css.chips}>
            {chips.map(([label, value], index) => (
              <span key={index} className={css.chip}>{label === '' ? value : `${label}: ${value}`}</span>
            ))}
          </div>
        )}
        {body === '' ? undefined : (
          <div className={css.nodeBody}>{renderMarkdown(body, false)}</div>
        )}
      </div>
    </li>
  )
}

/** Three breathing dots: the working state shared by the waiting body and the live trace. */
function WorkingDots() {
  return (
    <span className={css.workingDots} aria-hidden>
      <span className={css.workingDot} data-rebar-dot />
      <span className={css.workingDot} data-rebar-dot />
      <span className={css.workingDot} data-rebar-dot />
    </span>
  )
}

/** Shown while a turn runs before its trace is readable: the reasoning may be partial or absent. */
function WorkingIndicator() {
  return (
    <div className={css.working} data-rebar-working>
      <span className={css.workingLabel}>Thinking</span>
      <WorkingDots />
    </div>
  )
}

/** Presentation the model asked for, as the class it maps to. */
function styleClass(style: unknown): string {
  if (style === 'primary') return css.primary ?? ''
  if (style === 'muted') return css.muted ?? ''
  return ''
}

function Affordances({ ui, inputActions, draft }: {
  ui: readonly RebarUiAffordance[]
  inputActions: InputActions | undefined
  draft: string
}) {
  const buttons = ui.filter(entry => entry.kind === 'button' && typeof entry.send === 'string')
  const cites = ui.filter(entry => entry.kind === 'cite')
  const chips = ui.filter(entry => entry.kind === 'next' || entry.kind === 'handoff')
  const { hidden, hide } = useGateVanish('trace', draft)
  if (buttons.length === 0 && cites.length === 0 && chips.length === 0) return undefined
  const press = (send: string): void => {
    if (inputActions === undefined || !hide()) return
    inputActions.setDraft(send)
    inputActions.submit({ gateAnswer: true, hidden: markGateAnswer })
  }
  const offer = buttons.length > 0 && !hidden
  return (
    <div className={css.affordances}>
      {cites.length > 0 && (
        <div className={css.cites}>
          {cites.map((cite, index) => {
            const label = String(cite.label ?? cite.path ?? '')
            const path = String(cite.path ?? '')
            const external = externalHref(path)
            return external !== undefined
              ? <a key={index} className={css.cite} href={external} target="_blank" rel="noreferrer noopener">{label}</a>
              : <span key={index} className={css.cite} title={path}>{label}</span>
          })}
        </div>
      )}
      {offer && (
        <div className={css.buttons}>
          {buttons.map((button, index) => (
            <button
              key={index}
              type="button"
              className={`${css.button} ${styleClass(button.style)}`}
              disabled={inputActions === undefined}
              onClick={() => { press(String(button.send)) }}
            >
              {String(button.label ?? button.send ?? '')}
            </button>
          ))}
        </div>
      )}
      {offer && inputActions === undefined ? (
        <span className={css.hint}>The composer is not ready for button presses yet.</span>
      ) : undefined}
      <AnswerChips ui={chips} inputActions={inputActions} />
    </div>
  )
}

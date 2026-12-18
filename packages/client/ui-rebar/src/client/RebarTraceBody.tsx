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
import { memo, useCallback, useMemo, type CSSProperties, type ReactNode } from 'react'
import type { InputActions } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { PropsRenderFactories, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import { useGateVanish } from './gateState.ts'
import { markGateAnswer } from './gateAnswer.ts'
import { externalHref } from './links.ts'
import { parseLoomTrace, parseTraceText, readableReasoning, toneOf, type RebarTrace, type RebarTraceEvent, type RebarUiAffordance } from './trace.ts'
import css from './RebarTrace.module.css'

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
  return (
    <div className={css.flow} data-rebar-trace data-running={running || undefined}>
      {thinking === '' ? undefined : (
        <div className={css.thinking} data-rebar-thinking>
          {renderMarkdown(thinking, running)}
        </div>
      )}
      <div className={css.title}>
        Decision trace
        {running ? <WorkingDots /> : undefined}
      </div>
      <ol className={css.nodes}>
        {events.map((event, index) => (
          <FlowNode
            key={index} event={event} index={index}
            last={index === events.length - 1}
            live={running && index === events.length - 1}
            renderMarkdown={renderMarkdown}
          />
        ))}
      </ol>
      {trace.ui.length > 0 && <Affordances ui={trace.ui} inputActions={inputActions} draft={draft} />}
    </div>
  )
}

function FlowNode({ event, index, last, live, renderMarkdown }: {
  event: RebarTraceEvent
  index: number
  last: boolean
  /** The last step while the turn is still running: it breathes, so a reader
   *  can see the pipeline is working rather than stalled. */
  live: boolean
  renderMarkdown: MarkdownRenderer
}) {
  const tone = toneOf(event)
  const step = stepLabel(String(event.step ?? ''))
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
  const { hidden, hide } = useGateVanish('trace', draft)
  if (buttons.length === 0 && cites.length === 0) return undefined
  const press = (send: string): void => {
    if (inputActions === undefined || !hide()) return
    inputActions.setDraft(send)
    inputActions.submit({ hidden: markGateAnswer })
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
    </div>
  )
}

/**
 * REBAR-math tool row: the goal, the verdict, and the result, typeset.
 *
 * The math model answers in LaTeX and Lean, and the generic Tool row prints
 * both as source. This row takes the goal from the call arguments, states the
 * verdict a call recorded as data — which rung closed it, which rungs it tried,
 * which words a refusal could not read — and typesets the result through the
 * shared Markdown body, so a formula sets and a Lean proof stays a code fence
 * with its copy control. Every other tool keeps the generic row.
 */
import { memo } from 'react'
import { MarkdownText, type MarkdownLabels } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { ToolCallViewProps } from '@deepseek-ai/dsh-client-ui-tool/client'
import { MATH_TOOLS as MATH_CATALOGUE } from './mathTools.ts'
import { readOutcome, verdictLine, type MathOutcome, type MathRung } from './mathResult.ts'
import css from './MathTool.module.css'

/** Server namespace the math row answers to; other servers keep the generic row. */
export const MATH_SERVER_PREFIX = 'mcp__rebar-math__'

/**
 * The verbs the math row answers to.
 *
 * Taken from the catalogue that documents them rather than written out again:
 * the two lists drifted once, and the verb a reader was told about in the pages
 * was the one that fell back to the generic row.
 */
export const MATH_TOOLS = MATH_CATALOGUE.map(tool => tool.name)

/** English chrome for the shared Markdown body; this row carries no locale seat. */
const LABELS: MarkdownLabels = {
  code: { copyLabel: 'Copy', copiedLabel: 'Copied' },
  footnotes: 'Footnotes',
}

/** Argument keys the math tools use for the thing being proved, checked or asked. */
const GOAL_KEYS = ['question', 'statement', 'source', 'goal'] as const

/** The goal as the call recorded it; empty while the arguments still stream. */
function goalOf(block: ToolCallViewProps['block']): string {
  let raw = ''
  if ('kind' in block) raw = block.call?.argsRaw ?? ''
  else if (block.phase === 'start') raw = block.argsRaw
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>
    for (const key of GOAL_KEYS) {
      const value = parsed[key]
      if (typeof value === 'string' && value !== '') return value
    }
  } catch {
    // Arguments stream as a JSON prefix; the goal appears once the object closes.
  }
  return ''
}

/** Durable result text, joined the way the generic row joins it. */
function resultOf(block: ToolCallViewProps['block']): string {
  if (!('kind' in block)) return ''
  return block.content
    .map(item => item.type === 'text' ? item.text : JSON.stringify(item, null, 2))
    .join('\n')
    .trim()
}

/** The outcome a settled call recorded as data; empty while the call still runs. */
function outcomeOf(block: ToolCallViewProps['block']): MathOutcome {
  if (!('kind' in block)) return readOutcome(undefined)
  return readOutcome(block.meta)
}

/** Compact verb label for the row header. */
function verbOf(toolName: string): string {
  const short = toolName.startsWith(MATH_SERVER_PREFIX) ? toolName.slice(MATH_SERVER_PREFIX.length) : toolName
  return short.replace(/^math_/, '').replace(/_/g, ' ')
}

/** The verdict, above the prose, and nothing at all when the call recorded none. */
function Verdict({ outcome }: { outcome: MathOutcome }) {
  const line = verdictLine(outcome)
  if (line === '' || outcome.verdict === null) return null
  return (
    <span className={`${css.verdict} ${css[outcome.verdict]}`} data-math-verdict={outcome.verdict}>
      {line}
    </span>
  )
}

/** The rungs the ladder tried: the one that closed it, and the ones that did not. */
function Rungs({ rungs }: { rungs: readonly MathRung[] }) {
  return (
    <div className={css.rungs} data-math-rungs>
      {rungs.map(rung => (
        <code
          key={rung.name}
          className={rung.ok ? `${css.rung} ${css.rungOk}` : `${css.rung} ${css.rungMiss}`}
          title={rung.detail}
          aria-label={`${rung.name}: ${rung.ok ? 'closed' : 'failed'}${rung.detail === '' ? '' : `, ${rung.detail}`}`}
          data-math-rung={rung.ok ? 'closed' : 'failed'}
        >
          {rung.name}
        </code>
      ))}
    </div>
  )
}

/** The words a refusal could not read, so the next attempt can say them formally. */
function Unread({ words }: { words: readonly string[] }) {
  return (
    <div className={css.unread} data-math-unread>
      <span className={css.unreadLead}>not read</span>
      {words.map(word => <code key={word} className={css.word}>{word}</code>)}
    </div>
  )
}

/** The part of a shape a refusal was still missing, so the next attempt has it. */
function Needs({ text }: { text: string }) {
  return (
    <div className={css.needs} data-math-needs>
      <span className={css.needsLead}>needs</span>
      <span>{text}</span>
    </div>
  )
}

export const MathToolView = memo(function MathToolView({ block, toolName }: ToolCallViewProps) {
  const goal = goalOf(block)
  const result = resultOf(block)
  const outcome = outcomeOf(block)
  const failure = 'kind' in block ? block.error : undefined
  return (
    <div className={css.row} data-math-tool>
      <div className={css.head}>
        <span className={css.verb}>{verbOf(toolName)}</span>
        {goal === '' ? undefined : <code className={css.goal}>{goal}</code>}
        <Verdict outcome={outcome} />
        {failure === undefined
          ? undefined
          : (
            <span
              className={css.failure}
              title={failure.reason ?? failure.name}
              aria-label={`${failure.name}: ${failure.code}${failure.reason === undefined ? '' : `, ${failure.reason}`}`}
              data-math-failure={failure.code}
            >
              {failure.code}
            </span>
          )}
      </div>
      {outcome.unresolved.length === 0 ? undefined : <Unread words={outcome.unresolved} />}
      {outcome.needs === '' ? undefined : <Needs text={outcome.needs} />}
      {outcome.rungs.length === 0 ? undefined : <Rungs rungs={outcome.rungs} />}
      {result === '' ? undefined : (
        <div className={css.prose}>
          <MarkdownText text={result} labels={LABELS} variant="compact" />
        </div>
      )}
    </div>
  )
})

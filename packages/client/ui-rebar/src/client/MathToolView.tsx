/**
 * REBAR-math tool row: the goal, and what the model wrote for it, typeset.
 *
 * The math model answers in LaTeX and Lean, and the generic Tool row prints
 * both as source. This row takes the statement from the call arguments and
 * renders the result through the shared Markdown body, so a formula typesets
 * and a Lean proof stays a code fence with its copy control. Every other tool
 * keeps the generic row.
 */
import { memo } from 'react'
import { MarkdownText, type MarkdownLabels } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { ToolCallViewProps } from '@deepseek-ai/dsh-client-ui-tool/client'
import css from './MathTool.module.css'

/** Server namespace the math row answers to; other servers keep the generic row. */
export const MATH_SERVER_PREFIX = 'mcp__rebar-math__'

/** The verbs the math server publishes. */
export const MATH_TOOLS = ['math_prove', 'math_check', 'math_ladder', 'math_status'] as const

/** English chrome for the shared Markdown body; this row carries no locale seat. */
const LABELS: MarkdownLabels = {
  code: { copyLabel: 'Copy', copiedLabel: 'Copied' },
  footnotes: 'Footnotes',
}

/** Argument keys the math tools use for the thing being proved or checked. */
const GOAL_KEYS = ['statement', 'source', 'goal'] as const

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

/** Compact verb label for the row header. */
function verbOf(toolName: string): string {
  const short = toolName.startsWith(MATH_SERVER_PREFIX) ? toolName.slice(MATH_SERVER_PREFIX.length) : toolName
  return short.replace(/^math_/, '').replace(/_/g, ' ')
}

export const MathToolView = memo(function MathToolView({ block, toolName }: ToolCallViewProps) {
  const goal = goalOf(block)
  const result = resultOf(block)
  const failure = 'kind' in block ? block.error : undefined
  return (
    <div className={css.row} data-math-tool>
      <div className={css.head}>
        <span className={css.verb}>{verbOf(toolName)}</span>
        {goal === '' ? undefined : <code className={css.goal}>{goal}</code>}
        {failure === undefined ? undefined : <span className={css.failure}>{failure.code}</span>}
      </div>
      {result === '' ? undefined : (
        <div className={css.prose}>
          <MarkdownText text={result} labels={LABELS} variant="compact" />
        </div>
      )}
    </div>
  )
})

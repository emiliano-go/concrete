/**
 * REBAR-code tool row: the path, the verdict, the findings, and the result.
 *
 * The code model answers in Markdown, and the generic Tool row prints it as
 * plain text. This row takes the path or question from the call arguments,
 * states the verdict a call recorded as data — how many findings, which files,
 * which symbols — and hands the result to the shared Markdown body, so a code
 * fence keeps its copy control and a table sets. Every other tool keeps the
 * generic row.
 */
import { memo } from 'react'
import { MarkdownText, type MarkdownLabels } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { ToolCallViewProps } from '@deepseek-ai/dsh-client-ui-tool/client'
import { CODE_TOOLS as CODE_CATALOGUE } from './codeTools.ts'
import { codeVerdictLine, readCodeOutcome, type CodeFinding, type CodeOutcome } from './codeResult.ts'
import css from './CodeTool.module.css'

/** Server namespace the code row answers to; other servers keep the generic row. */
export const CODE_SERVER_PREFIX = 'mcp__rebar-code__'

/**
 * The verbs the code row answers to.
 *
 * Taken from the catalogue that documents them rather than written out again,
 * so the row and the pages cannot drift apart.
 */
export const CODE_TOOLS = CODE_CATALOGUE.map(tool => tool.name)

/** English chrome for the shared Markdown body; this row carries no locale seat. */
const LABELS: MarkdownLabels = {
  code: { copyLabel: 'Copy', copiedLabel: 'Copied' },
  footnotes: 'Footnotes',
}

/** Argument keys the code tools use for the thing being read or written. */
const GOAL_KEYS = ['path', 'file', 'question', 'instruction', 'name'] as const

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
function outcomeOf(block: ToolCallViewProps['block']): CodeOutcome {
  if (!('kind' in block)) return readCodeOutcome(undefined)
  return readCodeOutcome(block.meta)
}

/** Compact verb label for the row header: `mcp__rebar-code__code_review` is review. */
function verbOf(toolName: string): string {
  const short = toolName.startsWith(CODE_SERVER_PREFIX) ? toolName.slice(CODE_SERVER_PREFIX.length) : toolName
  return short.replace(/^code_/, '').replace(/_/g, ' ')
}

/** The verdict, above the prose, and nothing at all when the call recorded none. */
function Verdict({ outcome }: { outcome: CodeOutcome }) {
  const line = codeVerdictLine(outcome)
  if (line === '' || outcome.verdict === null) return null
  return (
    <span className={`${css.verdict} ${css[outcome.verdict]}`} data-code-verdict={outcome.verdict}>
      {line}
    </span>
  )
}

/** Where a finding is, as `path:line`; empty when it names no file. */
function whereOf(finding: CodeFinding): string {
  if (finding.path === '') return ''
  if (finding.line === null) return finding.path
  return `${finding.path}:${String(finding.line)}`
}

/** What a review found: where, how serious, and in what words. */
function Findings({ findings }: { findings: readonly CodeFinding[] }) {
  return (
    <div className={css.findings} data-code-findings>
      {findings.map((finding, index) => (
        <div
          key={`${finding.path}:${String(finding.line)}:${String(index)}`}
          className={css.finding}
          data-code-finding={finding.severity === '' ? 'finding' : finding.severity}
        >
          {whereOf(finding) === '' ? undefined : <code className={css.where}>{whereOf(finding)}</code>}
          {finding.severity === '' ? undefined : <span className={css.severity}>{finding.severity}</span>}
          {finding.message === '' ? undefined : <span className={css.message}>{finding.message}</span>}
        </div>
      ))}
    </div>
  )
}

/** The files a call touched, as chips, so a long path wraps instead of clipping. */
function Files({ files }: { files: readonly string[] }) {
  return (
    <div className={css.chips} data-code-files>
      {files.map(file => <code key={file} className={css.chip}>{file}</code>)}
    </div>
  )
}

/** The symbols an outline listed, as chips. */
function Symbols({ symbols }: { symbols: readonly string[] }) {
  return (
    <div className={css.chips} data-code-symbols>
      {symbols.map(symbol => <code key={symbol} className={css.chip}>{symbol}</code>)}
    </div>
  )
}

export const CodeToolView = memo(function CodeToolView({ block, toolName }: ToolCallViewProps) {
  const goal = goalOf(block)
  const result = resultOf(block)
  const outcome = outcomeOf(block)
  const failure = 'kind' in block ? block.error : undefined
  return (
    <div className={css.row} data-code-tool>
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
              data-code-failure={failure.code}
            >
              {failure.code}
            </span>
          )}
      </div>
      {outcome.summary === '' ? undefined : <div className={css.summary} data-code-summary>{outcome.summary}</div>}
      {outcome.findings.length === 0 ? undefined : <Findings findings={outcome.findings} />}
      {outcome.files.length === 0 ? undefined : <Files files={outcome.files} />}
      {outcome.symbols.length === 0 ? undefined : <Symbols symbols={outcome.symbols} />}
      {result === '' ? undefined : (
        <div className={css.prose}>
          <MarkdownText text={result} labels={LABELS} variant="compact" />
        </div>
      )}
    </div>
  )
})

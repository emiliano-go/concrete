/**
 * REBAR shell row: the command as the DSL it is, where it ran, what it touched,
 * and what it said.
 *
 * The generic Tool row prints a shell call as one line and a wall of text. This
 * row names the workspace operation the command performs, keeps the command
 * and its working directory beside it, and draws the result as output plus -
 * when the call recorded file changes - the same diff card the file tools use.
 * Every other tool keeps the generic row.
 */
import { memo, useMemo } from 'react'
import {
  CommandText, DiffBlock, DisclosureRow, IconApiOutlineRegular, TextShimmer, diffTotals,
  type DiffHunk,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { ToolCallViewProps } from '@deepseek-ai/dsh-client-ui-tool/client'
import { REBAR_DIFF_LABELS } from './diffLabels.ts'
import { readShellCommand } from './shellCommand.ts'
import css from './ShellTool.module.css'

/** Wire names this row answers to: the shell tools a Rebar profile serves. */
export const SHELL_TOOLS = ['bash'] as const

/** The row's lifecycle state, derived the way the generic Tool row derives it. */
type ShellState = 'preparing' | 'running' | 'ok' | 'error' | 'stopped'

/** Accessible status text; a successful call needs none. */
const STATUS: Readonly<Record<ShellState, string>> = {
  preparing: 'Preparing',
  running: 'Running',
  ok: '',
  error: 'Failed',
  stopped: 'Stopped',
}

/** Body lines a shell diff shows before its own fold control takes over. */
const SHELL_DIFF_MAX_LINES = 12

const SHELL_ICON = <IconApiOutlineRegular size={14} />

/** Read one argument from the live argument view, complete or streaming. */
function argument(block: ToolCallViewProps['block'], key: string): string {
  return block.args.text(key) ?? ''
}

/** Settled result metadata as an object, when the call recorded any. */
function metaRecord(block: ToolCallViewProps['block']): Record<string, unknown> | undefined {
  if (!('kind' in block)) return undefined
  const meta = block.meta
  return typeof meta === 'object' && meta !== null && !Array.isArray(meta)
    ? meta as Record<string, unknown>
    : undefined
}

/** The row's lifecycle state from the call phase and the settled result. */
function shellState(block: ToolCallViewProps['block']): ShellState {
  if (!('kind' in block)) return block.phase === 'preparing' ? 'preparing' : 'running'
  if (block.error?.code === 'interrupted') return 'stopped'
  if (block.isError || metaRecord(block)?.stopped === true) return 'error'
  return 'ok'
}

/** Flatten a settled result's content to the text the output section shows. */
function outputOf(block: ToolCallViewProps['block']): string | null {
  if (!('kind' in block)) return null
  const parts = block.content.map(item => item.type === 'text' ? item.text : JSON.stringify(item, null, 2))
  const text = parts.join('\n').trim()
  if (text !== '') return text
  return block.error === undefined ? null : `${block.error.name}: ${block.error.code}`
}

/** The exit code the bash renderer left in the result text, when it is there. */
function exitOf(output: string | null): number | null {
  const match = /\[exit code: (-?\d+)\]/.exec(output ?? '')
  return match?.[1] === undefined ? null : Number(match[1])
}

/** File changes a call recorded in its result metadata, in the shared card shape. */
function diffHunksOf(block: ToolCallViewProps['block']): DiffHunk[] {
  const raw = metaRecord(block)?.diffs
  if (!Array.isArray(raw)) return []
  const out: DiffHunk[] = []
  for (const entry of raw) {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) continue
    const { path, oldText, newText } = entry as Record<string, unknown>
    if (typeof path !== 'string' || typeof newText !== 'string') continue
    if (oldText !== null && oldText !== undefined && typeof oldText !== 'string') continue
    out.push({ path, oldText: typeof oldText === 'string' ? oldText : null, newText })
  }
  return out
}

/** Confinement facts the executor reported, when the result carries them. */
function sandboxOf(block: ToolCallViewProps['block']): { mode: string; denied: boolean } | undefined {
  const sandbox = metaRecord(block)?.sandbox
  if (typeof sandbox !== 'object' || sandbox === null || Array.isArray(sandbox)) return undefined
  const record = sandbox as Record<string, unknown>
  const mode = typeof record.mode === 'string' ? record.mode : undefined
  return mode === undefined ? undefined : { mode, denied: record.denied === true }
}

/** First line of a possibly multi-line command. */
function firstLine(text: string): string {
  const newline = text.indexOf('\n')
  return newline === -1 ? text : text.slice(0, newline)
}

/** A command path resolved against the Session workspace, so the file preview lands on it. */
function workspacePath(path: string, cwd: string | undefined): string {
  if (path.startsWith('/') || cwd === undefined || cwd === '') return path
  return cwd.endsWith('/') ? `${cwd}${path}` : `${cwd}/${path}`
}

/**
 * Render one shell call with its operation, workspace, output, and recorded diff.
 * @param props - tool call stage data, Session paths, and the owner's callbacks.
 * @returns the shell row.
 */
export const ShellToolView = memo(function ShellToolView({
  block, toolName, cwd, openFile, inspect, useDisclosure,
}: ToolCallViewProps) {
  const command = argument(block, 'command')
  const description = argument(block, 'description')
  const workdir = argument(block, 'workdir')
  const model = useMemo(() => readShellCommand(command), [command])
  const state = shellState(block)
  const output = outputOf(block)
  const exit = exitOf(output)
  const diffs = useMemo(() => diffHunksOf(block), [block])
  const totals = useMemo(() => diffs.length === 0 ? null : diffTotals(diffs), [diffs])
  const sandbox = sandboxOf(block)
  const { expanded, toggle } = useDisclosure()
  const running = state === 'running' || state === 'preparing'
  const expandable = command !== '' || output !== null || diffs.length > 0
  const open = expanded && expandable
  const summary = description !== '' ? description : firstLine(command) || toolName
  const workspace = workdir !== '' ? workdir : cwd ?? 'session workspace'
  const status = STATUS[state]
  return (
    <div className={css.card} data-shell-tool data-tool={toolName} data-state={state} data-operation={model.operation}>
      {status === '' ? undefined : <span className={css.visuallyHidden}>{status}</span>}
      <DisclosureRow
        icon={SHELL_ICON}
        title="Shell"
        running={running}
        open={open}
        expandable={expandable}
        expandOnRowClick
        keepContentWhenOpen
        onToggle={toggle}
        collapsedContent={(
          <>
            <span className={css.separator} data-shimmer-decoration aria-hidden />
            <span className={css.operation} data-operation={model.operation}>{model.operation}</span>
            <span className={css.summary}>
              <TextShimmer>{summary}</TextShimmer>
            </span>
            {exit === null || exit === 0 ? undefined : (
              <span className={css.exit} data-failed>{`exit ${exit}`}</span>
            )}
            {totals === null ? undefined : (
              <span className={css.diffStat}>
                <span className={css.added}>{`+${totals.added}`}</span>
                {' '}
                <span className={css.removed}>{`-${totals.removed}`}</span>
              </span>
            )}
          </>
        )}
      >
        {open ? (
          <div className={css.body}>
            {command === '' ? undefined : (
              <div className={css.commandSection}>
                <span className={css.label}>Command</span>
                <CommandText className={css.command} text={command} label="Shell command" />
              </div>
            )}
            <div className={css.facts}>
              <span className={css.fact}>
                <span className={css.factLabel}>workspace</span>
                <code className={css.factValue}>{workspace}</code>
              </span>
              {sandbox === undefined ? undefined : (
                <span className={css.fact} data-denied={sandbox.denied || undefined}>
                  <span className={css.factLabel}>sandbox</span>
                  <code className={css.factValue}>
                    {sandbox.denied ? `${sandbox.mode} · denied` : sandbox.mode}
                  </code>
                </span>
              )}
              {model.paths.length === 0 ? undefined : (
                <span className={css.fact}>
                  <span className={css.factLabel}>files</span>
                  <span className={css.paths}>
                    {model.paths.map(path => (
                      <button
                        key={path}
                        type="button"
                        className={css.path}
                        onClick={() => { openFile(workspacePath(path, cwd)) }}
                      >
                        {path}
                      </button>
                    ))}
                  </span>
                </span>
              )}
            </div>
            {output === null ? undefined : (
              <div className={css.ioSection}>
                <span className={css.label}>Output</span>
                <pre className={css.output} data-error={state === 'error' || undefined}>{output}</pre>
              </div>
            )}
            {diffs.length === 0 ? undefined : (
              <div className={css.diffSection} data-shell-diff>
                <span className={css.label}>Changes</span>
                <DiffBlock diffs={diffs} labels={REBAR_DIFF_LABELS} maxLines={SHELL_DIFF_MAX_LINES} />
              </div>
            )}
            {inspect === undefined ? undefined : (
              <button type="button" className={css.inspect} onClick={inspect}>Inspect</button>
            )}
          </div>
        ) : undefined}
      </DisclosureRow>
    </div>
  )
})

// @vitest-environment jsdom

/**
 * The code and math rows state what the data attributes carry: a rung's
 * closed/failed state and a failure's code are readable to assistive tech,
 * not only visible as colour or a hover title.
 */
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { ToolCallViewProps } from '@deepseek-ai/dsh-client-ui-tool/client'
import { CodeToolView } from '../src/client/CodeToolView.tsx'
import { MathToolView } from '../src/client/MathToolView.tsx'
import { ShellToolView } from '../src/client/ShellToolView.tsx'

afterEach(cleanup)

/** One settled Tool result, carrying only the fields these rows read. */
function block(meta: unknown, error?: { name: string; code: string; reason?: string }): ToolCallViewProps['block'] {
  return {
    kind: 'tool-result',
    seq: 1,
    time: 0,
    callId: 'call-1',
    name: 'tool',
    args: {},
    call: { name: 'tool', argsRaw: '{}' },
    callTime: 1,
    content: [],
    isError: error !== undefined,
    error,
    meta,
    subCalls: [],
  } as unknown as ToolCallViewProps['block']
}

const props = (value: ToolCallViewProps['block'], toolName: string): ToolCallViewProps =>
  ({ block: value, toolName } as unknown as ToolCallViewProps)

/** The argument view a Tool block exposes, faked down to the string reads this row makes. */
function argsOf(values: Readonly<Record<string, string>>): ToolCallViewProps['block']['args'] {
  return { text: (key: string) => values[key] } as unknown as ToolCallViewProps['block']['args']
}

/** One settled shell call with the fields the row reads. */
function shellResult(options: {
  command: string
  description?: string
  workdir?: string
  output?: string
  isError?: boolean
  meta?: unknown
}): ToolCallViewProps['block'] {
  const values: Record<string, string> = { command: options.command }
  if (options.description !== undefined) values.description = options.description
  if (options.workdir !== undefined) values.workdir = options.workdir
  return {
    kind: 'tool-result',
    seq: 1,
    time: 0,
    callId: 'call-shell',
    name: 'bash',
    args: argsOf(values),
    call: { name: 'bash', argsRaw: JSON.stringify(values) },
    callTime: 1,
    content: options.output === undefined ? [] : [{ type: 'text', text: options.output }],
    isError: options.isError ?? false,
    meta: options.meta,
    subCalls: [],
  } as unknown as ToolCallViewProps['block']
}

/** One dispatched shell call, before its result settles. */
function shellRunning(command: string): ToolCallViewProps['block'] {
  const values = { command, description: 'Run the tests' }
  return {
    phase: 'start',
    callId: 'call-shell',
    name: 'bash',
    args: argsOf(values),
    argsRaw: JSON.stringify(values),
    turn: 1,
    step: 1,
    time: 0,
    subCalls: [],
  } as unknown as ToolCallViewProps['block']
}

/** Owner props with the row's body already open, so output and diff are assertable. */
function shellProps(block: ToolCallViewProps['block']): ToolCallViewProps {
  return {
    phase: 'kind' in block ? 'result' : 'start',
    block,
    toolName: 'bash',
    callId: 'call-shell',
    cwd: '/workspace',
    openFile: () => undefined,
    loadImage: async () => undefined,
    useDisclosure: () => ({
      expanded: true,
      setExpanded: () => undefined,
      toggle: () => undefined,
    }),
  } as unknown as ToolCallViewProps
}

describe('the tool rows', () => {
  it('reads each math rung as closed or failed, with its reason', () => {
    const { getByLabelText } = render(
      <MathToolView {...props(block({ rungs: [{ name: 'rfl', ok: false, errors: ['no'] }, { name: 'decide', ok: true }] }), 'mcp__rebar-math__math_prove')} />,
    )
    expect(getByLabelText('rfl: failed, no')).toBeTruthy()
    expect(getByLabelText('decide: closed')).toBeTruthy()
  })

  it('reads a math failure by name, code and reason', () => {
    const { getByLabelText } = render(
      <MathToolView {...props(block(undefined, { name: 'ToolError', code: 'E_PARSE', reason: 'bad source' }), 'mcp__rebar-math__math_prove')} />,
    )
    expect(getByLabelText('ToolError: E_PARSE, bad source')).toBeTruthy()
  })

  it('reads a code failure by name, code and reason', () => {
    const { getByLabelText } = render(
      <CodeToolView {...props(block(undefined, { name: 'ToolError', code: 'E_NO_PATH', reason: 'path missing' }), 'mcp__rebar-code__code_read')} />,
    )
    expect(getByLabelText('ToolError: E_NO_PATH, path missing')).toBeTruthy()
  })

  it('names the workspace operation, command and state of a shell call', () => {
    const { container } = render(
      <ShellToolView {...shellProps(shellResult({ command: 'cat README.md', output: 'hello' }))} />,
    )
    const card = container.querySelector('[data-shell-tool]')
    expect(card?.getAttribute('data-operation')).toBe('read')
    expect(card?.getAttribute('data-state')).toBe('ok')
    expect(container.textContent).toContain('cat README.md')
    expect(container.textContent).toContain('hello')
  })

  it('shows the working directory and the paths the command names', () => {
    const { container } = render(
      <ShellToolView {...shellProps(shellResult({ command: 'cat README.md', workdir: '/workspace/docs' }))} />,
    )
    expect(container.textContent).toContain('/workspace/docs')
    expect(container.textContent).toContain('README.md')
    expect(container.querySelector('[data-command-text]')).not.toBeNull()
  })

  it('marks a failed shell call with its exit code and denied sandbox', () => {
    const { container } = render(
      <ShellToolView {...shellProps(shellResult({
        command: 'rm -rf build',
        output: '[sandbox: file access denied under workspace-write mode]\n[exit code: 2]',
        isError: true,
        meta: { sandbox: { mode: 'workspace-write', denied: true } },
      }))} />,
    )
    const card = container.querySelector('[data-shell-tool]')
    expect(card?.getAttribute('data-operation')).toBe('delete')
    expect(card?.getAttribute('data-state')).toBe('error')
    expect(container.textContent).toContain('exit 2')
    expect(container.textContent).toContain('workspace-write · denied')
  })

  it('draws the file changes a shell call recorded', () => {
    const { container } = render(
      <ShellToolView {...shellProps(shellResult({
        command: 'sed -i s/a/b/ src/app.ts',
        meta: { diffs: [{ path: 'src/app.ts', oldText: 'const a = 1\n', newText: 'const a = 2\n' }] },
      }))} />,
    )
    const section = container.querySelector('[data-shell-diff]')
    expect(section).not.toBeNull()
    expect(section?.textContent).toContain('src/app.ts')
    expect(section?.textContent).toContain('const a = 2')
  })

  it('states a running shell call before its result arrives', () => {
    const { container, getByText } = render(<ShellToolView {...shellProps(shellRunning('pnpm test'))} />)
    expect(container.querySelector('[data-shell-tool]')?.getAttribute('data-state')).toBe('running')
    expect(getByText('Running')).toBeTruthy()
  })
})

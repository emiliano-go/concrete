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
})

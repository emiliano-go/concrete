// @vitest-environment jsdom

import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { MarkdownText, type MarkdownLabels } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { ToolCallOwnerProps } from '@deepseek-ai/dsh-client-ui-tool/client'
import { RebarTraceBody } from '../src/client/RebarTraceBody.tsx'
import { MathToolView } from '../src/client/MathToolView.tsx'
import { readableReasoning } from '../src/client/trace.ts'

afterEach(cleanup)

const LABELS: MarkdownLabels = {
  code: { copyLabel: 'Copy', copiedLabel: 'Copied' },
  footnotes: 'Footnotes',
}

/** Stands in for the reasoning content Factory the harness supplies. */
const factory = ((_name: string, props: { text: string; running: boolean }) =>
  <MarkdownText text={props.text} streaming={props.running} labels={LABELS} />) as never

const FENCE = '```'

const reasoning = [
  'The goal is $n + 0 = n$. Definitional equality closes it.',
  '',
  FENCE + 'rebar-trace',
  JSON.stringify({ events: [{ step: 'ladder', verdict: 'ok', detail: 'rung 1 typesets: $\\mathrm{rfl}$' }] }),
  FENCE,
].join('\n')

function body(rawText: string, text: string): HTMLElement {
  const { container } = render(
    <RebarTraceBody
      rawText={rawText}
      text={text}
      running={false}
      renderFactorySlot={factory}
      inputActions={undefined}
    />,
  )
  return container
}

function owner(block: unknown): Parameters<typeof MathToolView>[0] {
  const common: ToolCallOwnerProps = {
    callId: 'call-math',
    toolName: 'mcp__rebar-math__math_prove',
    useDisclosure: () => [false, () => undefined],
    loadImage: () => undefined,
    openFile: () => undefined,
  }
  return { ...common, ...(block as { phase: 'result' }), block } as Parameters<typeof MathToolView>[0]
}

describe('readableReasoning', () => {
  it('keeps the thinking and drops the trace payload', () => {
    const text = readableReasoning(reasoning)
    expect(text).toContain('Definitional equality closes it.')
    expect(text).not.toContain('rebar-trace')
    expect(text).not.toContain('"events"')
  })

  it('answers empty for absent reasoning', () => {
    expect(readableReasoning(undefined)).toBe('')
  })
})

describe('RebarTraceBody', () => {
  it('shows the model thinking above the decision trace', () => {
    const container = body(reasoning, reasoning)
    const thinking = container.querySelector('[data-rebar-thinking]')
    expect(thinking).not.toBeNull()
    expect(thinking?.textContent).toContain('Definitional equality closes it.')
    expect(container.querySelector('[data-rebar-trace]')).not.toBeNull()
    expect(container.textContent).toContain('Decision trace')
  })

  it('typesets the TeX the thinking and a node carry', () => {
    const container = body(reasoning, reasoning)
    // Two formulas: one in the thinking paragraph, one in the node body.
    expect(container.querySelectorAll('.katex').length).toBeGreaterThanOrEqual(2)
  })

  it('leaves non-trace reasoning to the official body', () => {
    const plain = 'Just a thought with $x^2$.'
    const container = body(plain, plain)
    expect(container.querySelector('[data-rebar-trace]')).toBeNull()
    expect(container.textContent).toContain('Just a thought')
    expect(container.querySelector('.katex')).not.toBeNull()
  })

  it('renders the payload the organ actually sends', () => {
    // Copied from a live /v1/chat/completions reply, so this case fails if the
    // parser ever drifts from what rebar emits: a "you" step that carries text
    // instead of a verdict, and a doorman step that names both a tool and a
    // reason. Invented fixtures cannot catch that drift.
    const live = [
      'How I decided your last message:',
      '',
      '1. you said: "how much did i spend on lunch"',
      '2. doorman: plan_repair - tool plan - reason condition_unknown - 2ms',
      '',
      FENCE + 'rebar-trace',
      JSON.stringify({
        events: [
          { step: 'you', text: 'how much did i spend on lunch', ms: 0 },
          { step: 'doorman', verdict: 'plan_repair', tool: 'plan', reason: 'condition_unknown', ms: 2 },
        ],
        ui: [],
      }),
      FENCE,
    ].join('\n')
    const container = body(live, live)
    const thinking = container.querySelector('[data-rebar-thinking]')
    expect(thinking?.textContent).toContain('you said')
    expect(thinking?.textContent).not.toContain('"events"')
    expect(container.querySelector('[data-rebar-trace]')).not.toBeNull()
    expect(container.textContent).toContain('doorman')
    expect(container.textContent).toContain('plan_repair')
    expect(container.textContent).toContain('condition_unknown')
  })
})

describe('MathToolView', () => {
  const result = ['**Proved** on round 1.', '', '$$n + 0 = n$$', '', FENCE + 'lean', 'theorem t : n + 0 = n := rfl', FENCE].join('\n')

  it('shows the goal from the call and the typeset result', () => {
    const { container } = render(
      <MathToolView {...owner({
        phase: 'result',
        kind: 'tool-result',
        call: { name: 'mcp__rebar-math__math_prove', argsRaw: JSON.stringify({ statement: 'theorem add_zero (n : Nat) : n + 0 = n' }) },
        content: [{ type: 'text', text: result }],
      })} />,
    )
    expect(container.textContent).toContain('theorem add_zero')
    expect(container.textContent).toContain('prove')
    expect(container.textContent).toContain('theorem t : n + 0 = n := rfl')
    expect(container.querySelector('.katex')).not.toBeNull()
  })

  it('marks a failed call without losing the attempt', () => {
    const { container } = render(
      <MathToolView {...owner({
        phase: 'result',
        kind: 'tool-result',
        call: { name: 'mcp__rebar-math__math_prove', argsRaw: JSON.stringify({ statement: 'theorem hard : False' }) },
        content: [{ type: 'text', text: 'Not proved after 3 rounds.' }],
        error: { name: 'ToolError', code: 'timeout' },
      })} />,
    )
    expect(container.textContent).toContain('timeout')
    expect(container.textContent).toContain('Not proved after 3 rounds.')
  })
})

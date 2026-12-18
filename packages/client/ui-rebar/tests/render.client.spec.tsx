// @vitest-environment jsdom

import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { MarkdownText, type MarkdownLabels } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { ToolCallOwnerProps } from '@deepseek-ai/dsh-client-ui-tool/client'
import { RebarTraceBody } from '../src/client/RebarTraceBody.tsx'
import { CODE_TOOLS, CodeToolView } from '../src/client/CodeToolView.tsx'
import { MATH_TOOLS, MathToolView } from '../src/client/MathToolView.tsx'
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

/** Composer text the reasoning body watches; empty means nothing was typed. */
const useInput = ((selector: (state: { draft: string }) => unknown) => selector({ draft: '' })) as never

const reasoning = [
  'The goal is $n + 0 = n$. Definitional equality closes it.',
  '',
  FENCE + 'rebar-trace',
  JSON.stringify({ events: [{ step: 'ladder', verdict: 'ok', detail: 'rung 1 typesets: $\\mathrm{rfl}$' }] }),
  FENCE,
].join('\n')

function body(rawText: string, text: string, running = false): HTMLElement {
  const { container } = render(
    <RebarTraceBody {...({
      rawText,
      text,
      running,
      renderFactorySlot: factory,
      inputActions: undefined,
      useInput,
    } as unknown as Parameters<typeof RebarTraceBody>[0])} />,
  )
  return container
}

function owner(block: unknown, toolName = 'mcp__rebar-math__math_prove'): Parameters<typeof MathToolView>[0] {
  const common = {
    callId: 'call-math',
    toolName,
    useDisclosure: (() => ({
      expanded: false,
      setExpanded: () => undefined,
      toggle: () => undefined,
    })) as unknown as ToolCallOwnerProps['useDisclosure'],
    loadImage: (async () => undefined) as unknown as ToolCallOwnerProps['loadImage'],
    openFile: (() => undefined) as unknown as ToolCallOwnerProps['openFile'],
  } as unknown as ToolCallOwnerProps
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

  it('breathes a working indicator while a running turn has no readable trace yet', () => {
    const partial = 'How I decided your last message:'
    const container = body(partial, partial, true)
    expect(container.querySelector('[data-rebar-trace]')).toBeNull()
    const working = container.querySelector('[data-rebar-working]')
    expect(working).not.toBeNull()
    expect(working?.textContent).toContain('Thinking')
    expect(working?.querySelectorAll('[data-rebar-dot]').length).toBe(3)
  })

  it('keeps the partial reasoning above the working indicator', () => {
    const partial = 'How I decided your last message:\n\n1. you said: "hi"'
    const container = body(partial, partial, true)
    expect(container.querySelector('[data-rebar-thinking]')?.textContent).toContain('you said')
    expect(container.querySelector('[data-rebar-working]')).not.toBeNull()
  })

  it('shows the working indicator even before any reasoning text arrives', () => {
    const container = body('', '', true)
    expect(container.querySelector('[data-rebar-thinking]')).toBeNull()
    expect(container.querySelector('[data-rebar-working]')).not.toBeNull()
  })

  it('marks the trace and its last step live while the turn runs', () => {
    const container = body(reasoning, reasoning, true)
    const flow = container.querySelector('[data-rebar-trace]')
    expect(flow?.getAttribute('data-running')).toBe('true')
    expect(flow?.querySelectorAll('[data-rebar-dot]').length).toBe(3)
    expect(container.querySelector('[data-live]')).not.toBeNull()
  })

  it('settles: no working indicator or live state once the turn ends', () => {
    const container = body(reasoning, reasoning)
    expect(container.querySelector('[data-rebar-working]')).toBeNull()
    const flow = container.querySelector('[data-rebar-trace]')
    expect(flow?.hasAttribute('data-running')).toBe(false)
    expect(flow?.querySelector('[data-rebar-dot]')).toBeNull()
    expect(container.querySelector('[data-live]')).toBeNull()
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

describe('MathToolView with a structured result', () => {
  function row(toolName: string, meta: unknown, args: Record<string, unknown>): HTMLElement {
    const { container } = render(
      <MathToolView {...owner({
        phase: 'result',
        kind: 'tool-result',
        call: { name: `mcp__rebar-math__${toolName}`, argsRaw: JSON.stringify(args) },
        content: [{ type: 'text', text: '**Closed** by `grind` in 2.4 s.' }],
        meta,
      }, `mcp__rebar-math__${toolName}`)} />,
    )
    return container
  }

  const READING = {
    question: 'the integral of x squared from 0 to 1',
    solved: true,
    via: 'catalogue',
    rung: "the catalogue's proof",
    seconds: 2.4,
    trace_summary: { kind: 'integral', states: 5, obligations: 2, checked: 2 },
  }

  it('asks the question back and states the verdict the call recorded', () => {
    const container = row('math_ask', READING, { question: READING.question })
    expect(container.textContent).toContain(READING.question)
    const verdict = container.querySelector('[data-math-verdict]')
    expect(verdict?.getAttribute('data-math-verdict')).toBe('closed')
    expect(verdict?.textContent).toContain('integral')
    expect(verdict?.textContent).toContain('2.4 s')
  })

  it('names the words a refusal could not read', () => {
    const container = row(
      'math_ask',
      { question: 'how many primes', unknown: ['primes'], readings: [] },
      { question: 'how many primes' },
    )
    expect(container.querySelector('[data-math-verdict]')?.getAttribute('data-math-verdict')).toBe('refused')
    expect(container.querySelector('[data-math-unread]')?.textContent).toContain('primes')
  })

  it('shows the rungs a ladder tried and which one closed it', () => {
    const meta = {
      statement: 'theorem claim : 2 + 2 = 4',
      solved: true,
      rung: 'decide',
      seconds: 4.3,
      rungs: [
        { name: 'rfl', tactic: 'rfl', ok: false, errors: ['Tactic `rfl` failed'], seconds: 1.9 },
        { name: 'decide', tactic: 'decide', ok: true, errors: [], seconds: 2.3 },
      ],
    }
    const container = row('math_ladder', meta, { statement: meta.statement })
    const rungs = container.querySelectorAll('[data-math-rung]')
    expect(rungs.length).toBe(2)
    expect(rungs[0]?.getAttribute('data-math-rung')).toBe('failed')
    expect(rungs[0]?.getAttribute('title')).toContain('failed')
    expect(rungs[1]?.getAttribute('data-math-rung')).toBe('closed')
  })

  it('draws a call recorded without structured output', () => {
    const container = row('math_ask', undefined, { question: 'n times 1 is n' })
    expect(container.querySelector('[data-math-verdict]')).toBeNull()
    expect(container.querySelector('[data-math-rungs]')).toBeNull()
    expect(container.textContent).toContain('Closed')
  })

  it('gives every verb the catalogue documents a row of its own', () => {
    expect([...MATH_TOOLS].sort()).toEqual([
      'math_ask', 'math_check', 'math_ladder', 'math_prove', 'math_status',
    ])
  })

  it('draws a refusal from the slice: the shape, and the part still missing', () => {
    const container = row('math_ask',
      { verdict: 'refused', unknown: ['integral', 'from', 'to'],
        shape: 'integral', needs: 'an integrand this table reads, and two bounds' },
      { question: 'integral from 0 to 1' })
    const needs = container.querySelector('[data-math-needs]')
    expect(needs?.textContent).toContain('integrand')
    expect(container.querySelector('[data-math-verdict]')
      ?.getAttribute('data-math-verdict')).toBe('refused')
    expect(container.querySelector('[data-math-unread]')?.textContent).toContain('from')
  })

  it('draws the verdict, the rung and the family the slice states', () => {
    const container = row('math_ask',
      { verdict: 'closed', rung: "the catalogue's proof", family: 'integral', seconds: 2.4 },
      { question: 'the integral of x squared from 0 to 1' })
    const badge = container.querySelector('[data-math-verdict]')
    expect(badge?.getAttribute('data-math-verdict')).toBe('closed')
    expect(badge?.textContent).toContain('integral')
    expect(badge?.textContent).toContain('2.4 s')
    expect(container.querySelector('[data-math-needs]')).toBeNull()
  })
})

describe('CodeToolView', () => {
  const result = [
    '## One finding',
    '',
    'The import is unused.',
    '',
    FENCE + 'python',
    'def shape(x):',
    '    return x',
    FENCE,
  ].join('\n')

  const CODE = 'mcp__rebar-code__code_review'

  it('shows the path from the call and the Markdown result', () => {
    const { container } = render(
      <CodeToolView {...owner({
        phase: 'result',
        kind: 'tool-result',
        call: { name: CODE, argsRaw: JSON.stringify({ path: 'codegen/shapegen.py' }) },
        content: [{ type: 'text', text: result }],
      }, CODE)} />,
    )
    expect(container.textContent).toContain('codegen/shapegen.py')
    expect(container.textContent).toContain('review')
    expect(container.textContent).toContain('One finding')
    expect(container.textContent).toContain('def shape(x):')
  })

  it('marks a failed call without losing the attempt', () => {
    const { container } = render(
      <CodeToolView {...owner({
        phase: 'result',
        kind: 'tool-result',
        call: { name: CODE, argsRaw: JSON.stringify({ path: 'codegen/server.py' }) },
        content: [{ type: 'text', text: 'The server did not answer.' }],
        error: { name: 'ToolError', code: 'timeout' },
      }, CODE)} />,
    )
    expect(container.textContent).toContain('timeout')
    expect(container.textContent).toContain('The server did not answer.')
  })

  it('states the verdict, findings and files a call recorded', () => {
    const { container } = render(
      <CodeToolView {...owner({
        phase: 'result',
        kind: 'tool-result',
        call: { name: CODE, argsRaw: JSON.stringify({ path: 'codegen/shapegen.py' }) },
        content: [{ type: 'text', text: 'Two findings.' }],
        meta: {
          verdict: 'attention',
          summary: 'Two findings in one file.',
          files: ['codegen/shapegen.py'],
          findings: [
            { path: 'codegen/shapegen.py', line: 12, severity: 'warning', message: 'unused import' },
            { path: 'codegen/shapegen.py', line: 40, severity: 'error', message: 'shadowed name' },
          ],
        },
      }, CODE)} />,
    )
    const verdict = container.querySelector('[data-code-verdict]')
    expect(verdict?.getAttribute('data-code-verdict')).toBe('attention')
    expect(verdict?.textContent).toContain('2 findings')
    const findings = container.querySelectorAll('[data-code-finding]')
    expect(findings).toHaveLength(2)
    expect(findings[0]?.getAttribute('data-code-finding')).toBe('warning')
    expect(findings[0]?.textContent).toContain('codegen/shapegen.py:12')
    expect(container.querySelector('[data-code-files]')?.textContent).toContain('codegen/shapegen.py')
    expect(container.querySelector('[data-code-summary]')?.textContent).toContain('Two findings in one file.')
  })

  it('lists the symbols an outline recorded', () => {
    const { container } = render(
      <CodeToolView {...owner({
        phase: 'result',
        kind: 'tool-result',
        call: { name: 'mcp__rebar-code__code_outline', argsRaw: JSON.stringify({ path: 'codegen/shapegen.py' }) },
        content: [{ type: 'text', text: 'Three definitions.' }],
        meta: { symbols: ['Shape', 'parse', 'render'] },
      }, 'mcp__rebar-code__code_outline')} />,
    )
    expect(container.querySelectorAll('[data-code-symbols] code')).toHaveLength(3)
  })

  it('draws a call recorded without structured output', () => {
    const { container } = render(
      <CodeToolView {...owner({
        phase: 'result',
        kind: 'tool-result',
        call: { name: CODE, argsRaw: JSON.stringify({ path: 'codegen/shapegen.py' }) },
        content: [{ type: 'text', text: 'Nothing found.' }],
      }, CODE)} />,
    )
    expect(container.querySelector('[data-code-verdict]')).toBeNull()
    expect(container.querySelector('[data-code-findings]')).toBeNull()
    expect(container.textContent).toContain('Nothing found.')
  })

  it('gives every code verb the catalogue documents a row of its own', () => {
    expect([...CODE_TOOLS].sort()).toEqual([
      'code_explain', 'code_generate', 'code_outline', 'code_review', 'code_scaffold', 'code_status',
    ])
  })
})

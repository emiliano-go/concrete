// @vitest-environment jsdom

/**
 * The trace document: goal, outline, steps with status, evidence,
 * assumptions, uncertainty, verification and the answer row.
 *
 * Every case renders the real body from a fenced payload, so a field
 * that the parser reads but the renderer drops fails here. The flat
 * `events`-only payload is tested too: an older organ sends exactly
 * that, and it must keep rendering the flowchart it always did.
 */
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'
import { MarkdownText, type MarkdownLabels } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { RebarTraceBody } from '../src/client/RebarTraceBody.tsx'

afterEach(cleanup)

const LABELS: MarkdownLabels = {
  code: { copyLabel: 'Copy', copiedLabel: 'Copied' },
  footnotes: 'Footnotes',
}

/** Stands in for the reasoning content Factory the harness supplies. */
const factory = ((_name: string, props: { text: string; running: boolean }) =>
  <MarkdownText text={props.text} streaming={props.running} labels={LABELS} />) as never

/** Composer text the reasoning body watches; empty means nothing was typed. */
const useInput = ((selector: (state: { draft: string }) => unknown) => selector({ draft: '' })) as never

const FENCE = '```'

const EVENTS = [
  { step: 'you', text: 'mark mlik as bought' },
  { step: 'route', verdict: 'shopping' },
  { step: 'doorman', verdict: 'abstain', reason: 'ambiguous' },
  { step: 'intent decoder', verdict: 'proposed', proposal: 'mark milk as bought' },
  { step: 'replay', verdict: 'pending_confirm - shopping.edit' },
  { step: 'doorman', verdict: 'pending_confirm', tool: 'shopping', action: 'edit' },
]

const DOCUMENT = {
  schema: 'rebar.trace/2',
  about: 'This is the decision path the pipeline recorded, not hidden model computation.',
  goal: {
    text: 'mark mlik as bought',
    understood_as: 'shopping - edit',
    status: 'pending_confirm',
    basis: 'your message and the recorded verdicts',
  },
  outline: [
    { label: 'read your message', status: 'done' },
    { label: 'repair the phrasing', status: 'waiting' },
    { label: 'answer or ask', status: 'waiting' },
  ],
  steps: EVENTS.map((event, index) => ({
    index: index + 1,
    step: event.step,
    label: event.step === 'intent decoder' ? 'Intent decoder' : undefined,
    status: index === 1 ? 'done' : index === 3 ? 'waiting' : 'info',
  })),
  evidence: [
    { kind: 'file', label: 'shopping.json', ref: 'data/users/default/shopping.json' },
    { kind: 'web', label: 'receipt', ref: 'https://example.com/r/1' },
  ],
  assumptions: ['The proposal is a repair of your phrasing.'],
  uncertainty: { level: 'medium', basis: 'measured', reason: 'the action is gated' },
  verification: { outcome: 'gated', detail: 'replay: pending_confirm - shopping.edit' },
  answer: { status: 'pending_confirm', summary: 'waiting for your confirmation', anchor: 'rebar-answer' },
}

function raw(extra: Record<string, unknown>, events: unknown[] = EVENTS, ui: unknown[] = []): string {
  return [
    'How I decided your last message:',
    '',
    FENCE + 'rebar-trace',
    JSON.stringify({ events, ui, ...extra }),
    FENCE,
  ].join('\n')
}

function traceElement(rawText: string, running = false): ReactNode {
  return (
    <RebarTraceBody {...({
      rawText,
      text: rawText,
      running,
      renderFactorySlot: factory,
      inputActions: undefined,
      useInput,
    } as unknown as Parameters<typeof RebarTraceBody>[0])} />
  )
}

function body(rawText: string, running = false): HTMLElement {
  const { container } = render(traceElement(rawText, running))
  return container
}

describe('trace document', () => {
  it('leads with the goal, its status and the stages that ran', () => {
    const container = body(raw(DOCUMENT))
    const goal = container.querySelector('[data-rebar-goal]')
    expect(goal?.textContent).toContain('mark mlik as bought')
    expect(goal?.textContent).toContain('Read as: shopping - edit')
    expect(goal?.querySelector('[data-tone="wait"]')?.textContent).toBe('pending_confirm')
    const outline = container.querySelector('[data-rebar-outline]')
    expect(outline?.textContent).toContain('read your message')
    expect(outline?.textContent).toContain('repair the phrasing')
    expect(outline?.textContent).toContain('answer or ask')
  })

  it('labels steps from the document and carries their status to the tone', () => {
    const container = body(raw(DOCUMENT))
    const nodes = [...container.querySelectorAll('ol li')]
    expect(nodes).toHaveLength(EVENTS.length)
    expect(nodes[1]?.getAttribute('data-status')).toBe('done')
    expect(nodes[1]?.getAttribute('data-tone')).toBe('ok')
    expect(nodes[3]?.getAttribute('data-status')).toBe('waiting')
    expect(nodes[3]?.getAttribute('data-tone')).toBe('wait')
    expect(nodes[3]?.textContent).toContain('Intent decoder')
  })

  it('renders evidence the cite chips do not already show, linking web refs', () => {
    const ui = [{ kind: 'cite', label: 'shopping.json', path: 'data/users/default/shopping.json' }]
    const container = body(raw(DOCUMENT, EVENTS, ui))
    const evidence = container.querySelector('[data-rebar-section="evidence"]')
    expect(evidence?.textContent).toContain('receipt')
    expect(evidence?.textContent).not.toContain('shopping.json')
    const link = evidence?.querySelector('a')
    expect(link?.getAttribute('href')).toBe('https://example.com/r/1')
    expect(link?.getAttribute('rel')).toBe('noreferrer noopener')
  })

  it('never links an untrusted evidence or cite destination', () => {
    const ui = [{ kind: 'cite', label: 'evil cite', path: 'javascript:alert(1)' }]
    const container = body(raw({
      ...DOCUMENT,
      evidence: [{ kind: 'web', label: 'evil evidence', ref: 'javascript:alert(2)' }],
    }, EVENTS, ui))
    const evidence = container.querySelector('[data-rebar-section="evidence"]')
    expect(evidence?.textContent).toContain('evil evidence')
    expect(evidence?.querySelector('a')).toBeNull()
    expect(container.querySelector('a[href^="javascript:"]')).toBeNull()
    expect(container.querySelector('[title="javascript:alert(1)"]')?.textContent)
      .toBe('evil cite')
  })

  it('states what was verified, and that a gated action did not run', () => {
    const container = body(raw(DOCUMENT))
    const verification = container.querySelector('[data-rebar-verification]')
    expect(verification?.getAttribute('data-rebar-verification')).toBe('gated')
    expect(verification?.textContent).toContain('pending_confirm - shopping.edit')
    expect(verification?.querySelector('[data-tone="wait"]')).not.toBeNull()
  })

  it('opens high uncertainty and keeps measured apart from unknown', () => {
    const high = body(raw({ ...DOCUMENT, uncertainty: { level: 'high', basis: 'measured', reason: 'the turn abstained' } }))
    const section = high.querySelector('[data-rebar-section="assumptions"]')
    expect(section?.hasAttribute('open')).toBe(true)
    expect(section?.textContent).toContain('measured')
    expect(section?.querySelector('[data-tone="stop"]')?.textContent).toBe('high')
    cleanup()
    const unknown = body(raw({ ...DOCUMENT, uncertainty: { level: 'unknown', basis: 'not_measured', reason: 'no score was recorded' } }))
    const settled = unknown.querySelector('[data-rebar-section="assumptions"]')
    expect(settled?.hasAttribute('open')).toBe(false)
    expect(settled?.textContent).toContain('not measured')
  })

  it('keeps a long settled trace collapsible and names what was omitted', () => {
    const events = Array.from({ length: 40 }, (_, index) => ({ step: `s${index}`, verdict: 'ok' }))
    const container = body(raw({
      ...DOCUMENT,
      events,
      omitted_steps: 3,
      omitted_note: '3 intermediate step(s) omitted to keep this compact; the last step is kept',
    }, events))
    const steps = container.querySelector('[data-rebar-section="steps"]')
    expect(steps?.hasAttribute('open')).toBe(false)
    expect(steps?.textContent).toContain('3 intermediate step(s) omitted')
    expect(steps?.querySelectorAll('ol li')).toHaveLength(40)
  })

  it('keeps the steps open and the last node live while running', () => {
    const container = body(raw(DOCUMENT), true)
    const steps = container.querySelector('[data-rebar-section="steps"]')
    expect(steps?.hasAttribute('open')).toBe(true)
    const nodes = [...container.querySelectorAll('ol li')]
    expect(nodes.at(-1)?.getAttribute('data-live')).toBe('true')
    expect(container.querySelector('[data-rebar-trace]')?.getAttribute('data-running')).toBe('true')
  })

  it('shows a working indicator when a running turn has no readable trace yet', () => {
    const container = body('still thinking', true)
    expect(container.querySelector('[data-rebar-working]')).not.toBeNull()
    expect(container.querySelector('[data-rebar-trace]')).toBeNull()
  })

  it('declares an abstention as the answer instead of an empty pass', () => {
    const container = body(raw({
      ...DOCUMENT,
      answer: { status: 'abstain', summary: 'declined - no_tool: which tool did you mean?' },
      verification: { outcome: 'not_run', detail: 'nothing was executed: the turn abstained' },
    }))
    const answer = container.querySelector('[data-rebar-answer]')
    expect(answer?.textContent).toContain('declined - no_tool')
    expect(answer?.querySelector('a')?.textContent).toBe('Jump to answer')
    expect(answer?.querySelector('[data-tone="stop"]')).not.toBeNull()
    expect(container.querySelector('[data-rebar-verification]')?.getAttribute('data-rebar-verification')).toBe('not_run')
  })

  it('renders an events-only payload exactly as before', () => {
    const container = body(raw({}, EVENTS))
    expect(container.querySelector('[data-rebar-trace]')).not.toBeNull()
    expect(container.querySelector('[data-rebar-goal]')).toBeNull()
    expect(container.querySelector('[data-rebar-outline]')).toBeNull()
    expect(container.querySelector('ol li')).not.toBeNull()
  })

  it('draws the file changes a trace document carries', () => {
    const container = body(raw({
      ...DOCUMENT,
      diffs: [{ path: 'src/app.ts', oldText: 'const a = 1\n', newText: 'const a = 2\n' }],
    }))
    const section = container.querySelector('[data-rebar-diff]')
    expect(section).not.toBeNull()
    expect(section?.textContent).toContain('src/app.ts')
    expect(section?.textContent).toContain('const a = 2')
  })

  it('reads a unified patch carried on one event', () => {
    const patch = [
      '--- a/src/app.ts',
      '+++ b/src/app.ts',
      '@@ -1,2 +1,2 @@',
      ' const keep = true',
      '-const a = 1',
      '+const a = 2',
    ].join('\n')
    const container = body(raw({}, [{ step: 'edit', verdict: 'done', diff: patch }]))
    const section = container.querySelector('[data-rebar-diff]')
    expect(section?.textContent).toContain('src/app.ts')
    expect(section?.textContent).toContain('const a = 2')
  })

  it('draws one change once when a step and its event repeat it', () => {
    const change = { path: 'src/app.ts', oldText: 'a', newText: 'b' }
    const container = body(raw({
      ...DOCUMENT,
      events: [{ step: 'edit', diffs: [change] }],
      steps: [{ index: 1, diffs: [change] }],
    }))
    expect(container.querySelectorAll('[data-rebar-diff] [data-diff]')).toHaveLength(1)
  })

  it('reads a change carried inside an event payload', () => {
    const container = body(raw({}, [{
      step: 'edit',
      verdict: 'done',
      data: { diffs: [{ path: 'src/app.ts', oldText: 'a', newText: 'b' }] },
    }]))
    expect(container.querySelector('[data-rebar-diff]')?.textContent).toContain('src/app.ts')
  })

  it('drops malformed diff entries instead of failing the trace', () => {
    const container = body(raw({ ...DOCUMENT, diffs: ['not a patch', { path: 42, newText: 1 }] }))
    expect(container.querySelector('[data-rebar-trace]')).not.toBeNull()
    expect(container.querySelector('[data-rebar-diff]')).toBeNull()
  })

  it('drops malformed document fields instead of failing the trace', () => {
    const container = body(raw({
      goal: 'not an object',
      outline: 'not a list',
      steps: [{ index: 1, status: 42 }],
      evidence: 'nope',
      assumptions: ['kept', 7, null],
      uncertainty: [],
      verification: 'nope',
      answer: 42,
    }))
    expect(container.querySelector('[data-rebar-trace]')).not.toBeNull()
    expect(container.querySelector('[data-rebar-goal]')).toBeNull()
    expect(container.querySelector('[data-rebar-section="evidence"]')).toBeNull()
    expect(container.querySelector('[data-rebar-section="assumptions"]')?.textContent).toContain('kept')
  })

  it('never prints fields the renderer does not know', () => {
    const container = body(raw({
      ...DOCUMENT,
      steps: [{ index: 1, step: 'doorman', verdict: 'done', api_key: 'sk-should-not-render' }],
    }, [{ step: 'doorman', verdict: 'done', api_key: 'sk-should-not-render' }]))
    expect(container.textContent).not.toContain('sk-should-not-render')
  })

  it('jumps to the answer that follows the reasoning block', () => {
    const scroll = vi.fn()
    const { container } = render(
      <div id="scope">
        <div data-variant="think">
          {traceElement(raw({ ...DOCUMENT, answer: { status: 'done', summary: 'answered' } }))}
        </div>
        <p data-test-answer>the answer</p>
      </div>,
    )
    const answer = container.querySelector('[data-test-answer]') as HTMLElement
    answer.scrollIntoView = scroll
    const link = container.querySelector('[data-rebar-answer] a') as HTMLAnchorElement
    link.click()
    expect(scroll).toHaveBeenCalledTimes(1)
  })
})

// @vitest-environment jsdom

/**
 * Copy-first Rebar answer & abstention cards, plus trace stage timings.
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  RebarAnswerCard,
  RebarAbstainCard,
  RebarTraceBody,
  DEFAULT_ABSTAIN_ACTIONS,
  describeAbstention,
  formatEngineMeta,
  formatSourceLabel,
  groundingMeta,
} from '../src/client/index.ts'

afterEach(cleanup)

describe('RebarAnswerCard', () => {
  it('formats file:line and domain.com provenance labels cleanly', () => {
    expect(formatSourceLabel({ ref: 'src/config.rs', line: 42 })).toBe('src/config.rs:42')
    expect(formatSourceLabel({ ref: 'src/config.rs:42', line: 42 })).toBe('src/config.rs:42')
    expect(formatSourceLabel({ ref: 'https://www.docs.rs/rebar/latest' })).toBe('docs.rs')
    expect(formatSourceLabel({ ref: 'src/config.rs', label: 'Custom label' })).toBe('Custom label')
  })

  it('maps NLI grounding verdicts and engine metadata', () => {
    expect(groundingMeta('entails')).toEqual({ label: 'Verified · Copy-Grounded', tone: 'ok' })
    expect(groundingMeta('unverified')).toEqual({ label: 'Unverified', tone: 'wait' })
    expect(groundingMeta('contradiction')).toEqual({ label: 'Contradiction blocked', tone: 'stop' })
    expect(formatEngineMeta(48, 'Local Rust')).toBe('48ms · Local Rust')
    expect(formatEngineMeta(12.4)).toBe('12ms')
    expect(formatEngineMeta(undefined, 'Local Rust')).toBe('Local Rust')
    expect(formatEngineMeta()).toBeUndefined()
  })

  it('renders lead, verbatim quote, clickable provenance pills, grounding badge and engine pill', () => {
    const onSelectSource = vi.fn()
    const { container } = render(
      <RebarAnswerCard
        lead="The default proxy port is 8791."
        quotes={[
          {
            text: 'export const DEFAULT_ORGAN_ORIGIN = "http://127.0.0.1:8791"',
            source: { ref: 'src/index.ts', line: 31, score: 0.94 },
          },
        ]}
        sources={[
          { ref: 'https://docs.rebar.dev/reference/ports' },
        ]}
        grounding="entails"
        latencyMs={48}
        engine="Local Rust"
        onSelectSource={onSelectSource}
      />,
    )

    expect(container.querySelector('[data-rebar-lead]')?.textContent).toBe('The default proxy port is 8791.')
    expect(container.querySelector('[data-rebar-quote] blockquote')?.textContent).toContain('DEFAULT_ORGAN_ORIGIN')

    const filePill = screen.getByRole('button', { name: /src\/index\.ts:31/ })
    expect(filePill.textContent).toContain('94%')
    fireEvent.click(filePill)
    expect(onSelectSource).toHaveBeenCalledWith({ ref: 'src/index.ts', line: 31, score: 0.94 })

    const webPill = screen.getByRole('link', { name: 'docs.rebar.dev' })
    expect(webPill.getAttribute('href')).toBe('https://docs.rebar.dev/reference/ports')
    expect(webPill.getAttribute('rel')).toBe('noreferrer noopener')

    const badge = container.querySelector('[data-rebar-grounding="entails"]')
    expect(badge?.textContent).toContain('Verified · Copy-Grounded')
    expect(badge?.getAttribute('data-tone')).toBe('ok')
    expect(container.querySelector('[data-rebar-engine]')?.textContent).toBe('48ms · Local Rust')
  })

  it('renders contradiction and unverified grounding states without linking unsafe URLs', () => {
    const { container } = render(
      <RebarAnswerCard
        lead="Candidate answer withheld."
        sources={[{ ref: 'javascript:alert(1)', label: 'evil' }]}
        grounding="contradiction"
        groundingDetail="Source line 14 states the opposite value."
      />,
    )

    expect(container.querySelector('a')).toBeNull()
    const badge = container.querySelector('[data-rebar-grounding="contradiction"]')
    expect(badge?.textContent).toContain('Contradiction blocked')
    expect(badge?.getAttribute('data-tone')).toBe('stop')
    expect(container.textContent).toContain('Source line 14 states the opposite value.')
  })
})

describe('RebarAbstainCard', () => {
  it('translates machine refusal codes into calm human-readable copy', () => {
    expect(describeAbstention('no_value').title).toBe('Not found in your files')
    expect(describeAbstention('tool_ambiguous').title).toBe('Multiple tools could handle this')
    expect(describeAbstention('no_tool').title).toBe('No local tool matches this request')
    expect(describeAbstention('contradiction').severity).toBe('stop')
  })

  it('offers 1-click recovery actions wired to onAction', () => {
    const onAction = vi.fn()
    render(<RebarAbstainCard code="no_value" onAction={onAction} />)

    expect(screen.getByText('Not found in your files')).toBeTruthy()
    for (const action of DEFAULT_ABSTAIN_ACTIONS) {
      const btn = screen.getByRole('button', { name: action.label })
      fireEvent.click(btn)
      expect(onAction).toHaveBeenCalledWith(action)
    }
    expect(onAction).toHaveBeenCalledTimes(DEFAULT_ABSTAIN_ACTIONS.length)
  })

  it('disables recovery actions when disabled or when no handler is provided', () => {
    render(<RebarAbstainCard code="tool_ambiguous" />)
    for (const action of DEFAULT_ABSTAIN_ACTIONS) {
      expect((screen.getByRole('button', { name: action.label }) as HTMLButtonElement).disabled).toBe(true)
    }
  })
})

describe('RebarTraceBody stage timings', () => {
  it('renders stage timings in the outline and total duration in the header', () => {
    const rawText = [
      '```rebar-trace',
      JSON.stringify({
        outline: [
          { label: 'Retrieve', status: 'done', ms: 12 },
          { label: 'Rerank', status: 'done', ms: 18 },
          { label: 'Extract', status: 'done', ms: 9 },
          { label: 'Verify', status: 'done', ms: 9 },
        ],
        events: [
          { step: 'retrieve', verdict: 'ok', ms: 12 },
          { step: 'rerank', verdict: 'ok', ms: 18 },
          { step: 'extract', verdict: 'ok', ms: 9 },
          { step: 'verify', verdict: 'ok', ms: 9 },
        ],
        ui: [],
      }),
      '```',
    ].join('\n')

    const factory = ((_name: string, props: { text: string }) => <span>{props.text}</span>) as never
    const useInput = ((selector: (state: { draft: string }) => unknown) => selector({ draft: '' })) as never
    const { container } = render(
      <RebarTraceBody
        {...({
          rawText,
          text: rawText,
          running: false,
          renderFactorySlot: factory,
          inputActions: undefined,
          useInput,
        } as unknown as Parameters<typeof RebarTraceBody>[0])}
      />,
    )

    expect(container.querySelector('[data-rebar-timing]')?.textContent).toBe('48ms')
    const outline = container.querySelector('[data-rebar-outline]')?.textContent ?? ''
    expect(outline).toContain('Retrieve')
    expect(outline).toContain('12ms')
    expect(outline).toContain('Rerank')
    expect(outline).toContain('18ms')
    expect(outline).toContain('Extract')
    expect(outline).toContain('Verify')
  })
})

describe('new card CSS invariants', () => {
  const clientDir = resolve(dirname(fileURLToPath(import.meta.url)), '../src/client')
  const readCss = (name: string): string => readFileSync(resolve(clientDir, name), 'utf8')

  it('uses zero gradients, zero opacity text ink, and fallback focus rings', () => {
    for (const file of ['RebarAnswerCard.module.css', 'RebarAbstainCard.module.css']) {
      const source = readCss(file)
      expect(source).not.toMatch(/gradient\s*\(/i)
      expect(source).not.toMatch(/\bopacity\s*:/)
      const outlines = [...source.matchAll(/outline:[^;]*;/g)].map(m => m[0])
      expect(outlines.length).toBeGreaterThan(0)
      for (const outline of outlines) {
        expect(outline).toMatch(/--dsw-focus-ring-color,/)
      }
    }
  })
})

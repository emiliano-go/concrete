// @vitest-environment jsdom

/**
 * An ask-back gate disappears the moment the person answers it: a button press
 * and a first typed character are both answers, and neither may be submitted
 * twice. Typing an answer word must still be dispatched by the composer - the
 * vanish only hides buttons, it never touches the draft.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useGateVanish } from '../src/client/gateState.ts'
import { RebarTraceBody } from '../src/client/RebarTraceBody.tsx'

afterEach(cleanup)

/** Probe that renders the hook's hidden flag and records each hide() result. */
function Probe({ gateKey, draft }: { gateKey: string; draft: string }) {
  const { hidden, hide } = useGateVanish(gateKey, draft)
  const [answers, setAnswers] = useState<string[]>([])
  return (
    <>
      <button type="button" onClick={() => { setAnswers(seen => [...seen, String(hide())]) }}>press</button>
      <output data-testid="hidden">{String(hidden)}</output>
      <output data-testid="answers">{answers.join(',')}</output>
    </>
  )
}

/** Composer stand-in: typing hides the gate, Enter still sends the typed word. */
function TypedComposer() {
  const [draft, setDraft] = useState('')
  const [sent, setSent] = useState('')
  const { hidden } = useGateVanish('1', draft)
  return (
    <>
      <input
        aria-label="composer"
        value={draft}
        onChange={(event) => { setDraft(event.target.value) }}
        onKeyDown={(event) => { if (event.key === 'Enter') setSent(draft) }}
      />
      {hidden ? null : <button type="button">Confirm</button>}
      <output data-testid="sent">{sent}</output>
    </>
  )
}

/** The answer words the gate and the offer vocabulary understand. */
const WORDS = ['confirm', 'decline', 'web', 'mistake']

describe('useGateVanish', () => {
  it('hides on the first press and refuses the second', () => {
    render(<Probe gateKey="1" draft="" />)
    fireEvent.click(screen.getByRole('button', { name: 'press' }))
    fireEvent.click(screen.getByRole('button', { name: 'press' }))
    expect(screen.getByTestId('hidden').textContent).toBe('true')
    expect(screen.getByTestId('answers').textContent).toBe('true,false')
  })

  it('hides on one typed character and stays hidden after it is cleared', () => {
    const { rerender } = render(<Probe gateKey="1" draft="" />)
    expect(screen.getByTestId('hidden').textContent).toBe('false')
    rerender(<Probe gateKey="1" draft="c" />)
    expect(screen.getByTestId('hidden').textContent).toBe('true')
    rerender(<Probe gateKey="1" draft="" />)
    expect(screen.getByTestId('hidden').textContent).toBe('true')
  })

  it('asks anew on the next Turn', () => {
    const { rerender } = render(<Probe gateKey="1" draft="c" />)
    expect(screen.getByTestId('hidden').textContent).toBe('true')
    rerender(<Probe gateKey="2" draft="" />)
    expect(screen.getByTestId('hidden').textContent).toBe('false')
  })
})

describe('typed answers', () => {
  for (const word of WORDS) {
    it(`hides the gate but still dispatches "${word}"`, () => {
      render(<TypedComposer />)
      const composer = screen.getByLabelText('composer')
      fireEvent.change(composer, { target: { value: word } })
      expect(screen.queryByRole('button', { name: 'Confirm' })).toBeNull()
      fireEvent.keyDown(composer, { key: 'Enter' })
      expect(screen.getByTestId('sent').textContent).toBe(word)
    })
  }
})

/** A REBAR reasoning body whose trace carries two ask-back buttons. */
function traceBody(draft: string, actions: { setDraft: (text: string) => void; submit: () => void }) {
  const raw = [
    '```rebar-trace',
    JSON.stringify({
      events: [{ step: 'gate', verdict: 'pending_confirm' }],
      ui: [
        { kind: 'button', label: 'Confirm', send: 'confirm' },
        { kind: 'button', label: 'Decline', send: 'decline' },
      ],
    }),
    '```',
  ].join('\n')
  return (
    <RebarTraceBody {...({
      rawText: raw,
      text: raw,
      running: false,
      renderFactorySlot: (() => null) as never,
      inputActions: actions as never,
      useInput: ((selector: (state: { draft: string }) => unknown) => selector({ draft })) as never,
    } as unknown as Parameters<typeof RebarTraceBody>[0])} />
  )
}

describe('the trace offer buttons', () => {
  it('all disappear on one press, which submits once', () => {
    const actions = { setDraft: vi.fn(), submit: vi.fn() }
    render(traceBody('', actions))
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Decline' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))
    expect(screen.queryByRole('button', { name: 'Confirm' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Decline' })).toBeNull()
    expect(actions.setDraft).toHaveBeenCalledOnce()
    expect(actions.setDraft).toHaveBeenCalledWith('confirm')
    expect(actions.submit).toHaveBeenCalledOnce()
  })

  it('all disappear on the first typed character', () => {
    render(traceBody('c', { setDraft: vi.fn(), submit: vi.fn() }))
    expect(screen.queryByRole('button')).toBeNull()
  })
})

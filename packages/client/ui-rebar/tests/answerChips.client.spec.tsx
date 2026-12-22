// @vitest-environment jsdom

/**
 * Next chips under an answer. A chip is an offer: pressing it writes the
 * exact text into the composer and submits it as a normal visible message.
 * The handoff chip sends the full prompt, never just its label, and the
 * hint says what that send contains.
 */
import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  AnswerChips,
  HANDOFF_HINT,
  answerChipGroups,
  chipSend,
  type AnswerChipAction,
} from '../src/client/AnswerChips.tsx'

afterEach(cleanup)

const NEXT: AnswerChipAction = { kind: 'next', label: 'Search the web', send: 'web' }
const HANDOFF: AnswerChipAction = {
  kind: 'handoff',
  label: 'Explain with a model',
  send: 'short fallback',
  prompt: 'Explain this using the evidence.\n\nQuestion: why?',
  detail: 'Sends the question and the evidence.',
}
const MALFORMED: AnswerChipAction[] = [
  { kind: 'next', label: 'No send' },
  { kind: 'next', label: '', send: 'web' },
  { kind: 'cite', label: 'a.md', path: 'a.md' },
  { kind: 'handoff', label: 'Empty prompt', send: '   ' },
]

function actions() {
  return { setDraft: vi.fn(), submit: vi.fn() }
}

describe('answer chips', () => {
  it('splits next from handoff and drops unusable entries', () => {
    const groups = answerChipGroups([NEXT, HANDOFF, ...MALFORMED])
    expect(groups.next).toEqual([NEXT])
    expect(groups.handoff).toEqual([HANDOFF])
  })

  it('sends a handoff its prompt, not its label', () => {
    expect(chipSend(HANDOFF)).toBe(HANDOFF.prompt)
    expect(chipSend(NEXT)).toBe('web')
    expect(chipSend(MALFORMED[0]!)).toBeUndefined()
  })

  it('submits a next chip as a normal visible message', () => {
    const input = actions()
    const { getByText } = render(<AnswerChips ui={[NEXT]} inputActions={input as never} />)
    fireEvent.click(getByText('Search the web'))
    expect(input.setDraft).toHaveBeenCalledWith('web')
    expect(input.submit).toHaveBeenCalledWith()
  })

  it('submits the handoff prompt and says what it sends', () => {
    const input = actions()
    const { getByText } = render(<AnswerChips ui={[HANDOFF]} inputActions={input as never} />)
    expect(getByText('Sends the question and the evidence.')).toBeTruthy()
    fireEvent.click(getByText('Explain with a model'))
    expect(input.setDraft).toHaveBeenCalledWith(HANDOFF.prompt)
    expect(input.submit).toHaveBeenCalledWith()
  })

  it('falls back to the built-in handoff hint', () => {
    const bare = { kind: 'handoff', label: 'Explain', prompt: 'prompt' }
    const { getByText } = render(<AnswerChips ui={[bare]} inputActions={actions() as never} />)
    expect(getByText(HANDOFF_HINT)).toBeTruthy()
  })

  it('keeps the chips visible but inert without a composer', () => {
    const { getByText } = render(<AnswerChips ui={[NEXT]} inputActions={undefined} />)
    expect((getByText('Search the web') as HTMLButtonElement).disabled).toBe(true)
  })

  it('renders nothing when there is nothing to offer', () => {
    const { container } = render(<AnswerChips ui={MALFORMED} inputActions={actions() as never} />)
    expect(container.innerHTML).toBe('')
  })
})

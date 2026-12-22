// @vitest-environment jsdom

/**
 * Silent background action chips under an answer. Clicking a chip sends the
 * follow-up directly to `POST /v1/chat/completions` without posting a visible
 * user message bubble into the chat, shows an inline spinner while running,
 * and renders the returned continuation cleanly inline underneath the chips.
 */
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  AnswerChips,
  HANDOFF_HINT,
  answerChipGroups,
  chipSend,
  type AnswerChipAction,
} from '../src/client/AnswerChips.tsx'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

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

  it('runs a next chip silently in the background and renders inline continuation', async () => {
    const input = actions()
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({ choices: [{ message: { content: 'Top web result: Rebar docs.' } }] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )

    const { getByText } = render(<AnswerChips ui={[NEXT]} inputActions={input as never} />)
    fireEvent.click(getByText('Search the web'))

    expect(input.setDraft).not.toHaveBeenCalled()
    expect(input.submit).not.toHaveBeenCalled()

    await waitFor(() => {
      expect(getByText('Top web result: Rebar docs.')).toBeTruthy()
    })
    expect(fetchMock).toHaveBeenCalledWith(
      '/v1/chat/completions',
      expect.objectContaining({ method: 'POST' }),
    )
  })

  it('runs a handoff chip silently with its full prompt and displays its hint', async () => {
    const input = actions()
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({ choices: [{ message: { content: 'Detailed explanation.' } }] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )

    const { getByText } = render(<AnswerChips ui={[HANDOFF]} inputActions={input as never} />)
    expect(getByText('Sends the question and the evidence.')).toBeTruthy()
    fireEvent.click(getByText('Explain with a model'))

    expect(input.setDraft).not.toHaveBeenCalled()
    expect(input.submit).not.toHaveBeenCalled()

    await waitFor(() => {
      expect(getByText('Detailed explanation.')).toBeTruthy()
    })
    const init = fetchMock.mock.calls[0]?.[1]
    const sent = JSON.parse(String(init?.body ?? '{}')) as { messages?: Array<{ content?: string }> }
    expect(sent.messages?.[0]?.content).toBe(HANDOFF.prompt)
  })

  it('falls back to the built-in handoff hint', () => {
    const bare = { kind: 'handoff', label: 'Explain', prompt: 'prompt' }
    const { getByText } = render(<AnswerChips ui={[bare]} inputActions={actions() as never} />)
    expect(getByText(HANDOFF_HINT)).toBeTruthy()
  })

  it('works even without a composer since chips run directly against the API', () => {
    const { getByText } = render(<AnswerChips ui={[NEXT]} inputActions={undefined} />)
    expect((getByText('Search the web') as HTMLButtonElement).disabled).toBe(false)
  })

  it('renders nothing when there is nothing to offer', () => {
    const { container } = render(<AnswerChips ui={MALFORMED} inputActions={actions() as never} />)
    expect(container.innerHTML).toBe('')
  })
})

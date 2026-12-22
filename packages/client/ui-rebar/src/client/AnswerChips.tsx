/**
 * The chips under an answer: a contextual follow-up, and the explicit
 * 1-click handoff to a generative model.
 *
 * A chip is an offer, never a call: nothing here runs until the person
 * presses it. The handoff chip sends the prompt the answer card already
 * showed - the question plus the selected evidence - and it is submitted as
 * an ordinary visible message, not as a hidden gate answer, so the turn it
 * starts stays in the transcript like any other.
 */
import type { InputActions } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { ReactElement } from 'react'
import css from './RebarTrace.module.css'

/** One chip as the trace's `ui` list carries it. */
export interface AnswerChipAction {
  readonly kind?: string
  readonly label?: string
  readonly send?: string
  readonly detail?: string
  readonly prompt?: string
  readonly [key: string]: unknown
}

/** The chips of one answer, split by what pressing one does. */
export interface AnswerChipGroups {
  readonly next: readonly AnswerChipAction[]
  readonly handoff: readonly AnswerChipAction[]
}

/** The text a press would send: a handoff sends its full prompt. */
export function chipSend(entry: AnswerChipAction): string | undefined {
  const value = entry.kind === 'handoff' ? (entry.prompt ?? entry.send) : entry.send
  return typeof value === 'string' && value.trim() !== '' ? value : undefined
}

/** Usable chips only: a kind, a label and something to send. */
export function answerChipGroups(ui: readonly AnswerChipAction[]): AnswerChipGroups {
  const usable = (entry: AnswerChipAction): boolean =>
    (entry.kind === 'next' || entry.kind === 'handoff')
    && typeof entry.label === 'string' && entry.label !== ''
    && chipSend(entry) !== undefined
  return {
    next: ui.filter(entry => entry.kind === 'next' && usable(entry)),
    handoff: ui.filter(entry => entry.kind === 'handoff' && usable(entry)),
  }
}

/** The default explanation of what a handoff does, when the trace sends none. */
export const HANDOFF_HINT =
  'Sends your question and the selected evidence to a generative model.'

export function AnswerChips({ ui, inputActions }: {
  ui: readonly AnswerChipAction[]
  inputActions: InputActions | undefined
}) {
  const { next, handoff } = answerChipGroups(ui)
  if (next.length === 0 && handoff.length === 0) return undefined
  const press = (entry: AnswerChipAction): void => {
    const send = chipSend(entry)
    if (inputActions === undefined || send === undefined) return
    inputActions.setDraft(send)
    inputActions.submit()
  }
  const chip = (entry: AnswerChipAction, kind: 'next' | 'handoff'): ReactElement => (
    <button
      key={`${kind}-${entry.label ?? ''}`}
      type="button"
      className={kind === 'handoff' ? css.handoffChip : css.nextChip}
      data-chip={kind}
      disabled={inputActions === undefined}
      title={typeof entry.detail === 'string' ? entry.detail : undefined}
      onClick={() => { press(entry) }}
    >{entry.label}</button>
  )
  const hint = handoff.length === 0
    ? undefined
    : (typeof handoff[0]?.detail === 'string' && handoff[0].detail !== ''
      ? handoff[0].detail
      : HANDOFF_HINT)
  return (
    <div className={css.next} data-rebar-next>
      <span className={css.nextLabel}>Next</span>
      {next.map(entry => chip(entry, 'next'))}
      {handoff.map(entry => chip(entry, 'handoff'))}
      {hint === undefined ? undefined : <span className={css.handoffHint}>{hint}</span>}
    </div>
  )
}

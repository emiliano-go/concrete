/**
 * Silent background action chips under an answer: clicking a chip runs the
 * follow-up directly against `POST /v1/chat/completions` with an inline
 * spinner on the clicked button and renders the continuation cleanly inline
 * right underneath the card — without posting a visible user message bubble
 * into the chat transcript.
 */
import { memo, useCallback, useState, type ReactElement } from 'react'
import type { InputActions } from '@deepseek-ai/dsh-client-ui-conversation/client'
import { ORGAN_ORIGIN, ORGAN_UI_HEADERS } from './organ.ts'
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

/** One inline continuation returned by a silent background chip click. */
export interface ChipContinuation {
  readonly id: string
  readonly label: string
  readonly content: string
  readonly error?: string | undefined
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
  'Sends your question and evidence to a model — nothing runs until you click.'

/** Send a chip follow-up silently to `/v1/chat/completions` and return the reply text. */
export async function runSilentChip(send: string, signal?: AbortSignal): Promise<string> {
  const response = await fetch(`${ORGAN_ORIGIN}/v1/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...ORGAN_UI_HEADERS,
    },
    body: JSON.stringify({
      model: 'rebar-local',
      messages: [{ role: 'user', content: send }],
      stream: false,
    }),
    ...(signal === undefined ? {} : { signal }),
  })
  if (!response.ok) {
    throw new Error(`Request failed (HTTP ${response.status})`)
  }
  const body = await response.json() as {
    readonly choices?: ReadonlyArray<{
      readonly message?: { readonly content?: unknown }
    }>
  }
  const content = body.choices?.[0]?.message?.content
  return typeof content === 'string' && content.trim() !== ''
    ? content.trim()
    : 'Done.'
}

interface ChipButtonProps {
  readonly chipKey: string
  readonly entry: AnswerChipAction
  readonly kind: 'next' | 'handoff'
  readonly busy: boolean
  readonly disabled: boolean
  readonly onPress: (chipKey: string, entry: AnswerChipAction) => void
}

const ChipButton = memo(function ChipButton({
  chipKey,
  entry,
  kind,
  busy,
  disabled,
  onPress,
}: ChipButtonProps): ReactElement {
  const handleClick = useCallback(() => {
    onPress(chipKey, entry)
  }, [chipKey, entry, onPress])

  return (
    <button
      type="button"
      className={kind === 'handoff' ? css.handoffChip : css.nextChip}
      data-chip={kind}
      aria-busy={busy}
      disabled={disabled}
      title={typeof entry.detail === 'string' ? entry.detail : undefined}
      onClick={handleClick}
    >
      {busy ? <span className={css.chipSpinner} aria-hidden="true" /> : null}
      {entry.label}
    </button>
  )
})

export function AnswerChips({ ui }: {
  ui: readonly AnswerChipAction[]
  inputActions?: InputActions | undefined
}) {
  const { next, handoff } = answerChipGroups(ui)
  const [pendingKey, setPendingKey] = useState<string | null>(null)
  const [continuations, setContinuations] = useState<readonly ChipContinuation[]>([])

  const press = useCallback((chipKey: string, entry: AnswerChipAction) => {
    const send = chipSend(entry)
    if (send === undefined || pendingKey !== null) return
    const label = entry.label ?? send
    setPendingKey(chipKey)
    void runSilentChip(send)
      .then((content) => {
        setContinuations(prev => [...prev, { id: `${chipKey}-${prev.length}`, label, content }])
      })
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : 'Request failed'
        setContinuations(prev => [...prev, { id: `${chipKey}-${prev.length}`, label, content: '', error: message }])
      })
      .finally(() => {
        setPendingKey(null)
      })
  }, [pendingKey])

  if (next.length === 0 && handoff.length === 0) return undefined

  const hint = handoff.length === 0
    ? undefined
    : (typeof handoff[0]?.detail === 'string' && handoff[0].detail !== ''
      ? handoff[0].detail
      : HANDOFF_HINT)

  return (
    <div className={css.next} data-rebar-next>
      <span className={css.nextLabel}>Next</span>
      {next.map((entry) => {
        const key = `next-${entry.label ?? ''}`
        return (
          <ChipButton
            key={key}
            chipKey={key}
            entry={entry}
            kind="next"
            busy={pendingKey === key}
            disabled={pendingKey !== null}
            onPress={press}
          />
        )
      })}
      {handoff.map((entry) => {
        const key = `handoff-${entry.label ?? ''}`
        return (
          <ChipButton
            key={key}
            chipKey={key}
            entry={entry}
            kind="handoff"
            busy={pendingKey === key}
            disabled={pendingKey !== null}
            onPress={press}
          />
        )
      })}
      {hint === undefined ? undefined : <span className={css.handoffHint}>{hint}</span>}
      {continuations.length === 0 ? null : (
        <div className={css.continuationList} data-rebar-continuations>
          {continuations.map(item => (
            <div key={item.id} className={css.continuation} data-rebar-continuation>
              <span className={css.continuationHead}>{item.label}</span>
              {item.error === undefined
                ? <p className={css.continuationBody}>{item.content}</p>
                : <p className={css.continuationError}>{item.error}</p>}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

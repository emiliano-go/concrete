/**
 * The way into the pages.
 *
 * One chip in the composer opens the page layer. While it is mounted it also
 * hands the composer's editor to those pages, which is how a tool page can put
 * the phrase it suggests into the box without reaching across slots.
 */
import { useEffect } from 'react'
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
// Type-only: pulls the ui-conversation SlotMap merge for the input.left seat
// and the `inputActions` it shares.
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import { openPage } from './pagesRoute.ts'
import { registerDraftSink } from './pagesBridge.ts'
import css from './RebarPagesChip.module.css'

/** Full props of the composer's pages chip. */
export type RebarPagesChipProps = PropsRuntime<'conversation.input.left'>

/**
 * Offer the page layer from the composer, and lend it the editor.
 * @param props - the session's stable input actions.
 * @returns the chip.
 */
export function RebarPagesChip({ inputActions }: RebarPagesChipProps) {
  useEffect(() => {
    if (inputActions === undefined) return undefined
    return registerDraftSink((text) => { inputActions.setDraft(text) })
  }, [inputActions])

  return (
    <button
      type="button"
      className={css.chip}
      title="Open rebar's pages"
      aria-label="Open rebar's pages"
      onClick={() => { openPage({ kind: 'hub' }) }}
    >
      <span className={css.dot} aria-hidden="true" />
      Pages
    </button>
  )
}

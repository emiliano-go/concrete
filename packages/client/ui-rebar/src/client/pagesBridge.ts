/**
 * Lets a page hand a phrase to the composer.
 *
 * The pages render above the frame, so they do not receive the composer's own
 * actions. The composer's tools chip registers a sink here on mount instead of
 * the page reaching across slots, and a page that has no sink simply copies the
 * phrase to the clipboard instead.
 */

/** What a page needs from the composer: put this text in the editor. */
export type DraftSink = (text: string) => void

let sink: DraftSink | null = null

/**
 * Offer the composer's editor to the pages.
 * @param next - the setter to call, or null to withdraw.
 * @returns a function that withdraws this sink if it is still the active one.
 */
export function registerDraftSink(next: DraftSink | null): () => void {
  sink = next
  return () => {
    if (sink === next) sink = null
  }
}

/**
 * Put a phrase in the composer without submitting it.
 * @param text - the phrase a person would say.
 * @returns whether the composer took it.
 */
export function sendDraft(text: string): boolean {
  if (sink === null) return false
  sink(text)
  return true
}

/**
 * The organ's own records, read straight from loopback.
 *
 * Meetings belong to the rebar organ rather than to the harness, so the overview
 * asks the organ directly. The read is one GET of a read-only endpoint: nothing
 * here writes, and a page that cannot reach the organ says so rather than
 * drawing an empty day.
 */

/** Where the organ answers on this machine. */
const ORGAN = 'http://127.0.0.1:8791'

/** How long the organ is given before the page gives up on it. */
const PATIENCE_MS = 4000

/**
 * A signal that gives up after a few seconds.
 * @param given - a caller's own signal, which wins when it is there.
 * @returns the signal to pass to the read.
 */
function patience(given?: AbortSignal): AbortSignal | undefined {
  if (given !== undefined) return given
  if (typeof AbortSignal.timeout !== 'function') return undefined
  return AbortSignal.timeout(PATIENCE_MS)
}

/**
 * Read the meetings the organ holds.
 * @param signal - optional caller signal.
 * @returns the meeting rows, or none when the organ has no table for them.
 */
export async function readMeetings(signal?: AbortSignal): Promise<readonly unknown[]> {
  const timer = patience(signal)
  const response = await fetch(`${ORGAN}/v1/rebar/records`, timer === undefined ? undefined : { signal: timer })
  if (!response.ok) throw new Error(`the organ answered http ${response.status}`)
  const body = await response.json() as {
    readonly tools?: Record<string, { readonly records?: unknown }>
  }
  const records = body.tools?.['meetings']?.records
  return Array.isArray(records) ? records : []
}

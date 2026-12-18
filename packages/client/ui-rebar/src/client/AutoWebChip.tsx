/**
 * Auto-web switch for the composer tool row, right of the access-mode and
 * plan chips: when it is on, a request that neither routing nor the decoder
 * could place leaves for the read-only web search instead of a dead-end
 * refusal.
 *
 * The switch writes the setting straight to the organ's settings endpoint.
 * It never submits a chat turn, so flipping it cannot post an "autoweb on"
 * message into the conversation or wait on a model reply.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { ORGAN_ORIGIN, ORGAN_UI_HEADERS } from './organ.ts'
import css from './AutoWebChip.module.css'

/** Last known state, so a reload shows the switch it left in place. */
const KEY = 'dsh.rebar.autoweb'

const ENDPOINT = `${ORGAN_ORIGIN}/v1/rebar/settings/autoweb`

/** @returns the locally remembered switch state (off when unreadable). */
function readLocal(): boolean {
  try {
    return window.localStorage.getItem(KEY) === '1'
  } catch {
    return false
  }
}

/**
 * Toggle the last-resort web search from the composer.
 * @returns the switch chip.
 */
export function AutoWebChip() {
  const [on, setOn] = useState(readLocal)
  // A ref, not state: two clicks in one tick both see the same rendered
  // state, so a state guard would post twice and let the answers race.
  const busy = useRef(false)

  const remember = useCallback((next: boolean) => {
    setOn(next)
    try {
      window.localStorage.setItem(KEY, next ? '1' : '0')
    } catch {
      // storage refused: the optimistic state still shows the intent
    }
  }, [])

  useEffect(() => {
    let alive = true
    void (async () => {
      try {
        const response = await fetch(ENDPOINT, {
          cache: 'no-store',
          headers: ORGAN_UI_HEADERS,
        })
        if (!response.ok) return
        const data = await response.json() as { auto_web?: unknown }
        if (alive && typeof data.auto_web === 'boolean') remember(data.auto_web)
      } catch {
        // the local value stays in place when the organ is unreachable
      }
    })()
    return () => { alive = false }
  }, [remember])

  const toggle = useCallback(() => {
    if (busy.current) return
    busy.current = true
    const next = !on
    remember(next)
    void (async () => {
      try {
        const response = await fetch(ENDPOINT, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...ORGAN_UI_HEADERS },
          body: JSON.stringify({ on: next }),
        })
        if (!response.ok) throw new Error(`http ${response.status}`)
        const data = await response.json() as { auto_web?: unknown }
        if (typeof data.auto_web === 'boolean') remember(data.auto_web)
      } catch {
        remember(!next)
      } finally {
        busy.current = false
      }
    })()
  }, [on, remember])

  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label="Web on miss"
      title={on
        ? 'Web on miss: on - unmatched questions are looked up on the web as a last resort'
        : 'Web on miss: off - unmatched requests stay refusals'}
      className={on ? `${css.chip} ${css.chipOn}` : css.chip}
      onClick={toggle}
    >
      <span className={css.label}>Web</span>
      <span className={on ? `${css.track} ${css.trackOn}` : css.track} aria-hidden>
        <span className={on ? `${css.knob} ${css.knobOn}` : css.knob} />
      </span>
    </button>
  )
}

/**
 * Display preferences, kept in the browser.
 *
 * None of these reach the model: they decide what this browser draws, not what
 * the organ stores. The composer chip and the page that switches it are mounted
 * at the same time, so a write announces itself on the window and both sides
 * re-read, instead of one of them showing a state the other already left.
 */
import { useCallback, useEffect, useState } from 'react'

/**
 * The composer tool picker. Off by default: rebar is language first, so a
 * request typed plainly already routes, and a list of shipped phrases is a
 * browsing aid rather than the way in.
 */
export const TOOL_PICKER = 'dsh.rebar.toolpicker'

/**
 * The pipeline builder in the composer. Off by default, so the chat input is
 * exactly the chat input until someone asks for the builder; the chip that
 * turns it on rides the composer's own control row.
 */
export const PIPELINE_MODE = 'dsh.rebar.pipeline'

/** Fired on the window when a preference is written, carrying its key. */
const CHANGED = 'rebar:pref'

/**
 * Read one preference.
 * @param key - the stored key.
 * @param fallback - the answer when nothing is stored or storage is refused.
 * @returns the stored value.
 */
export function readPref(key: string, fallback: boolean): boolean {
  try {
    const raw = window.localStorage.getItem(key)
    if (raw === null) return fallback
    return raw === '1'
  } catch {
    return fallback
  }
}

/**
 * Write one preference and tell the other mounted surfaces.
 * @param key - the stored key.
 * @param value - what to store.
 */
export function writePref(key: string, value: boolean): void {
  try {
    window.localStorage.setItem(key, value ? '1' : '0')
  } catch {
    // storage refused: the surface still shows the new state for this session
  }
  window.dispatchEvent(new CustomEvent(CHANGED, { detail: key }))
}

/**
 * One preference as component state.
 * @param key - the stored key.
 * @param fallback - the answer when nothing is stored.
 * @returns the current value, and a setter that stores and broadcasts it.
 */
export function usePref(key: string, fallback: boolean): readonly [boolean, (next: boolean) => void] {
  const [value, setValue] = useState(() => readPref(key, fallback))
  useEffect(() => {
    const onChange = (event: Event): void => {
      if (event instanceof CustomEvent && event.detail !== key) return
      setValue(readPref(key, fallback))
    }
    window.addEventListener(CHANGED, onChange)
    return () => { window.removeEventListener(CHANGED, onChange) }
  }, [key, fallback])
  const set = useCallback((next: boolean) => {
    writePref(key, next)
    setValue(next)
  }, [key])
  return [value, set] as const
}

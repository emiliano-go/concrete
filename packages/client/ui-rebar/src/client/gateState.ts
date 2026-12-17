/**
 * Spend state shared by the ask-back buttons: a gate is answered as soon as the
 * person presses one of its buttons or types anything into the composer, and an
 * answered gate must not be offered - or submitted - twice.
 *
 * The Turn is the key. A new Turn asks anew, while a Turn already answered
 * stays answered after the composer clears the text it just submitted.
 */
import { useCallback, useEffect, useRef, useState } from 'react'

/** What one gate's buttons need to know: whether to stay hidden, and the one-way hide. */
export interface GateVanish {
  /** True once this Turn's gate was pressed or typed over. */
  readonly hidden: boolean
  /**
   * Hide this Turn's buttons and report whether this was the first answer.
   * @returns false when the same gate was already answered, so a second press
   * cannot submit twice.
   */
  readonly hide: () => boolean
}

/**
 * Track whether one Turn's gate is spent.
 * @param key - stable identity of the Turn that owns the gate.
 * @param draft - the composer text; any nonempty value is an answer in words.
 * @returns the hidden flag and the one-way hide action.
 */
export function useGateVanish(key: string, draft: string): GateVanish {
  const [answered, setAnswered] = useState('')
  const [typed, setTyped] = useState('')
  const pressed = useRef('')
  useEffect(() => {
    if (draft !== '') setTyped(key)
  }, [draft, key])
  const hide = useCallback(() => {
    if (pressed.current === key) return false
    pressed.current = key
    setAnswered(key)
    return true
  }, [key])
  return { hidden: answered === key || typed === key, hide }
}

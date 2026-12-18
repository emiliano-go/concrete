/**
 * Gate buttons in the Turn footer: the model's pending change needs one bare
 * "confirm", and asking a person to type that word to approve something they
 * just asked for is a trap - the buttons exist in the trace already, but they
 * render inside the reasoning body, which stays collapsed until opened. A gate
 * nobody opens is a gate nobody presses.
 *
 * This reads the last few chat nodes of the Turn for a ```rebar-trace fence
 * that carries a button affordance, then offers the same two answers under the
 * message that asked, where they are always in view. It owns no truth: it
 * submits exactly the text the model put in `send`, so a typed "confirm" and a
 * pressed Confirm are the same request.
 */
import { useCallback } from 'react'
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
// Type-only: pulls the ui-conversation SessionStandardProps merge (inputActions)
// and the ui-chat SessionStandardProps merge (useChat).
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-chat/client'
import { useGateVanish } from './gateState.ts'
import { gateAnswerIn, markGateAnswer } from './gateAnswer.ts'
import css from './GateChip.module.css'

/** Full props of the Turn-footer gate chip. */
export type GateChipProps = PropsRuntime<'conversation.chat.turnTail'>

/** The model's fenced trace, wherever it sits inside a node. */
const FENCE = /```rebar-trace[^\n]*\n([\s\S]*?)```/

/** How many trailing nodes to inspect: a gate is always the newest turn. */
const WINDOW = 6

/**
 * The gate as the answer states it. The trace fence lives in the reasoning
 * channel, and a profile that shows no reasoning never hands it to the page,
 * so the sentence the model puts in the answer is the signal that survives.
 * Only the last two nodes are read: after a confirmation the ask is older than
 * that, which is what keeps a spent gate from offering itself again.
 */
const GATE_ASK = /to go ahead, or \*\*decline\*\* to cancel/

/** One answer the model offered, as it will be sent. */
interface Gate {
  readonly label: string
  readonly send: string
}

/**
 * Read the gate affordances out of one serialised chat node.
 * @param node - a chat node, inspected as text so its shape need not be known.
 * @returns the button affordances, or an empty list.
 */
function gatesOf(node: unknown): Gate[] {
  const fence = FENCE.exec(JSON.stringify(node))
  if (fence === null || fence[1] === undefined) return []
  // the fence body survives serialisation with escaped newlines and quotes
  const body = fence[1].replace(/\\n/g, '\n').replace(/\\"/g, '"').replace(/\\\\/g, '\\')
  const start = body.indexOf('{"events"')
  const end = body.lastIndexOf('}')
  if (start < 0 || end <= start) return []
  let payload: unknown
  try {
    payload = JSON.parse(body.slice(start, end + 1))
  } catch {
    return []
  }
  const ui = (payload as { ui?: unknown }).ui
  if (!Array.isArray(ui)) return []
  const gates: Gate[] = []
  for (const item of ui) {
    const entry = item as { kind?: unknown; label?: unknown; send?: unknown }
    if (entry.kind !== 'button' || typeof entry.send !== 'string') continue
    gates.push({ label: typeof entry.label === 'string' ? entry.label : entry.send, send: entry.send })
  }
  return gates
}

/**
 * The Turn a chat node belongs to, read through its placement.
 * @param node - a chat node, inspected as text so its shape need not be known.
 * @returns the Turn number, or undefined for a node outside any Turn.
 */
function turnOf(node: unknown): number | undefined {
  const location = (node as { location?: { turn?: { turn?: number } } }).location
  return location?.turn?.turn
}

/**
 * Offer the model's own gate answers under the Turn that asked.
 * @param props - the Turn being decorated, the session's input actions, and its chat selector.
 * @returns the gate buttons, or null when this Turn asks nothing.
 */
export function GateChip({ turn, sessionId, inputActions, useChat, useInput }: GateChipProps) {
  const gate = useChat((snapshot) => {
    const seen: unknown[] = []
    for (const node of snapshot.nodes.values()) {
      if (turnOf(node) === turn.turn) seen.push(node)
    }
    // The answer row survives a reload and a session switch; the chip's own
    // spent state does not, so an answered gate must read as answered here.
    if (seen.some(gateAnswerIn)) return ''
    for (let i = seen.length - 1; i >= Math.max(0, seen.length - WINDOW); i -= 1) {
      for (const found of gatesOf(seen[i])) return `${found.label}|${found.send}`
    }
    for (let i = seen.length - 1; i >= Math.max(0, seen.length - 2); i -= 1) {
      if (GATE_ASK.test(JSON.stringify(seen[i]))) return 'Confirm|confirm'
    }
    return ''
  })
  const draft = useInput(state => state.draft)
  // Turns are numbered per Session, so the Session is part of a gate's identity.
  const { hidden, hide } = useGateVanish(`${String(sessionId)}:${String(turn.turn)}`, draft)
  const press = useCallback((send: string) => {
    if (inputActions === undefined || !hide()) return
    inputActions.setDraft(send)
    queueMicrotask(() => { inputActions.submit({ gateAnswer: true, hidden: markGateAnswer }) })
  }, [hide, inputActions])

  if (gate === '' || hidden) return null
  const parts = gate.split('|')
  const send = parts[1] ?? ''
  const label = parts[0] ?? send
  const blocked = inputActions === undefined
  return (
    <span className={css.root} role="group" aria-label="Pending approval" data-rebar-gate>
      <button
        type="button"
        className={css.primary}
        disabled={blocked}
        title={blocked ? 'The composer is not ready for an answer yet' : undefined}
        onClick={() => { press(send) }}
      >{label}</button>
      <button
        type="button"
        className={css.muted}
        disabled={blocked}
        title={blocked ? 'The composer is not ready for an answer yet' : undefined}
        onClick={() => { press('decline') }}
      >Decline</button>
    </span>
  )
}

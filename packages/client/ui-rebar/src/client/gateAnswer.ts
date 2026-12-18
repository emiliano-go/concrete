/**
 * Keep the Chat row of a gate answer out of the transcript.
 *
 * A gate button has to send the model's own answer text ("confirm") as an
 * ordinary user message: the engine resolves the pending operation from that
 * message, and the harness has no out-of-band gate channel. The message is
 * therefore real and durable, but it is not something the person wrote, so it
 * should not read as a chat bubble.
 *
 * Two records identify such a message, and this Definition accepts either:
 * the submission carries the gate marker to the Host, which records it on the
 * durable message source (`source.gateAnswer`), so every browser hides the row;
 * and this browser also remembers the Host request identities it sent, which
 * covers messages written before the Host marker existed. The marker is read
 * from the Session log, so a reloaded Session suppresses the same rows while a
 * person's own "confirm" message stays visible.
 */
import type { ConversationNodeDefinition } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { MessageSource } from '@deepseek-ai/dsh-llm'

/**
 * Where this browser remembers gate answers.
 *
 * The identity is durable (it rides the message as `source.rpcId`), but a page
 * that predates the Host marker has no marker to read back: a reload would
 * forget the answer and draw the synthetic row again. Persisting the
 * identities keeps those older rows hidden across reloads in the same browser;
 * another browser still shows them, which is the safe fallback. New answers do
 * not depend on this store, because their durable source carries the marker.
 */
const STORAGE_KEY = 'dsh.rebar.gateAnswers'

/** How many identities to keep: old answers are read once and never needed again. */
const KEEP = 200

/**
 * The browser storage that survives a reload, when this environment has one.
 * Access can throw when storage is disabled, so both the lookup and the use
 * are guarded; the in-memory set keeps working without it.
 */
function storage(): Storage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage
  } catch {
    return undefined
  }
}

/** Identities remembered by an earlier page load. */
function stored(): string[] {
  const store = storage()
  if (store === undefined) return []
  try {
    const raw = store.getItem(STORAGE_KEY)
    if (raw === null) return []
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string').slice(-KEEP) : []
  } catch {
    return []
  }
}

/** Host request identities of gate answers sent from this browser. */
const gateAnswers = new Set<string>(stored())

/**
 * Remember one gate answer's Host request identity.
 * @param requestId - the identity the durable user message records as `source.rpcId`.
 */
export function markGateAnswer(requestId: string): void {
  gateAnswers.add(requestId)
  const store = storage()
  if (store === undefined) return
  try {
    store.setItem(STORAGE_KEY, JSON.stringify([...gateAnswers].slice(-KEEP)))
  } catch {
    // A full or disabled storage is not a reason to draw the row: this page still hides it.
  }
}

/**
 * Whether one rendered Chat node carries a gate answer.
 *
 * A Turn's footer gate is mounted again after a session switch or a reload,
 * so its own component state cannot be the only record that it was answered:
 * the durable answer row is. Chat view nodes are not this module's contract,
 * so the record is read from their JSON, the same way the gate chip reads
 * trace affordances. Either record counts: the Host marker on the source, or a
 * request identity this browser sent before the marker existed.
 * @param node - any Chat view node.
 * @returns true when the node records a gate answer.
 */
export function gateAnswerIn(node: unknown): boolean {
  let text: string
  try {
    text = JSON.stringify(node) ?? ''
  } catch {
    return false
  }
  if (/"gateAnswer":true/u.test(text)) return true
  if (gateAnswers.size === 0) return false
  for (const match of text.matchAll(/"rpcId":"([^"]+)"/gu)) {
    const requestId = match[1]
    if (requestId !== undefined && gateAnswers.has(requestId)) return true
  }
  return false
}

/**
 * Whether one event is a gate answer: Host-marked, or sent by this browser
 * before the marker existed.
 * @param event - any conversation event.
 * @returns true for the durable user message of a gate answer.
 */
function isGateAnswer(
  event: Parameters<ConversationNodeDefinition['match']>[0],
): event is Parameters<ConversationNodeDefinition['match']>[0] & { type: 'user/message' } {
  if (event.type !== 'user/message') return false
  const source: MessageSource = event.data.source
  if (source.kind !== 'user') return false
  if ('gateAnswer' in source && source.gateAnswer === true) return true
  const requestId = 'rpcId' in source ? source.rpcId : undefined
  return typeof requestId === 'string' && gateAnswers.has(requestId)
}

/**
 * Claim marked gate answers on Chat and publish them hidden.
 *
 * The hidden row keeps the group-tree position the ordinary user message
 * would have opened, so exchange folding does not merge the answer's Turn into
 * the previous one even though no bubble is drawn.
 */
export const gateAnswerDefinition: ConversationNodeDefinition<{ readonly seq: number }> = {
  kind: 'rebar-gate-answer',
  target: 'chat',
  match: (event) => {
    if (!isGateAnswer(event)) return null
    return { id: String(event.data.id), role: 'start', exclusive: true }
  },
  start: (_context, match) => ({ seq: match.event.seq }),
  update: context => context.state,
  buildViewNode: (context) => {
    const start = context.start
    if (start === undefined || start.event.type !== 'user/message') return null
    const location = start.location
    const step = location.kind === 'step' ? location.step.step : undefined
    return {
      key: context.key,
      id: context.id,
      kind: 'user',
      target: 'chat',
      anchorSeq: start.event.seq,
      location,
      groupTree: step === 1 ? 'exchange' : 'input',
      visibility: 'hidden',
      data: {
        kind: 'user',
        messageId: start.event.data.id,
        seq: start.event.seq,
        time: start.event.time,
        content: start.event.data.content,
        source: start.event.data.source,
      },
    }
  },
}

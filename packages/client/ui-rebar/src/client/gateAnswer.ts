/**
 * Keep the Chat row of a gate answer out of the transcript.
 *
 * A gate button has to send the model's own answer text ("confirm") as an
 * ordinary user message: the engine resolves the pending operation from that
 * message, and the harness has no out-of-band gate channel. The message is
 * therefore real and durable, but it is not something the person wrote, so it
 * should not read as a chat bubble. The submission reports the Host request
 * identity it was registered under; the durable message records it as
 * `source.rpcId`, and this Definition claims exactly those messages and
 * publishes their row hidden.
 */
import type { ConversationNodeDefinition } from '@deepseek-ai/dsh-client-ui-conversation/client'

/** Host request identities of gate answers sent from this page. */
const gateAnswers = new Set<string>()

/**
 * Remember one gate answer's Host request identity.
 * @param requestId - the identity the durable user message records as `source.rpcId`.
 */
export function markGateAnswer(requestId: string): void {
  gateAnswers.add(requestId)
}

/**
 * Whether one event is a gate answer this page sent.
 * @param event - any conversation event.
 * @returns true for the durable user message of a marked submission.
 */
function isGateAnswer(
  event: Parameters<ConversationNodeDefinition['match']>[0],
): event is Parameters<ConversationNodeDefinition['match']>[0] & { type: 'user/message' } {
  if (event.type !== 'user/message') return false
  const source = event.data.source as { readonly kind?: unknown; readonly rpcId?: unknown }
  return source.kind === 'user' && typeof source.rpcId === 'string' && gateAnswers.has(source.rpcId)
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

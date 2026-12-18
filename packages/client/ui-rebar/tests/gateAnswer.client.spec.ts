// @vitest-environment node

/**
 * A gate answer is a real user message the person did not type. These tests
 * pin the claim: only messages recorded as gate answers are taken from Chat,
 * and the taken row stays hidden while keeping the exchange position an
 * ordinary user message would have opened. The Host-recorded marker is the
 * durable record; a request identity this browser sent is the fallback for
 * rows written before the marker existed. A person's own message saying the
 * same text stays visible.
 */
import { describe, expect, it } from 'vitest'
import { gateAnswerDefinition, gateAnswerIn, markGateAnswer } from '../src/client/gateAnswer.ts'

/** One durable user message carrying the source the host recorded. */
function message(source: unknown) {
  return {
    type: 'user/message',
    seq: 7,
    time: 11,
    data: {
      id: 'm-1',
      role: 'user',
      content: [{ type: 'text', text: 'confirm' }],
      source,
    },
  } as never
}

/** The source of a gate answer: an ordinary user prompt with the gate marker. */
const gateSource = { kind: 'user', rpcId: 'gate-answer', gateAnswer: true }

/** The location of a message in the first step of a Turn. */
const firstStep = {
  kind: 'step',
  turn: { turn: 2 },
  step: { turn: 2, step: 1 },
} as never

/** A complete assembly context for one marked answer. */
function context(source: unknown, location: unknown): never {
  const event = message(source)
  const match = gateAnswerDefinition.match(event)
  if (match === null) throw new Error('expected the marked answer to match')
  const start = { event, role: 'start' as const, location }
  const state = gateAnswerDefinition.start(
    { key: 'k', id: 'm-1', kind: 'rebar-gate-answer' } as never,
    start as never,
    {} as never,
  )
  return {
    key: 'rebar-gate-answer:m-1',
    id: 'm-1',
    kind: 'rebar-gate-answer',
    matches: [start],
    start,
    state,
    current: new Map(),
  } as never
}

describe('the gate answer definition', () => {
  it('leaves a person message with the same text to the ordinary Chat row', () => {
    expect(gateAnswerDefinition.match(message({ kind: 'user', rpcId: 'typed-by-hand' }))).toBeNull()
  })

  it('leaves an old-session message without the marker visible', () => {
    // Sessions written before the marker existed carry no metadata; they must
    // read as ordinary messages rather than being guessed at by their text.
    expect(gateAnswerDefinition.match(message({ kind: 'user', rpcId: 'legacy' }))).toBeNull()
  })

  it('claims only the marked answer, exclusively, on Chat', () => {
    expect(gateAnswerDefinition.match(message(gateSource))).toEqual({
      id: 'm-1',
      role: 'start',
      exclusive: true,
    })
  })

  it('claims a pre-marker answer this browser remembered', () => {
    markGateAnswer('legacy-rpc')
    expect(gateAnswerDefinition.match(message({ kind: 'user', rpcId: 'legacy-rpc' }))).toEqual({
      id: 'm-1',
      role: 'start',
      exclusive: true,
    })
  })

  it('reads either record from a rendered node', () => {
    markGateAnswer('remembered-rpc')
    expect(gateAnswerIn({ data: { source: { kind: 'user', rpcId: 'remembered-rpc' } } })).toBe(true)
    expect(gateAnswerIn({ data: { source: gateSource } })).toBe(true)
    expect(gateAnswerIn({ data: { source: { kind: 'user', rpcId: 'typed-by-hand' } } })).toBe(false)
  })

  it('ignores the marker carried by a non-user source', () => {
    expect(gateAnswerDefinition.match(message({ kind: 'schedule', rpcId: 'gate-answer', gateAnswer: true }))).toBeNull()
  })

  it('publishes the answer hidden, keeping the exchange position', () => {
    const node = gateAnswerDefinition.buildViewNode?.(context(gateSource, firstStep))
    expect(node).toMatchObject({
      kind: 'user',
      target: 'chat',
      visibility: 'hidden',
      groupTree: 'exchange',
      data: { kind: 'user', messageId: 'm-1', seq: 7 },
    })
  })

  it('keeps later-step input in the input group', () => {
    const node = gateAnswerDefinition.buildViewNode?.(context(gateSource, { kind: 'unresolved' }))
    expect(node).toMatchObject({ visibility: 'hidden', groupTree: 'input' })
  })
})

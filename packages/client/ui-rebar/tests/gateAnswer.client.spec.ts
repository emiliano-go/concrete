// @vitest-environment node

/**
 * A gate answer is a real user message the person did not type. These tests
 * pin the claim: only the messages whose Host request identity this page
 * marked are taken from Chat, and the taken row stays hidden while keeping the
 * exchange position an ordinary user message would have opened.
 */
import { describe, expect, it } from 'vitest'
import { gateAnswerDefinition, markGateAnswer } from '../src/client/gateAnswer.ts'

/** One durable user message carrying the request identity the host recorded. */
function message(rpcId: string, source: unknown = { kind: 'user', rpcId }) {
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

/** The location of a message in the first step of a Turn. */
const firstStep = {
  kind: 'step',
  turn: { turn: 2 },
  step: { turn: 2, step: 1 },
} as never

/** A complete assembly context for one marked answer. */
function context(rpcId: string, location: unknown): never {
  const event = message(rpcId)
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
  it('leaves an unmarked user message to the ordinary Chat row', () => {
    expect(gateAnswerDefinition.match(message('typed-by-hand'))).toBeNull()
  })

  it('claims only the marked answer, exclusively, on Chat', () => {
    markGateAnswer('gate-answer-1')
    expect(gateAnswerDefinition.match(message('gate-answer-1'))).toEqual({
      id: 'm-1',
      role: 'start',
      exclusive: true,
    })
  })

  it('ignores a marked identity carried by a non-user source', () => {
    markGateAnswer('gate-answer-2')
    expect(gateAnswerDefinition.match(message('gate-answer-2', { kind: 'schedule', rpcId: 'gate-answer-2' }))).toBeNull()
  })

  it('publishes the answer hidden, keeping the exchange position', () => {
    markGateAnswer('gate-answer-3')
    const node = gateAnswerDefinition.buildViewNode?.(context('gate-answer-3', firstStep))
    expect(node).toMatchObject({
      kind: 'user',
      target: 'chat',
      visibility: 'hidden',
      groupTree: 'exchange',
      data: { kind: 'user', messageId: 'm-1', seq: 7 },
    })
  })

  it('keeps later-step input in the input group', () => {
    markGateAnswer('gate-answer-4')
    const node = gateAnswerDefinition.buildViewNode?.(context('gate-answer-4', { kind: 'unresolved' }))
    expect(node).toMatchObject({ visibility: 'hidden', groupTree: 'input' })
  })
})

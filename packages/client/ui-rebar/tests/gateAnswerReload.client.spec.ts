// @vitest-environment jsdom

/**
 * A reload is the one moment the hidden gate answer can come back: the Host
 * message keeps its identity, but the page that sent it is gone. These tests
 * pin that the identity is remembered by the browser, that an unmarked message
 * stays ordinary, and that a refused storage write never breaks the current
 * page's hiding.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

type GateModule = typeof import('../src/client/gateAnswer.ts')

/** Import the module as a fresh page load would. */
async function reload(): Promise<GateModule> {
  vi.resetModules()
  return await import('../src/client/gateAnswer.ts')
}

/** One durable user message carrying the request identity the Host recorded. */
function message(rpcId: string) {
  return {
    type: 'user/message',
    seq: 7,
    time: 11,
    data: {
      id: 'm-1',
      role: 'user',
      content: [{ type: 'text', text: 'confirm' }],
      source: { kind: 'user', rpcId },
    },
  } as never
}

beforeEach(() => { localStorage.clear() })

describe('gate answers across a page reload', () => {
  it('keeps a marked answer hidden after the module reloads', async () => {
    const first = await reload()
    first.markGateAnswer('rpc-1')
    expect(first.gateAnswerDefinition.match(message('rpc-1'))).not.toBeNull()
    const second = await reload()
    expect(second.gateAnswerDefinition.match(message('rpc-1'))).not.toBeNull()
  })

  it('leaves an unmarked answer to the ordinary Chat row', async () => {
    const first = await reload()
    first.markGateAnswer('rpc-2')
    const second = await reload()
    expect(second.gateAnswerDefinition.match(message('typed-by-hand'))).toBeNull()
  })

  it('still hides in this page when storage refuses the write', async () => {
    const first = await reload()
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota') })
    expect(() => { first.markGateAnswer('rpc-3') }).not.toThrow()
    expect(first.gateAnswerDefinition.match(message('rpc-3'))).not.toBeNull()
    setItem.mockRestore()
  })

  it('keeps the remembered set bounded, dropping the oldest identity', async () => {
    const old = Array.from({ length: 200 }, (_, index) => `old-${String(index)}`)
    localStorage.setItem('dsh.rebar.gateAnswers', JSON.stringify(old))
    const first = await reload()
    first.markGateAnswer('new-1')
    const remembered = JSON.parse(localStorage.getItem('dsh.rebar.gateAnswers') ?? '[]') as string[]
    expect(remembered).toHaveLength(200)
    expect(remembered).toContain('new-1')
    expect(remembered).not.toContain('old-0')
  })
})

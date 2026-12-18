// @vitest-environment jsdom

/**
 * The gate belongs to the Turn that asked. These tests pin both halves of
 * that: the plugin registers it in the Turn footer and nowhere in the composer
 * row, and one rendered footer offers the answers only for its own Turn.
 */
import { cleanup, fireEvent, render, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ChatSnapshot } from '@deepseek-ai/dsh-client-ui-chat/client'
import { GateChip, type GateChipProps } from '../src/client/GateChip.tsx'
import { gateAnswerDefinition, markGateAnswer } from '../src/client/gateAnswer.ts'
import { apply } from '../src/client/index.ts'

afterEach(cleanup)

/** The answer sentence that states a gate, as the model writes it. */
const ASK = 'Ready to go ahead, or **decline** to cancel.'

/** A chat node placed in a Turn, holding an answer in its text block. */
function node(turn: number, text: string): unknown {
  return {
    location: { kind: 'turn', turn: { turn } },
    data: { blocks: [{ kind: 'text', text }] },
  }
}

/** A snapshot whose only claim is the node map the chip reads. */
function snapshotOf(...nodes: unknown[]): ChatSnapshot {
  return { nodes: new Map(nodes.map((item, index) => [`n${index}`, item])) } as unknown as ChatSnapshot
}

/** The durable user message a gate answer leaves in its Turn. */
function answerNode(turn: number, rpcId: string): unknown {
  return {
    location: { kind: 'step', turn: { turn }, step: { turn, step: 1 } },
    data: { kind: 'user', source: { kind: 'user', rpcId } },
  }
}

/** The owner props of one Turn footer. */
/** Every prop the chip declares, stubbed: it reads only `turn`, `useChat`, `useInput`, `inputActions`. */
function footer(turn: number): GateChipProps {
  const answer = (selector: (value: never) => unknown): unknown => selector(undefined as never)
  const props = {
    turn: { turn } as never,
    seq: turn,
    openFile: () => undefined,
    useChat: (() => undefined) as never,
    useInput: (() => undefined) as never,
    useSession: answer as never,
    sessionId: 'session-1' as never,
    useProjection: (() => undefined) as never,
    useAccess: () => false,
    useConversation: answer as never,
    useTrajectory: answer as never,
  }
  return props as unknown as GateChipProps
}

/** The composer text the chip reads, as the input hook would report it. */
function useInputFor(draft: string): GateChipProps['useInput'] {
  return ((selector: (state: { draft: string }) => unknown) => selector({ draft })) as GateChipProps['useInput']
}

describe('the gate chip', () => {
  it('offers the answers under the Turn that asked, and under no other Turn', () => {
    const snapshot = snapshotOf(node(1, 'No question here.'), node(2, ASK))
    const useChat = ((selector: (value: ChatSnapshot) => unknown) => selector(snapshot)) as GateChipProps['useChat']
    const actions = { setDraft: vi.fn(), submit: vi.fn() }
    const { container } = render(
      <>
        <div data-seat="turn-1">
          <GateChip {...footer(1)} inputActions={actions as never} useChat={useChat} useInput={useInputFor('')} />
        </div>
        <div data-seat="turn-2">
          <GateChip {...footer(2)} inputActions={actions as never} useChat={useChat} useInput={useInputFor('')} />
        </div>
      </>,
    )
    const earlier = container.querySelector('[data-seat="turn-1"]') as HTMLElement
    const asking = container.querySelector('[data-seat="turn-2"]') as HTMLElement
    expect(within(earlier).queryByRole('button')).toBeNull()
    expect(within(asking).getByRole('button', { name: 'Confirm' })).toBeTruthy()
    expect(within(asking).getByRole('button', { name: 'Decline' })).toBeTruthy()
  })

  it('submits exactly the answer the model offered, once', async () => {
    const snapshot = snapshotOf(node(1, ASK))
    const useChat = ((selector: (value: ChatSnapshot) => unknown) => selector(snapshot)) as GateChipProps['useChat']
    const actions = { setDraft: vi.fn(), submit: vi.fn() }
    const { container } = render(
      <GateChip {...footer(1)} inputActions={actions as never} useChat={useChat} useInput={useInputFor('')} />,
    )
    fireEvent.click(within(container).getByRole('button', { name: 'Confirm' }))
    expect(actions.setDraft).toHaveBeenCalledWith('confirm')
    await Promise.resolve()
    expect(actions.submit).toHaveBeenCalledOnce()
    expect(actions.submit).toHaveBeenCalledWith({ gateAnswer: true, hidden: expect.any(Function) })
    // The spent gate is gone, so it cannot answer a second time.
    expect(within(container).queryByRole('button')).toBeNull()
  })

  it('does not offer an answered gate again after the footer remounts', () => {
    // A session switch or reload mounts a fresh chip: its own spent state is
    // gone, and only the durable answer row can say this Turn was answered.
    markGateAnswer('answered-rpc')
    const snapshot = snapshotOf(node(1, ASK), answerNode(1, 'answered-rpc'))
    const useChat = ((selector: (value: ChatSnapshot) => unknown) => selector(snapshot)) as GateChipProps['useChat']
    const actions = { setDraft: vi.fn(), submit: vi.fn() }
    const first = render(
      <GateChip {...footer(1)} inputActions={actions as never} useChat={useChat} useInput={useInputFor('')} />,
    )
    expect(within(first.container).queryByRole('button', { name: 'Confirm' })).toBeNull()
    first.unmount()
    const again = render(
      <GateChip {...footer(1)} inputActions={actions as never} useChat={useChat} useInput={useInputFor('')} />,
    )
    expect(within(again.container).queryByRole('button', { name: 'Confirm' })).toBeNull()
    expect(within(again.container).queryByRole('button', { name: 'Decline' })).toBeNull()
  })

  it('declines with the muted button', async () => {
    const snapshot = snapshotOf(node(1, ASK))
    const useChat = ((selector: (value: ChatSnapshot) => unknown) => selector(snapshot)) as GateChipProps['useChat']
    const actions = { setDraft: vi.fn(), submit: vi.fn() }
    const { container } = render(
      <GateChip {...footer(1)} inputActions={actions as never} useChat={useChat} useInput={useInputFor('')} />,
    )
    fireEvent.click(within(container).getByRole('button', { name: 'Decline' }))
    expect(actions.setDraft).toHaveBeenCalledWith('decline')
    await Promise.resolve()
    expect(actions.submit).toHaveBeenCalledOnce()
  })

  it('names the gate group and explains a gate with nowhere to send', () => {
    const snapshot = snapshotOf(node(1, ASK))
    const useChat = ((selector: (value: ChatSnapshot) => unknown) => selector(snapshot)) as GateChipProps['useChat']
    const { container } = render(<GateChip {...footer(1)} useChat={useChat} useInput={useInputFor('')} />)
    const group = within(container).getByRole('group', { name: 'Pending approval' })
    for (const name of ['Confirm', 'Decline']) {
      const button = within(group).getByRole('button', { name }) as HTMLButtonElement
      expect(button.disabled).toBe(true)
      expect(button.title).toContain('composer')
    }
  })

  it('hides once the person types over the gate', () => {
    const snapshot = snapshotOf(node(1, ASK))
    const useChat = ((selector: (value: ChatSnapshot) => unknown) => selector(snapshot)) as GateChipProps['useChat']
    const actions = { setDraft: vi.fn(), submit: vi.fn() }
    const { container } = render(
      <GateChip {...footer(1)} inputActions={actions as never} useChat={useChat} useInput={useInputFor('decl')} />,
    )
    expect(container.querySelector('[data-rebar-gate]')).toBeNull()
  })

  it('registers in the Turn footer and leaves the composer row to input controls', () => {
    const entries: { name: string; component: unknown }[] = []
    const definitions: unknown[] = []
    const slots = {
      inject: (_name: string, register: () => unknown) => { register(); return () => undefined },
      register: (options: { name: string }, component: unknown) => {
        entries.push({ name: options.name, component })
        return () => undefined
      },
    }
    const ctx = {
      slots,
      effect: (run: () => unknown) => { run(); return () => undefined },
      uiConversation: {
        events: {
          register: (definition: unknown) => {
            definitions.push(definition)
            return () => undefined
          },
        },
      },
      remote: {
        models: { catalog: async () => ({ ok: true, value: [] }) },
        schedule: {},
        pluginManager: {},
      },
      remoteAccess: { whenAccess: () => () => undefined },
      layout: {
        toggleSidebar: () => undefined,
        selectPanel: () => undefined,
        panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => undefined },
      },
    }
    apply(ctx as never)
    const gated = entries.filter(entry => entry.component === GateChip)
    expect(gated.map(entry => entry.name)).toEqual(['conversation.chat.turnTail'])
    expect(entries.some(entry => entry.name === 'conversation.input.left' && entry.component === GateChip)).toBe(false)
    // The composer row still carries the input controls that belong there.
    expect(entries.some(entry => entry.name === 'conversation.input.left')).toBe(true)
    // The gate answer that the buttons send is claimed before Chat can show it.
    expect(definitions).toContain(gateAnswerDefinition)
  })
})

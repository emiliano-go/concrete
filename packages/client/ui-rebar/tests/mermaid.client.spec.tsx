// @vitest-environment jsdom
/**
 * The diagram fence: which fences are diagrams, and what a reader gets when
 * the engine draws one, cannot draw it, or is still streaming its source.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MermaidFence, diagramSource } from '../src/client/MermaidFence.tsx'

const renderDiagram = vi.fn<(id: string, source: string) => Promise<{ svg: string }>>()

vi.mock('mermaid', () => ({
  default: {
    initialize: vi.fn(),
    render: (id: string, source: string) => renderDiagram(id, source),
  },
}))

/** The props the fence reads, without the slot machinery around them. */
function fence(props: { lang: string; code: string; streaming?: boolean }): React.ReactElement {
  const passed = {
    lang: props.lang,
    code: props.code,
    streaming: props.streaming ?? false,
    children: <pre data-testid="source">{props.code}</pre>,
  } as unknown as React.ComponentProps<typeof MermaidFence>
  return <MermaidFence {...passed} />
}

beforeEach(() => {
  renderDiagram.mockReset()
  renderDiagram.mockResolvedValue({ svg: '<svg data-drawn="1"></svg>' })
})

afterEach(() => { cleanup() })

describe('which fences are diagrams', () => {
  it('draws a plain mermaid fence however its source starts', () => {
    expect(diagramSource('mermaid', 'not even a keyword')).toBe('not even a keyword')
  })

  it('unwraps the JSON envelope the model writes in a diagram fence', () => {
    expect(diagramSource('diagram', '{"type":"diagram","mermaid":"pie title X"}')).toBe('pie title X')
  })

  it('accepts raw mermaid in a diagram fence, and refuses what is neither', () => {
    expect(diagramSource('diagram', 'graph TD; A-->B')).toBe('graph TD; A-->B')
    expect(diagramSource('diagram', 'just prose')).toBeUndefined()
    expect(diagramSource('json', '{"type":"diagram","mermaid":"pie"}')).toBeUndefined()
  })

  it('keeps the official code block for a broken JSON envelope', () => {
    expect(diagramSource('diagram', '{"type":"diagram",')).toBeUndefined()
  })
})

describe('drawing one fence', () => {
  it('shows the source while the answer is still streaming', () => {
    render(fence({ lang: 'mermaid', code: 'graph TD; A-->B', streaming: true }))
    expect(screen.getByTestId('source')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Zoom in' })).toBeNull()
    expect(renderDiagram).not.toHaveBeenCalled()
  })

  it('draws the diagram and zooms it in and back out', async () => {
    render(fence({ lang: 'mermaid', code: 'graph TD; A-->B' }))
    expect(await screen.findByRole('button', { name: 'Zoom in' })).toBeTruthy()
    expect(screen.getByText('100%')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Reset zoom' }).hasAttribute('disabled')).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
    expect(screen.getByText('125%')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }))
    expect(screen.getByText('100%')).toBeTruthy()
  })

  it('keeps the source when the diagram engine fails', async () => {
    renderDiagram.mockRejectedValue(new Error('bad diagram'))
    render(fence({ lang: 'mermaid', code: 'graph TD; broken(' }))
    await waitFor(() => { expect(renderDiagram).toHaveBeenCalled() })
    expect(screen.getByTestId('source')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Zoom in' })).toBeNull()
  })
})

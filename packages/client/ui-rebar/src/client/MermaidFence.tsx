/**
 * REBAR diagram fences: the model marks diagrams with JSON
 * ({"type":"diagram","mermaid":...}) inside ```diagram fences so answers can
 * interleave text -> diagram -> text; plain ```mermaid fences render too.
 * The mermaid engine lazy-loads on first use; any failure falls back to the
 * official code block, so a broken diagram never loses its source.
 */
import { memo, useEffect, useState } from 'react'
import type { HocShare, PropsRuntime, SlotMap } from '@deepseek-ai/dsh-client-ui-slots/client'
import css from './RebarTrace.module.css'

export type MermaidFenceProps = PropsRuntime<'conversation.chat.markdown.fence'>
  & HocShare<SlotMap['conversation.chat.markdown.fence']>

const MERMAID_START = new RegExp(
  '^(graph|flowchart|sequenceDiagram|classDiagram|stateDiagram|erDiagram|journey|gantt|'
  + 'pie|mindmap|gitGraph|timeline|quadrantChart|xychart)\\b',
)

/** Extract the mermaid source from a fence; undefined when the fence is not a diagram. */
export function diagramSource(lang: string, code: string): string | undefined {
  if (lang === 'mermaid') return code
  if (lang === 'diagram') {
    try {
      const value = JSON.parse(code) as { type?: unknown; mermaid?: unknown }
      if (value?.type === 'diagram' && typeof value.mermaid === 'string') return value.mermaid
    } catch { /* not a JSON envelope */ }
    if (MERMAID_START.test(code.trim())) return code
  }
  return undefined
}

let mermaidReady: Promise<typeof import('mermaid')['default']> | undefined

function loadMermaid(): Promise<typeof import('mermaid')['default']> {
  mermaidReady ??= import('mermaid').then((m) => {
    m.default.initialize({ startOnLoad: false, theme: 'dark', securityLevel: 'strict' })
    return m.default
  })
  return mermaidReady
}

let diagramCounter = 0

/**
 * Render one fence as a Mermaid diagram once its document settles; while
 * streaming or on render failure, the inner official code block shows.
 * @param props - the fence (lang, code, streaming) and the inner code block.
 * @returns the diagram, or the inner code block while unsuitable.
 */
export const MermaidFence = memo(function MermaidFence({ lang, code, streaming, children }: MermaidFenceProps) {
  const source = diagramSource(lang, code)
  const [svg, setSvg] = useState<string | undefined>(undefined)
  const [failed, setFailed] = useState(false)
  const [zoom, setZoom] = useState(1)
  useEffect(() => {
    if (source === undefined || streaming) return
    let alive = true
    setFailed(false)
    const id = `rebar-diagram-${++diagramCounter}`
    loadMermaid()
      .then(mm => mm.render(id, source))
      .then((result) => { if (alive) setSvg(result.svg) })
      .catch(() => { if (alive) setFailed(true) })
    return () => { alive = false }
  }, [source, streaming])
  if (source === undefined || failed || streaming || svg === undefined) return <>{children}</>
  return (
    <div className={css.diagramWrap} data-rebar-diagram>
      <div className={css.diagramBar}>
        <button type="button" className={css.zoomButton} aria-label="Zoom in" disabled={zoom >= 4}
          onClick={() => { setZoom(z => Math.min(4, z * 1.25)) }}>+</button>
        <button type="button" className={css.zoomButton} aria-label="Zoom out" disabled={zoom <= 0.4}
          onClick={() => { setZoom(z => Math.max(0.4, z / 1.25)) }}>&minus;</button>
        <button type="button" className={css.zoomButton} aria-label="Reset zoom" disabled={zoom === 1}
          onClick={() => { setZoom(1) }}>1:1</button>
        <span className={css.zoomLabel} aria-live="polite">{Math.round(zoom * 100)}%</span>
      </div>
      <div className={css.diagramViewport}>
        <div className={css.diagram}
          style={{ transform: `scale(${zoom})`, width: zoom <= 1 ? `${100 / zoom}%` : '100%' }}
          dangerouslySetInnerHTML={{ __html: svg }} />
      </div>
    </div>
  )
})

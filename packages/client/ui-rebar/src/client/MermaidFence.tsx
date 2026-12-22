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

type MermaidFenceProps = PropsRuntime<'conversation.chat.markdown.fence'>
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

export type DiagramTheme = 'light' | 'dark'

const LIGHT_THEME_VARIABLES = {
  background: '#ffffff',
  primaryColor: '#f8fafc',
  primaryTextColor: '#0f172a',
  primaryBorderColor: '#cbd5e1',
  secondaryColor: '#eef2ff',
  secondaryTextColor: '#1e293b',
  secondaryBorderColor: '#6366f1',
  tertiaryColor: '#f1f5f9',
  tertiaryTextColor: '#0f172a',
  tertiaryBorderColor: '#cbd5e1',
  lineColor: '#64748b',
  textColor: '#0f172a',
  mainBkg: '#f8fafc',
  nodeBorder: '#cbd5e1',
  clusterBkg: '#f1f5f9',
  clusterBorder: '#cbd5e1',
  titleColor: '#0f172a',
  edgeLabelBackground: '#eef2ff',
  fontFamily: 'inherit',
}

const DARK_THEME_VARIABLES = {
  darkMode: true,
  background: '#181a1f',
  primaryColor: '#1e222b',
  primaryTextColor: '#f1f5f9',
  primaryBorderColor: '#3b4252',
  secondaryColor: '#23283d',
  secondaryTextColor: '#e2e8f0',
  secondaryBorderColor: '#818cf8',
  tertiaryColor: '#1b1f27',
  tertiaryTextColor: '#f1f5f9',
  tertiaryBorderColor: '#3b4252',
  lineColor: '#94a3b8',
  textColor: '#f1f5f9',
  mainBkg: '#1e222b',
  nodeBorder: '#3b4252',
  clusterBkg: '#1b1f27',
  clusterBorder: '#3b4252',
  titleColor: '#f1f5f9',
  edgeLabelBackground: '#23283d',
  fontFamily: 'inherit',
}

/** Detect the active UI color scheme from the document's theme markers. */
export function detectDiagramTheme(): DiagramTheme {
  if (typeof document === 'undefined') return 'light'
  const { body, documentElement } = document
  if (body?.hasAttribute('data-ds-dark-theme')) return 'dark'
  if (documentElement?.classList.contains('dark')) return 'dark'
  if (documentElement?.getAttribute('data-theme') === 'dark') return 'dark'
  if (documentElement?.style.colorScheme === 'dark') return 'dark'
  return 'light'
}

/** Build Mermaid configuration matching the active UI theme. */
export function mermaidConfig(theme: DiagramTheme) {
  return {
    startOnLoad: false,
    securityLevel: 'strict' as const,
    theme: 'base' as const,
    darkMode: theme === 'dark',
    themeVariables: theme === 'dark' ? DARK_THEME_VARIABLES : LIGHT_THEME_VARIABLES,
  }
}

let mermaidModule: Promise<typeof import('mermaid')['default']> | undefined
let initializedTheme: DiagramTheme | undefined

function loadMermaid(theme: DiagramTheme): Promise<typeof import('mermaid')['default']> {
  mermaidModule ??= import('mermaid').then(m => m.default)
  return mermaidModule.then((mm) => {
    if (initializedTheme !== theme) {
      mm.initialize(mermaidConfig(theme))
      initializedTheme = theme
    }
    return mm
  })
}

/** Subscribe to live light/dark theme changes projected onto the document. */
function useDiagramTheme(): DiagramTheme {
  const [theme, setTheme] = useState<DiagramTheme>(() => detectDiagramTheme())
  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return
    const sync = () => { setTheme(detectDiagramTheme()) }
    sync()
    const observer = new MutationObserver(sync)
    if (document.body) {
      observer.observe(document.body, { attributes: true, attributeFilter: ['data-ds-dark-theme'] })
    }
    if (document.documentElement) {
      observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['class', 'data-theme', 'style'],
      })
    }
    return () => { observer.disconnect() }
  }, [])
  return theme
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
  const theme = useDiagramTheme()
  const [svg, setSvg] = useState<string | undefined>(undefined)
  const [failed, setFailed] = useState(false)
  const [zoom, setZoom] = useState(1)
  useEffect(() => {
    if (source === undefined || streaming) return
    let alive = true
    setFailed(false)
    const id = `rebar-diagram-${++diagramCounter}`
    loadMermaid(theme)
      .then(mm => mm.render(id, source))
      .then((result) => { if (alive) setSvg(result.svg) })
      .catch(() => { if (alive) setFailed(true) })
    return () => { alive = false }
  }, [source, streaming, theme])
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

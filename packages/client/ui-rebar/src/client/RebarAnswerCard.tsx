/**
 * Verbatim Receipt Answer Card: renders a copy-first, grounded Rebar answer.
 *
 * Leads with the direct answer, pairs every verbatim quote with its clickable
 * source provenance pill (`file:line` or `domain.com`), and closes with a
 * subtle NLI grounding badge and compact latency/engine pill.
 */
import { memo, type ReactElement } from 'react'
import { AnswerChips, type AnswerChipAction } from './AnswerChips.tsx'
import { externalHref } from './links.ts'
import css from './RebarAnswerCard.module.css'

/** NLI verification verdict for a copy-grounded answer. */
export type GroundingVerdict = 'entails' | 'unverified' | 'contradiction'

/** One source backing a verbatim excerpt or standalone citation. */
export interface RebarQuoteSource {
  /** Human-readable label; derived from `ref` (and `line`) when omitted. */
  readonly label?: string | undefined
  /** Workspace file path (e.g. `src/config.rs`) or external HTTP(S) URL. */
  readonly ref: string
  /** Optional 1-based line number for workspace file citations. */
  readonly line?: number | undefined
  /** Optional semantic rerank score in `[0, 1]`. */
  readonly score?: number | undefined
}

/** One verbatim excerpt copied from a retrieved source. */
export interface RebarVerbatimQuote {
  readonly text: string
  readonly source: RebarQuoteSource
}

/** Props for {@link RebarAnswerCard}. */
export interface RebarAnswerCardProps {
  /** Crisp, scannable direct answer lead. */
  readonly lead: string
  /** Highlighted verbatim excerpts with source provenance. */
  readonly quotes?: readonly RebarVerbatimQuote[] | undefined
  /** Additional standalone source provenance pills. */
  readonly sources?: readonly RebarQuoteSource[] | undefined
  /** NLI grounding verdict (`entails` | `unverified` | `contradiction`). */
  readonly grounding?: GroundingVerdict | undefined
  /** Optional short explanation beside a flagged grounding badge. */
  readonly groundingDetail?: string | undefined
  /** End-to-end latency in milliseconds (e.g. `48`). */
  readonly latencyMs?: number | undefined
  /** Engine identifier (e.g. `'Local Rust'`). */
  readonly engine?: string | undefined
  /** Invoked when a non-URL (file) source pill is clicked. */
  readonly onSelectSource?: ((source: RebarQuoteSource) => void) | undefined
  /** Optional silent background follow-up chips rendered under the card. */
  readonly chips?: readonly AnswerChipAction[] | undefined
  /** Optional extra class name for layout composition. */
  readonly className?: string | undefined
}

/** Format a source into a compact `file:line` or `domain.com` label. */
export function formatSourceLabel(source: RebarQuoteSource): string {
  const explicit = source.label?.trim()
  if (explicit !== undefined && explicit !== '') return explicit
  const href = externalHref(source.ref)
  if (href !== undefined) {
    try {
      return new URL(href).hostname.replace(/^www\./, '')
    } catch {
      return source.ref
    }
  }
  const ref = source.ref.trim()
  if (typeof source.line === 'number' && Number.isFinite(source.line) && source.line > 0) {
    const suffix = `:${Math.trunc(source.line)}`
    return ref.endsWith(suffix) ? ref : `${ref}${suffix}`
  }
  return ref
}

/** Display label and visual tone for an NLI grounding verdict. */
export function groundingMeta(verdict: GroundingVerdict): {
  readonly label: string
  readonly tone: 'ok' | 'wait' | 'stop'
} {
  if (verdict === 'entails') return { label: 'Verified · Copy-Grounded', tone: 'ok' }
  if (verdict === 'contradiction') return { label: 'Contradiction blocked', tone: 'stop' }
  return { label: 'Unverified', tone: 'wait' }
}

/** Format latency and engine into a single compact pill string, e.g. `48ms · Local Rust`. */
export function formatEngineMeta(latencyMs?: number, engine?: string): string | undefined {
  const parts: string[] = []
  if (typeof latencyMs === 'number' && Number.isFinite(latencyMs) && latencyMs >= 0) {
    parts.push(`${Math.round(latencyMs)}ms`)
  }
  const trimmed = engine?.trim()
  if (trimmed !== undefined && trimmed !== '') parts.push(trimmed)
  return parts.length === 0 ? undefined : parts.join(' · ')
}

function formatScore(score: number | undefined): string | undefined {
  if (typeof score !== 'number' || !Number.isFinite(score)) return undefined
  const clamped = Math.max(0, Math.min(1, score))
  return `${Math.round(clamped * 100)}%`
}

function SourcePill({ source, onSelectSource }: {
  readonly source: RebarQuoteSource
  readonly onSelectSource?: ((source: RebarQuoteSource) => void) | undefined
}): ReactElement {
  const label = formatSourceLabel(source)
  const href = externalHref(source.ref)
  const score = formatScore(source.score)
  const title = source.line !== undefined && href === undefined
    ? `${source.ref}:${Math.trunc(source.line)}`
    : source.ref

  if (href !== undefined) {
    return (
      <a
        className={css.sourcePill}
        href={href}
        target="_blank"
        rel="noreferrer noopener"
        title={title}
        data-rebar-source="web"
      >
        <span>{label}</span>
        {score === undefined ? null : <span className={css.sourceScore}>{score}</span>}
      </a>
    )
  }

  if (onSelectSource !== undefined) {
    return (
      <button
        type="button"
        className={`${css.sourcePill} ${css.sourceButton}`}
        title={title}
        data-rebar-source="file"
        onClick={() => { onSelectSource(source) }}
      >
        <span>{label}</span>
        {score === undefined ? null : <span className={css.sourceScore}>{score}</span>}
      </button>
    )
  }

  return (
    <span className={css.sourcePill} title={title} data-rebar-source="file">
      <span>{label}</span>
      {score === undefined ? null : <span className={css.sourceScore}>{score}</span>}
    </span>
  )
}

export const RebarAnswerCard = memo(function RebarAnswerCard({
  lead,
  quotes = [],
  sources = [],
  grounding,
  groundingDetail,
  latencyMs,
  engine,
  onSelectSource,
  chips = [],
  className,
}: RebarAnswerCardProps) {
  const badge = grounding === undefined ? undefined : groundingMeta(grounding)
  const engineMeta = formatEngineMeta(latencyMs, engine)
  const showFooter = badge !== undefined || engineMeta !== undefined
  const rootClass = className === undefined || className === '' ? css.card : `${css.card} ${className}`

  return (
    <section className={rootClass} data-rebar-answer-card aria-label="Grounded answer">
      <p className={css.lead} data-rebar-lead>{lead}</p>
      {quotes.length === 0 ? null : (
        <div className={css.quotes} data-rebar-quotes>
          {quotes.map((quote, index) => (
            <div key={`${quote.source.ref}-${index}`} className={css.quoteBlock} data-rebar-quote>
              <blockquote className={css.quoteText}>{quote.text}</blockquote>
              <div className={css.provenanceRow}>
                <SourcePill source={quote.source} onSelectSource={onSelectSource} />
              </div>
            </div>
          ))}
        </div>
      )}
      {sources.length === 0 ? null : (
        <div className={css.provenanceRow} data-rebar-sources>
          {sources.map((source, index) => (
            <SourcePill key={`${source.ref}-${index}`} source={source} onSelectSource={onSelectSource} />
          ))}
        </div>
      )}
      {!showFooter ? null : (
        <footer className={css.footer} data-rebar-answer-footer>
          {badge === undefined ? null : (
            <div className={css.groundingGroup}>
              <span
                className={`${css.groundingBadge} ${css[badge.tone]}`}
                data-rebar-grounding={grounding}
                data-tone={badge.tone}
              >
                <span className={css.groundingDot} aria-hidden />
                {badge.label}
              </span>
              {groundingDetail === undefined || groundingDetail.trim() === '' ? null : (
                <span className={css.groundingDetail}>{groundingDetail}</span>
              )}
            </div>
          )}
          {engineMeta === undefined ? null : (
            <span className={css.enginePill} data-rebar-engine>
              {engineMeta}
            </span>
          )}
        </footer>
      )}
      {chips.length === 0 ? null : <AnswerChips ui={chips} />}
    </section>
  )
})

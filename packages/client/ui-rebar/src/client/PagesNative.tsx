/**
 * One Host surface, drawn from the fields it actually returns.
 *
 * Nothing is renamed, summed or inferred here: the row names itself from the
 * first naming field it has, and the fields below it are shown in the order the
 * Host sent them. If the Host sends nothing, the page says so.
 */
import type { ReactNode } from 'react'
import { useSource } from './sources.ts'
import css from './Pages.module.css'

/** Fields that name a row, in the order they are trusted. */
const NAME_KEYS = ['title', 'name', 'label', 'displayName', 'id', 'entryId', 'model', 'objective']

/** How many fields of a row are worth showing before it stops reading. */
const FIELD_LIMIT = 8

function text(value: unknown): string {
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') return String(value)
  return ''
}

/**
 * The name a row gives itself.
 * @param row - one row from the Host.
 * @param index - where it sits, for rows with no name.
 * @returns the name to print.
 */
function nameOf(row: unknown, index: number): string {
  if (typeof row !== 'object' || row === null) return text(row)
  const record = row as Record<string, unknown>
  for (const key of NAME_KEYS) {
    const named = text(record[key])
    if (named !== '') return named
  }
  return `row ${index + 1}`
}

/** Fields already carrying the row's name, so they are not printed twice. */
const NAMING = new Set(['title', 'name', 'label', 'displayName'])

/**
 * The scalar fields of a row, as the Host ordered them.
 * @param row - one row from the Host.
 * @returns key and value pairs.
 */
function fieldsOf(row: unknown): Array<[string, string]> {
  if (typeof row !== 'object' || row === null) return []
  const pairs: Array<[string, string]> = []
  for (const [key, value] of Object.entries(row as Record<string, unknown>)) {
    if (NAMING.has(key)) continue
    const shown = text(value)
    if (shown === '') continue
    pairs.push([key, shown])
    if (pairs.length === FIELD_LIMIT) break
  }
  return pairs
}

function Cards({ rows }: { rows: readonly unknown[] }) {
  return (
    <div className={css.grid}>
      {rows.map((row, index) => (
        <article key={index} className={css.card}>
          <span className={css.cardName}>{nameOf(row, index)}</span>
          <div className={css.kv}>
            {fieldsOf(row).map(([key, value]) => (
              <div key={key} className={css.kvKey}>
                {key}
                <span className={css.kvValue}>{value}</span>
              </div>
            ))}
          </div>
        </article>
      ))}
    </div>
  )
}

/**
 * What the page says while it has no rows to draw.
 * @param status - what the source is doing.
 * @param reason - why it failed, when it failed.
 * @returns the sentence to show.
 */
function notice(status: string, reason: string): string {
  if (status === 'waiting') return 'The Host has not offered this surface to the page yet.'
  if (status === 'loading') return 'Reading the Host.'
  if (status === 'error') return `The Host would not answer (${reason}).`
  return 'The Host holds nothing here yet.'
}

function body(status: string, reason: string, rows: readonly unknown[]): ReactNode {
  if (status !== 'ready') return <p className={css.empty}>{notice(status, reason)}</p>
  if (rows.length === 0) return <p className={css.empty}>{notice(status, reason)}</p>
  return <Cards rows={rows} />
}

/** One native surface as a page. */
export function PagesNative({
  name,
  kicker,
  heading,
  lede,
}: {
  readonly name: string
  readonly kicker: string
  readonly heading: string
  readonly lede: string
}) {
  const { rows, status, reason } = useSource(name)
  return (
    <div className={css.sheet}>
      <p className={css.kicker}>{kicker}</p>
      <h1 className={css.h1}>{heading}</h1>
      <p className={css.lede}>{lede}</p>
      <p className={css.hint}>
        {rows.length === 1 ? '1 entry' : `${rows.length} entries`}, read from the Host just now.
      </p>
      {body(status, reason, rows)}
    </div>
  )
}

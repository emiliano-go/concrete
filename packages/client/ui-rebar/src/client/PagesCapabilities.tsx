/**
 * What each tool may do, as the registry declares it.
 *
 * The declaration is the product: a level says whether a tool stores records or
 * seeks sources, its privileges say what the capability policy will let it do,
 * and its answers say which questions it can take. This page prints those words
 * rather than a summary of them, because a contract nobody can read is a
 * promise.
 */
import { useSource } from './sources.ts'
import type { OrganCapability } from './organ.ts'
import css from './Pages.module.css'

/** The question shapes a tool can declare, in the order they are read. */
const SHAPES = ['lookup', 'count', 'sum', 'extreme', 'write', 'forget'] as const

/**
 * Whether a published row is a capability.
 * @param row - one row from the organ.
 * @returns true when it names a tool.
 */
function isCapability(row: unknown): row is OrganCapability {
  if (typeof row !== 'object' || row === null) return false
  const named = (row as { readonly tool?: unknown }).tool
  return typeof named === 'string' && named !== ''
}

/**
 * The shapes a tool says it can answer, as one line.
 * @param answers - the tool's declared answers.
 * @returns the shapes it declares true, or 'nothing declared'.
 */
function shapes(answers: Readonly<Record<string, unknown>>): string {
  const can = SHAPES.filter(shape => answers[shape] === true)
  return can.length === 0 ? 'nothing declared' : can.join(', ')
}

/**
 * The field a tool dates an answer by, when it declares one.
 * @param answers - the tool's declared answers.
 * @returns the field name, or '' when it declares none.
 */
function datedBy(answers: Readonly<Record<string, unknown>>): string {
  return typeof answers.when === 'string' ? answers.when : ''
}

/**
 * One tool's declaration.
 * @param props - the capability to draw.
 * @returns the card.
 */
function Capability({ row }: { readonly row: OrganCapability }) {
  const when = datedBy(row.answers)
  return (
    <article className={css.card}>
      <span className={css.cardName}>{row.tool}</span>
      <div className={css.kv}>
        <div className={css.kvKey}>level</div>
        <div className={css.kvValue}>{row.level === '' ? 'undeclared' : row.level}</div>
        <div className={css.kvKey}>privileges</div>
        <div className={css.kvValue}>
          {row.privileges.length === 0 ? 'none declared' : row.privileges.join(', ')}
        </div>
        <div className={css.kvKey}>actions</div>
        <div className={css.kvValue}>
          {row.actions.length === 0 ? 'none declared' : row.actions.join(', ')}
        </div>
        <div className={css.kvKey}>can answer</div>
        <div className={css.kvValue}>{shapes(row.answers)}</div>
        {when === '' ? null : <div className={css.kvKey}>dated by</div>}
        {when === '' ? null : <div className={css.kvValue}>{when}</div>}
      </div>
      {row.description === '' ? null : <p className={css.hint}>{row.description}</p>}
    </article>
  )
}

/**
 * What the page says while it has nothing to draw.
 * @param status - what the read is doing.
 * @param reason - why it failed, when it failed.
 * @returns the sentence to show.
 */
function notice(status: string, reason: string): string {
  if (status === 'waiting') return 'The organ has not offered this yet.'
  if (status === 'loading') return 'Reading.'
  if (status === 'error') return `The organ would not answer (${reason}).`
  return 'The organ declared nothing.'
}

/** Every tool's declaration as a page. */
export function PagesCapabilities() {
  const { rows, status, reason } = useSource('capabilities')
  const caps = rows.filter(isCapability)
  const declared = caps.filter(row => row.declared).length
  return (
    <div className={css.sheet}>
      <div className={css.pageHead}>
        <div>
          <h1 className={css.h1}>Capabilities</h1>
          {status === 'ready' && caps.length > 0 ? (
            <p className={css.pageSub}>
              {caps.length === 1 ? '1 tool' : `${caps.length} tools`}, {declared} declared
              rather than rendered from their fields.
            </p>
          ) : null}
        </div>
      </div>
      {status !== 'ready' || caps.length === 0 ? (
        <p className={css.empty} data-state={status === 'ready' ? 'empty' : status}>{notice(status, reason)}</p>
      ) : (
        <div className={css.grid}>
          {caps.map(row => <Capability key={row.tool} row={row} />)}
        </div>
      )}
    </div>
  )
}

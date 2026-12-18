/**
 * What the organ remembers, split into the four systems it is built from.
 *
 * The claims are the store's own sentences, each with the system it was filed
 * under, the confidence the store recorded and the files it came from. Nothing
 * is summarised, retotalled or reordered: the counts are the organ's counts and
 * the order is the order it sent. A system holding nothing is drawn as empty
 * rather than left out, because "nothing episodic is remembered" is a fact, and
 * a page that hid it would read as a question nobody asked.
 *
 * When the store cannot be read at all the organ says so in its own sentence,
 * and the page repeats it: "nothing remembered" and "not remembering at all"
 * are different answers about a person's data.
 */
import { useMemo } from 'react'
import { useSource } from './sources.ts'
import type { OrganMemory, OrganMemoryItem } from './organ.ts'
import css from './Pages.module.css'

/** The four systems, in the order the store declares them. */
const SYSTEMS = ['factual', 'episodic', 'procedural', 'documentary'] as const

/** Where a claim filed outside the four would land, if the store ever sent one. */
const OUTSIDE = 'other'

/**
 * The answer inside the published rows.
 * @param rows - what the source returned.
 * @returns the answer, or null when the organ did not send one.
 */
function asMemory(rows: readonly unknown[]): OrganMemory | null {
  const first = rows[0]
  if (typeof first !== 'object' || first === null) return null
  const answer = first as Partial<OrganMemory>
  if (!Array.isArray(answer.items)) return null
  return {
    store: answer.store ?? '',
    user: answer.user ?? '',
    total: answer.total ?? 0,
    past: answer.past ?? 0,
    classes: answer.classes ?? {},
    items: answer.items,
    error: answer.error ?? '',
  }
}

/**
 * A count said as words, since a lone figure reads as a total of nothing.
 * @param count - the figure.
 * @param one - the sentence for one.
 * @param many - the sentence for the rest.
 * @returns the phrase to print.
 */
function countText(count: number, one: string, many: string): string {
  return count === 1 ? one : `${count} ${many}`
}

/**
 * What a claim carries besides its sentence.
 * @param item - one remembered thing.
 * @returns the system, the confidence and the sources it cites.
 */
function metaOf(item: OrganMemoryItem): string {
  const system = item.class === '' ? 'unclassified' : item.class
  const confidence = item.confidence === null ? '' : `confidence ${item.confidence}`
  const cited = item.evidence.length === 0
    ? ''
    : countText(item.evidence.length, '1 source', 'sources')
  return [system, item.type, confidence, cited].filter(part => part !== '').join(' · ')
}

/** One remembered claim, in the store's own words. */
function Claim({ item }: { readonly item: OrganMemoryItem }) {
  const claim = item.statement === '' ? item.title : item.statement
  // The whole sentence stays in the document and in the export; the clamp is
  // visual, because a documentary claim can run to several hundred characters
  // and twenty of those in a column is a page nobody reads.
  return (
    <div className={css.line}>
      <span className={`${css.lineMain} ${css.clamp}`} title={claim}>{claim}</span>
      <span className={css.lineMeta}>{metaOf(item)}</span>
    </div>
  )
}

/** What REBAR remembers about its owner, read-only. */
export function PagesMemory() {
  const memory = useSource('memory')
  const answer = useMemo(() => asMemory(memory.rows), [memory.rows])

  if (memory.status !== 'ready') {
    const notice = memory.status === 'error'
      ? `The organ would not answer (${memory.reason}).`
      : 'Reading what the organ remembers.'
    return (
      <div className={css.sheet}>
        <div className={css.pageHead}>
          <div>
            <h1 className={css.h1}>Memory</h1>
            <p className={css.pageSub}>What the organ remembers, across its four systems.</p>
          </div>
        </div>
        <p className={css.empty} data-state={memory.status === 'error' ? 'error' : 'loading'}>{notice}</p>
      </div>
    )
  }
  if (answer === null) {
    return (
      <div className={css.sheet}>
        <div className={css.pageHead}>
          <div>
            <h1 className={css.h1}>Memory</h1>
            <p className={css.pageSub}>What the organ remembers, across its four systems.</p>
          </div>
        </div>
        <p className={css.empty} data-state="empty">The organ answered with no memory in it.</p>
      </div>
    )
  }
  if (answer.error !== '') {
    return (
      <div className={css.sheet}>
        <div className={css.pageHead}>
          <div>
            <h1 className={css.h1}>Memory</h1>
            <p className={css.pageSub}>What the organ remembers, across its four systems.</p>
          </div>
        </div>
        <p className={css.empty} data-state="error">{answer.error}</p>
        {answer.store === '' ? null : <p className={css.hint}>{answer.store}</p>}
      </div>
    )
  }

  const bySystem = new Map<string, OrganMemoryItem[]>()
  for (const item of answer.items) {
    const key = item.class === '' ? OUTSIDE : item.class
    const list = bySystem.get(key)
    if (list === undefined) bySystem.set(key, [item])
    else list.push(item)
  }
  const systems = [...SYSTEMS as readonly string[], OUTSIDE].filter(
    system => system !== OUTSIDE || bySystem.has(OUTSIDE),
  )
  const aside = answer.past === 0
    ? ''
    : `${countText(answer.past, '1 claim is', 'claims are')} set aside as no longer true`

  return (
    <div className={css.sheet}>
      <div className={css.pageHead}>
        <div>
          <h1 className={css.h1}>Memory</h1>
          <p className={css.pageSub}>
            {countText(answer.total, '1 remembered thing', 'remembered things')}
            {answer.store === '' ? '' : ` · ${answer.store}`}
            {aside === '' ? '' : ` · ${aside}`}
          </p>
        </div>
      </div>
      <div className={css.stats}>
        <div className={css.stat}>
          <span className={css.statValue}>{answer.total}</span>
          <span className={css.statLabel}>Remembered</span>
        </div>
        <div className={css.stat}>
          <span className={css.statValue}>{answer.past}</span>
          <span className={css.statLabel}>Set aside</span>
        </div>
        <div className={css.stat}>
          <span className={css.statValue}>{SYSTEMS.filter(system => (answer.classes[system] ?? 0) > 0).length}</span>
          <span className={css.statLabel}>Active systems</span>
        </div>
      </div>
      {answer.items.length === 0
        ? <p className={css.empty}>Nothing is remembered yet.</p>
        : null}
      {systems.map((system) => {
        const items = bySystem.get(system) ?? []
        const heading = system === OUTSIDE ? 'Outside the four systems' : system
        return (
          <section key={system} className={css.block}>
            <div className={css.blockHead}>
              <h2 className={css.h2}>{heading}</h2>
              <span className={css.blockCount}>{String(answer.classes[system] ?? items.length)}</span>
            </div>
            {items.length === 0
              ? <p className={css.empty}>Nothing {system === OUTSIDE ? 'outside them' : system} is remembered.</p>
              : (
                <div className={css.panel}>
                  {items.map((item, index) => (
                    <Claim key={item.id === '' ? `${system}-${index}` : item.id} item={item} />
                  ))}
                </div>
              )}
          </section>
        )
      })}
    </div>
  )
}

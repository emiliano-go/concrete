/**
 * The overview.
 *
 * One card per Host surface this layer can draw, with the count the Host gives
 * us right now. The cards are links into real routes, so the overview is a
 * doorway rather than a dashboard.
 */
import { words } from './labels.ts'
import { MATH_GROUP_TITLE, MATH_TOOLS } from './mathTools.ts'
import { openPage, type RebarRoute } from './pagesRoute.ts'
import { useSource } from './sources.ts'
import css from './Pages.module.css'

/** One surface, and where its page lives. */
interface Card {
  readonly name: string
  readonly note: string
  readonly route: RebarRoute
  readonly source?: string
}

/** The surfaces, grouped the way a reader thinks about them. */
const GROUPS: Array<{ readonly title: string; readonly cards: readonly Card[] }> = [
  {
    title: 'Time',
    cards: [
      {
        name: 'Calendar',
        note: 'Every task and reminder the Host will run, on the day it runs.',
        source: 'schedule',
        route: { kind: 'calendar' },
      },
    ],
  },
  {
    title: 'The Host',
    cards: [
      {
        name: 'Models',
        note: 'The providers and models this app can reach, as it lists them.',
        source: 'models',
        route: { kind: 'native', page: 'models' },
      },
      {
        name: 'Plugins',
        note: 'The bundles loaded into this app and what each one is doing.',
        source: 'plugins',
        route: { kind: 'native', page: 'plugins' },
      },
    ],
  },
  {
    title: MATH_GROUP_TITLE,
    cards: MATH_TOOLS.map((tool) => ({
      name: words(tool.name),
      note: tool.role,
      route: { kind: 'math', name: tool.name } as RebarRoute,
    })),
  },
]

function countOf(status: string, count: number): string {
  if (status === 'ready') return count === 1 ? '1 entry' : `${count} entries`
  if (status === 'error') return 'no answer'
  return 'reading'
}

/**
 * What a card's badge says.
 * @param card - the surface.
 * @param status - what its source is doing.
 * @param count - how many rows it has.
 * @returns the badge text.
 */
function badge(card: Card, status: string, count: number): string {
  if (card.source === undefined) return 'tool'
  return countOf(status, count)
}

function HubCard({ card }: { readonly card: Card }) {
  const { rows, status } = useSource(card.source ?? '')
  return (
    <button type="button" className={css.card} onClick={() => { openPage(card.route) }}>
      <span className={css.cardTop}>
        <span className={css.cardName}>{card.name}</span>
        <span className={css.count}>{badge(card, status, rows.length)}</span>
      </span>
      <span className={css.cardSample}>{card.note}</span>
      <span className={css.action}>Open page</span>
    </button>
  )
}

/** The overview page. */
export function PagesHub() {
  return (
    <div className={css.sheet}>
      <p className={css.kicker}>The harness, up close</p>
      <h1 className={css.h1}>What the Host holds</h1>
      <p className={css.lede}>
        Each surface below has its own page, drawn from what this app holds right
        now: its calendar, its models, its plugins. No model is asked anything to
        fill them.
      </p>
      {GROUPS.map((group) => (
        <section key={group.title}>
          <h2 className={css.h2}>{group.title}</h2>
          <div className={css.grid}>
            {group.cards.map((card) => (
              <HubCard key={card.name} card={card} />
            ))}
          </div>
        </section>
      ))}
      <p className={css.hint}>Reading only. Nothing on these pages changes the Host.</p>
    </div>
  )
}

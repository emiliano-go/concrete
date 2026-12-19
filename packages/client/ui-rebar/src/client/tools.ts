/**
 * The model's shipped toolset, as the composer needs to show it.
 *
 * This mirrors `tool_system/tools_registry.json` - every tool the model can
 * route to, with the fields it keeps - but says it in the shape a person can
 * act on: one example request per tool, ready to be dropped into the editor.
 * A tool the reader cannot see is a capability they never reach for, which is
 * the whole point of putting this in the composer.
 *
 * Every sample below was SENT to the running model and had to come back
 * recorded; phrases that only looked plausible ("flight to Lisbon", "applied
 * to Stripe for backend") abstained or fell through to the web, and an
 * example that does not work teaches the wrong habit. Re-verify a sample
 * against the registry's own keywords before changing one.
 */

/** One routable tool: what it is called and the phrase that reaches it. */
export interface RebarTool {
  /** Registry name, exactly as the model spells it. */
  readonly name: string
  /** Fields the model stores, in registry order. */
  readonly fields: readonly string[]
  /** A request that reaches this tool, written the way a person would. */
  readonly sample: string
}

/** A heading over a few related tools. */
interface RebarToolGroup {
  /** What this handful has in common. */
  readonly title: string
  /** The tools under it. */
  readonly tools: readonly RebarTool[]
}

/** Every shipped tool, grouped the way the work actually clusters. */
export const TOOL_GROUPS: readonly RebarToolGroup[] = [
  {
    title: 'Money and time',
    tools: [
      {
        name: 'expenses',
        fields: ['item', 'amount', 'date'],
        sample: 'i spent 25 on lunch',
      },
      {
        name: 'subscriptions',
        fields: ['title', 'amount', 'renewal'],
        sample: 'add a subscription: netflix 12 a month',
      },
      {
        name: 'invoices',
        fields: ['title', 'amount', 'due', 'done'],
        sample: 'create an invoice for Acme 400 due the 20th',
      },
      {
        name: 'travel',
        fields: ['title', 'city', 'date'],
        sample: 'add a trip to Paris on the 12th',
      },
      {
        name: 'meetings',
        fields: ['title', 'who', 'date', 'time', 'location'],
        sample: 'schedule a meeting with Ana on friday at 3pm',
      },
    ],
  },
  {
    title: 'Lists',
    tools: [
      {
        name: 'shopping',
        fields: ['item', 'qty', 'bought'],
        sample: 'add milk to my shopping list',
      },
      {
        name: 'inventory',
        fields: ['item', 'qty', 'location'],
        sample: 'add 5 cables to inventory',
      },
      {
        name: 'books',
        fields: ['title', 'due', 'done'],
        sample: 'add Dune to my books, due the 20th',
      },
      {
        name: 'meds',
        fields: ['title', 'time', 'done'],
        sample: 'took my amoxicillin at 8am',
      },
      {
        name: 'facts',
        fields: ['title', 'value', 'source'],
        sample: 'remember my plate is ABC123',
      },
    ],
  },
  {
    title: 'People and work',
    tools: [
      {
        name: 'contacts',
        fields: ['title', 'birthday', 'city'],
        sample: 'add contact Ana, birthday 4 March',
      },
      {
        name: 'crm',
        fields: ['title', 'contact', 'value'],
        sample: 'add a deal: Ana at Acme',
      },
      {
        name: 'issues',
        fields: ['title', 'assignee', 'due', 'done'],
        sample: 'add an issue: login bug, assign to Sam, due friday',
      },
      {
        name: 'jobs',
        fields: ['title', 'applied', 'done'],
        sample: 'log a job: backend at Stripe',
      },
      {
        name: 'messages',
        fields: ['title', 'recipient', 'done'],
        sample: 'add a message: email the team about the quarterly update',
      },
    ],
  },
]

/** How many tools the panel offers, for the chip's own label. */
export const TOOL_COUNT = TOOL_GROUPS.reduce(
  (n, group) => n + group.tools.length,
  0,
)

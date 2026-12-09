/**
 * The math server's tools, as pages.
 *
 * Nothing accumulates in these, so their pages cannot show rows the way a
 * record tool's page does. What they can show is what a call answers, what it
 * costs to call, and which of the five to reach for, and that last part is the
 * most useful thing here: the tactic ladder is search rather than the model,
 * and on the corpora this was measured on it closes statements the repair loop
 * does not. A page that hid that would be selling the model.
 *
 * The catalogue mirrors the served `tools/list` schema. It is written out
 * because the client has no way to ask a running MCP server for its tools, so
 * a tool added to the server without a line here is a page nobody wrote.
 */

/** One argument a math tool takes. */
export type MathArg = {
  /** The argument's wire name. */
  readonly name: string
  /** Whether the call fails without it. */
  readonly required: boolean
  /** What it carries, in a sentence. */
  readonly summary: string
}

/** One math tool, described for its page. */
export type MathTool = {
  /** The tool name as the server serves it. */
  readonly name: string
  /** What the call answers, in one line. */
  readonly role: string
  /** What it actually does, including what it is worse at. */
  readonly body: string
  /** The arguments in the order the schema lists them. */
  readonly args: readonly MathArg[]
  /** A phrase a reader could put in the composer. */
  readonly example: string
}

/** The heading the math tools are filed under. */
export const MATH_GROUP_TITLE = 'Math and proof'

/** Every math tool, in the order the server lists them. */
export const MATH_TOOLS: readonly MathTool[] = [
  {
    name: 'math_ask',
    role: 'Their words in, a quoted Lean statement and its verdict out.',
    body: 'Passes the sentence as a person said it, reads it against a fixed '
      + 'catalogue of encodings, quotes the Lean statement it chose so the '
      + 'choice can be argued with, then checks that statement. The catalogue '
      + 'reads arithmetic and comparisons, lists and propositions, derivatives '
      + 'and limits and series, definite integrals and antiderivatives, '
      + 'equations up to degree five and factorisations; a sentence outside it '
      + 'is refused with the words it could not read rather than guessed at. '
      + 'Reach for it when the request is informal. When a Lean statement '
      + 'already exists, math_ladder is the shorter path.',
    args: [
      { name: 'question', required: true, summary: 'The words as the person asked them.' },
      { name: 'project', required: false, summary: 'Which Lean project to read the statement against.' },
      { name: 'timeout', required: false, summary: 'How long Lean may spend before the call gives up.' },
    ],
    example: 'the integral of x squared from 0 to 1',
  },
  {
    name: 'math_status',
    role: 'What is installed, and what to run when it is not.',
    body: 'Report the model, Lean, Mathlib and the corpora, each with its path '
      + 'and the command that installs it. This is the first call on an '
      + 'unfamiliar machine: the other four fail in ways that look like a '
      + 'wrong proof when the truth is a missing Lean.',
    args: [],
    example: 'what math tooling is installed here?',
  },
  {
    name: 'math_check',
    role: "Lean's verdict on source you already wrote.",
    body: 'Compiles Lean source and returns the verdict with diagnostics. '
      + 'Placeholders never pass: a statement carrying sorry or admit is not '
      + 'a proof, and the check says so rather than reporting success.',
    args: [
      { name: 'source', required: true, summary: 'Lean source to compile.' },
      { name: 'project', required: false, summary: 'Which Lean project to compile it in.' },
    ],
    example: 'check this Lean source with math_check',
  },
  {
    name: 'math_ladder',
    role: 'Search, not the model: rfl, decide and simp first, grind last.',
    body: 'Tries the ordered tactic ladder against a statement and reports '
      + 'which rung closed it, which rungs it tried, and what the ones that '
      + 'failed said. A conjunction is split first and the rungs retried on '
      + 'each side, which is the one thing none of them does by itself. It is '
      + 'the stronger of the two ways to prove here, and it costs no model '
      + 'call, so it belongs before math_prove rather than after it.',
    args: [
      { name: 'statement', required: true, summary: 'The Lean statement to close.' },
      { name: 'prelude', required: false, summary: 'Imports or definitions the statement needs.' },
      { name: 'project', required: false, summary: 'Which Lean project to run in.' },
      { name: 'timeout', required: false, summary: 'How long Lean may spend.' },
    ],
    example: 'close this statement with the tactic ladder: 2 + 2 = 4',
  },
  {
    name: 'math_prove',
    role: "The model's repair loop, one round at a time.",
    body: 'Generates a proof, has Lean judge it, and feeds the diagnostics '
      + 'into the next round, reporting every round so a failure is visible '
      + 'instead of asserted. On the measured corpora it solves nothing the '
      + 'ladder misses, which is worth knowing before paying for rounds.',
    args: [
      { name: 'statement', required: true, summary: 'The Lean statement to prove.' },
      { name: 'prelude', required: false, summary: 'Imports or definitions the statement needs.' },
      { name: 'rounds', required: false, summary: 'How many repair rounds to run.' },
      { name: 'candidates', required: false, summary: 'How many proofs to generate per round.' },
      { name: 'bytes', required: false, summary: 'How much of the diagnostics to feed back.' },
      { name: 'project', required: false, summary: 'Which Lean project to run in.' },
    ],
    example: 'prove this by the repair loop: 2 + 2 = 4',
  },
]

/**
 * The math tool a name points at.
 * @param name - a tool name from the route.
 * @returns the tool, or null when the name is not one of these.
 */
export function mathTool(name: string): MathTool | null {
  for (const tool of MATH_TOOLS) if (tool.name === name) return tool
  return null
}

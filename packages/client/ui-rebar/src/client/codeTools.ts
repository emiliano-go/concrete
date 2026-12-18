/**
 * The code server's tools, as pages.
 *
 * The same shape as the math catalogue: one entry per tool the server serves,
 * with what it answers, what it takes, and what it is worse at. The client
 * cannot ask a running MCP server for its schema, so the catalogue is written
 * out; a tool added to the server without a line here is a page nobody wrote.
 * Keep it in step with `tools/list` from `codegen/serve`.
 */

/** One argument a code tool takes. */
export type CodeArg = {
  /** The argument's wire name. */
  readonly name: string
  /** Whether the call fails without it. */
  readonly required: boolean
  /** What it carries, in a sentence. */
  readonly summary: string
}

/** One code tool, described for its page. */
export type CodeTool = {
  /** The tool name as the server serves it. */
  readonly name: string
  /** What the call answers, in one line. */
  readonly role: string
  /** What it actually does, including what it is worse at. */
  readonly body: string
  /** The arguments in the order the schema lists them. */
  readonly args: readonly CodeArg[]
  /** A phrase a reader could put in the composer. */
  readonly example: string
}

/** The heading the code tools are filed under. */
export const CODE_GROUP_TITLE = 'Code and review'

/** Every code tool, in the order the server lists them. */
export const CODE_TOOLS: readonly CodeTool[] = [
  {
    name: 'code_status',
    role: 'What is installed, and what to run when it is not.',
    body: 'Reports the code model, the network it runs on and the tools it serves, '
      + 'each with its path and the command that installs it. This is the first '
      + 'call on an unfamiliar machine: the other five fail in ways that look like '
      + 'a bad repository when the truth is a missing checkout.',
    args: [],
    example: 'what code tooling is installed here?',
  },
  {
    name: 'code_review',
    role: 'A reading of the code, and what is wrong with it.',
    body: 'Reads a file, or a diff against the version it was given, and reports '
      + 'what it finds in the order that matters: a thing that is wrong before a '
      + 'thing that is merely odd. Findings are advisory. Nothing here edits the '
      + 'file it read.',
    args: [
      { name: 'path', required: true, summary: 'The file or directory to read.' },
      { name: 'diff', required: false, summary: 'A diff to review instead of the whole file.' },
    ],
    example: 'review codegen/shapegen.py for anything wrong',
  },
  {
    name: 'code_outline',
    role: 'The shape of a file: its symbols, in order, without the bodies.',
    body: 'Lists what a file defines, in the order it defines them, so a large '
      + 'file can be read by its shape before its text. It is not a parser for '
      + 'every language: where it cannot see a definition, the definition is '
      + 'missing from the outline rather than guessed at.',
    args: [
      { name: 'path', required: true, summary: 'The file to outline.' },
    ],
    example: 'outline codegen/server.py',
  },
  {
    name: 'code_explain',
    role: 'What a piece of code does, in words.',
    body: 'Reads the code at a path and explains it at the level the question '
      + 'asks for. Without a question it explains the file as a whole; with one '
      + 'it stays on that part. It explains what is written, not what ought to '
      + 'have been written, so a bug is described as the code behaves.',
    args: [
      { name: 'path', required: true, summary: 'The file or directory to read.' },
      { name: 'question', required: false, summary: 'What to explain, when the whole file is too much.' },
    ],
    example: 'explain how codegen/shapegen.py builds a shape',
  },
  {
    name: 'code_scaffold',
    role: "A new file's skeleton, from a path and a name.",
    body: 'Writes the structure a new file starts from: the module docstring, the '
      + 'imports it needs, and one empty definition per name it was given, in the '
      + 'style of the files beside it. It is a starting point, not a finished '
      + 'file; the bodies are the next call.',
    args: [
      { name: 'path', required: true, summary: 'Where the new file goes.' },
      { name: 'name', required: true, summary: 'What the file is for, as a name.' },
    ],
    example: 'scaffold codegen/outline.py with a parser and a formatter',
  },
  {
    name: 'code_generate',
    role: 'Write code from an instruction, against the files it is given.',
    body: 'The general call: an instruction in words, and the files it should be '
      + 'read against. It is the one to reach for when the request is neither a '
      + 'review, an outline, an explanation nor a skeleton. It writes text; where '
      + 'it writes depends on the instruction, so a call that should change a '
      + 'file says so.',
    args: [
      { name: 'instruction', required: true, summary: 'What to write, in words.' },
      { name: 'path', required: false, summary: 'A file or directory to read first.' },
    ],
    example: 'write a test for shapegen.py next to it',
  },
]

/**
 * The code tool a name points at.
 * @param name - a tool name from the route.
 * @returns the tool, or null when the name is not one of these.
 */
export function codeTool(name: string): CodeTool | null {
  for (const tool of CODE_TOOLS) if (tool.name === name) return tool
  return null
}

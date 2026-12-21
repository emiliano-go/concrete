/**
 * The small, honest reading a shell row can make of a command: what kind of
 * workspace operation it is, and which paths it names.
 *
 * This is a label, not a parser for the shell. It reads the first command word
 * (skipping wrappers and leading assignments), treats a redirection as a
 * write, and keeps only tokens that look like paths plus the targets of
 * operations whose arguments are paths by definition. A token it cannot place
 * is dropped rather than shown as a file the command never touched.
 */

/** What a shell command does to the workspace, as the row states it. */
export type ShellOperation = 'run' | 'read' | 'search' | 'write' | 'edit' | 'delete' | 'move' | 'copy'

/** The operation and the paths a command names. */
export interface ShellCommandModel {
  /** The command's dominant workspace operation. */
  readonly operation: ShellOperation
  /** Paths in command order, without flags or duplicates. */
  readonly paths: readonly string[]
}

/** How many paths one row names before the rest are dropped as noise. */
const MAX_PATHS = 6

/** First word to operation. A command absent here is `run`. */
const OPERATIONS: Readonly<Record<string, ShellOperation>> = {
  cat: 'read',
  head: 'read',
  tail: 'read',
  less: 'read',
  more: 'read',
  bat: 'read',
  nl: 'read',
  wc: 'read',
  file: 'read',
  stat: 'read',
  tree: 'read',
  ls: 'read',
  find: 'search',
  fd: 'search',
  grep: 'search',
  rg: 'search',
  ag: 'search',
  locate: 'search',
  tee: 'write',
  touch: 'write',
  mkdir: 'write',
  truncate: 'write',
  dd: 'write',
  ln: 'write',
  patch: 'edit',
  rm: 'delete',
  rmdir: 'delete',
  unlink: 'delete',
  shred: 'delete',
  mv: 'move',
  rename: 'move',
  cp: 'copy',
  rsync: 'copy',
  install: 'copy',
}

/** Commands whose non-flag arguments are paths even without a slash or extension. */
const PATH_ARGUMENTS: ReadonlySet<string> = new Set([
  'cat', 'cp', 'dd', 'install', 'ln', 'mkdir', 'mv', 'rename', 'rm', 'rmdir', 'rsync', 'shred',
  'tee', 'touch', 'truncate', 'unlink',
])

/** Commands whose first non-flag argument is a program or pattern, not a path. */
const PROGRAM_ARGUMENTS: ReadonlySet<string> = new Set([
  'awk', 'cut', 'grep', 'jq', 'perl', 'rg', 'sed',
])

/** Words that prefix the real command instead of being one. */
const WRAPPERS: ReadonlySet<string> = new Set([
  'sudo', 'env', 'command', 'builtin', 'time', 'nohup', 'exec', 'nice', 'ionice', 'stdbuf',
])

/** Shell operators that are never a path. */
const OPERATORS: ReadonlySet<string> = new Set([
  '|', '||', '&&', ';', '&', '(', ')', '{', '}', '<', '>', '>>', '<<', '<<<', '2>', '2>>', '&>',
])

/** Leading `NAME=value` assignment. */
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/

/** Split a command line into words, keeping quoted runs together. */
function words(command: string): string[] {
  const out: string[] = []
  const pattern = /"((?:\\.|[^"\\])*)"|'([^']*)'|(\S+)/g
  for (const match of command.matchAll(pattern)) {
    out.push(match[1] ?? match[2] ?? match[3] ?? '')
  }
  return out
}

/** The command word, with leading assignments and wrapper prefixes removed. */
function commandWord(list: readonly string[]): string {
  let index = 0
  while (index < list.length) {
    const word = list[index] ?? ''
    if (ASSIGNMENT.test(word)) {
      index += 1
      continue
    }
    const base = word.split('/').at(-1) ?? word
    if (!WRAPPERS.has(base)) return base
    index += 1
    while (list[index]?.startsWith('-') === true) index += 1
  }
  return ''
}

/** Whether a token can stand for a path on screen. */
function looksLikePath(token: string): boolean {
  if (token === '' || token.startsWith('-') || OPERATORS.has(token)) return false
  if (token.includes('/') || token.startsWith('.') || token.startsWith('~')) return true
  return /\.[A-Za-z0-9_-]{1,12}$/.test(token)
}

/** Redirection targets: `> out`, `>> log`, `2> err`, and `< in`. */
function redirectTargets(command: string): string[] {
  const out: string[] = []
  for (const match of command.matchAll(/(?:^|[^&>])(?:>>?|<)\s*([^\s;&|]+)/g)) {
    const target = match[1]
    if (target !== undefined && !OPERATORS.has(target)) out.push(target)
  }
  return out
}

/** Whether the command writes through a redirection rather than only printing. */
function redirects(command: string): boolean {
  return /(?:^|[^&>])>>?\s*[^\s;&|]/.test(command)
}

/**
 * Read one command line into the operation and paths the row shows.
 * @param command - the command text, complete or still streaming.
 * @returns the operation (run when nothing is recognized) and up to six paths.
 */
export function readShellCommand(command: string): ShellCommandModel {
  const list = words(command)
  const word = commandWord(list)
  const operation: ShellOperation = redirects(command)
    ? 'write'
    : word === 'sed' && list.includes('-i') ? 'edit'
      : word === 'perl' && list.some(token => /^-p?i/.test(token)) ? 'edit'
        : word === 'git' && list.includes('apply') ? 'edit'
          : OPERATIONS[word] ?? 'run'
  const paths: string[] = []
  const add = (path: string): void => {
    if (path === '' || paths.includes(path) || paths.length >= MAX_PATHS) return
    paths.push(path)
  }
  for (const target of redirectTargets(command)) add(target)
  const commandIndex = list.findIndex(token => (token.split('/').at(-1) ?? token) === word)
  let skippedProgram = !PROGRAM_ARGUMENTS.has(word)
  for (const token of list.slice(commandIndex + 1)) {
    if (OPERATORS.has(token)) continue
    if (token.startsWith('of=') || token.startsWith('if=')) {
      add(token.slice(3))
      continue
    }
    if (!token.startsWith('-') && !skippedProgram) {
      skippedProgram = true
      continue
    }
    if (looksLikePath(token)
      || (PATH_ARGUMENTS.has(word) && !token.startsWith('-') && !/^\d+$/.test(token))) add(token)
  }
  return { operation, paths }
}

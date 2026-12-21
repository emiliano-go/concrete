/**
 * The shell row's reading of a command: operation labels and the paths it
 * names. Heuristics are pinned here so a change to the classifier is a
 * deliberate change to what the row claims, not a silent drift.
 */
import { describe, expect, it } from 'vitest'
import { readShellCommand } from '../src/client/shellCommand.ts'

describe('readShellCommand', () => {
  it.each([
    ['cat README.md', 'read', ['README.md']],
    ['printf hi > out.txt', 'write', ['out.txt']],
    ['sed -i s/a/b/ src/app.ts', 'edit', ['src/app.ts']],
    ['rm -rf build', 'delete', ['build']],
    ['mv old.txt new.txt', 'move', ['old.txt', 'new.txt']],
    ['cp src/a.ts src/b.ts', 'copy', ['src/a.ts', 'src/b.ts']],
    ['grep -r TODO src/app.ts', 'search', ['src/app.ts']],
    ['dd if=in.txt of=out.txt', 'write', ['in.txt', 'out.txt']],
    ['pnpm test', 'run', []],
  ])('reads %s as %s', (command, operation, paths) => {
    expect(readShellCommand(command)).toEqual({ operation, paths })
  })

  it('keeps the command order and drops a repeated path', () => {
    expect(readShellCommand('cat a.txt b.txt a.txt')).toEqual({
      operation: 'read',
      paths: ['a.txt', 'b.txt'],
    })
  })

  it('reads nothing from an empty command', () => {
    expect(readShellCommand('')).toEqual({ operation: 'run', paths: [] })
  })
})

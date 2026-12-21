// @vitest-environment jsdom

/**
 * The plugin registers a row for every verb of both served models.
 *
 * The rows are the seam the transcript draws through, so a verb the catalogue
 * documents but the plugin forgets falls back to the generic row, which prints
 * a Markdown answer as source. This pins the registration itself rather than
 * the rendering: every name in each catalogue, under its own server prefix.
 */
import { describe, expect, it } from 'vitest'
import { apply } from '../src/client/index.ts'
import { CODE_SERVER_PREFIX, CODE_TOOLS, CodeToolView } from '../src/client/CodeToolView.tsx'
import { MATH_SERVER_PREFIX, MATH_TOOLS, MathToolView } from '../src/client/MathToolView.tsx'
import { SHELL_TOOLS, ShellToolView } from '../src/client/ShellToolView.tsx'

/** One slot registration, as the plugin made it. */
interface Entry {
  readonly name: string
  readonly key?: string | undefined
  readonly priority?: number | undefined
  readonly component: unknown
}

/** Run the plugin against a slot registry that records what it registers. */
function registered(): Entry[] {
  const entries: Entry[] = []
  const slots = {
    inject: (_name: string, register: () => unknown) => { register(); return () => undefined },
    register: (options: { name: string; key?: string; priority?: number }, component: unknown) => {
      entries.push({ name: options.name, key: options.key, priority: options.priority, component })
      return () => undefined
    },
  }
  const ctx = {
    slots,
    effect: (run: () => unknown) => { run(); return () => undefined },
    uiConversation: { events: { register: () => () => undefined } },
    remote: {
      models: { catalog: async () => ({ ok: true, value: [] }) },
      schedule: {},
      pluginManager: {},
    },
    remoteAccess: { whenAccess: () => () => undefined },
    layout: {
      toggleSidebar: () => undefined,
      selectPanel: () => undefined,
      panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => undefined },
    },
  }
  apply(ctx as never)
  return entries
}

describe('the rebar plugin', () => {
  it('registers one tool row per math and code verb, under each server prefix', () => {
    const rows = registered().filter(entry => entry.name === 'tool.call.toolview')
    expect(rows.filter(entry => entry.key?.startsWith(MATH_SERVER_PREFIX)).map(entry => entry.key))
      .toEqual(MATH_TOOLS.map(tool => `${MATH_SERVER_PREFIX}${tool}`))
    expect(rows.filter(entry => entry.key?.startsWith(CODE_SERVER_PREFIX)).map(entry => entry.key))
      .toEqual(CODE_TOOLS.map(tool => `${CODE_SERVER_PREFIX}${tool}`))
  })

  it('draws code verbs with the code row and math verbs with the math row', () => {
    const rows = registered().filter(entry => entry.name === 'tool.call.toolview')
    expect(rows.find(entry => entry.key === `${CODE_SERVER_PREFIX}code_review`)?.component).toBe(CodeToolView)
    expect(rows.find(entry => entry.key === `${MATH_SERVER_PREFIX}math_prove`)?.component).toBe(MathToolView)
  })

  it('registers the shell row for every served shell name, ahead of the generic row', () => {
    const rows = registered().filter(entry => entry.name === 'tool.call.toolview')
    for (const tool of SHELL_TOOLS) {
      const row = rows.find(entry => entry.key === tool)
      expect(row?.component).toBe(ShellToolView)
      // Lower priority wins a keyed slot; the generic Bash row registers at 0.
      expect(row?.priority).toBe(-10)
    }
  })
})

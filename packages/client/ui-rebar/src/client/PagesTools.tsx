/**
 * Tool management: every tool the organ keeps, with its count, fields,
 * actions and capability contract in one place.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  IconChecklistOutlineRegular, IconClockOutlineRegular, IconDatabaseOutlineRegular,
  IconDataOutlineRegular, IconFolderOpenOutlineRegular, IconPluginPinwheelOutlineRegular,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import { toolName } from './labels.ts'
import { openPage } from './pagesRoute.ts'
import { useSource } from './sources.ts'
import { TOOL_GROUPS } from './tools.ts'
import type { OrganCapability, OrganTool } from './organ.ts'
import { ORGAN_ORIGIN, ORGAN_UI_HEADERS } from './organ.ts'
import css from './Pages.module.css'

const GROUP_ICONS = new Map<string, ReactNode>([
  ['Money and time', <IconClockOutlineRegular size={18} key="money" />],
  ['Lists', <IconChecklistOutlineRegular size={18} key="lists" />],
  ['People and work', <IconFolderOpenOutlineRegular size={18} key="people" />],
])

function asTools(rows: readonly unknown[]): readonly OrganTool[] {
  const tools: OrganTool[] = []
  for (const row of rows) {
    if (typeof row !== 'object' || row === null) continue
    const tool = row as Partial<OrganTool>
    if (typeof tool.name !== 'string' || !Array.isArray(tool.records)) continue
    tools.push(tool as OrganTool)
  }
  return tools
}

function asCapabilities(rows: readonly unknown[]): readonly OrganCapability[] {
  const caps: OrganCapability[] = []
  for (const row of rows) {
    if (typeof row !== 'object' || row === null) continue
    const cap = row as Partial<OrganCapability>
    if (typeof cap.tool !== 'string' || cap.tool === '') continue
    caps.push(cap as OrganCapability)
  }
  return caps
}

function countText(count: number, one: string, many: string): string {
  return count === 1 ? one : `${count} ${many}`
}

function matches(query: string, ...values: readonly string[]): boolean {
  if (query === '') return true
  const needle = query.toLowerCase()
  return values.some(value => value.toLowerCase().includes(needle))
}

interface McpProfileRow {
  readonly name: string
  readonly builtin: boolean
  readonly tiers: readonly string[]
  readonly allow: readonly string[]
  readonly deny: readonly string[]
}

interface McpProfileState {
  readonly active: string
  readonly profiles: readonly McpProfileRow[]
}

function profileSummary(profile: McpProfileRow): string {
  if (profile.tiers.includes('destructive')) return 'Read, write and destructive tools'
  if (profile.tiers.includes('write')) return 'Read and write tools'
  return 'Read-only tools'
}

function McpProfileCard() {
  const [state, setState] = useState<McpProfileState | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let live = true
    void (async () => {
      try {
        const response = await fetch(`${ORGAN_ORIGIN}/v1/rebar/mcp/profile`, { cache: 'no-store', headers: ORGAN_UI_HEADERS })
        const body = await response.json() as McpProfileState & { readonly error?: string }
        if (!response.ok) throw new Error(body.error ?? `the organ answered http ${response.status}`)
        if (live) setState(body)
      } catch (cause) {
        if (live) setError(cause instanceof Error ? cause.message : String(cause))
      }
    })()
    return () => { live = false }
  }, [])

  const change = async (profile: string): Promise<void> => {
    setSaving(true)
    setError('')
    try {
      const response = await fetch(`${ORGAN_ORIGIN}/v1/rebar/mcp/profile`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...ORGAN_UI_HEADERS },
        body: JSON.stringify({ profile }),
      })
      const body = await response.json() as McpProfileState & { readonly error?: string }
      if (!response.ok) throw new Error(body.error ?? `the organ answered http ${response.status}`)
      setState(body)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setSaving(false)
    }
  }

  const active = state?.profiles.find(profile => profile.name === state.active)
  return (
    <section className={css.mcpProfileCard}>
      <div className={css.mcpProfileCopy}>
        <h2 className={css.h2}>MCP access</h2>
        <p className={css.mcpProfileText}>
          {active === undefined ? 'Loading tool permissions...' : profileSummary(active)}
        </p>
        {active?.allow.length ? <p className={css.mcpProfileText}>Only {active.allow.join(', ')}</p> : null}
      </div>
      <select
        className={css.boardInput}
        aria-label="MCP access profile"
        disabled={state === null || saving}
        value={state?.active ?? ''}
        onChange={(event) => { void change(event.target.value) }}
      >
        {state === null ? <option value="">Loading...</option> : null}
        {state?.profiles.map(profile => (
          <option key={profile.name} value={profile.name}>
            {profile.name}{profile.builtin ? '' : ' (custom)'}
          </option>
        ))}
      </select>
      {(active?.tiers.includes('destructive') ?? false) ? (
        <p className={css.mcpProfileDanger}>Danger profile: tools can delete or destroy data.</p>
      ) : null}
      {error === '' ? null : <p className={css.inlineError}>{error}</p>}
    </section>
  )
}

function ToolCard({
  name,
  stored,
  capability,
  icon,
}: {
  readonly name: string
  readonly stored: OrganTool | undefined
  readonly capability: OrganCapability | undefined
  readonly icon: ReactNode
}) {
  const fields = stored?.fields ?? Object.keys(capability?.answers ?? {})
  const actions = stored?.actions ?? capability?.actions ?? []
  const count = stored?.count ?? 0
  return (
    <article className={css.toolCard}>
      <div className={css.toolTop}>
        <span className={css.toolIcon} aria-hidden="true">{icon}</span>
        <div className={css.toolTitleGroup}>
          <h3 className={css.toolName}>{toolName(name)}</h3>
          <span className={css.toolMeta}>
            {stored === undefined ? 'Built-in' : countText(count, '1 record', 'records')}
          </span>
        </div>
        <span className={css.toolBadge}>{capability?.level ?? 'local'}</span>
      </div>
      {capability?.description ? <p className={css.toolDescription}>{capability.description}</p> : null}
      <div className={css.toolChips}>
        {fields.slice(0, 6).map(field => <span key={field} className={css.chip}>{field}</span>)}
      </div>
      <div className={css.toolFoot}>
        <span className={css.toolActions}>{actions.join(' · ')}</span>
        {stored === undefined ? (
          <span className={css.toolNoTable}>BUILT-IN</span>
        ) : (
          <button type="button" className={css.ghostButton} onClick={() => { openPage({ kind: 'tool', tool: name }) }}>
            Open records
          </button>
        )}
      </div>
    </article>
  )
}

/** The dedicated tool management page. */
export function PagesTools() {
  const records = useSource('records')
  const capabilities = useSource('capabilities')
  const [query, setQuery] = useState('')
  const tools = useMemo(() => asTools(records.rows), [records.rows])
  const caps = useMemo(() => asCapabilities(capabilities.rows), [capabilities.rows])
  const byName = useMemo(() => new Map(tools.map(tool => [tool.name, tool])), [tools])
  const capByName = useMemo(() => new Map(caps.map(cap => [cap.tool, cap])), [caps])
  const totalRecords = tools.reduce((sum, tool) => sum + tool.count, 0)
  const listed = new Set(TOOL_GROUPS.flatMap(group => group.tools.map(tool => tool.name)))
  const extra = tools.filter(tool => !listed.has(tool.name))
  const builtins = caps.filter(cap => byName.get(cap.tool) === undefined)

  return (
    <div className={css.sheet}>
      <div className={css.pageHead}>
        <div>
          <h1 className={css.h1}>Tools</h1>
          <p className={css.pageSub}>Everything the model can use, what it stores, and what its contract allows.</p>
        </div>
        <input
          className={css.search}
          type="search"
          placeholder="Search tools, fields, actions..."
          aria-label="Search tools"
          value={query}
          onChange={(event) => { setQuery(event.target.value) }}
        />
      </div>

      <McpProfileCard />

      <div className={css.stats}>
        <div className={css.stat}>
          <span className={css.statValue}>{tools.length + builtins.length}</span>
          <span className={css.statLabel}>Tools installed</span>
        </div>
        <div className={css.stat}>
          <span className={css.statValue}>{totalRecords}</span>
          <span className={css.statLabel}>Records kept</span>
        </div>
        <div className={css.stat}>
          <span className={css.statValue}>{caps.length}</span>
          <span className={css.statLabel}>Contracts declared</span>
        </div>
      </div>

      {records.status === 'error' || capabilities.status === 'error' ? (
        <p className={css.inlineError}>Some tool data could not be read. {records.reason || capabilities.reason}</p>
      ) : null}

      {TOOL_GROUPS.map((group) => {
        const rows = group.tools.filter(tool => matches(
          query, tool.name, toolName(tool.name), tool.sample, ...tool.fields,
          capByName.get(tool.name)?.description ?? '',
        ))
        if (rows.length === 0) return null
        return (
          <section key={group.title} className={css.block}>
            <div className={css.blockHead}>
              <h2 className={css.h2}>{group.title}</h2>
              <span className={css.blockCount}>{rows.length}</span>
            </div>
            <div className={css.toolGrid}>
              {rows.map(tool => (
                <ToolCard
                  key={tool.name}
                  name={tool.name}
                  stored={byName.get(tool.name)}
                  capability={capByName.get(tool.name)}
                  icon={GROUP_ICONS.get(group.title) ?? <IconDatabaseOutlineRegular size={18} />}
                />
              ))}
            </div>
          </section>
        )
      })}

      {extra.length === 0 ? null : (
        <section className={css.block}>
          <div className={css.blockHead}>
            <h2 className={css.h2}>Also tracked</h2>
            <span className={css.blockCount}>{extra.length}</span>
          </div>
          <div className={css.toolGrid}>
            {extra
              .filter(tool => matches(query, tool.name, toolName(tool.name), ...tool.fields))
              .map(tool => (
                <ToolCard
                  key={tool.name}
                  name={tool.name}
                  stored={tool}
                  capability={capByName.get(tool.name)}
                  icon={<IconDataOutlineRegular size={18} />}
                />
              ))}
          </div>
        </section>
      )}

      {builtins.length === 0 ? null : (
        <section className={css.block}>
          <div className={css.blockHead}>
            <h2 className={css.h2}>Built-in capabilities</h2>
            <span className={css.blockCount}>{builtins.length}</span>
          </div>
          <div className={css.toolGrid}>
            {builtins
              .filter(cap => matches(query, cap.tool, toolName(cap.tool), cap.description, ...cap.actions))
              .map(cap => (
                <ToolCard
                  key={cap.tool}
                  name={cap.tool}
                  stored={undefined}
                  capability={cap}
                  icon={<IconPluginPinwheelOutlineRegular size={18} />}
                />
              ))}
          </div>
        </section>
      )}

      {records.status === 'ready' && capabilities.status === 'ready' && tools.length === 0 && builtins.length === 0 ? (
        <p className={css.empty}>No tools match this search.</p>
      ) : null}
    </div>
  )
}

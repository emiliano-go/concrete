/**
 * Generic dashboard connections over standard MCP servers.
 */
import { useState, type FormEvent } from 'react'
import {
  IconPlusOutlineRegular, IconRefreshOutlineRegular, IconTrashOutlineRegular,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import {
  deleteConnection, discoverConnectionTools, loadConnections, saveConnectionDraft,
  testConnectionDraft, useConnections, type ConnectionDraft, type McpToolInfo,
} from './connections.ts'
import { ConnectionItems } from './ConnectionsWidget.tsx'
import css from './Pages.module.css'

const DEFAULT_DRAFT: ConnectionDraft = {
  title: '',
  server: '',
  serverConfig: { name: '', transport: 'stdio', command: '', args: '', env: '' },
  tool: '',
  args: '{}',
  widget: 'list',
  mapping: {},
  refreshSeconds: 300,
}

function toolSummary(tool: McpToolInfo | undefined): string {
  if (tool === undefined) return 'Pick a tool to see its description.'
  return tool.description || 'No description supplied by the MCP server.'
}

function schemaProperties(tool: McpToolInfo | undefined): readonly string[] {
  if (tool === undefined) return []
  const schema = tool.inputSchema
  if (typeof schema !== 'object' || schema === null) return []
  const props = (schema as { readonly properties?: unknown }).properties
  if (typeof props !== 'object' || props === null) return []
  return Object.keys(props as Record<string, unknown>)
}

/** The Connections management page. */
export function PagesConnections() {
  const state = useConnections()
  const [formOpen, setFormOpen] = useState(state.connections.length === 0)
  const [draft, setDraft] = useState<ConnectionDraft>(DEFAULT_DRAFT)
  const [tools, setTools] = useState<readonly McpToolInfo[]>([])
  const [discovering, setDiscovering] = useState(false)
  const [testing, setTesting] = useState(false)
  const [preview, setPreview] = useState<Awaited<ReturnType<typeof testConnectionDraft>> | null>(null)
  const [error, setError] = useState('')

  const patch = (next: Partial<ConnectionDraft>): void => {
    setDraft(current => ({ ...current, ...next }))
  }
  const patchServer = (next: Partial<NonNullable<ConnectionDraft['serverConfig']>>): void => {
    setDraft(current => ({ ...current, serverConfig: { ...(current.serverConfig ?? { name: '', transport: 'stdio' }), ...next } }))
  }

  const discover = async (): Promise<void> => {
    setError('')
    setDiscovering(true)
    try {
      const found = await discoverConnectionTools(draft.serverConfig ?? {
        name: draft.server, transport: 'stdio',
      })
      setTools(found)
      if (draft.tool === '' && found.length > 0) patch({ tool: found[0]?.name ?? '' })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setDiscovering(false)
    }
  }

  const test = async (): Promise<void> => {
    setError('')
    setTesting(true)
    try {
      const result = await testConnectionDraft({
        ...draft,
        server: draft.server || draft.serverConfig?.name || 'mcp',
      })
      setPreview(result)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setTesting(false)
    }
  }

  const save = async (event: FormEvent): Promise<void> => {
    event.preventDefault()
    setError('')
    try {
      await saveConnectionDraft({
        ...draft,
        server: draft.server || draft.serverConfig?.name || 'mcp',
      })
      setFormOpen(false)
      setDraft(DEFAULT_DRAFT)
      setTools([])
      setPreview(null)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }

  const selectedTool = tools.find(tool => tool.name === draft.tool)
  const properties = schemaProperties(selectedTool)

  return (
    <div className={css.sheet}>
      <div className={css.pageHead}>
        <div>
          <h1 className={css.h1}>Connections</h1>
          <p className={css.pageSub}>Connect any standard MCP server and choose how its tool results appear on the dashboard.</p>
        </div>
        <div className={css.pageActions}>
          <button type="button" className={css.ghostButton} onClick={() => { void loadConnections(true) }}>
            <IconRefreshOutlineRegular size={14} /> Refresh
          </button>
          <button type="button" className={css.primaryButton} onClick={() => { setFormOpen(true); setError(''); setPreview(null) }}>
            <IconPlusOutlineRegular size={14} /> New connection
          </button>
        </div>
      </div>

      {error === '' ? null : <p className={css.inlineError}>{error}</p>}
      {state.error === '' ? null : <p className={css.inlineError}>{state.error}</p>}

      {state.connections.length === 0 && !formOpen ? (
        <div className={css.canvasConnectCard}>
          <h2 className={css.canvasConnectTitle}>No connections yet</h2>
          <p className={css.canvasConnectText}>
            Add any standard MCP server: a command or a streamable HTTP URL. You can discover its
            tools, test the result, and save it as a dashboard widget.
          </p>
          <div><button type="button" className={css.primaryButton} onClick={() => { setFormOpen(true) }}>Create the first connection</button></div>
        </div>
      ) : null}

      {state.connections.length > 0 ? (
        <div className={css.toolGrid}>
          {state.connections.map((connection) => {
            const entry = state.feed.find(item => item.id === connection.id)
            return (
              <article key={connection.id} className={css.toolCard}>
                <div className={css.toolTop}>
                  <div className={css.toolTitleGroup}>
                    <h3 className={css.toolName}>{connection.title || connection.name}</h3>
                    <span className={css.toolMeta}>{connection.server} / {connection.tool}</span>
                  </div>
                  <span className={css.toolBadge}>{connection.widget}</span>
                </div>
                <div className={css.toolChips}>
                  {entry?.items.length === undefined ? null : <span className={css.chip}>{entry.items.length} items</span>}
                  <span className={css.chip}>{connection.refreshSeconds}s</span>
                </div>
                {entry?.error ? <p className={css.inlineError}>{entry.error}</p> : null}
                <div className={css.toolFoot}>
                  <span className={css.toolActions}>{connection.updatedAt.replace('T', ' ')}</span>
                  <button
                    type="button"
                    className={css.iconButton}
                    aria-label={`Delete ${connection.title || connection.name}`}
                    onClick={() => { void deleteConnection(connection.id) }}
                  >
                    <IconTrashOutlineRegular size={14} />
                  </button>
                </div>
              </article>
            )
          })}
        </div>
      ) : null}

      {formOpen ? (
        <form className={css.connectionForm} onSubmit={save}>
          <div className={css.connectionFormHead}>
            <div>
              <h2 className={css.canvasConnectTitle}>New connection</h2>
              <p className={css.canvasConnectText}>One MCP tool becomes one dashboard widget. Secrets stay on this machine.</p>
            </div>
            <button type="button" className={css.ghostButton} onClick={() => { setFormOpen(false); setError(''); setPreview(null) }}>Cancel</button>
          </div>

          <div className={css.connectionGrid}>
            <label className={css.canvasField}>
              <span>Connection name</span>
              <input className={css.boardInput} value={draft.title} placeholder="e.g. GitHub issues" onChange={(event) => { patch({ title: event.target.value }) }} required />
            </label>
            <label className={css.canvasField}>
              <span>MCP server name</span>
              <input className={css.boardInput} value={draft.serverConfig?.name ?? draft.server} placeholder="e.g. github" onChange={(event) => {
                const name = event.target.value
                patch({ server: name, serverConfig: { ...(draft.serverConfig ?? { name: '', transport: 'stdio' }), name } })
              }} required />
            </label>
            <label className={css.canvasField}>
              <span>Transport</span>
              <select className={css.boardInput} value={draft.serverConfig?.transport ?? 'stdio'} onChange={(event) => { patchServer({ transport: event.target.value as 'stdio' | 'http' }) }}>
                <option value="stdio">stdio command</option>
                <option value="http">Streamable HTTP URL</option>
              </select>
            </label>
            {(draft.serverConfig?.transport ?? 'stdio') === 'stdio' ? (
              <label className={css.canvasField}>
                <span>Command</span>
                <input className={css.boardInput} value={draft.serverConfig?.command ?? ''} placeholder="npx -y @modelcontextprotocol/server-github" onChange={(event) => { patchServer({ command: event.target.value }) }} required />
              </label>
            ) : (
              <label className={css.canvasField}>
                <span>Server URL</span>
                <input className={css.boardInput} value={draft.serverConfig?.url ?? ''} placeholder="https://example.com/mcp" onChange={(event) => { patchServer({ url: event.target.value }) }} required />
              </label>
            )}
            <label className={css.canvasField}>
              <span>{(draft.serverConfig?.transport ?? 'stdio') === 'stdio' ? 'Environment JSON (optional)' : 'Headers JSON (optional)'}</span>
              <textarea
                className={css.boardTextarea}
                rows={2}
                placeholder={(draft.serverConfig?.transport ?? 'stdio') === 'stdio' ? '{"GITHUB_TOKEN":"..."}' : '{"Authorization":"Bearer ..."}'}
                value={(draft.serverConfig?.transport ?? 'stdio') === 'stdio' ? (draft.serverConfig?.env ?? '') : (draft.serverConfig?.headers ?? '')}
                onChange={(event) => {
                  if ((draft.serverConfig?.transport ?? 'stdio') === 'stdio') patchServer({ env: event.target.value })
                  else patchServer({ headers: event.target.value })
                }}
              />
            </label>
            <div className={css.canvasField}>
              <span>Tools</span>
              <div className={css.canvasFormActions}>
                <button type="button" className={css.ghostButton} disabled={discovering} onClick={() => { void discover() }}>
                  {discovering ? 'Discovering...' : 'Discover tools'}
                </button>
                <select
                  className={css.boardInput}
                  value={draft.tool}
                  aria-label="MCP tool"
                  onChange={(event) => { patch({ tool: event.target.value }) }}
                >
                  {tools.length === 0 ? <option value="">Discover tools first</option> : null}
                  {tools.map(tool => <option key={tool.name} value={tool.name}>{tool.name}</option>)}
                </select>
              </div>
            </div>
          </div>

          <p className={css.canvasConnectText}>{toolSummary(selectedTool)}</p>
          {properties.length > 0 ? (
            <p className={css.connectionSchemaHint}>Arguments available: {properties.join(', ')}</p>
          ) : null}

          <div className={css.connectionGrid}>
            <label className={css.canvasField}>
              <span>Arguments JSON</span>
              <textarea
                className={css.boardTextarea}
                rows={3}
                value={draft.args}
                onChange={(event) => { patch({ args: event.target.value }) }}
              />
            </label>
            <label className={css.canvasField}>
              <span>Widget</span>
              <select className={css.boardInput} value={draft.widget} onChange={(event) => { patch({ widget: event.target.value as ConnectionDraft['widget'] }) }}>
                <option value="list">List</option>
                <option value="cards">Cards</option>
                <option value="calendar">Calendar</option>
                <option value="stats">Stats</option>
              </select>
            </label>
            <label className={css.canvasField}>
              <span>Refresh every</span>
              <select
                className={css.boardInput}
                value={draft.refreshSeconds}
                onChange={(event) => { patch({ refreshSeconds: Number(event.target.value) }) }}
              >
                <option value={60}>1 minute</option>
                <option value={300}>5 minutes</option>
                <option value={900}>15 minutes</option>
                <option value={3600}>1 hour</option>
              </select>
            </label>
          </div>

          <details className={css.connectionDetails}>
            <summary>Field mapping (optional — blank fields are auto-detected)</summary>
            <div className={css.connectionGrid}>
              {(['title', 'subtitle', 'date', 'url', 'amount', 'id'] as const).map(field => (
                <label key={field} className={css.canvasField}>
                  <span>{field}</span>
                  <input
                    className={css.boardInput}
                    value={draft.mapping[field] ?? ''}
                    placeholder="auto"
                    onChange={(event) => { patch({ mapping: { ...draft.mapping, [field]: event.target.value } }) }}
                  />
                </label>
              ))}
            </div>
          </details>

          <div className={css.canvasFormActions}>
            <button type="button" className={css.ghostButton} disabled={testing || draft.tool === ''} onClick={() => { void test() }}>
              {testing ? 'Testing...' : 'Test & preview'}
            </button>
            <button type="submit" className={css.primaryButton} disabled={state.busy || draft.tool === ''}>
              {state.busy ? 'Saving...' : 'Save connection'}
            </button>
          </div>

          {preview !== null ? (
            <div className={css.connectionPreview}>
              <div className={css.blockHead}>
                <h3 className={css.h2}>Preview</h3>
                <span className={css.blockCount}>{preview.count === 1 ? '1 item' : `${preview.count} items`}</span>
              </div>
              <div className={css.panel}>
                <ConnectionItems widget={draft.widget} items={preview.items} />
              </div>
            </div>
          ) : null}
        </form>
      ) : null}
    </div>
  )
}

/**
 * Generic MCP-backed dashboard connections and their cached feed.
 */
import { useEffect, useSyncExternalStore } from 'react'
import { ORGAN_ORIGIN, ORGAN_UI_HEADERS } from './organ.ts'

export interface ConnectionServerConfig {
  readonly name: string
  readonly transport: 'stdio' | 'http'
  readonly command?: string
  readonly args?: string
  readonly env?: string
  readonly url?: string
  readonly headers?: string
}

export interface ConnectionMapping {
  readonly title?: string
  readonly subtitle?: string
  readonly date?: string
  readonly url?: string
  readonly amount?: string
  readonly id?: string
}

export interface ConnectionDraft {
  readonly id?: string
  readonly title: string
  readonly server: string
  readonly serverConfig?: ConnectionServerConfig
  readonly tool: string
  readonly args: string
  readonly widget: 'list' | 'cards' | 'calendar' | 'stats'
  readonly mapping: ConnectionMapping
  readonly refreshSeconds: number
}

export interface DashboardConnectionItem {
  readonly id: string
  readonly title: string
  readonly subtitle: string
  readonly date: string
  readonly url: string
  readonly amount: number | null
}

export interface DashboardConnection {
  readonly id: string
  readonly name: string
  readonly title: string
  readonly server: string
  readonly tool: string
  readonly args: Record<string, unknown>
  readonly widget: 'list' | 'cards' | 'calendar' | 'stats'
  readonly mapping: ConnectionMapping
  readonly refreshSeconds: number
  readonly updatedAt: string
}

export interface DashboardConnectionFeed {
  readonly id: string
  readonly name: string
  readonly title: string
  readonly widget: 'list' | 'cards' | 'calendar' | 'stats'
  readonly server: string
  readonly tool: string
  readonly items: readonly DashboardConnectionItem[]
  readonly error: string
  readonly fetchedAt: number
  readonly cached: boolean
}

export interface McpToolInfo {
  readonly name: string
  readonly description: string
  readonly inputSchema: unknown
  readonly outputSchema?: unknown
}

export interface ConnectionsState {
  readonly status: 'idle' | 'loading' | 'ready' | 'error'
  readonly servers: readonly ConnectionServerConfig[]
  readonly connections: readonly DashboardConnection[]
  readonly feed: readonly DashboardConnectionFeed[]
  readonly busy: boolean
  readonly error: string
}

const EMPTY: ConnectionsState = {
  status: 'idle', servers: [], connections: [], feed: [], busy: false, error: '',
}
let snapshot: ConnectionsState = EMPTY
let loadedAt = 0
let inflight: Promise<void> | null = null
const listeners = new Set<() => void>()

function emit(next: ConnectionsState): void {
  snapshot = next
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

function getSnapshot(): ConnectionsState {
  return snapshot
}

async function readJson<T>(response: Response): Promise<T> {
  const body = await response.json() as T & { readonly error?: string }
  if (!response.ok) throw new Error(body.error ?? `the organ answered http ${response.status}`)
  return body
}

export async function loadConnections(force = false): Promise<void> {
  if (inflight !== null) return inflight
  if (!force && snapshot.status === 'ready' && Date.now() - loadedAt < 1200) return
  if (snapshot.status === 'idle') emit({ ...snapshot, status: 'loading' })
  inflight = (async () => {
    try {
      const [state, feed] = await Promise.all([
        readJson<{ servers: ConnectionServerConfig[]; connections: DashboardConnection[] }>(
          await fetch(`${ORGAN_ORIGIN}/v1/rebar/connections`, { cache: 'no-store', headers: ORGAN_UI_HEADERS })),
        readJson<{ connections: DashboardConnectionFeed[] }>(
          await fetch(`${ORGAN_ORIGIN}/v1/rebar/connections/feed${force ? '?refresh=1' : ''}`, { cache: 'no-store', headers: ORGAN_UI_HEADERS })),
      ])
      loadedAt = Date.now()
      emit({
        status: 'ready',
        servers: Array.isArray(state.servers) ? state.servers : [],
        connections: Array.isArray(state.connections) ? state.connections : [],
        feed: Array.isArray(feed.connections) ? feed.connections : [],
        busy: false,
        error: '',
      })
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error)
      emit({ ...snapshot, status: snapshot.status === 'ready' ? 'ready' : 'error', busy: false, error: message })
    } finally {
      inflight = null
    }
  })()
  return inflight
}

export async function discoverConnectionTools(serverConfig: ConnectionServerConfig): Promise<readonly McpToolInfo[]> {
  const response = await fetch(`${ORGAN_ORIGIN}/v1/rebar/connections/discover`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...ORGAN_UI_HEADERS },
    body: JSON.stringify({ serverConfig }),
  })
  const body = await readJson<{ tools?: readonly McpToolInfo[] }>(response)
  return Array.isArray(body.tools) ? body.tools : []
}

export async function testConnectionDraft(draft: ConnectionDraft): Promise<{
  readonly items: readonly DashboardConnectionItem[]
  readonly count: number
}> {
  const response = await fetch(`${ORGAN_ORIGIN}/v1/rebar/connections/test`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...ORGAN_UI_HEADERS },
    body: JSON.stringify(draft),
  })
  const body = await readJson<{ items?: readonly DashboardConnectionItem[]; count?: number }>(response)
  return { items: Array.isArray(body.items) ? body.items : [], count: body.count ?? 0 }
}

export async function saveConnectionDraft(draft: ConnectionDraft): Promise<void> {
  emit({ ...snapshot, busy: true, error: '' })
  try {
    const response = await fetch(`${ORGAN_ORIGIN}/v1/rebar/connections/save`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...ORGAN_UI_HEADERS },
      body: JSON.stringify(draft),
    })
    await readJson<{ connection: DashboardConnection }>(response)
    emit({ ...snapshot, busy: false, error: '' })
    await loadConnections(true)
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error)
    emit({ ...snapshot, busy: false, error: message })
    throw error
  }
}

export async function deleteConnection(id: string): Promise<void> {
  emit({ ...snapshot, busy: true, error: '' })
  try {
    const response = await fetch(`${ORGAN_ORIGIN}/v1/rebar/connections/delete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...ORGAN_UI_HEADERS },
      body: JSON.stringify({ id }),
    })
    const state = await readJson<{ connections?: DashboardConnection[] }>(response)
    emit({
      ...snapshot,
      busy: false,
      connections: Array.isArray(state.connections) ? state.connections : snapshot.connections,
      feed: snapshot.feed.filter(entry => entry.id !== id),
      error: '',
    })
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error)
    emit({ ...snapshot, busy: false, error: message })
  }
}

/** Follow connection state, loading on first use and refreshing on focus. */
export function useConnections(): ConnectionsState {
  const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  useEffect(() => {
    void loadConnections()
    const onFocus = (): void => { void loadConnections() }
    window.addEventListener('focus', onFocus)
    return () => { window.removeEventListener('focus', onFocus) }
  }, [])
  return state
}

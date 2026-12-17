/**
 * Canvas LMS connection state and upcoming-work feed.
 *
 * The server keeps the Canvas token and calls Canvas; the browser only sees
 * the connection status and the normalised items. A module snapshot keeps the
 * widget and the Canvas page warm between tab switches.
 */
import { useEffect, useSyncExternalStore } from 'react'
import { ORGAN_ORIGIN, ORGAN_UI_HEADERS } from './organ.ts'

export interface CanvasProfile {
  readonly id?: unknown
  readonly name?: string
  readonly shortName?: string
  readonly timeZone?: string
}

export interface CanvasItem {
  readonly id: string
  readonly title: string
  readonly type: string
  readonly dueAt: string
  readonly courseId: string
  readonly courseName: string
  readonly points: number | null
  readonly url: string
}

export interface CanvasConnection {
  readonly connected: boolean
  readonly baseUrl: string
  readonly profile: CanvasProfile | null
  readonly connectedAt: string
}

export interface CanvasState {
  readonly status: 'idle' | 'loading' | 'ready' | 'error'
  readonly connection: CanvasConnection | null
  readonly items: readonly CanvasItem[]
  readonly feedError: string
  readonly fetchedAt: number
  readonly cached: boolean
  readonly busy: boolean
  readonly error: string
}

const EMPTY: CanvasState = {
  status: 'idle',
  connection: null,
  items: [],
  feedError: '',
  fetchedAt: 0,
  cached: false,
  busy: false,
  error: '',
}

let snapshot: CanvasState = EMPTY
let loadedAt = 0
let inflight: Promise<void> | null = null
const listeners = new Set<() => void>()

function emit(next: CanvasState): void {
  snapshot = next
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

function getSnapshot(): CanvasState {
  return snapshot
}

async function readJson<T>(response: Response): Promise<T> {
  const body = await response.json() as T & { readonly error?: string }
  if (!response.ok) throw new Error(body.error ?? `the organ answered http ${response.status}`)
  return body
}

/**
 * Load the connection and feed.
 * @param force - bypass the short freshness window and refresh the feed.
 * @returns when the state is settled.
 */
export async function loadCanvas(force = false): Promise<void> {
  if (inflight !== null) return inflight
  if (!force && snapshot.status === 'ready' && Date.now() - loadedAt < 2000) return
  if (snapshot.status === 'idle') emit({ ...snapshot, status: 'loading' })
  inflight = (async () => {
    try {
      const connection = await readJson<CanvasConnection>(
        await fetch(`${ORGAN_ORIGIN}/v1/rebar/canvas`, { cache: 'no-store', headers: ORGAN_UI_HEADERS }))
      if (!connection.connected) {
        loadedAt = Date.now()
        emit({ ...EMPTY, status: 'ready', connection })
        return
      }
      const feed = await readJson<{
        readonly items?: readonly CanvasItem[]
        readonly error?: string
        readonly fetchedAt?: number
        readonly cached?: boolean
      }>(await fetch(`${ORGAN_ORIGIN}/v1/rebar/canvas/feed${force ? '?refresh=1' : ''}`, { cache: 'no-store', headers: ORGAN_UI_HEADERS }))
      loadedAt = Date.now()
      emit({
        status: 'ready',
        connection,
        items: Array.isArray(feed.items) ? feed.items : [],
        feedError: typeof feed.error === 'string' ? feed.error : '',
        fetchedAt: typeof feed.fetchedAt === 'number' ? feed.fetchedAt * 1000 : Date.now(),
        cached: feed.cached === true,
        busy: false,
        error: '',
      })
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error)
      emit({
        ...snapshot,
        status: snapshot.connection === null ? 'error' : 'ready',
        busy: false,
        error: message,
      })
    } finally {
      inflight = null
    }
  })()
  return inflight
}

/**
 * Save a Canvas URL and token after the server verifies the token.
 * @param baseUrl - school Canvas URL.
 * @param token - Canvas access token.
 */
export async function connectCanvas(baseUrl: string, token: string): Promise<void> {
  emit({ ...snapshot, busy: true, error: '' })
  try {
    const response = await fetch(`${ORGAN_ORIGIN}/v1/rebar/canvas/connect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...ORGAN_UI_HEADERS },
      body: JSON.stringify({ baseUrl, token }),
    })
    await readJson<CanvasConnection>(response)
    emit({ ...snapshot, busy: false, error: '' })
    await loadCanvas(true)
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error)
    emit({ ...snapshot, busy: false, error: message })
    throw error
  }
}

/** Remove the saved Canvas connection. */
export async function disconnectCanvas(): Promise<void> {
  emit({ ...snapshot, busy: true, error: '' })
  try {
    const connection = await readJson<CanvasConnection>(
      await fetch(`${ORGAN_ORIGIN}/v1/rebar/canvas/disconnect`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...ORGAN_UI_HEADERS },
        body: '{}',
      }))
    emit({ ...EMPTY, status: 'ready', connection })
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error)
    emit({ ...snapshot, busy: false, error: message })
  }
}

/** Follow Canvas state, loading on first use and refreshing on focus. */
export function useCanvas(): CanvasState {
  const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  useEffect(() => {
    void loadCanvas()
    const onFocus = (): void => { void loadCanvas() }
    window.addEventListener('focus', onFocus)
    return () => { window.removeEventListener('focus', onFocus) }
  }, [])
  return state
}

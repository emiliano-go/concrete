/**
 * Which side of the workspace a dashboard read is about.
 *
 * Records, memory and pages exist twice once an organisation is configured:
 * a person's own archive under `users/<uid>/`, and the shared one the whole
 * organisation reads under `orgs/<name>/`. The backend that answers a read
 * decides what the shared side means; this module only remembers the reader's
 * choice and puts it on the request as the engine's `X-Rebar-Org` header, so
 * an engine that does not know it answers as it always did.
 *
 * The choice is a browser preference, like the composer's tool picker: it
 * changes what this browser asks for, never what the engine stores.
 */
import { useCallback, useEffect, useState } from 'react'

/** The two scopes a read may name. */
export type WorkspaceScope = 'personal' | 'org'

/** The stored preference key. */
export const SCOPE_KEY = 'dsh.rebar.scope'

/** The stored organisation the shared scope names. */
export const ORG_KEY = 'dsh.rebar.org'

/** Fired on the window when the scope is written, carrying its key. */
const SCOPE_CHANGED = 'rebar:scope'

/** Fired on the window when the selected organisation is written. */
const ORG_CHANGED = 'rebar:org'

/**
 * Read the remembered scope.
 * @returns the stored scope, or personal when nothing is stored or storage is refused.
 */
export function readScope(): WorkspaceScope {
  try {
    return window.localStorage.getItem(SCOPE_KEY) === 'org' ? 'org' : 'personal'
  } catch {
    return 'personal'
  }
}

/**
 * Remember a scope and tell the other mounted surfaces.
 * @param scope - the scope to store.
 */
export function writeScope(scope: WorkspaceScope): void {
  try {
    window.localStorage.setItem(SCOPE_KEY, scope)
  } catch {
    // storage refused: the broadcast below still updates mounted surfaces for this session
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(SCOPE_CHANGED, { detail: SCOPE_KEY }))
  }
}

/**
 * The organisation the shared scope names.
 * @returns the stored id, or an empty string when none is selected.
 */
export function readSelectedOrg(): string {
  try {
    return window.localStorage.getItem(ORG_KEY) ?? ''
  } catch {
    return ''
  }
}

/**
 * Remember which organisation the shared scope is about.
 * @param orgId - the organisation id, or null to forget it.
 */
export function writeSelectedOrg(orgId: string | null): void {
  try {
    if (orgId === null || orgId === '') window.localStorage.removeItem(ORG_KEY)
    else window.localStorage.setItem(ORG_KEY, orgId)
  } catch {
    // storage refused: the header is simply not added for this session
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(ORG_CHANGED, { detail: ORG_KEY }))
  }
}

/**
 * The headers that ask the engine for a workspace.
 *
 * The organisation is sent only while the shared scope is selected: a
 * remembered id with personal scope selected must not quietly redirect a
 * read. No header is the engine's personal default.
 * @returns `{ 'X-Rebar-Org': id }`, or an empty object.
 */
export function orgScopeHeaders(): Record<string, string> {
  const org = readSelectedOrg()
  return readScope() === 'org' && org !== '' ? { 'X-Rebar-Org': org } : {}
}

/**
 * Listen for a workspace change: scope or selected organization.
 *
 * Writes happen in pairs (organization then scope), so listeners are told once
 * per turn of the event loop rather than once per write.
 * @param listener - called after the workspace choice changed.
 * @returns a disposer that removes both listeners.
 */
export function subscribeWorkspace(listener: () => void): () => void {
  let queued = false
  const bump = (): void => {
    if (queued) return
    queued = true
    queueMicrotask(() => {
      queued = false
      listener()
    })
  }
  window.addEventListener(SCOPE_CHANGED, bump)
  window.addEventListener(ORG_CHANGED, bump)
  return () => {
    window.removeEventListener(SCOPE_CHANGED, bump)
    window.removeEventListener(ORG_CHANGED, bump)
  }
}

/**
 * The scope as component state, shared across mounted surfaces.
 * @returns the current scope, and a setter that stores and broadcasts it.
 */
export function useWorkspaceScope(): readonly [WorkspaceScope, (next: WorkspaceScope) => void] {
  const [scope, setScope] = useState<WorkspaceScope>(() => readScope())
  useEffect(() => {
    const onChange = (event: Event): void => {
      if (event instanceof CustomEvent && event.detail !== SCOPE_KEY) return
      setScope(readScope())
    }
    window.addEventListener(SCOPE_CHANGED, onChange)
    return () => { window.removeEventListener(SCOPE_CHANGED, onChange) }
  }, [])
  const set = useCallback((next: WorkspaceScope) => {
    writeScope(next)
    setScope(next)
  }, [])
  return [scope, set] as const
}

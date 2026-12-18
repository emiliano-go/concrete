/**
 * Which side of the workspace a dashboard read is about.
 *
 * Records, memory and pages exist twice once an organisation is configured:
 * a person's own archive under `users/<uid>/`, and the shared one the whole
 * organisation reads under `orgs/<name>/`. The backend that answers a read
 * decides what `scope=org` means; this module only remembers the reader's
 * choice and puts it on the request, so an engine that does not know the
 * parameter simply ignores it and answers as it always did.
 *
 * The choice is a browser preference, like the composer's tool picker: it
 * changes what this browser asks for, never what the engine stores.
 */
import { useCallback, useEffect, useState } from 'react'

/** The two scopes a read may name. */
export type WorkspaceScope = 'personal' | 'org'

/** The stored preference key. */
export const SCOPE_KEY = 'dsh.rebar.scope'

/** Fired on the window when the scope is written, carrying its key. */
const SCOPE_CHANGED = 'rebar:scope'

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
    // storage refused: the surface still shows the new scope for this session
  }
  window.dispatchEvent(new CustomEvent(SCOPE_CHANGED, { detail: SCOPE_KEY }))
}

/**
 * The query suffix a read carries for a scope.
 *
 * Personal is the engine's default, so it adds nothing; naming it explicitly
 * would change every existing request line for no gain.
 * @param scope - the scope to ask for; the remembered one by default.
 * @returns `?scope=org`, or an empty string for personal.
 */
export function scopeQuery(scope: WorkspaceScope = readScope()): string {
  return scope === 'org' ? '?scope=org' : ''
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

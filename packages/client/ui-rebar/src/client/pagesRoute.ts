/**
 * The address book for rebar's pages.
 *
 * Every page here is a real route on the hash, not a panel inside the chat
 * frame. That is the difference that matters: a route can be linked to, the
 * browser's back button returns from it, and a reload lands on the same page
 * instead of dropping the reader back into the transcript.
 *
 * The hash is used because the shell already owns the path portion of the URL,
 * and nothing else in the client reads the hash.
 */
import { useEffect, useState } from 'react'

/** One addressable page. */
export type RebarRoute =
  | { readonly kind: 'hub' }
  | { readonly kind: 'tool'; readonly name: string }
  | { readonly kind: 'calendar' }
  | { readonly kind: 'records' }
  | { readonly kind: 'health' }
  | { readonly kind: 'missing'; readonly path: string }

/** Prefix every rebar page shares. */
export const REBAR_PREFIX = '/rebar'

/** Fired when a page closes without a navigation, so listeners re-read. */
const ROUTE_EVENT = 'rebar:route'

/**
 * The page the hash names.
 * @param hash - a `location.hash` value, with or without the leading `#`.
 * @returns the route, or null when the hash is not a rebar page.
 */
export function parseRoute(hash: string): RebarRoute | null {
  const path = hash.replace(/^#/, '')
  if (path !== REBAR_PREFIX && !path.startsWith(`${REBAR_PREFIX}/`)) return null
  const rest = path.slice(REBAR_PREFIX.length)
  if (rest === '' || rest === '/') return { kind: 'hub' }
  const parts = rest.split('/').filter((part) => part !== '')
  if (parts.length === 1 && parts[0] === 'calendar') return { kind: 'calendar' }
  if (parts.length === 1 && parts[0] === 'records') return { kind: 'records' }
  if (parts.length === 1 && parts[0] === 'health') return { kind: 'health' }
  if (parts.length === 2 && parts[0] === 'tools') {
    return { kind: 'tool', name: decodeURIComponent(parts[1] ?? '') }
  }
  return { kind: 'missing', path }
}

/**
 * The hash for a page.
 * @param route - the page to address.
 * @returns a hash fragment including the leading `#`.
 */
export function routeHash(route: RebarRoute): string {
  switch (route.kind) {
    case 'hub': return `#${REBAR_PREFIX}`
    case 'calendar': return `#${REBAR_PREFIX}/calendar`
    case 'records': return `#${REBAR_PREFIX}/records`
    case 'health': return `#${REBAR_PREFIX}/health`
    case 'tool': return `#${REBAR_PREFIX}/tools/${encodeURIComponent(route.name)}`
    case 'missing': return `#${route.path}`
  }
}

/** Hashes for the pages that are not a single tool. */
export const HUB_HASH = routeHash({ kind: 'hub' })
export const CALENDAR_HASH = routeHash({ kind: 'calendar' })
export const RECORDS_HASH = routeHash({ kind: 'records' })
export const HEALTH_HASH = routeHash({ kind: 'health' })

/**
 * Go to a page, leaving the previous one in history so back returns to it.
 * @param route - the page to open.
 */
export function openPage(route: RebarRoute): void {
  window.location.hash = routeHash(route).slice(1)
}

/**
 * Leave the page layer and return to the transcript.
 *
 * Clearing the hash with `replaceState` keeps the URL tidy (no trailing `#`)
 * and, unlike `history.back`, does not depend on how the reader arrived here.
 */
export function closePage(): void {
  history.replaceState(null, '', `${window.location.pathname}${window.location.search}`)
  window.dispatchEvent(new Event(ROUTE_EVENT))
}

/**
 * The current page, kept in step with the address bar.
 * @returns the active route, or null while the reader is in the transcript.
 */
export function useRebarRoute(): RebarRoute | null {
  const [route, setRoute] = useState<RebarRoute | null>(() => parseRoute(window.location.hash))
  useEffect(() => {
    const sync = (): void => { setRoute(parseRoute(window.location.hash)) }
    window.addEventListener('hashchange', sync)
    window.addEventListener(ROUTE_EVENT, sync)
    return () => {
      window.removeEventListener('hashchange', sync)
      window.removeEventListener(ROUTE_EVENT, sync)
    }
  }, [])
  return route
}

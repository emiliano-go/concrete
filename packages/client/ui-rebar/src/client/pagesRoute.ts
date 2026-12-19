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

/** The Host surfaces that have a page of their own. */
export const NATIVE_PAGES = ['models', 'plugins'] as const

/** One of those surfaces. */
export type NativePage = (typeof NATIVE_PAGES)[number]

/** One addressable page. */
export type RebarRoute =
  | { readonly kind: 'hub' }
  | { readonly kind: 'tools' }
  | { readonly kind: 'canvas' }
  | { readonly kind: 'connections' }
  | { readonly kind: 'calendar' }
  | { readonly kind: 'capabilities' }
  | { readonly kind: 'memory' }
  | { readonly kind: 'org' }
  | { readonly kind: 'onboarding' }
  | { readonly kind: 'tracked' }
  | { readonly kind: 'tool'; readonly tool: string }
  | { readonly kind: 'native'; readonly page: NativePage }
  | { readonly kind: 'math'; readonly name: string }
  | { readonly kind: 'code'; readonly name: string }
  | { readonly kind: 'missing'; readonly path: string }

/** Prefix every rebar page shares. */
export const REBAR_PREFIX = '/rebar'

/** Main-panel key shared by the sidebar Dashboard entry and its page occupant. */
export const DASHBOARD_PANEL_ID = 'rebar-dashboard'

/** The segment that holds the organ's tracked tables, and one table per tool. */
export const TRACKED_SEGMENT = 'tracked'

/** Fired when a page closes without a navigation, so listeners re-read. */
const ROUTE_EVENT = 'rebar:route'

/**
 * Whether a string names a native page.
 * @param value - the path segment.
 * @returns true when it is one of the surfaces with a page.
 */
function isNativePage(value: string): value is NativePage {
  return (NATIVE_PAGES as readonly string[]).includes(value)
}

/**
 * Decode one address segment, keeping the raw text when it is not valid
 * percent-encoding: a hand-edited or truncated URL must not throw during boot
 * or a hash change.
 * @param value - the raw segment.
 * @returns the decoded segment, or the raw one when decoding fails.
 */
function decodeSegment(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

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
  const parts = rest.split('/').filter(part => part !== '')
  if (parts.length === 2 && parts[0] === 'math') {
    return { kind: 'math', name: decodeSegment(parts[1] ?? '') }
  }
  if (parts.length === 2 && parts[0] === 'code') {
    return { kind: 'code', name: decodeSegment(parts[1] ?? '') }
  }
  if (parts.length === 2 && parts[0] === TRACKED_SEGMENT) {
    return { kind: 'tool', tool: decodeSegment(parts[1] ?? '') }
  }
  if (parts.length !== 1) return { kind: 'missing', path }
  const only = parts[0] ?? ''
  if (only === 'tools') return { kind: 'tools' }
  if (only === 'canvas') return { kind: 'canvas' }
  if (only === 'connections') return { kind: 'connections' }
  if (only === 'calendar') return { kind: 'calendar' }
  if (only === 'capabilities') return { kind: 'capabilities' }
  if (only === 'memory') return { kind: 'memory' }
  if (only === 'org') return { kind: 'org' }
  if (only === 'onboarding') return { kind: 'onboarding' }
  if (only === TRACKED_SEGMENT) return { kind: 'tracked' }
  if (isNativePage(only)) return { kind: 'native', page: only }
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
    case 'tools': return `#${REBAR_PREFIX}/tools`
    case 'canvas': return `#${REBAR_PREFIX}/canvas`
    case 'connections': return `#${REBAR_PREFIX}/connections`
    case 'calendar': return `#${REBAR_PREFIX}/calendar`
    case 'capabilities': return `#${REBAR_PREFIX}/capabilities`
    case 'memory': return `#${REBAR_PREFIX}/memory`
    case 'org': return `#${REBAR_PREFIX}/org`
    case 'onboarding': return `#${REBAR_PREFIX}/onboarding`
    case 'tracked': return `#${REBAR_PREFIX}/${TRACKED_SEGMENT}`
    case 'tool': return `#${REBAR_PREFIX}/${TRACKED_SEGMENT}/${encodeURIComponent(route.tool)}`
    case 'native': return `#${REBAR_PREFIX}/${route.page}`
    case 'math': return `#${REBAR_PREFIX}/math/${encodeURIComponent(route.name)}`
    case 'code': return `#${REBAR_PREFIX}/code/${encodeURIComponent(route.name)}`
    case 'missing': return `#${route.path}`
  }
}

/** The overview. */
export const HUB_HASH = routeHash({ kind: 'hub' })

/** The Host calendar. */
export const CALENDAR_HASH = routeHash({ kind: 'calendar' })

/** What each tool may do, as the registry declares it. */
export const CAPABILITIES_HASH = routeHash({ kind: 'capabilities' })

/** What the organ remembers, split into its four systems. */
export const MEMORY_HASH = routeHash({ kind: 'memory' })

/** Every tracked table, as an index. */
export const TRACKED_HASH = routeHash({ kind: 'tracked' })

/**
 * Land on the overview when the address names no page.
 *
 * The app opens on the dashboard rather than the transcript, so a load or a
 * reload shows what is on today before the conversation. An address that
 * already names a page is left exactly as it is.
 */
export function openOverviewOnBoot(): void {
  if (parseRoute(window.location.hash) !== null) return
  history.replaceState(null, '', `${window.location.pathname}${window.location.search}${HUB_HASH}`)
  window.dispatchEvent(new Event(ROUTE_EVENT))
}

/**
 * Go to a page, leaving the previous one in history so back returns to it.
 * @param route - the page to open.
 */
export function openPage(route: RebarRoute): void {
  window.location.hash = routeHash(route).slice(1)
}

let sidebarToggle: (() => void) | null = null
// null means the page layer was not entered; otherwise it is the sidebar state
// found on entry, so leaving can restore it.
let sidebarWasCollapsed: boolean | null = null
// Pages can nest; only the outermost enter/exit may touch the sidebar.
let pagesDepth = 0

/** Wire the layout service's sidebar toggle into the page layer. */
export function registerSidebarToggle(fn: () => void): void {
  sidebarToggle = fn
}

function sidebarCollapsedNow(): boolean {
  return document.querySelector('[data-sidebar-collapsed]') !== null
}

/**
 * Entering any rebar page collapses the sidebar to its rail, remembering
 * whether it was open so leaving restores it.
 */
export function enterPages(): void {
  pagesDepth += 1
  if (pagesDepth > 1 || sidebarWasCollapsed !== null || !sidebarToggle) return
  sidebarWasCollapsed = sidebarCollapsedNow()
  if (!sidebarWasCollapsed) sidebarToggle()
}

/** Leaving the last rebar page restores the sidebar as it was found. */
export function exitPages(): void {
  pagesDepth = Math.max(0, pagesDepth - 1)
  if (pagesDepth > 0 || sidebarWasCollapsed === null) return
  const was = sidebarWasCollapsed
  sidebarWasCollapsed = null
  if (!was && sidebarToggle && sidebarCollapsedNow()) sidebarToggle()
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
    return subscribeRebarRoute(() => { setRoute(parseRoute(window.location.hash)) })
  }, [])
  return route
}

/**
 * Listen for address changes made by navigation or by the route helpers.
 * @param listener - called after the hash may have changed.
 * @returns a disposer that removes both listeners.
 */
export function subscribeRebarRoute(listener: () => void): () => void {
  window.addEventListener('hashchange', listener)
  window.addEventListener(ROUTE_EVENT, listener)
  return () => {
    window.removeEventListener('hashchange', listener)
    window.removeEventListener(ROUTE_EVENT, listener)
  }
}

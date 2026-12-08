/**
 * Everything a rebar page reads, and the small rules for drawing it.
 *
 * The archive is served by the model itself over loopback, so the pages show
 * the same bytes the model would answer from rather than a second copy that
 * could disagree. Reading is all this does: every change still goes through a
 * turn, which is what validates it.
 */
import { useCallback, useEffect, useState } from 'react'
import { TOOL_GROUPS } from './tools.ts'

/** Only loopback serves this; the socket the model binds is 127.0.0.1. */
const ORIGIN = 'http://127.0.0.1:8791'

/** One stored record, with whatever fields that tool keeps. */
export type Row = Record<string, unknown>

/** The model's view of one tool: its schema, its money and its rows. */
export interface ToolData {
  readonly fields: readonly string[]
  readonly actions: readonly string[]
  readonly count: number
  readonly money: Record<string, number>
  readonly records: readonly Row[]
}

/** The whole archive, as `/v1/rebar/records` returns it. */
export interface Archive {
  readonly user: string
  readonly total: number
  readonly tools: Record<string, ToolData>
}

/** What `/healthz` says about the running model. */
export interface Health {
  readonly ok: boolean
  readonly model: string
  readonly user: string
  /**
   * The server's own names, and optional on purpose: `/healthz` reports these
   * three when it can, and a page that assumed them would print a made-up zero
   * for a figure the server never sent.
   */
  readonly uptime_s?: number
  readonly rss_mb?: number
  readonly inflight?: number
}

/** How a fetch ended: data, failure or neither yet. */
export interface Loaded<T> {
  readonly data: T | null
  readonly error: string
  readonly busy: boolean
  readonly reload: () => void
}

/** Long enough for a cold model, short enough to not look frozen. */
const TIMEOUT_MS = 8000

/**
 * GET one of the model's read endpoints.
 * @param path - the path below the model's origin.
 * @param signal - abort signal owned by the caller.
 * @returns the parsed body.
 */
async function read<T>(path: string, signal: AbortSignal): Promise<T> {
  const res = await fetch(`${ORIGIN}${path}`, {
    headers: { Accept: 'application/json' },
    signal,
  })
  if (!res.ok) throw new Error(`the model answered ${res.status}`)
  return (await res.json()) as T
}

/**
 * Fetch on mount and whenever the page asks again.
 * @param path - the path below the model's origin.
 * @returns the body, the failure text and a reload handle.
 */
function useRead<T>(path: string): Loaded<T> {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(true)
  const [nonce, setNonce] = useState(0)

  useEffect(() => {
    const control = new AbortController()
    const timer = window.setTimeout(() => { control.abort() }, TIMEOUT_MS)
    setBusy(true)
    read<T>(path, control.signal)
      .then((body) => { setData(body); setError('') })
      .catch((err: unknown) => {
        if (control.signal.aborted) return
        setError(err instanceof Error ? err.message : 'could not reach the model')
      })
      .finally(() => {
        window.clearTimeout(timer)
        if (!control.signal.aborted) setBusy(false)
      })
    return () => { control.abort(); window.clearTimeout(timer) }
  }, [path, nonce])

  const reload = useCallback(() => { setNonce((n) => n + 1) }, [])
  return { data, error, busy, reload }
}

/**
 * The whole archive.
 * @returns every tool with its rows.
 */
export function useArchive(): Loaded<Archive> {
  return useRead<Archive>('/v1/rebar/records')
}

/**
 * The model's own health report.
 * @returns uptime, memory and in-flight work.
 */
export function useHealth(): Loaded<Health> {
  return useRead<Health>('/healthz')
}

/** The fields a row can be named by, most specific first. */
export const LABEL_KEYS = ['title', 'item', 'value', 'name'] as const

/** The name a row should be drawn under. */
export function rowLabel(row: Row): string {
  for (const key of LABEL_KEYS) {
    const value = row[key]
    if (typeof value === 'string' && value.trim() !== '') return value.trim()
    if (typeof value === 'number') return String(value)
  }
  return 'record'
}

/** Money the way a person reads it. */
export function money(amount: number): string {
  return amount.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 2,
  })
}

/** A duration in seconds as days and hours, or minutes when it is new. */
export function duration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return 'just started'
  const days = Math.floor(seconds / 86400)
  const hours = Math.floor((seconds % 86400) / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  if (days > 0) return `${days}d ${hours}h`
  if (hours > 0) return `${hours}h ${minutes}m`
  return `${minutes}m`
}

/** Bytes the way a person reads them. */
export function bytes(size: number): string {
  if (!Number.isFinite(size) || size <= 0) return '0 MB'
  return `${(size / (1024 * 1024)).toFixed(size < 64 * 1024 * 1024 ? 1 : 0)} MB`
}

/** Fields whose numbers are money leaving the account. */
const MONEY_FIELDS = new Set(['amount', 'value', 'price', 'cost'])

/** Fields that hold a day rather than a moment. */
const DATE_FIELDS = new Set(['date', 'due', 'renewal', 'birthday', 'applied', 'when'])

/** Fields that hold a clock time. */
const TIME_FIELDS = new Set(['time'])

/**
 * What one field holds, said in the shortest true way.
 *
 * The registry declares field names but not their kinds, so the kind is taken
 * from the values actually stored. A tool with nothing stored yet reports
 * "unknown" rather than a guess, because a page that invents a type is a page
 * that lies about what the model keeps.
 * @param tool - the tool's own data, for the names it declares.
 * @param field - the field to describe.
 * @returns a word for the column: money, date, time, number, yes / no, text.
 */
export function fieldKind(tool: ToolData, field: string): string {
  if (MONEY_FIELDS.has(field)) return 'money'
  if (DATE_FIELDS.has(field)) return 'date'
  if (TIME_FIELDS.has(field)) return 'time'
  for (const row of tool.records) {
    const value = row[field]
    if (value === undefined || value === null || value === '') continue
    if (typeof value === 'boolean') return 'yes / no'
    if (typeof value === 'number') return 'number'
    if (typeof value === 'string') return 'text'
  }
  return 'unknown'
}

/** Every field the tool declares, in the order the picker lists them. */
export function toolFields(tool: ToolData, fallback: readonly string[]): string[] {
  const declared = tool.fields.length > 0 ? tool.fields : fallback
  const extra = new Set<string>()
  for (const row of tool.records) {
    for (const key of Object.keys(row)) {
      if (key === 'id') continue
      if (!declared.includes(key)) extra.add(key)
    }
  }
  return [...declared, ...[...extra].sort()]
}

/** A tool's own phrase, from the composer's list, when it ships one. */
export function sampleFor(name: string): string {
  for (const group of TOOL_GROUPS) {
    for (const tool of group.tools) if (tool.name === name) return tool.sample
  }
  return ''
}

/** The group heading a tool is filed under, for breadcrumbs. */
export function groupFor(name: string): string | null {
  for (const group of TOOL_GROUPS) {
    for (const tool of group.tools) if (tool.name === name) return group.title
  }
  return null
}

/** Every tool name the archive knows, in the picker's grouping first. */
export function toolNames(archive: Archive): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const group of TOOL_GROUPS) {
    for (const tool of group.tools) {
      if (archive.tools[tool.name] === undefined) continue
      if (seen.has(tool.name)) continue
      seen.add(tool.name)
      out.push(tool.name)
    }
  }
  for (const name of Object.keys(archive.tools).sort()) {
    if (seen.has(name)) continue
    out.push(name)
  }
  return out
}

/** Tool names grouped the way the composer groups them. */
export function groupedNames(archive: Archive): Array<{ title: string; names: string[] }> {
  const seen = new Set<string>()
  const out: Array<{ title: string; names: string[] }> = []
  for (const group of TOOL_GROUPS) {
    const names = group.tools
      .map((tool) => tool.name)
      .filter((name) => archive.tools[name] !== undefined)
    for (const name of names) seen.add(name)
    out.push({ title: group.title, names })
  }
  const rest = Object.keys(archive.tools).filter((name) => !seen.has(name)).sort()
  if (rest.length > 0) out.push({ title: 'Other', names: rest })
  return out.filter((section) => section.names.length > 0)
}

/** Everything stored under one tool, or null when the archive has none. */
export function toolData(archive: Archive, name: string): ToolData | null {
  return archive.tools[name] ?? null
}

/** What a tool's rows are worth in total. */
export function toolTotal(tool: ToolData): number {
  return Object.values(tool.money).reduce((sum, value) => sum + value, 0)
}

/**
 * Copy a phrase to the clipboard.
 * @param text - the phrase a person would say.
 * @returns whether the copy landed.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

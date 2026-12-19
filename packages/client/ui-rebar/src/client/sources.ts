/**
 * What the pages read, and where it comes from.
 *
 * Every page in this layer shows something the Host itself holds. None of it
 * passes through a model: the plugin publishes a reader while its remote access
 * is open, the page subscribes, and the fields drawn are the fields returned.
 */
import { useCallback, useEffect, useState } from 'react'
import { subscribeWorkspace } from './orgScope.ts'

/** One read of one Host surface. */
export type SourceReader = () => Promise<readonly unknown[]>

const readers = new Map<string, SourceReader>()
const listeners = new Set<() => void>()

function emit(): void {
  for (const listener of listeners) listener()
}

/**
 * Publish or withdraw a reader.
 * @param name - the surface name pages ask for.
 * @param reader - the read, or undefined once access closes.
 */
export function setSource(name: string, reader: SourceReader | undefined): void {
  if (reader === undefined) readers.delete(name)
  else readers.set(name, reader)
  emit()
}

/**
 * Open a remote answer without assuming its envelope.
 *
 * Reads come back either boxed as `{ ok, value }` or as bare values depending
 * on the surface, and a refusal must not be drawn as emptiness.
 * @param answer - whatever the remote returned.
 * @returns the value inside, when there is one.
 */
export function unwrap(answer: unknown): unknown {
  if (typeof answer !== 'object' || answer === null || !('ok' in answer)) return answer
  const boxed = answer as { readonly ok: boolean; readonly value?: unknown; readonly error?: { readonly message?: string } }
  if (boxed.ok !== false) return boxed.value
  throw new Error(boxed.error?.message ?? 'the Host refused the read')
}

/**
 * Every list inside an answer, to the depth a surface actually nests.
 *
 * The depth cap bounds the walk on an unfamiliar answer; each list is sampled
 * at its first object because a group's shape repeats across its members.
 * @param value - the opened answer.
 * @param depth - how far down this is.
 * @returns the lists found, in the order they were met.
 */
function listsIn(value: unknown, depth: number): unknown[][] {
  if (depth > 3 || typeof value !== 'object' || value === null) return []
  const found: unknown[][] = []
  for (const inner of Object.values(value)) {
    if (Array.isArray(inner)) {
      found.push(inner)
      const sample = inner.find(item => typeof item === 'object' && item !== null)
      if (sample !== undefined) found.push(...listsIn(sample, depth + 1))
    } else if (typeof inner === 'object' && inner !== null) {
      found.push(...listsIn(inner, depth + 1))
    }
  }
  return found
}

/**
 * The rows inside an answer, whatever it is wrapped in.
 *
 * A surface may answer with a list, or with an object holding lists of its own,
 * such as groups of models. The longest list of whole objects wins, because that
 * is the one a reader came for; an answer with no list is one row, because it is
 * still something the Host said.
 * @param value - the opened answer.
 * @returns the rows to draw.
 */
export function asRows(value: unknown): readonly unknown[] {
  const candidates: unknown[][] = []
  if (Array.isArray(value)) candidates.push(value)
  candidates.push(...listsIn(value, 0))
  let best: unknown[] = []
  let bestScore = 0
  for (const candidate of candidates) {
    if (candidate.length === 0) continue
    const objects = candidate.filter(item => typeof item === 'object' && item !== null).length
    const score = candidate.length + (objects === candidate.length ? 1000 : 0)
    if (score <= bestScore) continue
    best = candidate
    bestScore = score
  }
  if (best.length > 0) return best
  return typeof value === 'object' && value !== null ? [value] : []
}

/**
 * The models inside the Host catalogue, one row each.
 *
 * The catalogue groups its models, and a group is not a model: flattening puts
 * the group's name beside each model so a row can be read on its own.
 * @param value - the opened catalogue.
 * @returns one row per model, or the generic rows when the shape is unfamiliar.
 */
export function modelRows(value: unknown): readonly unknown[] {
  if (typeof value !== 'object' || value === null) return asRows(value)
  const groups = (value as { readonly groups?: unknown }).groups
  if (!Array.isArray(groups)) return asRows(value)
  const rows: unknown[] = []
  for (const group of groups) {
    if (typeof group !== 'object' || group === null) continue
    const record = group as { readonly id?: unknown; readonly models?: unknown }
    if (!Array.isArray(record.models)) continue
    for (const model of record.models) {
      if (typeof model !== 'object' || model === null) continue
      rows.push({ ...(model as Record<string, unknown>), group: record.id })
    }
  }
  return rows.length === 0 ? asRows(value) : rows
}

/**
 * The plugins inside the Host answer, without the loader's bookkeeping.
 *
 * The loader also lists the entry that holds everything and the patches it has
 * applied. Both are real rows in its own answer, but neither is a plugin, so a
 * page about plugins leaves them out.
 * @param value - the opened answer.
 * @returns one row per plugin.
 */
export function pluginRows(value: unknown): readonly unknown[] {
  const rows = asRows(value)
  const kept = rows.filter((row) => {
    if (typeof row !== 'object' || row === null) return false
    const record = row as { readonly entryId?: unknown; readonly patchId?: unknown }
    if (record.patchId !== undefined && record.patchId !== null) return false
    return record.entryId !== 'include'
  })
  return kept.length === 0 ? rows : kept
}

/** What a page knows about one surface. */
export interface SourceState {
  readonly rows: readonly unknown[]
  readonly status: 'waiting' | 'loading' | 'ready' | 'error'
  readonly reason: string
  readonly reload: () => void
}

/**
 * Follow one surface.
 * @param name - the surface name.
 * @returns the rows, the status, and a way to ask again.
 */
export function useSource(name: string): SourceState {
  const [tick, setTick] = useState(0)
  const [rows, setRows] = useState<readonly unknown[]>([])
  const [status, setStatus] = useState<SourceState['status']>('waiting')
  const [reason, setReason] = useState('')

  useEffect(() => {
    const listener = (): void => {
      setTick(value => value + 1)
    }
    listeners.add(listener)
    // A different workspace means different rows: the reader would otherwise
    // keep showing the previous scope until the page was reloaded.
    const unsubscribe = subscribeWorkspace(listener)
    return () => {
      listeners.delete(listener)
      unsubscribe()
    }
  }, [])

  useEffect(() => {
    const reader = readers.get(name)
    if (reader === undefined) {
      setStatus('waiting')
      setRows([])
      return
    }
    let live = true
    setStatus('loading')
    reader().then(
      (value) => {
        // A newer read may already have started; only the latest answer wins.
        if (!live) return
        setRows(value)
        setStatus('ready')
        setReason('')
      },
      (error: unknown) => {
        if (!live) return
        setStatus('error')
        setReason(error instanceof Error ? error.message : String(error))
      },
    )
    return () => {
      live = false
    }
  }, [name, tick])

  const reload = useCallback(() => {
    setTick(value => value + 1)
  }, [])
  return { rows, status, reason, reload }
}

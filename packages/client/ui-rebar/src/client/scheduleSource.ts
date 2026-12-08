/**
 * The Host's own calendar.
 *
 * These pages must show what the harness itself holds, not what a model wrote
 * down, so the calendar reads the Host's schedule catalogue through the
 * schedule remote. That remote is only reachable inside the plugin's access
 * scope, so a reader is published here when access opens and withdrawn when it
 * closes; the page subscribes and reads again.
 */
import { useCallback, useEffect, useState } from 'react'
import type { ScheduleCatalogEntry } from '@deepseek-ai/dsh-schedule/client'

/** One read of the Host catalogue. */
export type ScheduleReader = () => Promise<readonly ScheduleCatalogEntry[]>

/** What the calendar page knows at this moment. */
export interface ScheduleState {
  readonly entries: readonly ScheduleCatalogEntry[]
  /** `waiting` means the Host has not offered the catalogue to this page yet. */
  readonly status: 'waiting' | 'loading' | 'ready' | 'error'
  readonly reason: string
  readonly reload: () => void
}

let reader: ScheduleReader | undefined
let tick = 0

const listeners = new Set<() => void>()

function emit(): void {
  for (const listener of listeners) listener()
}

/**
 * Publish the reader for as long as the remote is reachable.
 * @param next - the reader, or undefined when access closed.
 */
export function setScheduleReader(next: ScheduleReader | undefined): void {
  reader = next
  emit()
}

/**
 * Read the Host catalogue, once access exists.
 * @returns the entries, the status, and a way to ask again.
 */
export function useSchedule(): ScheduleState {
  const [version, setVersion] = useState(0)
  const [entries, setEntries] = useState<readonly ScheduleCatalogEntry[]>([])
  const [status, setStatus] = useState<ScheduleState['status']>('waiting')
  const [reason, setReason] = useState('')
  useEffect(() => {
    const listen = (): void => { setVersion((value) => value + 1) }
    listeners.add(listen)
    return () => { listeners.delete(listen) }
  }, [])
  useEffect(() => {
    const read = reader
    if (read === undefined) {
      setStatus('waiting')
      return
    }
    let live = true
    setStatus('loading')
    read().then(
      (value) => {
        if (!live) return
        setEntries(value)
        setStatus('ready')
        setReason('')
      },
      (error: unknown) => {
        if (!live) return
        setStatus('error')
        setReason(String(error))
      },
    )
    return () => { live = false }
  }, [version])
  const reload = useCallback(() => { tick += 1; setVersion(tick) }, [])
  return { entries, status, reason, reload }
}

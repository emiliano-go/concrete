/**
 * The organisation identity the dashboard reads once and shares.
 *
 * It is a hook rather than a React context because this package's components
 * receive plain data and callbacks from the layer that owns them. The owner is
 * the dashboard frame: it reads the identity, puts the switcher in the chrome,
 * and hands the same controller to the organisation page, so a change made in
 * one place is the change both see.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  createOrg,
  loadIdentity,
  reasonOf,
  selectOrg,
  setOrgMode,
  type OrgIdentity,
  type OrgSummary,
} from './orgApi.ts'
import { applyServerUrl } from './serverUrl.ts'

/** What the frame knows about the workspace, and the writes it may make. */
export interface OrgController {
  /** The identity, once one has been read. */
  readonly identity: OrgIdentity | null
  /** Where the read is. */
  readonly status: 'loading' | 'ready' | 'error'
  /** Why the read failed, when it did. */
  readonly error: string
  /** Read it again. */
  readonly reload: () => void
  /** Switch to one organisation, or to the personal workspace with null. */
  readonly chooseOrg: (orgId: string | null) => Promise<void>
  /** Create an organisation and make it the active one. */
  readonly addOrg: (name: string) => Promise<OrgSummary>
  /** Turn organisation mode on or off. */
  readonly setMode: (enabled: boolean) => Promise<void>
}

/**
 * Read the identity once and keep it in step with the writes made here.
 * @returns the controller the frame passes down.
 */
export function useOrgIdentity(): OrgController {
  const [identity, setIdentity] = useState<OrgIdentity | null>(null)
  const [status, setStatus] = useState<OrgController['status']>('loading')
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    let live = true
    // A server chosen in an earlier session is applied before the first read,
    // so identity and organisations come from the server the reader meant.
    applyServerUrl()
    setStatus('loading')
    setError('')
    void loadIdentity(controller.signal).then(
      (next) => {
        if (!live) return
        setIdentity(next)
        setStatus('ready')
      },
      (why: unknown) => {
        if (!live || controller.signal.aborted) return
        setError(reasonOf(why))
        setStatus('error')
      },
    )
    return () => {
      live = false
      controller.abort()
    }
  }, [attempt])

  const reload = useCallback(() => { setAttempt(value => value + 1) }, [])

  const chooseOrg = useCallback(async (orgId: string | null) => {
    const answer = await selectOrg(orgId)
    setIdentity((current) => {
      if (current === null) return current
      const chosen = answer.orgId === null
        ? null
        : current.orgs.find(row => row.id === answer.orgId) ?? null
      return {
        ...current,
        org: chosen,
        orgMode: answer.orgMode,
        orgs: current.orgs.map(row => ({ ...row, mode: row.id === answer.orgId })),
      }
    })
  }, [])

  const addOrg = useCallback(async (name: string) => {
    const org = await createOrg(name)
    setIdentity(current => current === null ? current : {
      ...current,
      orgs: current.orgs.some(row => row.id === org.id) ? current.orgs : [...current.orgs, org],
    })
    return org
  }, [])

  const setMode = useCallback(async (enabled: boolean) => {
    const mode = await setOrgMode(enabled)
    setIdentity(current => current === null ? current : { ...current, orgMode: mode })
  }, [])

  return useMemo(
    () => ({ identity, status, error, reload, chooseOrg, addOrg, setMode }),
    [identity, status, error, reload, chooseOrg, addOrg, setMode],
  )
}

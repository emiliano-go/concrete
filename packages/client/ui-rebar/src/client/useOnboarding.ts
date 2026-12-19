/**
 * The first-login wizard's controller: one draft, the engine's report, and
 * the writes that finish setup.
 *
 * The component renders what this returns; nothing here reaches into a page's
 * DOM. Reads and writes go through the organisation client, so a deployment
 * that points the dashboard at another server uses that server's paths and
 * this browser's remembered scope is reset when the server changes.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  acceptInvite,
  createOrg,
  listOrgs,
  loadOnboarding,
  loadProfile,
  OrgApiError,
  reasonOf,
  saveOnboardingStep,
  saveProfile,
  selectOrg,
  type OrgOnboarding,
  type OrgProfile,
  type OrgSummary,
} from './orgApi.ts'
import {
  clearDone,
  clearDraft,
  clearSkipped,
  defaultDraft,
  neighbourStep,
  orgStepValue,
  readDraft,
  scopeStepValue,
  summaryOf,
  validateStep,
  visibleSteps,
  writeDone,
  writeDraft,
  writeSkipped,
  type OnboardingDraft,
  type OnboardingStepId,
  type SummaryRow,
} from './onboarding.ts'
import { probeServer, type ServerProbeResult } from './serverProbe.ts'
import { writePref } from './prefs.ts'
import { writeServerUrl } from './serverUrl.ts'

/** What the wizard needs from its owner. */
export interface OnboardingOptions {
  /** Called after a successful finish, so the frame can refresh identity. */
  readonly onFinished?: () => void
  /** Called when the wizard leaves the screen. */
  readonly onClose?: () => void
  /** The step to show first; welcome by default. */
  readonly initialStep?: OnboardingStepId
}

/** Everything the view renders, and every action it may take. */
export interface OnboardingController {
  readonly status: 'loading' | 'ready' | 'error'
  readonly error: string
  /** A short line after a write succeeded or was partly applied. */
  readonly notice: string
  readonly draft: OnboardingDraft
  readonly profile: OrgProfile | null
  readonly onboarding: OrgOnboarding | null
  readonly orgs: readonly OrgSummary[]
  /** Whether the engine serves the profile surface at all. */
  readonly supported: boolean
  readonly step: OnboardingStepId
  readonly steps: readonly OnboardingStepId[]
  readonly busy: boolean
  readonly probe: ServerProbeResult | null
  readonly probing: boolean
  /** The visible step's first refusal, or an empty string. */
  readonly stepError: string
  readonly summary: readonly SummaryRow[]
  readonly update: (patch: Partial<OnboardingDraft>) => void
  readonly go: (step: OnboardingStepId) => void
  readonly next: () => void
  readonly back: () => void
  readonly testConnection: () => void
  readonly organize: () => void
  readonly finish: () => void
  readonly skip: () => void
  readonly restart: () => void
  readonly reload: () => void
}

/** A name for a step's neighbour, so the footer can say where it goes. */
function neighbourOf(draft: OnboardingDraft, step: OnboardingStepId, direction: 1 | -1): OnboardingStepId {
  return neighbourStep(draft, step, direction)
}

/**
 * The controller for one mounted wizard.
 * @param options - the frame callbacks and an optional start step.
 * @returns the controller.
 */
export function useOnboarding(options: OnboardingOptions = {}): OnboardingController {
  const [status, setStatus] = useState<OnboardingController['status']>('loading')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [draft, setDraft] = useState<OnboardingDraft>(() => readDraft() ?? defaultDraft())
  const [profile, setProfile] = useState<OrgProfile | null>(null)
  const [onboarding, setOnboarding] = useState<OrgOnboarding | null>(null)
  const [orgs, setOrgs] = useState<readonly OrgSummary[]>([])
  const [supported, setSupported] = useState(true)
  const [step, setStep] = useState<OnboardingStepId>(options.initialStep ?? 'welcome')
  const [busy, setBusy] = useState(false)
  const [probe, setProbe] = useState<ServerProbeResult | null>(null)
  const [probing, setProbing] = useState(false)
  const [attempt, setAttempt] = useState(0)
  // Async answers outlive the component; this keeps them from setting state
  // after unmount.
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    let live = true
    setStatus('loading')
    setError('')
    void Promise.allSettled([
      loadProfile(controller.signal),
      loadOnboarding(controller.signal),
      listOrgs(controller.signal),
    ]).then(([profileAnswer, onboardingAnswer, orgsAnswer]) => {
      if (!live) return
      const profileValue = profileAnswer.status === 'fulfilled' ? profileAnswer.value : null
      const onboardingValue = onboardingAnswer.status === 'fulfilled' ? onboardingAnswer.value : null
      const orgValues = orgsAnswer.status === 'fulfilled' ? orgsAnswer.value : []
      setProfile(profileValue)
      setOnboarding(onboardingValue)
      setOrgs(orgValues)
      const refusal: unknown = profileAnswer.status === 'rejected'
        ? (profileAnswer.reason as unknown)
        : onboardingAnswer.status === 'rejected' ? (onboardingAnswer.reason as unknown) : null
      // An engine without the account surface is a state the reader can act
      // on, not a dead end: local answers still finish, and the wizard says
      // which part the server could not record.
      const unsupported = refusal instanceof OrgApiError && refusal.kind === 'unsupported'
      setSupported(!unsupported)
      if (refusal !== null && !unsupported) setError(reasonOf(refusal))
      setDraft(() => {
        const remembered = readDraft()
        if (remembered !== null) return remembered
        const active = orgValues.find(row => row.mode) ?? null
        return defaultDraft(profileValue, active === null ? null : { id: active.id, name: active.name })
      })
      setStatus('ready')
    })
    return () => {
      live = false
      controller.abort()
    }
  }, [attempt])

  const update = useCallback((patch: Partial<OnboardingDraft>) => {
    // A probe result belongs to the address it tested, so editing the address
    // invalidates it rather than letting the old reachability answer stand.
    if (patch.serverUrl !== undefined) setProbe(null)
    setDraft((current) => {
      const next = { ...current, ...patch }
      writeDraft(next)
      return next
    })
    setNotice('')
  }, [])

  const go = useCallback((to: OnboardingStepId) => {
    setStep(to)
    setNotice('')
  }, [])

  const steps = useMemo(() => visibleSteps(draft), [draft])

  const next = useCallback(() => {
    setStep((current) => {
      if (validateStep(current, draft, probe) !== '') return current
      return neighbourOf(draft, current, 1)
    })
  }, [draft, probe])

  const back = useCallback(() => {
    setStep(current => neighbourOf(draft, current, -1))
  }, [draft])

  const testConnection = useCallback(() => {
    setProbing(true)
    setProbe(null)
    setError('')
    probeServer(draft.serverUrl).then((result) => {
      if (!mounted.current) return
      setProbe(result)
      // Only a reachable server is remembered: a failed probe must not
      // repoint later reads at an address that did not answer.
      if (result.reachable) writeServerUrl(draft.serverUrl)
    }, (why: unknown) => {
      if (!mounted.current) return
      setError(reasonOf(why))
    }).finally(() => {
      if (mounted.current) setProbing(false)
    })
  }, [draft.serverUrl])

  const organize = useCallback(() => {
    if (draft.workspace !== 'org' || draft.orgChoice === 'skip') {
      setNotice(draft.workspace === 'local' ? 'Your personal workspace it is.' : 'You can join an organization later from this page.')
      setStep(neighbourOf(draft, 'org', 1))
      return
    }
    setBusy(true)
    setError('')
    setNotice('')
    const action = draft.orgChoice === 'invite'
      // An accepted invite only returns the organization id, so the id stands
      // in for the display name until the next organization list refreshes it.
      ? acceptInvite(draft.inviteCode).then(row => ({ id: row.orgId, name: row.orgId }))
      : draft.orgChoice === 'create' ? createOrg(draft.orgName) : Promise.resolve(null)
    action.then((row) => {
      if (!mounted.current) return
      if (row !== null) {
        setOrgs(current => current.some(org => org.id === row.id) ? current : [...current, {
          id: row.id, name: row.name, role: 'member', memberCount: 0, mode: false,
        }])
        update({ orgId: row.id, orgName: row.name })
      } else if (draft.orgId !== '') {
        const chosen = orgs.find(org => org.id === draft.orgId)
        update({ orgName: chosen?.name ?? draft.orgId })
      }
      setNotice(row === null ? 'Organization chosen.' : `You are in ${row.name}.`)
      setStep('profile')
    }, (why: unknown) => {
      if (mounted.current) setError(reasonOf(why))
    }).finally(() => {
      if (mounted.current) setBusy(false)
    })
  }, [draft, orgs, update])

  const finish = useCallback(() => {
    // Every visible step is checked, not just the one on screen: the reader can
    // reach review with an earlier answer no longer valid.
    for (const id of steps) {
      const refusal = validateStep(id, draft, probe)
      if (refusal !== '') {
        setStep(id)
        setError(refusal)
        return
      }
    }
    setBusy(true)
    setError('')
    setNotice('')
    const run = async (): Promise<void> => {
      if (draft.serverUrl.trim() !== '') writeServerUrl(draft.serverUrl)
      // The account writes are skipped on an engine without the profile
      // surface; the local preferences and completion markers below still
      // apply, so the reader is not trapped in the wizard.
      if (supported) {
        await saveProfile({
          displayName: draft.displayName.trim(),
          ...(draft.email.trim() === '' ? {} : { email: draft.email.trim() }),
          locale: draft.locale,
          timezone: draft.timezone,
        })
        await saveOnboardingStep('profile', draft.displayName.trim())
        await saveOnboardingStep('org', orgStepValue(draft))
        await saveOnboardingStep('scope', scopeStepValue(draft))
      }
      if (draft.workspace === 'org' && draft.orgChoice !== 'skip' && draft.orgId !== '') {
        await selectOrg(draft.orgId)
      } else await selectOrg(null)
      writePref('dsh.rebar.proactive', draft.proactive)
      writePref('dsh.rebar.notifications', draft.notifications)
      writePref('dsh.rebar.attention', !draft.serverDefaults)
      writeDone()
      clearDraft()
      clearSkipped()
      options.onFinished?.()
      options.onClose?.()
    }
    run().catch((why: unknown) => {
      if (!mounted.current) return
      setError(reasonOf(why))
    }).finally(() => {
      if (mounted.current) setBusy(false)
    })
  }, [draft, options, probe, steps, supported])

  const skip = useCallback(() => {
    writeSkipped()
    writeDraft(draft)
    options.onClose?.()
  }, [draft, options])

  const restart = useCallback(() => {
    clearDone()
    clearSkipped()
    clearDraft()
    setDraft(defaultDraft(profile))
    setStep('welcome')
    setNotice('Setup reset.')
  }, [profile])

  const reload = useCallback(() => { setAttempt(value => value + 1) }, [])

  const summary = useMemo(
    () => summaryOf(draft, Object.fromEntries(orgs.map(org => [org.id, org.name]))),
    [draft, orgs],
  )

  return {
    status,
    error,
    notice,
    draft,
    profile,
    onboarding,
    orgs,
    supported,
    step,
    steps,
    busy,
    probe,
    probing,
    stepError: validateStep(step, draft, probe),
    summary,
    update,
    go,
    next,
    back,
    testConnection,
    organize,
    finish,
    skip,
    restart,
    reload,
  }
}

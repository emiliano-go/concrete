/**
 * The first-login wizard's state, kept out of the component.
 *
 * One draft is edited across the steps and written to this browser after each
 * answer, so a reload or a closed tab resumes where the reader stopped. The
 * backend remains the record for the account itself: the draft is a form, and
 * finishing posts the profile and the engine's three onboarding steps.
 */
import type { OrgOnboarding, OrgProfile } from './orgApi.ts'
import { ATTENTION_CHOICES, ATTENTION_DEFAULT, DOCUMENT_CHOICES, DOCUMENT_DEFAULT } from './modelSettings.ts'

/** Every step the wizard can show, in order. */
export type OnboardingStepId =
  | 'welcome'
  | 'workspace'
  | 'server'
  | 'org'
  | 'profile'
  | 'defaults'
  | 'privacy'
  | 'review'

/** One step's name and one-line purpose. */
export interface OnboardingStep {
  readonly id: OnboardingStepId
  readonly title: string
  readonly hint: string
}

/** The steps, as the rail lists them. */
export const ONBOARDING_STEPS: readonly OnboardingStep[] = [
  { id: 'welcome', title: 'Welcome', hint: 'What this sets up' },
  { id: 'workspace', title: 'Workspace', hint: 'On your own, or with an organization' },
  { id: 'server', title: 'Server', hint: 'Where your organization lives' },
  { id: 'org', title: 'Organization', hint: 'Join one, create one, or choose one' },
  { id: 'profile', title: 'Profile', hint: 'Your name and how you read dates' },
  { id: 'defaults', title: 'Defaults', hint: 'Model windows and what reaches you' },
  { id: 'privacy', title: 'Privacy', hint: 'What is stored, and where' },
  { id: 'review', title: 'Review', hint: 'Check the answers, then finish' },
]

/** How the reader wants to start. */
export type WorkspaceChoice = 'local' | 'org'

/** What the reader chose to do about an organization. */
export type OrgChoice = 'invite' | 'create' | 'select' | 'skip'

/** Where the draft is remembered. */
export const DRAFT_KEY = 'dsh.rebar.onboarding.draft'

/** Set when the reader put the wizard away for later. */
export const SKIP_KEY = 'dsh.rebar.onboarding.skipped'

/** Set when the wizard finished in this browser. */
export const DONE_KEY = 'dsh.rebar.onboarding.done'

/** Set for one tab so the automatic open cannot loop. */
export const AUTO_KEY = 'dsh.rebar.onboarding.auto'

/** The consent the reader gives before finishing. */
export interface Consent {
  readonly accepted: boolean
  /** ISO instant of the answer, empty until given. */
  readonly at: string
}

/** Every answer the wizard holds. */
export interface OnboardingDraft {
  readonly displayName: string
  readonly email: string
  readonly workspace: WorkspaceChoice
  /** Origin of the server, empty for the page's own. */
  readonly serverUrl: string
  readonly orgChoice: OrgChoice
  readonly inviteCode: string
  /** The organisation the reader joined, created or selected. */
  readonly orgId: string
  readonly orgName: string
  readonly timezone: string
  readonly locale: string
  /** A label kept on this device; organization roles come from membership. */
  readonly role: string
  readonly attentionWindow: number
  readonly documentWindow: number
  /** Use the organization's windows instead of the two above. */
  readonly serverDefaults: boolean
  readonly proactive: boolean
  readonly notifications: boolean
  readonly consent: Consent
  readonly updatedAt: string
}

/** The roles the profile step offers as a self-description. */
export const ROLE_CHOICES = ['', 'developer', 'analyst', 'operator', 'admin', 'researcher', 'other'] as const

/** Read a browser-stored value. Refused storage reads as empty, so setup still works in memory. */
function stored(key: string): string {
  try {
    return window.localStorage.getItem(key) ?? ''
  } catch {
    return ''
  }
}

/** Remember one value, tolerating storage refusal. */
function remember(key: string, value: string): void {
  try {
    if (value === '') window.localStorage.removeItem(key)
    else window.localStorage.setItem(key, value)
  } catch {
    // storage refused: the session still works from memory
  }
}

/** The browser's own time zone, when it names one. */
export function browserTimezone(): string {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone as string | undefined
    return zone ?? ''
  } catch {
    return ''
  }
}

/** The browser's preferred language, when it names one. */
export function browserLocale(): string {
  const language = typeof navigator === 'undefined' ? '' : navigator.language
  return typeof language === 'string' ? language : ''
}

/** The time zones the runtime can list, or a short useful set. */
export function timezoneChoices(): readonly string[] {
  const intl = Intl as typeof Intl & { supportedValuesOf?: (key: string) => string[] }
  const found = typeof intl.supportedValuesOf === 'function' ? intl.supportedValuesOf('timeZone') : []
  return found.length === 0 ? ['UTC', 'Europe/London', 'America/New_York', 'America/Montevideo', 'Asia/Tokyo'] : found
}

/** Locales offered in the picker; a fixed set, since `Intl` exposes no locale inventory. */
export function localeChoices(): readonly string[] {
  return ['en', 'en-US', 'en-GB', 'es', 'pt-BR', 'fr', 'de', 'ja', 'zh-CN', 'ru']
}

/**
 * The draft a new reader starts from, seeded by whatever the engine knows.
 * @param profile - the account profile, when one was read.
 * @param orgChoice - the organization the identity already points at, if any.
 * @returns the draft.
 */
export function defaultDraft(profile?: OrgProfile | null, orgChoice?: { id: string; name: string } | null): OnboardingDraft {
  return {
    displayName: profile !== undefined && profile !== null && profile.displayName !== profile.id
      ? profile.displayName
      : '',
    email: profile?.email ?? '',
    workspace: orgChoice === undefined || orgChoice === null ? 'local' : 'org',
    serverUrl: '',
    orgChoice: orgChoice === undefined || orgChoice === null ? 'invite' : 'select',
    inviteCode: '',
    orgId: orgChoice?.id ?? '',
    orgName: orgChoice?.name ?? '',
    timezone: profile?.timezone || browserTimezone(),
    locale: profile?.locale || browserLocale(),
    role: '',
    attentionWindow: ATTENTION_DEFAULT,
    documentWindow: DOCUMENT_DEFAULT,
    serverDefaults: true,
    proactive: false,
    notifications: false,
    consent: { accepted: false, at: '' },
    updatedAt: new Date().toISOString(),
  }
}

/**
 * Whether an unknown value is a readable draft.
 *
 * This is a minimal guard for storage that may predate the current fields:
 * `readDraft` fills every other field from a fresh default.
 */
function isDraft(value: unknown): value is OnboardingDraft {
  if (typeof value !== 'object' || value === null) return false
  const row = value as Record<string, unknown>
  return typeof row.displayName === 'string'
    && (row.workspace === 'local' || row.workspace === 'org')
    && typeof row.attentionWindow === 'number'
    && typeof row.documentWindow === 'number'
}

/**
 * The remembered draft, if one is readable.
 * @returns the draft, or null.
 */
export function readDraft(): OnboardingDraft | null {
  const raw = stored(DRAFT_KEY)
  if (raw === '') return null
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!isDraft(parsed)) return null
    // Merge over fresh defaults so a draft written by an older build keeps
    // working; only the consent object needs its own nested merge.
    const base = defaultDraft()
    const stored: Partial<OnboardingDraft> = parsed
    return {
      ...base,
      ...stored,
      consent: { ...base.consent, ...(stored.consent ?? {}) },
    }
  } catch {
    return null
  }
}

/**
 * Remember the draft.
 * @param draft - every answer so far.
 */
export function writeDraft(draft: OnboardingDraft): void {
  remember(DRAFT_KEY, JSON.stringify({ ...draft, updatedAt: new Date().toISOString() }))
}

/** Forget the draft after it was finished or explicitly reset. */
export function clearDraft(): void {
  remember(DRAFT_KEY, '')
}

/** Whether the reader asked to be left alone about setup. */
export function readSkipped(): boolean {
  return stored(SKIP_KEY) !== ''
}

/** Remember that the reader wants to finish setup later. */
export function writeSkipped(): void {
  remember(SKIP_KEY, new Date().toISOString())
}

/** Forget the skip, when the reader opens the wizard themselves. */
export function clearSkipped(): void {
  remember(SKIP_KEY, '')
}

/** Whether setup already finished in this browser. */
export function readDone(): boolean {
  return stored(DONE_KEY) !== ''
}

/** Remember that setup finished. */
export function writeDone(): void {
  remember(DONE_KEY, new Date().toISOString())
  remember(SKIP_KEY, '')
}

/** Forget the local completion marker, for a "set up again" action. */
export function clearDone(): void {
  remember(DONE_KEY, '')
}

/** Whether the automatic open already happened in this tab. */
export function autoOpened(): boolean {
  try {
    return window.sessionStorage.getItem(AUTO_KEY) === '1'
  } catch {
    return true
  }
}

/** Remember that the automatic open happened. */
export function markAutoOpened(): void {
  try {
    window.sessionStorage.setItem(AUTO_KEY, '1')
  } catch {
    // no session storage: the in-memory guard in the frame still holds
  }
}

/**
 * Whether a first-login wizard should open.
 * @param onboarding - the engine's report, or null when it could not be read.
 * @param flags - the browser's skip/done markers.
 * @returns true when setup is unfinished and the reader did not defer it.
 */
export function needsOnboarding(
  onboarding: OrgOnboarding | null,
  flags: { skipped?: boolean; done?: boolean } = {},
): boolean {
  if (flags.done === true || flags.skipped === true) return false
  // An unreadable report is not evidence of an unfinished account, and
  // guessing would interrupt a reader who is already set up.
  if (onboarding === null) return false
  return !onboarding.complete
}

/**
 * Whether the frame should open the wizard by itself.
 * @param onboarding - the engine's report.
 * @param routeKind - the page currently shown.
 * @param flags - the browser's markers and whether it already opened once.
 * @returns true only on the overview, unskipped, unopened, and incomplete.
 */
export function shouldAutoOpen(
  onboarding: OrgOnboarding | null,
  routeKind: string,
  flags: { skipped?: boolean; done?: boolean; opened?: boolean } = {},
): boolean {
  if (routeKind !== 'hub' || flags.opened === true) return false
  return needsOnboarding(onboarding, flags)
}

/**
 * The steps this draft actually needs.
 * @param draft - the answers so far.
 * @returns the visible steps, in order.
 */
export function visibleSteps(draft: OnboardingDraft): readonly OnboardingStepId[] {
  return ONBOARDING_STEPS
    .filter(step => draft.workspace === 'org' || (step.id !== 'server' && step.id !== 'org'))
    .map(step => step.id)
}

/**
 * The next or previous step, skipping the ones this draft hides.
 * @param draft - the answers.
 * @param current - the step shown now.
 * @param direction - 1 forward, -1 back.
 * @returns the step to show, or the current one at an end.
 */
export function neighbourStep(
  draft: OnboardingDraft,
  current: OnboardingStepId,
  direction: 1 | -1,
): OnboardingStepId {
  const steps = visibleSteps(draft)
  const at = steps.indexOf(current)
  if (at === -1) return steps[0] ?? 'welcome'
  return steps[Math.min(steps.length - 1, Math.max(0, at + direction))] ?? current
}

/** What a step needs before it may continue, as one sentence. */
export function validateStep(
  step: OnboardingStepId,
  draft: OnboardingDraft,
  probe: { readonly reachable: boolean; readonly signedIn: boolean } | null = null,
): string {
  switch (step) {
    case 'welcome':
      return ''
    case 'workspace':
      return ''
    case 'server':
      if (draft.workspace !== 'org') return ''
      if (draft.serverUrl.trim() === '') return '' // the page's own server needs no address
      if (probe === null) return 'test the connection before continuing'
      return probe.reachable ? '' : 'the server did not answer as a REBAR engine'
    case 'org':
      if (draft.workspace !== 'org') return ''
      if (draft.orgChoice === 'skip') return ''
      if (draft.orgChoice === 'invite' && draft.inviteCode.trim() === '') return 'paste the invitation code'
      if (draft.orgChoice === 'create' && draft.orgName.trim().length < 2) return 'name the organization (2–64 characters)'
      if (draft.orgChoice === 'select' && draft.orgId === '') return 'choose an organization'
      return ''
    case 'profile':
      return draft.displayName.trim() === ''
        ? 'a display name is required'
        : draft.displayName.trim().length > 80 ? 'a display name is at most 80 characters' : ''
    case 'defaults':
      return ATTENTION_CHOICES.includes(draft.attentionWindow as typeof ATTENTION_CHOICES[number])
        && DOCUMENT_CHOICES.includes(draft.documentWindow as typeof DOCUMENT_CHOICES[number])
        ? ''
        : 'choose one of the offered window sizes'
    case 'privacy':
      return draft.consent.accepted ? '' : 'confirm what is stored before finishing'
    case 'review':
      return ''
  }
}

/** One row of the review summary. */
export interface SummaryRow {
  readonly label: string
  readonly value: string
}

/**
 * The answers as a short review list.
 * @param draft - the draft.
 * @param orgs - known organization names by id.
 * @returns one row per answer worth checking.
 */
export function summaryOf(
  draft: OnboardingDraft,
  orgs: Readonly<Record<string, string>> = {},
): readonly SummaryRow[] {
  const org = draft.orgChoice === 'skip' || draft.orgId === ''
    ? ''
    : orgs[draft.orgId] ?? (draft.orgName || draft.orgId)
  const rows: SummaryRow[] = [
    { label: 'Name', value: draft.displayName.trim() || '(not set)' },
    { label: 'Workspace', value: draft.workspace === 'local' ? 'Local only' : 'Organization' },
  ]
  if (draft.workspace === 'org') {
    rows.push({
      label: 'Server',
      value: draft.serverUrl.trim() === '' ? 'This dashboard’s server' : draft.serverUrl.trim(),
    })
    rows.push({
      label: 'Organization',
      value: org !== ''
        ? org
        : draft.orgChoice === 'skip' ? 'Not yet' : '(not chosen yet)',
    })
  }
  rows.push({
    label: 'Profile',
    value: [draft.timezone, draft.locale, draft.role].filter(part => part !== '').join(' · ') || 'No extra details',
  })
  rows.push({
    label: 'Model windows',
    value: draft.serverDefaults
      ? 'Server defaults'
      : `${String(draft.attentionWindow)} attention · ${String(draft.documentWindow)} documents`,
  })
  rows.push({
    label: 'Updates',
    value: [draft.proactive ? 'proactive suggestions' : '', draft.notifications ? 'notifications' : '']
      .filter(part => part !== '').join(', ') || 'Quiet',
  })
  return rows
}

/** The value recorded for the engine's `org` onboarding step. */
export function orgStepValue(draft: OnboardingDraft): string {
  if (draft.workspace === 'local') return 'local'
  if (draft.orgChoice === 'skip') return 'skip'
  return draft.orgId !== '' ? `join:${draft.orgId}` : draft.orgChoice
}

/** The value recorded for the engine's `scope` onboarding step. */
export function scopeStepValue(draft: OnboardingDraft): 'personal' | 'org' {
  return draft.workspace === 'org' && draft.orgChoice !== 'skip' && draft.orgId !== '' ? 'org' : 'personal'
}

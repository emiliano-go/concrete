/**
 * The first-login wizard: one question per step, a rail that says where you
 * are, and a finish that writes the answers to the account and this browser.
 *
 * It is a page inside the dashboard, not a modal over it: the address is real,
 * the browser's back button works, and a reload resumes the remembered draft.
 * Nothing is required to keep using Rebar - "Later" puts the wizard away and
 * the overview keeps a door back to it.
 */
import { useCallback, useEffect, useId, useRef, type ReactNode } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import {
  ATTENTION_CHOICES, ATTENTION_DEFAULT, DOCUMENT_CHOICES, DOCUMENT_DEFAULT,
} from './modelSettings.ts'
import {
  ONBOARDING_STEPS,
  ROLE_CHOICES,
  localeChoices,
  timezoneChoices,
  type OnboardingStepId,
} from './onboarding.ts'
import { useOnboarding } from './useOnboarding.ts'
import type { OnboardingController } from './useOnboarding.ts'
import css from './Onboarding.module.css'

/** What the frame hands the wizard. */
export interface OnboardingWizardProps {
  /** Leave the wizard, keeping the draft. */
  readonly onClose: () => void
  /** Setup finished, so identity and pages may refresh. */
  readonly onFinished?: () => void
  /** The step to show first. */
  readonly initialStep?: OnboardingStepId
}

/** The title a step shows above its question. */
function titleOf(step: OnboardingStepId): string {
  return ONBOARDING_STEPS.find(row => row.id === step)?.title ?? 'Setup'
}

/** One section heading that receives focus when its step opens. */
function StepHeading({ step, hint, ref }: {
  readonly step: OnboardingStepId
  readonly hint: string
  readonly ref: React.Ref<HTMLHeadingElement>
}) {
  return (
    <div className={css.stepHead}>
      <h2 className={css.h2} tabIndex={-1} ref={ref}>{titleOf(step)}</h2>
      <p className={css.hint}>{hint}</p>
    </div>
  )
}

/** A labelled field wrapper. */
function Field({ id, label, hint, children }: {
  readonly id: string
  readonly label: string
  readonly hint?: string
  readonly children: ReactNode
}) {
  return (
    <div className={css.field}>
      <label className={css.label} htmlFor={id}>{label}</label>
      {children}
      {hint === undefined ? null : <p className={css.fieldHint}>{hint}</p>}
    </div>
  )
}

/** One radio card. */
function Choice({ name, value, current, title, detail, onPick }: {
  readonly name: string
  readonly value: string
  readonly current: string
  readonly title: string
  readonly detail: string
  readonly onPick: (value: string) => void
}) {
  const id = useId()
  return (
    <label className={current === value ? `${css.choice} ${css.choiceOn}` : css.choice} htmlFor={id}>
      <input
        id={id}
        className={css.radio}
        type="radio"
        name={name}
        value={value}
        checked={current === value}
        onChange={() => { onPick(value) }}
      />
      <span className={css.choiceText}>
        <span className={css.choiceTitle}>{title}</span>
        <span className={css.choiceDetail}>{detail}</span>
      </span>
    </label>
  )
}

/** The connection report under the server field. */
function ProbeReport({ controller }: { readonly controller: OnboardingController }) {
  const { probe, probing } = controller
  if (probing) return <p className={css.probeLine} role="status">Testing the connection…</p>
  if (probe === null) return null
  return (
    <div className={css.probe} aria-live="polite">
      <p className={css.probeTitle}>
        {probe.reachable ? `Connected to ${probe.origin}` : `No REBAR answer from ${probe.origin}`}
      </p>
      <ul className={css.probeList}>
        {probe.checks.map(check => (
          <li key={check.id} className={css.probeRow}>
            <span className={`${css.probeState} ${css[`probe_${check.state}`] ?? ''}`} aria-hidden="true">
              {check.state === 'ok' ? '✓' : check.state === 'warn' ? '!' : check.state === 'skip' ? '–' : '×'}
            </span>
            <span className={css.probeLabel}>{check.label}</span>
            <span className={css.probeDetail}>{check.detail}</span>
          </li>
        ))}
      </ul>
      {!probe.signedIn && probe.oidc ? (
        <p className={css.probeNote}>
          This server needs a sign-in.{' '}
          <a
            className={css.link}
            href={`${probe.origin}/v1/rebar/auth/oidc/login`}
            target="_blank"
            rel="noreferrer noopener"
          >
            Sign in with single sign-on
          </a>{' '}
          in another tab, then test again.
        </p>
      ) : null}
      {probe.sameOrigin ? null : (
        <p className={css.probeNote}>
          This is another origin. The browser sends its cookies only if that server allows them;
          if joining is refused, open that server’s dashboard instead.
        </p>
      )}
    </div>
  )
}

/** The address field and its test. */
function ServerStep({ controller }: { readonly controller: OnboardingController }) {
  const { draft, update, testConnection, probe, probing } = controller
  const id = useId()
  return (
    <>
      <Field
        id={id}
        label="REBAR server address"
        hint="Leave it empty to use the server that served this dashboard. Otherwise give the origin, like https://rebar.example.com."
      >
        <div className={css.inline}>
          <input
            id={id}
            className={css.input}
            type="url"
            inputMode="url"
            autoComplete="url"
            spellCheck={false}
            placeholder="https://rebar.example.com"
            value={draft.serverUrl}
            onChange={(event) => { update({ serverUrl: event.target.value }) }}
          />
          <Button
            variant="outline"
            size="sm"
            type="button"
            disabled={probing}
            onClick={testConnection}
          >
            {probing ? 'Testing…' : 'Test connection'}
          </Button>
        </div>
      </Field>
      <ProbeReport controller={controller} />
      {probe?.reachable === true && !probe.signedIn ? (
        <p className={css.note}>
          You can still continue and choose an organization; joining will ask you to sign in first.
        </p>
      ) : null}
    </>
  )
}

/** The organization step: join, create, choose, or defer. */
function OrgStep({ controller }: { readonly controller: OnboardingController }) {
  const { draft, update, orgs, probe } = controller
  const [mode, setMode] = useOrgMode(draft.orgChoice, (value) => { update({ orgChoice: value }) })
  const codeId = useId()
  const nameId = useId()
  const listId = useId()
  return (
    <>
      <fieldset className={css.fieldset}>
        <legend className={css.label}>How do you want to start?</legend>
        <div className={css.choices}>
          <Choice
            name="org-mode" value="invite" current={mode}
            title="Join with an invitation"
            detail="An admin shared a code; it adds you to their organization."
            onPick={setMode}
          />
          <Choice
            name="org-mode" value="create" current={mode}
            title="Create an organization"
            detail="You name it and become its owner."
            onPick={setMode}
          />
          <Choice
            name="org-mode" value="select" current={mode}
            title="Choose one you already belong to"
            detail={orgs.length === 0 ? 'None are listed for this account yet.' : `${String(orgs.length)} available`}
            onPick={setMode}
          />
          <Choice
            name="org-mode" value="skip" current={mode}
            title="Not now"
            detail="Finish on your own and join later from the Organization page."
            onPick={setMode}
          />
        </div>
      </fieldset>

      {mode === 'invite' ? (
        <Field id={codeId} label="Invitation code" hint="Single use, and only for the address it was sent to.">
          <input
            id={codeId}
            className={css.input}
            value={draft.inviteCode}
            autoComplete="one-time-code"
            spellCheck={false}
            onChange={(event) => { update({ inviteCode: event.target.value }) }}
          />
        </Field>
      ) : null}

      {mode === 'create' ? (
        <Field id={nameId} label="Organization name" hint="2–64 characters; the server chooses its id.">
          <input
            id={nameId}
            className={css.input}
            value={draft.orgName}
            autoComplete="organization"
            onChange={(event) => { update({ orgName: event.target.value }) }}
          />
        </Field>
      ) : null}

      {mode === 'select' ? (
        <div className={css.field}>
          <span className={css.label} id={listId}>Your organizations</span>
          {orgs.length === 0 ? (
            <p className={css.hint}>This account is not in any organization yet.</p>
          ) : (
            <ul className={css.orgList} aria-labelledby={listId}>
              {orgs.map(org => (
                <li key={org.id}>
                  <button
                    type="button"
                    className={draft.orgId === org.id ? `${css.orgRow} ${css.orgRowOn}` : css.orgRow}
                    aria-pressed={draft.orgId === org.id}
                    onClick={() => { update({ orgId: org.id, orgName: org.name }) }}
                  >
                    <span className={css.orgName}>{org.name}</span>
                    <span className={css.orgMeta}>{org.role}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}

      {probe !== null && !probe.signedIn && mode !== 'skip' ? (
        <p className={css.note}>
          The server has not signed you in yet. Joining may be refused until you do.
        </p>
      ) : null}
      {draft.orgId === '' ? null : (
        <p className={css.notice} role="status">Selected: {draft.orgName || draft.orgId}</p>
      )}
    </>
  )
}

/** A local switch for the organization mode, seeded from the draft. */
function useOrgMode(initial: string, set: (value: 'invite' | 'create' | 'select' | 'skip') => void): readonly [
  string, (value: string) => void,
] {
  const pick = (value: string): void => {
    if (value === 'invite' || value === 'create' || value === 'select' || value === 'skip') set(value)
  }
  return [initial, pick] as const
}

/** The profile step. */
function ProfileStep({ controller }: { readonly controller: OnboardingController }) {
  const { draft, update } = controller
  const nameId = useId()
  const mailId = useId()
  const tzId = useId()
  const localeId = useId()
  const roleId = useId()
  const zones = timezoneChoices()
  const shownZones = zones.includes(draft.timezone) || draft.timezone === ''
    ? zones
    : [draft.timezone, ...zones]
  return (
    <>
      <Field id={nameId} label="Display name" hint="What the dashboard and your organization show. Required.">
        <input
          id={nameId}
          className={css.input}
          value={draft.displayName}
          maxLength={80}
          autoComplete="name"
          required
          aria-required="true"
          onChange={(event) => { update({ displayName: event.target.value }) }}
        />
      </Field>
      <Field id={mailId} label="Email (optional)" hint="Used to match an invitation that was sent to an address.">
        <input
          id={mailId}
          className={css.input}
          type="email"
          autoComplete="email"
          value={draft.email}
          onChange={(event) => { update({ email: event.target.value }) }}
        />
      </Field>
      <div className={css.two}>
        <Field id={tzId} label="Time zone" hint="How dates and meeting times are shown.">
          <select
            id={tzId}
            className={css.input}
            value={draft.timezone}
            onChange={(event) => { update({ timezone: event.target.value }) }}
          >
            {shownZones.map(zone => <option key={zone} value={zone}>{zone}</option>)}
          </select>
        </Field>
        <Field id={localeId} label="Language" hint="Number and date formatting.">
          <select
            id={localeId}
            className={css.input}
            value={draft.locale}
            onChange={(event) => { update({ locale: event.target.value }) }}
          >
            {localeChoices().map(locale => <option key={locale} value={locale}>{locale}</option>)}
          </select>
        </Field>
      </div>
      <Field
        id={roleId}
        label="What do you mostly do?"
        hint="Kept on this device to tailor the dashboard’s wording. Your organization role comes from your membership, not this answer."
      >
        <select
          id={roleId}
          className={css.input}
          value={draft.role}
          onChange={(event) => { update({ role: event.target.value }) }}
        >
          {ROLE_CHOICES.map(role => <option key={role} value={role}>{role === '' ? 'Prefer not to say' : role}</option>)}
        </select>
      </Field>
    </>
  )
}

/** The defaults step. */
function DefaultsStep({ controller }: { readonly controller: OnboardingController }) {
  const { draft, update } = controller
  const sourceId = useId()
  const useServerDefaults = useCallback(() => { update({ serverDefaults: true }) }, [update])
  const useCustomDefaults = useCallback(() => { update({ serverDefaults: false }) }, [update])
  return (
    <>
      <fieldset className={css.fieldset}>
        <legend className={css.label} id={sourceId}>Model windows</legend>
        <div className={css.choices}>
          <Choice
            name="windows" value="server" current={draft.serverDefaults ? 'server' : 'custom'}
            title="Use the server’s defaults"
            detail="Whatever this engine or organization already offers."
            onPick={useServerDefaults}
          />
          <Choice
            name="windows" value="custom" current={draft.serverDefaults ? 'server' : 'custom'}
            title="Choose them here"
            detail="2K attention and 32K documents are the trained defaults."
            onPick={useCustomDefaults}
          />
        </div>
      </fieldset>
      {draft.serverDefaults ? (
        <p className={css.note}>
          The server’s current pair is {String(ATTENTION_DEFAULT)} attention and {String(DOCUMENT_DEFAULT)} documents
          unless an organization changed it.
        </p>
      ) : (
        <div className={css.two}>
          <Field id="attention" label="Attention window">
            <select
              id="attention"
              className={css.input}
              value={String(draft.attentionWindow)}
              onChange={(event) => { update({ attentionWindow: Number(event.target.value) }) }}
            >
              {ATTENTION_CHOICES.map(size => <option key={size} value={size}>{String(size)}</option>)}
            </select>
          </Field>
          <Field id="documents" label="Document context">
            <select
              id="documents"
              className={css.input}
              value={String(draft.documentWindow)}
              onChange={(event) => { update({ documentWindow: Number(event.target.value) }) }}
            >
              {DOCUMENT_CHOICES.map(size => <option key={size} value={size}>{String(size)}</option>)}
            </select>
          </Field>
        </div>
      )}
      <fieldset className={css.fieldset}>
        <legend className={css.label}>What may reach you</legend>
        <label className={css.checkRow}>
          <input
            type="checkbox"
            checked={draft.proactive}
            onChange={(event) => {
              update({ proactive: event.target.checked, ...(event.target.checked ? {} : { notifications: false }) })
            }}
          />
          <span>
            <span className={css.checkTitle}>Proactive suggestions</span>
            <span className={css.checkDetail}>Let REBAR offer work it noticed without being asked.</span>
          </span>
        </label>
        <label className={css.checkRow}>
          <input
            type="checkbox"
            checked={draft.notifications}
            disabled={!draft.proactive}
            onChange={(event) => { update({ notifications: event.target.checked }) }}
          />
          <span>
            <span className={css.checkTitle}>Notifications</span>
            <span className={css.checkDetail}>Ask for a nudge when a proactive task finishes.</span>
          </span>
        </label>
      </fieldset>
      <p className={css.note}>
        The two switches are kept in this browser and applied to the dashboard’s proactive controls.
        The page’s theme follows your appearance setting.
      </p>
    </>
  )
}

/** The first choice: personal workspace or an organization. */
function WorkspaceStep({ controller }: { readonly controller: OnboardingController }) {
  const { draft, update } = controller
  const pickLocal = useCallback(() => { update({ workspace: 'local' }) }, [update])
  const pickOrg = useCallback(() => { update({ workspace: 'org' }) }, [update])
  return (
    <fieldset className={css.fieldset}>
      <legend className={css.label}>Where should your work live?</legend>
      <div className={css.choices}>
        <Choice
          name="workspace" value="local" current={draft.workspace}
          title="Just me, on this server"
          detail="A personal workspace. You can still join an organization later."
          onPick={pickLocal}
        />
        <Choice
          name="workspace" value="org" current={draft.workspace}
          title="With an organization"
          detail="Join a team’s shared workspace on a REBAR server, or create one."
          onPick={pickOrg}
        />
      </div>
    </fieldset>
  )
}

/** The privacy step. */
function PrivacyStep({ controller }: { readonly controller: OnboardingController }) {
  const { draft, update } = controller
  const id = useId()
  const at = draft.consent.at === '' ? '' : new Date(draft.consent.at).toLocaleString()
  return (
    <>
      <div className={css.privacy}>
        <h3 className={css.h3}>What this setup stores</h3>
        <ul className={css.bullets}>
          <li>Your display name, optional email, language and time zone, in your account profile on the REBAR server.</li>
          <li>Which onboarding steps you finished and your default workspace, on the same server.</li>
          <li>Your draft answers, server choice and display preferences in this browser’s local storage.</li>
        </ul>
        <h3 className={css.h3}>What it does not do</h3>
        <ul className={css.bullets}>
          <li>It sends no analytics and no conversation text.</li>
          <li>It never reads another person’s workspace; organization data is read only through your membership.</li>
          <li>The server address you enter is used for your own requests, never shared with the model.</li>
        </ul>
      </div>
      <label className={css.checkRow} htmlFor={id}>
        <input
          id={id}
          type="checkbox"
          checked={draft.consent.accepted}
          onChange={(event) => {
            update({ consent: { accepted: event.target.checked, at: event.target.checked ? new Date().toISOString() : '' } })
          }}
        />
        <span>
          <span className={css.checkTitle}>I understand what is stored and where</span>
          <span className={css.checkDetail}>Required to finish. You can change every answer later.</span>
        </span>
      </label>
      {at === '' ? null : <p className={css.note}>Consent recorded {at}.</p>}
    </>
  )
}

/** The review step. */
function ReviewStep({ controller }: { readonly controller: OnboardingController }) {
  const { summary, draft, go, supported } = controller
  const targets: Partial<Record<string, OnboardingStepId>> = {
    Name: 'profile',
    Profile: 'profile',
    Workspace: 'workspace',
    Server: 'server',
    Organization: 'org',
    'Model windows': 'defaults',
    Updates: 'defaults',
  }
  return (
    <>
      {!supported ? (
        <p className={css.callout} role="status">
          This engine does not serve the account profile API, so your answers finish in this browser only.
        </p>
      ) : null}
      <dl className={css.summary}>
        {summary.map(row => (
          <div key={row.label} className={css.summaryRow}>
            <dt>{row.label}</dt>
            <dd>{row.value}</dd>
            {targets[row.label] === undefined ? null : (
              <button type="button" className={css.edit} onClick={() => { go(targets[row.label] as OnboardingStepId) }}>
                Edit
              </button>
            )}
          </div>
        ))}
      </dl>
      <p className={css.note}>
        Finishing saves your profile{ draft.workspace === 'org' ? ' and organization choice' : ''} on the server
        and closes this wizard.
      </p>
    </>
  )
}

/** The body for one step. */
function StepBody({ controller }: { readonly controller: OnboardingController }) {
  switch (controller.step) {
    case 'welcome':
      return (
        <>
          <p className={css.lead}>
            A few answers so REBAR knows what to call you, where your work lives, and what to reach you about.
          </p>
          <ul className={css.bullets}>
            <li>Name and profile: one minute.</li>
            <li>Local only, or join an organization on a REBAR server.</li>
            <li>Defaults for the model windows and proactive suggestions.</li>
          </ul>
          <p className={css.note}>You can leave at any step and pick it up from the overview later.</p>
        </>
      )
    case 'workspace':
      return <WorkspaceStep controller={controller} />
    case 'server':
      return <ServerStep controller={controller} />
    case 'org':
      return <OrgStep controller={controller} />
    case 'profile':
      return <ProfileStep controller={controller} />
    case 'defaults':
      return <DefaultsStep controller={controller} />
    case 'privacy':
      return <PrivacyStep controller={controller} />
    case 'review':
      return <ReviewStep controller={controller} />
  }
}

/** What the primary button says at one step. */
function primaryLabel(step: OnboardingStepId, draft: OnboardingController['draft']): string {
  if (step === 'review') return 'Finish setup'
  if (step === 'org' && draft.workspace === 'org' && draft.orgChoice !== 'skip') {
    return draft.orgChoice === 'invite' ? 'Join organization' : draft.orgChoice === 'create' ? 'Create organization' : 'Continue'
  }
  if (step === 'welcome') return 'Get started'
  return 'Continue'
}

/**
 * The wizard page.
 * @param props - the frame callbacks and an optional start step.
 * @returns the page.
 */
export function OnboardingWizard({ onClose, onFinished, initialStep }: OnboardingWizardProps) {
  const controller = useOnboarding({
    onClose,
    ...(onFinished === undefined ? {} : { onFinished }),
    ...(initialStep === undefined ? {} : { initialStep }),
  })
  const heading = useRef<HTMLHeadingElement | null>(null)
  const { step, steps } = controller

  useEffect(() => {
    heading.current?.focus()
  }, [step])

  const submit = (event: { preventDefault: () => void }): void => {
    event.preventDefault()
    if (step === 'review') controller.finish()
    else if (step === 'org' && controller.draft.workspace === 'org' && controller.draft.orgChoice !== 'skip') controller.organize()
    else controller.next()
  }

  const position = Math.max(0, steps.indexOf(step)) + 1
  const hint = ONBOARDING_STEPS.find(row => row.id === step)?.hint ?? ''
  const blocked = controller.stepError !== ''

  if (controller.status === 'loading') {
    return (
      <div className={css.wizard}>
        <div className={css.loading} role="status">Reading your account…</div>
      </div>
    )
  }

  return (
    <div className={css.wizard}>
      <header className={css.head}>
        <div>
          <h1 className={css.h1}>Set up Rebar</h1>
          <p className={css.sub}>
            {controller.onboarding?.complete === true
              ? 'Setup is already finished. You can change any answer and save it again.'
              : `Step ${String(position)} of ${String(steps.length)}`}
          </p>
        </div>
        <div className={css.headActions}>
          <Button variant="outline" size="sm" type="button" onClick={controller.skip}>Later</Button>
          <Button variant="outline" size="sm" type="button" onClick={onClose}>Close</Button>
        </div>
      </header>

      <div className={css.layout}>
        <nav className={css.rail} aria-label="Setup steps">
          <ol className={css.stepList}>
            {ONBOARDING_STEPS.map((row) => {
              const shown = steps.includes(row.id)
              if (!shown) return null
              const at = steps.indexOf(row.id)
              const now = steps.indexOf(step)
              return (
                <li key={row.id}>
                  <button
                    type="button"
                    className={row.id === step ? `${css.stepButton} ${css.stepOn}` : css.stepButton}
                    aria-current={row.id === step ? 'step' : undefined}
                    onClick={() => { controller.go(row.id) }}
                  >
                    <span className={css.stepNumber} aria-hidden="true">{at < now ? '✓' : String(at + 1)}</span>
                    <span className={css.stepText}>
                      <span className={css.stepTitle}>{row.title}</span>
                      <span className={css.stepHint}>{row.hint}</span>
                    </span>
                  </button>
                </li>
              )
            })}
          </ol>
        </nav>

        <form className={css.panel} onSubmit={submit} noValidate>
          <StepHeading step={step} hint={hint} ref={heading} />

          {controller.error === '' ? null : (
            <div className={css.alert} role="alert">
              <span>{controller.error}</span>
              <button type="button" className={css.alertAction} onClick={controller.reload}>Try again</button>
            </div>
          )}

          <div className={css.stepBody}>
            <StepBody controller={controller} />
          </div>

          {controller.notice === '' ? null : <p className={css.notice} role="status">{controller.notice}</p>}

          <footer className={css.foot}>
            <Button
              variant="outline"
              size="sm"
              type="button"
              disabled={steps.indexOf(step) === 0 || controller.busy}
              onClick={controller.back}
            >
              Back
            </Button>
            <span className={css.footSpacer} />
            {blocked && step !== 'review' ? <span className={css.footHint}>{controller.stepError}</span> : null}
            <Button
              variant="primary"
              size="sm"
              type="submit"
              disabled={controller.busy || (blocked && step !== 'welcome')}
            >
              {controller.busy ? 'Saving…' : primaryLabel(step, controller.draft)}
            </Button>
          </footer>
        </form>
      </div>
    </div>
  )
}

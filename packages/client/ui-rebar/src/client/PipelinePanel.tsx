/**
 * The pipeline builder the composer's chip opens.
 *
 * It is the dashboard's shape of the engine's pipeline model, not a second
 * model: a draft is validated and dry-run through the canonical preview, saved
 * as a new pipeline or the next version of one, run in the background by id,
 * and paused through the proactive tick that already owns the schedule. The
 * panel lives in the composer's dock, so turning the chip off removes it and
 * leaves the chat input exactly as it was.
 */
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import {
  deletePipeline, getPipeline, listPipelines, pausePipeline,
  previewPipeline, renderTemplate, runPipeline, savePipeline, PipelineApiError,
  type Pipeline, type PipelineChecked, type PipelinePreview,
  type PipelineSummary, type PipelineTemplate, type RunRecord,
} from './pipelineApi.ts'
import { listOrgs, type OrgSummary } from './orgApi.ts'
import { readSelectedOrg, useWorkspaceScope, writeSelectedOrg } from './orgScope.ts'
import { readCapabilities } from './organ.ts'
import { PIPELINE_MODE, usePref } from './prefs.ts'
import { StepEditor } from './PipelineStepEditor.tsx'
import { ScheduleFields } from './PipelineScheduleFields.tsx'
import {
  argsProblem, blankStep, draftPipeline, pipelineToDrafts,
  scheduleToFields, type ScheduleFields as ScheduleFieldsState,
  type StepDraft,
} from './pipelineDraft.ts'
import css from './PipelinePanel.module.css'

/** The dock slot's runtime props; the builder reads none of them. */
export type PipelinePanelProps = PropsRuntime<'conversation.input.dock'>

/** One sentence about what went wrong, and what to try. */
interface Failure {
  readonly message: string
  readonly fix?: string | undefined
}

/** One step a person is asked to confirm before a run. */
interface Risky {
  readonly id: string
  readonly tool: string
  readonly action?: string | undefined
}

/** What a confirmation dialog is about to do. */
type Confirmation =
  | { readonly kind: 'run'; readonly name: string; readonly steps: readonly Risky[] }
  | { readonly kind: 'delete'; readonly name: string }

/** How a saved row's state reads. */
function stateLabel(row: PipelineSummary): string {
  if (row.error !== undefined) return 'unreadable'
  if (row.paused) return 'paused'
  if (row.schedule) return 'scheduled'
  return 'manual'
}

/**
 * Turn any thrown value into the panel's failure shape.
 *
 * A refusal prefers the engine's own suggested fix, then the first fix in the
 * payload; a transport error gets the proxy hint because the engine never
 * answered to explain itself.
 */
function failureOf(why: unknown): Failure {
  if (why instanceof PipelineApiError) {
    const fixes = why.payload.fixes
    const firstFix = Array.isArray(fixes)
      ? fixes.find((fix): fix is string => typeof fix === 'string')
      : undefined
    return { message: why.message, fix: why.suggestedFix || firstFix }
  }
  if (why instanceof Error) {
    return { message: why.message,
      fix: 'Check that the dashboard proxy can reach the engine, then try again.' }
  }
  return { message: String(why) }
}

/** The steps a run would change data with: destructive ids, or marked confirm/mutation. */
function riskyOf(preview: PipelinePreview): Risky[] {
  const destructive = new Set(preview.summary.destructive)
  return preview.steps
    .filter(step => destructive.has(step.id) || step.confirm || step.mutation)
    .map(step => ({ id: step.id, tool: step.tool, action: step.action }))
}

/** A validated preview from a checked answer, when it carries one. */
function previewOf(answer: PipelineChecked): PipelinePreview | null {
  return answer.preview ?? null
}

/**
 * The builder's dock entry.
 * @returns the builder, or null while the chip is off.
 */
export function PipelinePanel(_props: PipelinePanelProps) {
  const [on, setOn] = usePref(PIPELINE_MODE, false)
  const [scope, setScope] = useWorkspaceScope()
  const [orgId, setOrgId] = useState(() => readSelectedOrg())
  const [orgs, setOrgs] = useState<readonly OrgSummary[]>([])
  const [orgProblem, setOrgProblem] = useState('')

  const [rows, setRows] = useState<readonly PipelineSummary[]>([])
  const [templates, setTemplates] = useState<readonly PipelineTemplate[]>([])
  const [listState, setListState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [listFailure, setListFailure] = useState<Failure | null>(null)
  const [tools, setTools] = useState<readonly string[]>([])
  const [mode, setMode] = useState('observe')
  const [reload, setReload] = useState(0)

  const [name, setName] = useState('')
  const [steps, setSteps] = useState<StepDraft[]>(() => [blankStep([])])
  const [schedule, setSchedule] = useState<ScheduleFieldsState>(() => scheduleToFields(null))
  const [recipe, setRecipe] = useState('')
  const [recipeParams, setRecipeParams] = useState('{}')
  const [selected, setSelected] = useState('')

  const [busy, setBusy] = useState('')
  const [notice, setNotice] = useState('')
  const [failure, setFailure] = useState<Failure | null>(null)
  const [checked, setChecked] = useState<PipelineChecked | null>(null)
  const [preview, setPreview] = useState<PipelinePreview | null>(null)
  const [run, setRun] = useState<RunRecord | null>(null)
  const [confirm, setConfirm] = useState<Confirmation | null>(null)

  const titleId = useId()
  const dialogTitleId = useId()
  const dialogBodyId = useId()
  const dialog = useRef<HTMLDivElement | null>(null)
  const confirmButton = useRef<HTMLButtonElement | null>(null)
  const restoreFocus = useRef<HTMLElement | null>(null)

  // The saved list is the workspace's: changing scope or organisation asks the
  // new one instead of showing rows from a workspace the writes would not reach.
  useEffect(() => {
    if (!on) return
    const controller = new AbortController()
    setListState('loading')
    setListFailure(null)
    void listPipelines(controller.signal).then(
      (answer) => {
        setRows(answer.pipelines)
        setTemplates(answer.templates)
        setMode(answer.proactiveMode ?? 'observe')
        setListState('ready')
      },
      (why: unknown) => {
        if (controller.signal.aborted) return
        setListFailure(failureOf(why))
        setListState('error')
      },
    )
    return () => { controller.abort() }
  }, [on, reload, scope, orgId])

  // Tool names feed the step editor's datalist. A failure is not fatal: the
  // fields stay free text, so a pipeline can still name a tool this read missed.
  useEffect(() => {
    if (!on) return
    const controller = new AbortController()
    void readCapabilities(controller.signal).then(
      (rows) => { setTools(rows.map(row => row.tool)) },
      () => { setTools([]) },
    )
    return () => { controller.abort() }
  }, [on, reload, scope, orgId])

  useEffect(() => {
    if (!on || scope !== 'org') {
      setOrgs([])
      setOrgProblem('')
      return
    }
    const controller = new AbortController()
    setOrgProblem('')
    void listOrgs(controller.signal).then(
      (rows) => { setOrgs(rows) },
      (why: unknown) => {
        if (controller.signal.aborted) return
        setOrgs([])
        setOrgProblem(failureOf(why).message)
      },
    )
    return () => { controller.abort() }
  }, [on, scope, reload])

  // Focus returns to the control that opened the dialog, so cancelling leaves
  // the keyboard where the person was rather than on the page body.
  const openConfirm = useCallback((next: Confirmation) => {
    restoreFocus.current = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null
    setConfirm(next)
  }, [])

  const closeConfirm = useCallback(() => {
    setConfirm(null)
    restoreFocus.current?.focus()
  }, [])

  useEffect(() => {
    if (confirm !== null) confirmButton.current?.focus()
  }, [confirm])

  // Argument JSON is checked here, before any call, so the failure can name the
  // step the person must fix instead of arriving as an engine refusal.
  const buildDraft = useCallback((): Pipeline | null => {
    const problem = argsProblem(steps)
    if (problem !== null) {
      setFailure({
        message: `Step ${String(problem.index + 1)}: ${problem.problem}`,
        fix: 'Fix the JSON in that step’s argument box, then try again.',
      })
      return null
    }
    return draftPipeline(name, steps, schedule)
  }, [name, steps, schedule])

  const fillDraft = useCallback((pipeline: Pipeline) => {
    setName(pipeline.name)
    const drafts = pipelineToDrafts(pipeline)
    setSteps(drafts.length > 0 ? drafts : [blankStep([])])
    setSchedule(scheduleToFields(pipeline.schedule))
  }, [])

  const check = useCallback(async (showPreview: boolean) => {
    const pipeline = buildDraft()
    if (pipeline === null) return
    setBusy(showPreview ? 'previewing' : 'validating')
    setFailure(null)
    setNotice('')
    try {
      const answer = await previewPipeline(pipeline)
      setChecked(answer)
      setPreview(showPreview ? previewOf(answer) : null)
      if (!answer.ok) {
        setNotice('The engine found problems; fix them below.')
        return
      }
      setNotice(showPreview
        ? `Dry run: ${String(answer.preview?.steps.length ?? 0)} steps in execution order. Nothing ran.`
        : 'The pipeline is valid.')
    } catch (why) {
      setFailure(failureOf(why))
    } finally {
      setBusy('')
    }
  }, [buildDraft])

  const doSave = useCallback(async () => {
    const pipeline = buildDraft()
    if (pipeline === null) return
    if (pipeline.name === '') {
      setFailure({ message: 'Give the pipeline a name before saving.',
        fix: 'The name becomes its file name, so it uses letters, digits, dots, dashes and underscores.' })
      return
    }
    const existing = rows.some(row => row.name === pipeline.name)
    setBusy('saving')
    setFailure(null)
    setNotice('')
    try {
      const answer = await savePipeline(pipeline, { existing })
      setSelected(answer.pipeline.name)
      setReload(value => value + 1)
      setChecked(answer.preview === undefined
        ? null
        : { ok: answer.preview.ok, preview: answer.preview,
          violations: answer.preview.violations, fixes: answer.preview.fixes })
      const registered = answer.proactive?.registered === true
      setNotice(`${existing ? 'Updated' : 'Saved'} ${answer.pipeline.name}`
        + `${registered ? '; its schedule is registered with the proactive tick' : ''}.`)
    } catch (why) {
      if (why instanceof PipelineApiError) {
        const violations = why.payload.violations
        if (Array.isArray(violations)) {
          setChecked({ ok: false,
            violations: violations.filter((v): v is string => typeof v === 'string'),
            fixes: Array.isArray(why.payload.fixes)
              ? why.payload.fixes.filter((v): v is string => typeof v === 'string')
              : [] })
        }
      }
      setFailure(failureOf(why))
    } finally {
      setBusy('')
    }
  }, [buildDraft, rows])

  const startRun = useCallback(async (target: string, approved: boolean) => {
    setBusy('running')
    setFailure(null)
    setNotice('')
    setRun(null)
    try {
      const answer = await runPipeline(target, approved)
      // The canonical run route executes the saved pipeline and answers the
      // result, so the outcome is shown at once instead of being polled.
      setRun({ id: 'run', pipeline: target,
        status: answer.status ?? 'done', startedAt: new Date().toISOString(),
        finishedAt: new Date().toISOString(),
        result: { status: answer.status, results: answer.results,
          reason: answer.reason ?? answer.error,
          failed_step: answer.failed_step, attempts: answer.attempts,
          skipped: answer.skipped } })
      setNotice(`Ran ${target}.`)
    } catch (why) {
      setFailure(failureOf(why))
    } finally {
      setBusy('')
    }
  }, [])

  const doRun = useCallback(async () => {
    const target = selected !== ''
      ? selected
      : rows.find(row => row.name === name.trim())?.name
    if (target === undefined || target === '') {
      setFailure({ message: 'Save the pipeline before running it.',
        fix: 'A run executes the saved version, so press Save first.' })
      return
    }
    // Approval is decided from the saved version's preview: the run executes
    // that version, not the possibly unsaved draft in the form.
    setBusy('checking-run')
    setFailure(null)
    setNotice(`Checking the saved version of ${target}…`)
    try {
      const detail = await getPipeline(target)
      const risky = riskyOf(detail.preview)
      if (detail.preview.summary.needs_approval && risky.length > 0) {
        openConfirm({ kind: 'run', name: target, steps: risky })
        return
      }
      await startRun(target, false)
    } catch (why) {
      setFailure(failureOf(why))
    } finally {
      setBusy('')
    }
  }, [name, rows, selected, openConfirm, startRun])

  const doDelete = useCallback(async (pipelineName: string) => {
    setBusy(`deleting-${pipelineName}`)
    setFailure(null)
    setNotice('')
    try {
      await deletePipeline(pipelineName)
      if (selected === pipelineName) setSelected('')
      setReload(value => value + 1)
      setNotice(`Deleted ${pipelineName}.`)
    } catch (why) {
      setFailure(failureOf(why))
    } finally {
      setBusy('')
    }
  }, [selected])

  const togglePause = useCallback(async (row: PipelineSummary) => {
    setBusy(`pausing-${row.name}`)
    setFailure(null)
    setNotice('')
    try {
      const answer = await pausePipeline(row.name, !row.paused)
      setReload(value => value + 1)
      setNotice(`${row.name} ${answer.paused ? 'paused' : 'resumed'}.`)
    } catch (why) {
      setFailure(failureOf(why))
    } finally {
      setBusy('')
    }
  }, [])

  const openSaved = useCallback(async (pipelineName: string) => {
    setBusy(`opening-${pipelineName}`)
    setFailure(null)
    setNotice('')
    try {
      const detail = await getPipeline(pipelineName)
      setSelected(pipelineName)
      fillDraft(detail.pipeline)
      setChecked({ ok: detail.preview.ok, preview: detail.preview,
        violations: detail.preview.violations, fixes: detail.preview.fixes })
      setPreview(null)
      setRun(null)
      setNotice(`Opened ${pipelineName}.`)
    } catch (why) {
      setFailure(failureOf(why))
    } finally {
      setBusy('')
    }
  }, [fillDraft])

  const loadRecipe = useCallback(async () => {
    const template = templates.find(row => row.name === recipe)
    if (template === undefined) return
    let params: Record<string, unknown>
    try {
      const parsed: unknown = JSON.parse(recipeParams || '{}')
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        throw new Error('parameters must be a JSON object')
      }
      params = parsed as Record<string, unknown>
    } catch (why) {
      setFailure({ message: `Recipe parameters: ${why instanceof Error ? why.message : String(why)}`,
        fix: 'Write an object like {"tool": "shopping"}.' })
      return
    }
    setBusy('recipe')
    setFailure(null)
    setNotice('')
    try {
      const answer = await renderTemplate(template.name, params, name || template.name)
      setChecked(answer)
      if (answer.pipeline !== undefined) fillDraft(answer.pipeline)
      setNotice(answer.ok
        ? `Loaded the ${template.name} recipe into the draft.`
        : 'The recipe needs different parameters; the fixes are below.')
    } catch (why) {
      setFailure(failureOf(why))
    } finally {
      setBusy('')
    }
  }, [recipe, recipeParams, templates, name, fillDraft])

  const changeStep = useCallback((index: number,
    patch: Partial<Omit<StepDraft, 'key'>>) => {
    setSteps(current => current.map((step, at) => at === index
      ? { ...step, ...patch }
      : step))
  }, [])

  const moveStep = useCallback((index: number, delta: number) => {
    setSteps((current) => {
      const target = index + delta
      if (target < 0 || target >= current.length) return current
      const next = [...current]
      const [row] = next.splice(index, 1)
      if (row !== undefined) next.splice(target, 0, row)
      return next
    })
  }, [])

  const removeStep = useCallback((index: number) => {
    setSteps(current => current.filter((_step, at) => at !== index))
  }, [])

  const addStep = useCallback(() => {
    setSteps(current => [...current, blankStep(current)])
  }, [])

  const changeSchedule = useCallback((patch: Partial<ScheduleFieldsState>) => {
    setSchedule(current => ({ ...current, ...patch }))
  }, [])

  const onPanelKey = useCallback((event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Escape' || confirm !== null) return
    event.stopPropagation()
    setOn(false)
  }, [confirm, setOn])

  // The dialog owns Escape and keeps Tab inside itself; the panel's own Escape
  // handler stays out of the way while a confirmation is open.
  const onDialogKey = useCallback((event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      closeConfirm()
      return
    }
    if (event.key !== 'Tab') return
    const items = Array.from(
      dialog.current?.querySelectorAll<HTMLElement>('button:not([disabled])') ?? [])
    if (items.length === 0) return
    const first = items[0]
    const last = items.at(-1)
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last?.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first?.focus()
    }
  }, [closeConfirm])

  const confirmAction = useCallback(() => {
    const current = confirm
    closeConfirm()
    if (current === null) return
    if (current.kind === 'run') void startRun(current.name, true)
    else void doDelete(current.name)
  }, [confirm, closeConfirm, startRun, doDelete])

  // Off is the default and the whole point of a toggle: nothing renders in the
  // composer until someone asks for it.
  if (!on) return null

  const confirmTitle = confirm === null ? '' : confirm.kind === 'run'
    ? `Run ${confirm.name}?`
    : `Delete ${confirm.name}?`
  const selectedParams = templates.find(row => row.name === recipe)?.params ?? {}

  return (
    <div className={css.panel} role="region" aria-labelledby={titleId}
      aria-busy={busy !== ''} onKeyDown={onPanelKey}>
      <header className={css.head}>
        <div className={css.titleGroup}>
          <h2 className={css.title} id={titleId}>Pipeline builder</h2>
          <span className={css.modeBadge}>Pipeline mode</span>
        </div>
        <div className={css.headActions}>
          <span className={css.modeNote}>Proactive: {mode}</span>
          <button type="button" className={css.link}
            onClick={() => { setOn(false) }}>Close</button>
        </div>
      </header>
      <p className={css.intro}>
        Build a sequence of tool calls, check it without running it, then save it
        for now or schedule it. With this off the composer is ordinary chat.
      </p>

      <fieldset className={css.scope}>
        <legend className={css.scopeLegend}>Workspace</legend>
        <label className={css.radio}>
          <input type="radio" name="pipeline-scope" checked={scope === 'personal'}
            onChange={() => { setScope('personal') }} />
          <span>Personal</span>
        </label>
        <label className={css.radio}>
          <input type="radio" name="pipeline-scope" checked={scope === 'org'}
            onChange={() => { setScope('org') }} />
          <span>Organization</span>
        </label>
        {scope === 'org'
          ? (
            <label className={css.orgPick}>
              <span className={css.fieldLabel}>Organization</span>
              <select className={css.input} value={orgId}
                onChange={(event) => {
                  writeSelectedOrg(event.target.value)
                  setOrgId(event.target.value)
                }}>
                <option value="">Choose an organization…</option>
                {orgs.map(org => (
                  <option key={org.id} value={org.id}>
                    {org.name} ({org.role})
                  </option>
                ))}
              </select>
            </label>
          )
          : null}
      </fieldset>
      {scope === 'org' && orgProblem !== ''
        ? <p className={css.warn} role="status">
          Could not list organizations: {orgProblem}. Pipelines still go to the
          organization named above when the engine accepts it.
        </p>
        : null}
      {scope === 'org' && orgId === ''
        ? <p className={css.warn} role="status">
          Pick an organization, or switch to Personal. A shared write needs one.
        </p>
        : null}

      <section className={css.block} aria-labelledby={`${titleId}-saved`}>
        <h3 className={css.h3} id={`${titleId}-saved`}>Saved pipelines</h3>
        {listState === 'loading'
          ? <p className={css.loading} role="status">Loading pipelines…</p>
          : listState === 'error'
            ? (
              <div className={css.alert} role="alert">
                <p>{listFailure?.message ?? 'Could not read pipelines.'}</p>
                {listFailure?.fix === undefined
                  ? null
                  : <p className={css.fix}>{listFailure.fix}</p>}
                <button type="button" className={css.secondary}
                  onClick={() => { setReload(value => value + 1) }}>Try again</button>
              </div>
            )
            : rows.length === 0
              ? (
                <p className={css.empty}>
                  No pipelines yet. Start from a blank draft below, or load a
                  creation recipe.
                </p>
              )
              : (
                <ul className={css.pipelineList}>
                  {rows.map(row => (
                    <li key={row.name} className={css.pipelineRow}>
                      <button type="button" className={css.pipelineName}
                        aria-current={selected === row.name ? 'true' : undefined}
                        disabled={busy !== ''}
                        onClick={() => { void openSaved(row.name) }}>
                        {row.name}
                      </button>
                      <span className={css.badge}>{row.steps} steps</span>
                      <span className={css.badge}>{stateLabel(row)}</span>
                      {row.next_run
                        ? <span className={css.meta}>next {row.next_run}</span>
                        : null}
                      {row.error === undefined
                        ? (
                          <>
                            <button type="button" className={css.small}
                              disabled={row.schedule === null || row.schedule === undefined || busy !== ''}
                              aria-label={`${row.paused ? 'Resume' : 'Pause'} ${row.name}`}
                              onClick={() => { void togglePause(row) }}>
                              {row.paused ? 'Resume' : 'Pause'}
                            </button>
                            <button type="button" className={css.small}
                              disabled={busy !== ''}
                              aria-label={`Delete ${row.name}`}
                              onClick={() => { openConfirm({ kind: 'delete', name: row.name }) }}>
                              Delete
                            </button>
                          </>
                        )
                        : <span className={css.meta}>{row.error}</span>}
                    </li>
                  ))}
                </ul>
              )}
      </section>

      <section className={css.block} aria-labelledby={`${titleId}-draft`}>
        <h3 className={css.h3} id={`${titleId}-draft`}>Draft</h3>
        <div className={css.two}>
          <label className={css.field}>
            <span className={css.fieldLabel}>Pipeline name</span>
            <input className={css.input} value={name} required
              placeholder="daily-brief"
              onChange={(event) => { setName(event.target.value) }} />
          </label>
          <label className={css.field}>
            <span className={css.fieldLabel}>Recipe</span>
            <select className={css.input} value={recipe}
              onChange={(event) => {
                const next = event.target.value
                setRecipe(next)
                const template = templates.find(row => row.name === next)
                if (template !== undefined) {
                  const defaults: Record<string, unknown> = {}
                  for (const [key, spec] of Object.entries(template.params)) {
                    if (typeof spec === 'object' && spec !== null && 'default' in spec) {
                      defaults[key] = (spec as { default: unknown }).default
                    }
                  }
                  setRecipeParams(JSON.stringify(defaults))
                }
              }}>
              <option value="">Blank pipeline</option>
              {templates.map(template => (
                <option key={template.name} value={template.name}>
                  {template.name}{template.description === '' ? '' : ` — ${template.description}`}
                </option>
              ))}
            </select>
          </label>
        </div>
        {recipe === ''
          ? null
          : (
            <div className={css.two}>
              <label className={css.field}>
                <span className={css.fieldLabel}>Recipe parameters (JSON object)</span>
                <input className={css.input} value={recipeParams}
                  onChange={(event) => { setRecipeParams(event.target.value) }} />
              </label>
              <div className={css.recipeAction}>
                <button type="button" className={css.secondary}
                  disabled={busy !== ''} onClick={() => { void loadRecipe() }}>
                  {busy === 'recipe' ? 'Loading recipe…' : 'Load recipe into draft'}
                </button>
                <span className={css.meta}>
                  {Object.keys(selectedParams).length === 0
                    ? 'This recipe takes no parameters.'
                    : `Parameters: ${Object.keys(selectedParams).join(', ')}`}
                </span>
              </div>
            </div>
          )}

        <StepEditor steps={steps} tools={tools} onChange={changeStep}
          onMove={moveStep} onRemove={removeStep} onAdd={addStep}
          disabled={busy !== ''} />

        <ScheduleFields fields={schedule} onChange={changeSchedule}
          disabled={busy !== ''} />

        <div className={css.actions}>
          <button type="button" className={css.secondary} disabled={busy !== ''}
            onClick={() => { void check(false) }}>
            {busy === 'validating' ? 'Validating…' : 'Validate'}
          </button>
          <button type="button" className={css.secondary} disabled={busy !== ''}
            onClick={() => { void check(true) }}>
            {busy === 'previewing' ? 'Previewing…' : 'Preview (dry run)'}
          </button>
          <button type="button" className={css.secondary} disabled={busy !== ''}
            onClick={() => { void doSave() }}>
            {busy === 'saving' ? 'Saving…' : 'Save'}
          </button>
          <button type="button" className={css.primary} disabled={busy !== ''}
            onClick={() => { void doRun() }}>
            {busy === 'running' || busy === 'checking-run' ? 'Starting…' : 'Run now'}
          </button>
        </div>
        <p className={css.meta}>
          A run executes the saved version. Save first if the draft changed.
        </p>
      </section>

      <div className={css.live} aria-live="polite">
        {busy !== ''
          ? <p className={css.loading} role="status">{busy.charAt(0).toUpperCase() + busy.slice(1)}…</p>
          : null}
        {notice === '' ? null : <p className={css.notice} role="status">{notice}</p>}
        {failure === null
          ? null
          : (
            <div className={css.alert} role="alert">
              <p>{failure.message}</p>
              {failure.fix === undefined ? null : <p className={css.fix}>{failure.fix}</p>}
              <button type="button" className={css.secondary}
                onClick={() => { setFailure(null) }}>Dismiss</button>
            </div>
          )}
      </div>

      {checked === null
        ? null
        : (
          <section className={css.block} aria-labelledby={`${titleId}-validation`}>
            <h3 className={css.h3} id={`${titleId}-validation`}>Validation</h3>
            {checked.ok
              ? <p className={css.ok}>Valid.</p>
              : (
                <ul className={css.problems}>
                  {(checked.violations ?? []).map((problem, index) => (
                    <li key={`${String(index)}-${problem}`}>{problem}</li>
                  ))}
                </ul>
              )}
            {(checked.fixes ?? []).length === 0
              ? null
              : (
                <div className={css.fix}>
                  Suggested fixes:
                  <ul className={css.warnings}>
                    {(checked.fixes ?? []).map((fix, index) => (
                      <li key={`${String(index)}-${fix}`}>{fix}</li>
                    ))}
                  </ul>
                </div>
              )}
          </section>
        )}

      {preview === null
        ? null
        : (
          <section className={css.block} aria-labelledby={`${titleId}-preview`}>
            <h3 className={css.h3} id={`${titleId}-preview`}>Dry run</h3>
            {preview.ok
              ? (
                <ol className={css.previewList}>
                  {preview.steps.map((step, index) => (
                    <li key={step.id} className={css.previewStep}>
                      <span className={css.previewOrder}>{index + 1}</span>
                      <code className={css.code}>{step.id}</code>
                      <span>{step.tool}{step.action === undefined ? '' : ` · ${step.action}`}</span>
                      {step.depends_on.length === 0
                        ? null
                        : <span className={css.meta}>after {step.depends_on.join(', ')}</span>}
                      {step.mutation ? <span className={css.badge}>writes</span> : null}
                      {step.confirm ? <span className={css.badge}>confirm</span> : null}
                      {step.requires_harness ? <span className={css.badge}>harness</span> : null}
                    </li>
                  ))}
                </ol>
              )
              : <p className={css.warn}>Not runnable yet; validation names what is missing.</p>}
            {preview.summary.needs_approval
              ? <p className={css.warn}>Run now will ask you to confirm the steps that change data.</p>
              : null}
            {preview.next_run
              ? <p className={css.meta}>Next scheduled run: {preview.next_run}</p>
              : null}
          </section>
        )}

      {run === null
        ? null
        : (
          <section className={css.block} aria-labelledby={`${titleId}-run`}>
            <h3 className={css.h3} id={`${titleId}-run`}>Run</h3>
            <p className={run.status === 'failed' ? css.warn : css.ok} role="status">
              {run.status === 'running'
                ? 'Running…'
                : run.status === 'done'
                  ? 'Finished.'
                  : run.status === 'awaiting_harness'
                    ? 'Waiting for the harness to run a step.'
                    : run.status === 'awaiting_approval'
                      ? 'Waiting for approval of a step.'
                      : `Run ended: ${run.status}.`}
            </p>
            {run.result?.reason === undefined
              ? null
              : <p className={css.warn}>{run.result.reason}</p>}
            {run.result?.error === undefined
              ? null
              : <p className={css.warn}>{run.result.error}</p>}
            {run.result?.results === undefined
              ? null
              : (
                <dl className={css.results}>
                  {Object.entries(run.result.results).map(([id, text]) => (
                    <div key={id} className={css.resultRow}>
                      <dt className={css.code}>{id}</dt>
                      <dd className={css.resultText}>{text}</dd>
                    </div>
                  ))}
                </dl>
              )}
          </section>
        )}

      {confirm === null
        ? null
        : (
          <div className={css.backdrop}>
            <div className={css.dialog} role="alertdialog" aria-modal="true"
              aria-labelledby={dialogTitleId} aria-describedby={dialogBodyId}
              ref={dialog} onKeyDown={onDialogKey}>
              <h2 className={css.dialogTitle} id={dialogTitleId}>{confirmTitle}</h2>
              <div className={css.dialogBody} id={dialogBodyId}>
                {confirm.kind === 'run'
                  ? (
                    <>
                      <p>These saved steps change or remove stored data:</p>
                      <ul className={css.problems}>
                        {confirm.steps.map(step => (
                          <li key={step.id}>
                            <code>{step.id}</code> {step.tool}
                            {step.action === undefined ? '' : ` · ${step.action}`}
                          </li>
                        ))}
                      </ul>
                    </>
                  )
                  : <p>{confirm.name} will be deleted. Its saved history stays with the engine.</p>}
              </div>
              <div className={css.dialogActions}>
                <button type="button" className={css.secondary}
                  onClick={closeConfirm}>Cancel</button>
                <button type="button" className={css.danger} ref={confirmButton}
                  onClick={confirmAction}>
                  {confirm.kind === 'run' ? 'Run it' : 'Delete'}
                </button>
              </div>
            </div>
          </div>
        )}
    </div>
  )
}

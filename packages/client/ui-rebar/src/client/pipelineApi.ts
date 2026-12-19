/**
 * The dashboard client for the engine's canonical pipeline surface.
 *
 * The engine owns the model: creation from steps, a template or a request, the
 * dry run, versioned saves, scheduling and execution. This module only carries
 * a draft to `/v1/rebar/pipelines/*` and reads the answer back, with the same
 * UI marker and workspace header every other organ call uses. A refusal is a
 * typed error carrying the engine's sentence and the fixes it suggested.
 */
import { orgScopeHeaders } from './orgScope.ts'
import { ORGAN_ORIGIN, ORGAN_UI_HEADERS } from './organ.ts'

/** One step of a pipeline, exactly as the engine stores it. */
export interface PipelineStep {
  readonly id: string
  readonly tool: string
  readonly action?: string
  readonly args: Readonly<Record<string, unknown>>
  readonly depends_on?: readonly string[]
  readonly condition?: unknown
  readonly retries?: number
  readonly confirm?: boolean
  readonly on_failure?: unknown
  readonly [extra: string]: unknown
}

/** A schedule as the engine stores it; the zone is resolved on save. */
export interface PipelineSchedule {
  readonly every?: 'day' | 'week' | 'interval_hours'
  readonly at?: string
  readonly weekday?: number | string
  readonly hours?: number
  readonly cron?: string
  readonly timezone?: string
}

/** One pipeline, as the editor holds it. */
export interface Pipeline {
  name: string
  version?: number
  steps: PipelineStep[]
  schedule?: PipelineSchedule | null
}

/** One step in the engine's dry run. */
export interface PreviewStep {
  readonly id: string
  readonly tool: string
  readonly action?: string
  readonly depends_on: readonly string[]
  readonly args: Readonly<Record<string, unknown>>
  readonly templates: readonly string[]
  readonly condition?: unknown
  readonly retries: number
  readonly on_failure: boolean
  readonly confirm: boolean
  readonly mutation?: boolean
  readonly record_step?: boolean
  readonly requires_harness?: boolean
}

/** What the dry run says about a pipeline as a whole. */
export interface PreviewSummary {
  readonly steps: number
  readonly mutations: number
  readonly destructive: readonly string[]
  readonly needs_approval: boolean
  readonly scheduled: boolean
  readonly retrying: readonly string[]
  readonly compensating: readonly string[]
}

/** The engine's dry run: validation, fixes, order and risk in one answer. */
export interface PipelinePreview {
  readonly ok: boolean
  readonly violations: readonly string[]
  readonly fixes: readonly string[]
  readonly steps: readonly PreviewStep[]
  readonly order: readonly string[]
  readonly summary: PreviewSummary
  readonly next_run?: string | null
  readonly schedule_error?: string
}

/** One reusable creation recipe, as the engine lists it. */
export interface PipelineTemplate {
  readonly name: string
  readonly description: string
  readonly params: Readonly<Record<string, unknown>>
}

/** One row of the saved list. */
export interface PipelineSummary {
  readonly name: string
  readonly version?: number
  readonly steps: number
  readonly schedule?: PipelineSchedule | null
  readonly next_run?: string | null
  readonly paused?: boolean
  readonly state?: string
  readonly last_run?: string | null
  readonly last_status?: string | null
  readonly retry_at?: string | null
  readonly error?: string
}

/** The list read. */
export interface PipelineList {
  readonly pipelines: readonly PipelineSummary[]
  readonly templates: readonly PipelineTemplate[]
  readonly timezone?: string
  readonly proactiveMode?: string
  readonly scope?: Readonly<Record<string, unknown>>
}

/** One saved pipeline with its preview, history and tick state. */
export interface PipelineDetail {
  readonly pipeline: Pipeline
  readonly preview: PipelinePreview
  readonly history: readonly string[]
  readonly state?: Readonly<Record<string, unknown>>
  readonly timezone?: string
  readonly proactiveMode?: string
  readonly scope?: Readonly<Record<string, unknown>>
}

/** The answer to a preview or a template render. */
export interface PipelineChecked {
  readonly ok: boolean
  readonly pipeline?: Pipeline
  readonly preview?: PipelinePreview
  readonly error?: string
  readonly violations?: readonly string[]
  readonly fixes?: readonly string[]
  readonly dry_run?: boolean
  readonly needs?: readonly string[]
  readonly warnings?: readonly string[]
}

/** The answer to a save or update. */
export interface PipelineSaved {
  readonly ok?: boolean
  readonly pipeline: Pipeline
  readonly path: string
  readonly preview?: PipelinePreview
  readonly proactive?: Readonly<Record<string, unknown>>
}

/** One run, as the panel shows it. */
export interface RunRecord {
  readonly id: string
  readonly pipeline: string
  readonly status: 'running' | 'done' | 'failed' | 'awaiting_harness'
    | 'awaiting_approval' | 'skipped' | string
  readonly startedAt: string
  readonly finishedAt?: string | null
  readonly result?: {
    readonly status?: string | undefined
    readonly reason?: string | undefined
    readonly error?: string | undefined
    readonly failed_step?: string | undefined
    readonly attempts?: number | undefined
    readonly results?: Readonly<Record<string, string>> | undefined
    readonly skipped?: readonly string[] | undefined
    readonly compensation?: readonly Readonly<Record<string, unknown>>[] | undefined
  } | null
}

/** The answer to starting a run: the engine runs it and answers the result. */
export interface RunStarted {
  readonly pipeline?: string
  readonly status?: string
  readonly results?: Readonly<Record<string, string>>
  readonly reason?: string
  readonly error?: string
  readonly failed_step?: string
  readonly attempts?: number
  readonly skipped?: readonly string[]
}

/** The answer to a pause or resume. */
export interface PipelinePaused {
  readonly paused: boolean
  readonly state?: Readonly<Record<string, unknown>>
  readonly pipeline: { readonly name: string; readonly schedule?: PipelineSchedule | null }
  readonly proactive?: Readonly<Record<string, unknown>>
}

/** The one failure shape this client raises. */
export class PipelineApiError extends Error {
  /** HTTP status, or 0 when no answer arrived. */
  readonly status: number
  /** The engine's machine code, when it sent one. */
  readonly code: string
  /** The engine's suggested fix, when it sent one. */
  readonly suggestedFix: string
  /** The whole refusal body, for a caller that needs a field like destructive. */
  readonly payload: Readonly<Record<string, unknown>>

  /**
   * @param message - the sentence to show.
   * @param status - HTTP status, or 0.
   * @param code - the engine's code.
   * @param suggestedFix - what the engine suggests.
   * @param payload - the refusal body.
   */
  constructor(message: string, status: number, code: string, suggestedFix: string,
    payload: Readonly<Record<string, unknown>>) {
    super(message)
    this.name = 'PipelineApiError'
    this.status = status
    this.code = code
    this.suggestedFix = suggestedFix
    this.payload = payload
  }
}

/** The base of the surface; the deployment's proxy forwards it. */
const BASE = `${ORGAN_ORIGIN}/v1/rebar/pipelines`

/** Default abort deadline for one dashboard call; a caller's signal replaces it. */
const PATIENCE_MS = 8000

/** Narrow an untrusted JSON answer to an object; arrays and null do not qualify. */
function objectOf(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  return value as Record<string, unknown>
}

/** The answer's trimmed string, or an empty string when it carries none. */
function textOf(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

/**
 * The caller's signal, or a timeout so an unresponsive engine cannot hold the
 * dashboard open. Undefined where the runtime lacks `AbortSignal.timeout`.
 */
function patience(given?: AbortSignal): AbortSignal | undefined {
  if (given !== undefined) return given
  if (typeof AbortSignal.timeout !== 'function') return undefined
  return AbortSignal.timeout(PATIENCE_MS)
}

/** What one call may carry; `undefined` is explicit so exact optional types accept it. */
interface AskInit {
  readonly method?: string | undefined
  readonly body?: string | undefined
  readonly signal?: AbortSignal | undefined
}

/** One request, with the organ's headers and a typed refusal. */
async function ask<T>(path: string, init: AskInit = {}): Promise<T> {
  const request: RequestInit = {
    method: init.method ?? 'GET',
    cache: 'no-store',
    headers: {
      ...ORGAN_UI_HEADERS,
      ...orgScopeHeaders(),
      ...(init.body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
  }
  if (init.body !== undefined) request.body = init.body
  const signal = init.signal ?? patience()
  if (signal !== undefined) request.signal = signal
  const response = await fetch(`${BASE}${path}`, request)
  let body: unknown = null
  try {
    body = await response.json()
  } catch {
    body = null
  }
  if (!response.ok) {
    const record = objectOf(body) ?? {}
    const error = record.error
    const nested = objectOf(error)
    const message = typeof error === 'string' && error !== ''
      ? error
      : textOf(nested?.message) || `the engine answered http ${response.status}`
    throw new PipelineApiError(
      message,
      response.status,
      textOf(record.code) || textOf(nested?.code),
      textOf(record.suggestedFix) || textOf(nested?.suggestedFix),
      record,
    )
  }
  return body as T
}

/** Every saved pipeline, its templates and the workspace it came from. */
export async function listPipelines(signal?: AbortSignal): Promise<PipelineList> {
  return await ask<PipelineList>('', { signal })
}

/** One saved pipeline with its preview, history and tick state. */
export async function getPipeline(name: string, signal?: AbortSignal): Promise<PipelineDetail> {
  return await ask<PipelineDetail>(`?name=${encodeURIComponent(name)}`, { signal })
}

/** Validate a draft and dry-run it: the engine's one preview answer. */
export async function previewPipeline(
  pipeline: Pipeline,
  signal?: AbortSignal,
): Promise<PipelineChecked> {
  return await ask('/preview', {
    method: 'POST',
    body: JSON.stringify({ steps: pipeline.steps, name: pipeline.name,
      schedule: pipeline.schedule ?? null }),
    signal,
  })
}

/** Render one creation template into a pipeline without saving it. */
export async function renderTemplate(
  template: string,
  params: Readonly<Record<string, unknown>>,
  name: string,
  signal?: AbortSignal,
): Promise<PipelineChecked> {
  return await ask('/preview', {
    method: 'POST',
    body: JSON.stringify({ template, params, name }),
    signal,
  })
}

/** Save a draft: create a new name, or update the one already saved. */
export async function savePipeline(
  pipeline: Pipeline,
  options: { readonly existing?: boolean } = {},
  signal?: AbortSignal,
): Promise<PipelineSaved> {
  if (options.existing === true) {
    return await ask('/update', {
      method: 'POST',
      body: JSON.stringify({ name: pipeline.name, changes: {
        steps: pipeline.steps, schedule: pipeline.schedule ?? null } }),
      signal,
    })
  }
  return await ask('', {
    method: 'POST',
    body: JSON.stringify({ steps: pipeline.steps, name: pipeline.name,
      schedule: pipeline.schedule ?? null }),
    signal,
  })
}

/** Run a saved pipeline now; the engine answers the result of the run. */
export async function runPipeline(
  name: string,
  approved: boolean,
  signal?: AbortSignal,
): Promise<RunStarted> {
  return await ask('/run', {
    method: 'POST',
    body: JSON.stringify({ name, approved }),
    signal,
  })
}

/** Pause or resume the proactive schedule of one saved pipeline. */
export async function pausePipeline(
  name: string,
  paused: boolean,
  signal?: AbortSignal,
): Promise<PipelinePaused> {
  return await ask('/pause', {
    method: 'POST', body: JSON.stringify({ name, paused }), signal,
  })
}

/** Delete one saved pipeline; its history is kept by the engine. */
export async function deletePipeline(
  name: string,
  signal?: AbortSignal,
): Promise<{ readonly deleted: string }> {
  return await ask('/delete', {
    method: 'POST', body: JSON.stringify({ name }), signal,
  })
}

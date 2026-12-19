/**
 * The dashboard client for the engine's general pipeline surface.
 *
 * A pipeline is a saved, ordered list of tool calls. The engine owns the
 * model: this module only carries a draft to `/v1/rebar/pipelines/*` and reads
 * back the answer, with the same UI marker and workspace header every other
 * organ call uses. A refusal is a typed error carrying the engine's sentence,
 * its code and the fix it suggests, so a panel can show what to do next rather
 * than "request failed".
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

/** One row of the saved list. */
export interface PipelineSummary {
  readonly name: string
  readonly steps: number
  readonly schedule?: PipelineSchedule | null
  readonly paused: boolean
  readonly state: string
  readonly nextRun?: string | null
  readonly lastRun?: string | null
  readonly lastStatus?: string | null
  readonly lastFailure?: string | null
  readonly retryAt?: string | null
  readonly error?: string
}

/** One step a person should confirm before a run. */
export interface DestructiveStep {
  readonly id: string
  readonly tool?: string | undefined
  readonly action?: string | undefined
  readonly why: string
}

/** The engine's verdict on a draft or saved pipeline. */
export interface PipelineValidation {
  readonly valid: boolean
  readonly violations: readonly string[]
  readonly warnings: readonly string[]
  readonly scheduleProblems: readonly string[]
  readonly steps: number
  readonly destructive: readonly DestructiveStep[]
}

/** One step in execution order, as the dry run reports it. */
export interface PreviewStep {
  readonly id: string
  readonly order: number
  readonly tool: string
  readonly action?: string
  readonly dependsOn: readonly string[]
  readonly condition?: unknown
  readonly retries: number
  readonly args: Readonly<Record<string, unknown>>
  readonly templateRefs: readonly string[]
  readonly destructive: boolean
}

/** The dry run: order and arguments, never an execution. */
export interface PipelinePreview {
  readonly validation: PipelineValidation
  readonly executable: boolean
  readonly steps: readonly PreviewStep[]
  readonly schedule?: PipelineSchedule | null
  readonly nextRun?: string | null
  readonly requiresConfirmation: boolean
  readonly destructive: readonly DestructiveStep[]
}

/** The list read. */
export interface PipelineList {
  readonly pipelines: readonly PipelineSummary[]
  readonly timezone: string
  readonly proactiveMode: string
  readonly scope: Readonly<Record<string, unknown>>
}

/** One saved pipeline with its verdict and state. */
export interface PipelineDetail {
  readonly pipeline: Pipeline
  readonly validation: PipelineValidation
  readonly summary: PipelineSummary
  readonly timezone: string
  readonly proactiveMode: string
  readonly scope: Readonly<Record<string, unknown>>
}

/** The save answer. */
export interface PipelineSaved {
  readonly saved: boolean
  readonly pipeline: Pipeline
  readonly summary: PipelineSummary
  readonly validation: PipelineValidation
  readonly path: string
  readonly scope: Readonly<Record<string, unknown>>
}

/** One run, as the client polls it. */
export interface RunRecord {
  readonly id: string
  readonly pipeline: string
  readonly status: 'running' | 'done' | 'failed' | 'awaiting_harness' | string
  readonly startedAt: string
  readonly finishedAt?: string | null
  readonly result?: {
    readonly status?: string
    readonly reason?: string
    readonly error?: string
    readonly failed_step?: string
    readonly attempts?: number
    readonly results?: Readonly<Record<string, string>>
    readonly skipped?: readonly string[]
    readonly compensation?: readonly Readonly<Record<string, unknown>>[]
  } | null
}

/** A starter recipe the journal suggests. */
export interface PipelineSuggestion {
  readonly name: string
  readonly count: number
  readonly steps: readonly { readonly tool: string; readonly action?: string }[]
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

/** How long a dashboard call waits before reporting the engine as slow. */
const PATIENCE_MS = 8000

/** A JSON object from an answer, or undefined. */
function objectOf(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  return value as Record<string, unknown>
}

/** A non-empty string from an answer. */
function textOf(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

/** The signal to send: the caller's, or one that gives up. */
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

/** Every saved pipeline, with its schedule and state. */
export async function listPipelines(signal?: AbortSignal): Promise<PipelineList> {
  return await ask<PipelineList>('', { signal })
}

/** One saved pipeline with its verdict and state. */
export async function getPipeline(name: string, signal?: AbortSignal): Promise<PipelineDetail> {
  return await ask<PipelineDetail>(`/${encodeURIComponent(name)}`, { signal })
}

/** Frequent tool sequences from the journal, as starter recipes. */
export async function listSuggestions(signal?: AbortSignal): Promise<{
  readonly suggestions: readonly PipelineSuggestion[]
  readonly journalEntries: number
}> {
  return await ask('/suggestions', { signal })
}

/** Check a draft without writing or running it. */
export async function validatePipeline(
  pipeline: Pipeline,
  signal?: AbortSignal,
): Promise<{ readonly validation: PipelineValidation; readonly nextRun?: string | null }> {
  return await ask('/validate', {
    method: 'POST', body: JSON.stringify({ pipeline }), signal,
  })
}

/** The dry run: what would run, in what order, with what arguments. */
export async function previewPipeline(
  pipeline: Pipeline,
  signal?: AbortSignal,
): Promise<PipelinePreview> {
  return await ask('/preview', {
    method: 'POST', body: JSON.stringify({ pipeline }), signal,
  })
}

/** Save a draft, optionally replacing an existing name. */
export async function savePipeline(
  pipeline: Pipeline,
  options: { readonly overwrite?: boolean; readonly paused?: boolean } = {},
  signal?: AbortSignal,
): Promise<PipelineSaved> {
  return await ask('/save', {
    method: 'POST',
    body: JSON.stringify({ pipeline, ...options }),
    signal,
  })
}

/** Start a run; the answer is a run id to poll. */
export async function runPipeline(
  pipeline: Pipeline | { readonly name: string },
  confirm = false,
  signal?: AbortSignal,
): Promise<{ readonly run: RunRecord; readonly pipeline: string }> {
  const body = 'name' in pipeline && !('steps' in pipeline)
    ? { name: (pipeline as { readonly name: string }).name, confirm }
    : { pipeline, confirm }
  return await ask('/run', { method: 'POST', body: JSON.stringify(body), signal })
}

/** One run's state. */
export async function pollRun(id: string, signal?: AbortSignal): Promise<{ readonly run: RunRecord }> {
  return await ask(`/runs/${encodeURIComponent(id)}`, { signal })
}

/** Pause or resume the schedule of one saved pipeline. */
export async function pausePipeline(
  name: string,
  paused: boolean,
  signal?: AbortSignal,
): Promise<{
  readonly paused: boolean
  readonly summary: PipelineSummary
  readonly proactiveMode: string
}> {
  return await ask('/pause', {
    method: 'POST', body: JSON.stringify({ name, paused }), signal,
  })
}

/** Delete one saved pipeline and its schedule; the engine requires confirm. */
export async function deletePipeline(
  name: string,
  confirm: boolean,
  signal?: AbortSignal,
): Promise<{ readonly deleted: string }> {
  return await ask('/delete', {
    method: 'POST', body: JSON.stringify({ name, confirm }), signal,
  })
}

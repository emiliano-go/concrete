/**
 * The two model windows, read and written through the dashboard's same-origin
 * REBAR proxy.
 *
 * They are different numbers and stay separate: the attention window is the
 * network's local reach, while the document context window is how much
 * evidence one turn may carry. The engine surface this client expects is:
 *
 *   GET  /v1/rebar/harness/caps
 *   POST /v1/rebar/harness/caps        {caps:{attention_window,doc_context_window}}
 *
 * A GET answer may be the report itself or a `{report, caps}` wrapper; both are
 * read. A field the engine does not name stays unnamed in the UI instead of
 * being invented here.
 */
import { ORGAN_ORIGIN, ORGAN_UI_HEADERS } from './organ.ts'

/** The proxied engine path that reads and writes the windows. */
export const MODEL_SETTINGS_PATH = '/v1/rebar/harness/caps'

/** The same path, on the origin that served the dashboard. */
export const MODEL_SETTINGS_ENDPOINT = `${ORGAN_ORIGIN}${MODEL_SETTINGS_PATH}`

/** The two attention reaches the shipped checkpoints were trained for. */
export const ATTENTION_CHOICES = [128, 2048] as const

/** The two document-context budgets the engine offers. */
export const DOCUMENT_CHOICES = [16384, 32768] as const

/** The product default for attention: the trained 2K arm. */
export const ATTENTION_DEFAULT = 2048

/** The product default for document context. */
export const DOCUMENT_DEFAULT = 32768

/** One window as the engine resolved it, beside what this build calls default. */
export interface WindowSetting {
  /** The value in force now. */
  readonly value: number
  /** Where that value came from, in the engine's own words; empty when unnamed. */
  readonly source: string
  /** The default this UI shows and offers to restore. */
  readonly default: number
}

/** Both windows, each in its own record. */
export interface ModelWindowSettings {
  readonly attention: WindowSetting
  readonly document: WindowSetting
}

/** The values a reader has selected but not necessarily saved. */
export interface ModelWindowValues {
  readonly attention: number
  readonly document: number
}

/** A request this module makes: no streaming, no credentials of its own. */
interface RequestOptions {
  readonly method?: string
  readonly body?: string
  readonly headers?: Readonly<Record<string, string>>
}

/**
 * An object from an answer, or undefined for a list, scalar or null.
 * @param value - whatever the engine sent.
 * @returns it as a record, when it is one.
 */
function objectOf(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  return value as Record<string, unknown>
}

/** Size suffixes the engine uses in settings values. */
const SUFFIX: Readonly<Record<string, number>> = {
  k: 1024,
  m: 1024 * 1024,
  g: 1024 * 1024 * 1024,
}

/**
 * A window size from an answer, accepting the engine's integer or `32k` form.
 * @param value - whatever the engine sent.
 * @returns the size, or undefined when it is not one.
 */
function numberOr(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.trunc(value)
  if (typeof value !== 'string') return undefined
  const text = value.trim().toLowerCase()
  if (text === '') return undefined
  const match = /^(\d+(?:\.\d+)?)([kmg])?$/.exec(text)
  if (match === null) return undefined
  const suffix = match[2]
  const scale = suffix === undefined ? 1 : (SUFFIX[suffix] ?? 1)
  return Math.round(Number(match[1]) * scale)
}

/**
 * A non-empty string from an answer.
 * @param value - whatever the engine sent.
 * @returns the trimmed text, or undefined when it is not one.
 */
function textOf(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const text = value.trim()
  return text === '' ? undefined : text
}

/**
 * The first size among the candidates.
 * @param values - candidate fields, most specific first.
 * @returns the first that parses, or undefined.
 */
function firstNumber(...values: unknown[]): number | undefined {
  for (const value of values) {
    const parsed = numberOr(value)
    if (parsed !== undefined) return parsed
  }
  return undefined
}

/**
 * The first non-empty string among the candidates.
 * @param values - candidate fields, most specific first.
 * @returns the first that parses, or undefined.
 */
function firstText(...values: unknown[]): string | undefined {
  for (const value of values) {
    const parsed = textOf(value)
    if (parsed !== undefined) return parsed
  }
  return undefined
}

/**
 * One window from its window record, its cap record, or a just-saved value.
 * @param window - the record under `windows`.
 * @param cap - the record under `caps`.
 * @param fallbackDefault - the product default for this window.
 * @param fallback - a value to use when the answer names none.
 * @param fallbackSource - the source to name for that fallback.
 * @returns the resolved setting.
 */
function settingOf(
  window: Record<string, unknown> | undefined,
  cap: Record<string, unknown> | undefined,
  fallbackDefault: number,
  fallback?: number,
  fallbackSource = 'saved',
): WindowSetting {
  const value = firstNumber(window?.window, window?.value, cap?.value) ?? fallback ?? fallbackDefault
  const source = firstText(window?.source, cap?.source) ?? (fallback === undefined ? '' : fallbackSource)
  return { value, source, default: fallbackDefault }
}

/**
 * Both windows from one engine answer.
 * @param body - the parsed answer.
 * @param fallback - values to use when the answer only acknowledges a write.
 * @param fallbackSource - the source to name for those values.
 * @returns the two resolved windows.
 * @throws Error when the answer names neither window and no fallback is given.
 */
export function readModelWindows(
  body: unknown,
  fallback?: ModelWindowValues,
  fallbackSource = 'saved',
): ModelWindowSettings {
  const outer = objectOf(body)
  const report = objectOf(outer?.report) ?? outer
  const windows = objectOf(report?.windows)
  const caps = objectOf(report?.caps) ?? objectOf(outer?.caps)
  const attention = objectOf(windows?.attention)
  const document = objectOf(windows?.document)
  const attentionCap = objectOf(caps?.attention_window)
  const documentCap = objectOf(caps?.doc_context_window)
  const hasAttention = attention !== undefined || attentionCap !== undefined || fallback !== undefined
  const hasDocument = document !== undefined || documentCap !== undefined || fallback !== undefined
  if (!hasAttention || !hasDocument) {
    throw new Error('the engine answered without both model windows')
  }
  return {
    attention: settingOf(attention, attentionCap, ATTENTION_DEFAULT, fallback?.attention, fallbackSource),
    document: settingOf(document, documentCap, DOCUMENT_DEFAULT, fallback?.document, fallbackSource),
  }
}

/**
 * The reason an HTTP error carries, as one bounded line.
 * @param value - the parsed error body.
 * @returns the engine's words, or an empty string.
 */
function errorText(value: unknown): string {
  const record = objectOf(value)
  const raw = record?.error ?? record?.detail ?? record?.message
  const nested = objectOf(raw)
  const text = typeof raw === 'string' ? raw : textOf(nested?.message)
  return text === undefined ? '' : text.slice(0, 300)
}

/**
 * One request to the engine, with its refusal turned into a sentence.
 * @param url - the proxied path.
 * @param options - method, body and extra headers.
 * @param signal - caller cancellation.
 * @returns the parsed JSON answer.
 */
async function request(url: string, options: RequestOptions, signal?: AbortSignal): Promise<unknown> {
  let response: Response
  try {
    response = await fetch(url, {
      method: options.method ?? 'GET',
      headers: { ...ORGAN_UI_HEADERS, ...options.headers },
      cache: 'no-store',
      ...(options.body === undefined ? {} : { body: options.body }),
      ...(signal === undefined ? {} : { signal }),
    })
  } catch (why) {
    if (signal?.aborted) throw why
    const reason = why instanceof Error ? why.message : String(why)
    throw new Error(`could not reach the REBAR engine: ${reason}`)
  }
  if (!response.ok) {
    let detail = ''
    try {
      detail = errorText(await response.json())
    } catch {
      // A refusal need not have a JSON body; the status still says what happened.
    }
    throw new Error(detail === ''
      ? `the engine answered http ${response.status}`
      : `the engine answered http ${response.status}: ${detail}`)
  }
  try {
    return await response.json()
  } catch {
    throw new Error('the engine answered with something that is not JSON')
  }
}

/**
 * Read both effective windows and their sources.
 * @param signal - caller cancellation.
 * @returns the resolved windows.
 */
export async function fetchModelWindows(signal?: AbortSignal): Promise<ModelWindowSettings> {
  return readModelWindows(await request(MODEL_SETTINGS_ENDPOINT, {}, signal))
}

/**
 * Refuse a value the engine did not offer before it reaches the wire.
 * @param name - what is being set, for the message.
 * @param value - the proposed value.
 * @param choices - the accepted values.
 */
function assertChoice(name: string, value: number, choices: readonly number[]): void {
  if (!choices.includes(value)) throw new Error(`${name} must be one of ${choices.join(', ')}`)
}

/**
 * Save both windows as one batch.
 * @param values - the selected windows.
 * @param signal - caller cancellation.
 * @returns the windows as the engine reports them after the write.
 */
export async function saveModelWindows(
  values: ModelWindowValues,
  signal?: AbortSignal,
): Promise<ModelWindowSettings> {
  assertChoice('attention window', values.attention, ATTENTION_CHOICES)
  assertChoice('document context window', values.document, DOCUMENT_CHOICES)
  const body = JSON.stringify({
    caps: {
      attention_window: values.attention,
      doc_context_window: values.document,
    },
  })
  return readModelWindows(await request(
    MODEL_SETTINGS_ENDPOINT,
    { method: 'POST', headers: { 'content-type': 'application/json' }, body },
    signal,
  ), values)
}

/**
 * Restore the product defaults: 2K attention and 32K document context.
 *
 * The caps reset endpoint forgets stored caps by name, and attention is a
 * window rather than one of those caps, so the reset is written as the
 * explicit defaults through the same all-or-nothing batch as a save.
 * @param signal - caller cancellation.
 * @returns the windows as the engine reports them after the write.
 */
export async function resetModelWindows(signal?: AbortSignal): Promise<ModelWindowSettings> {
  return saveModelWindows({ attention: ATTENTION_DEFAULT, document: DOCUMENT_DEFAULT }, signal)
}

/**
 * A window size as the reader sees it: `2K`, `32K`, or the plain number.
 * @param value - the size.
 * @returns the short label.
 */
export function formatWindow(value: number): string {
  if (!Number.isFinite(value)) return String(value)
  return value >= 1024 && value % 1024 === 0 ? `${value / 1024}K` : String(value)
}

/**
 * The editor's own shapes and the pure conversions around them.
 *
 * The engine stores a pipeline; the form holds strings a person typed. Keeping
 * the conversion here means the panel, the step editor and the schedule fields
 * agree on one parse, and the awkward cases (bad JSON, a removed step another
 * step still names) can be tested without rendering anything.
 */
import type {
  Pipeline,
  PipelineSchedule,
  PipelineStep,
  PipelineSuggestion,
} from './pipelineApi.ts'

/** One step as the form holds it: every field is the text the person sees. */
export interface StepDraft {
  readonly key: string
  readonly id: string
  readonly tool: string
  readonly action: string
  readonly args: string
  readonly dependsOn: string
}

/** The schedule as the form holds it. */
export interface ScheduleFields {
  readonly enabled: boolean
  readonly kind: 'day' | 'week' | 'interval_hours' | 'cron'
  readonly at: string
  readonly weekday: string
  readonly hours: string
  readonly cron: string
  readonly timezone: string
}

/** Weekday names in the engine's order (Monday first). */
export const WEEKDAYS = [
  'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday',
] as const

let sequence = 0

/**
 * A key for one rendered step row.
 * @returns a key unique within this page.
 */
export function draftKey(): string {
  sequence += 1
  return `step-${String(sequence)}`
}

/**
 * The next free `sN` id.
 *
 * It continues past the highest numeric id rather than filling a gap: a
 * removed step's id may still be named by a dependency box the person has not
 * edited, and reusing it would silently point that dependency at a new step.
 * @param steps - the rows already in the form.
 * @returns the first id above every `sN` in use.
 */
export function nextStepId(steps: readonly StepDraft[]): string {
  let highest = 0
  for (const step of steps) {
    const match = /^s(\d+)$/.exec(step.id)
    if (match !== null) highest = Math.max(highest, Number(match[1]))
  }
  return `s${String(highest + 1)}`
}

/**
 * A new empty step, chained to the last one so its result is available.
 * @param steps - the rows already in the form.
 * @returns the draft row.
 */
export function blankStep(steps: readonly StepDraft[]): StepDraft {
  const previous = steps.at(-1)
  return {
    key: draftKey(),
    id: nextStepId(steps),
    tool: '',
    action: '',
    args: '{}',
    dependsOn: previous?.id ?? '',
  }
}

/**
 * Parse the argument box: it must be one JSON object.
 * @param text - what the person typed.
 * @returns the object, or the sentence explaining why it is not one.
 */
export function parseArgs(text: string): {
  readonly value?: Readonly<Record<string, unknown>>
  readonly problem?: string
} {
  const trimmed = text.trim()
  if (trimmed === '') return { value: {} }
  try {
    const value: unknown = JSON.parse(trimmed)
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      return { problem: 'arguments must be a JSON object, like {"item": "milk"}' }
    }
    return { value: value as Record<string, unknown> }
  } catch (why) {
    return { problem: `arguments are not valid JSON: ${why instanceof Error ? why.message : String(why)}` }
  }
}

/**
 * The comma-separated dependency box as ids.
 * @param text - what the person typed.
 * @returns each id once, in order.
 */
export function splitRefs(text: string): string[] {
  return [...new Set(text.split(',').map(part => part.trim()).filter(Boolean))]
}

/**
 * One stored step as a form row.
 * @param step - the engine's step.
 * @returns the draft row.
 */
export function stepToDraft(step: PipelineStep): StepDraft {
  return {
    key: draftKey(),
    id: typeof step.id === 'string' ? step.id : '',
    tool: typeof step.tool === 'string' ? step.tool : '',
    action: typeof step.action === 'string' ? step.action : '',
    args: JSON.stringify(step.args ?? {}, null, 2),
    dependsOn: (step.depends_on ?? []).join(', '),
  }
}

/**
 * A stored pipeline's steps as form rows.
 * @param pipeline - the engine's pipeline.
 * @returns the rows.
 */
export function pipelineToDrafts(pipeline: Pipeline): StepDraft[] {
  return (pipeline.steps ?? []).map(stepToDraft)
}

/**
 * The schedule controls for a stored schedule.
 * @param schedule - the engine's schedule, or null.
 * @returns the form fields.
 */
export function scheduleToFields(schedule?: PipelineSchedule | null): ScheduleFields {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  if (schedule === null || schedule === undefined) {
    return { enabled: false, kind: 'day', at: '09:00', weekday: 'monday',
      hours: '24', cron: '0 9 * * *', timezone: zone }
  }
  const kind = schedule.cron !== undefined
    ? 'cron'
    : (schedule.every ?? 'day')
  return {
    enabled: true,
    kind: kind === 'week' || kind === 'interval_hours' ? kind : kind === 'cron' ? 'cron' : 'day',
    at: schedule.at ?? '09:00',
    weekday: typeof schedule.weekday === 'string'
      ? schedule.weekday
      : WEEKDAYS[(typeof schedule.weekday === 'number' ? schedule.weekday : 0)] ?? 'monday',
    hours: String(schedule.hours ?? 24),
    cron: schedule.cron ?? '0 9 * * *',
    timezone: schedule.timezone ?? zone,
  }
}

/**
 * The schedule to send for the fields as they are now.
 * @param fields - the controls.
 * @returns the engine schedule, or null when the schedule is off.
 */
export function scheduleOfFields(fields: ScheduleFields): PipelineSchedule | null {
  if (!fields.enabled) return null
  const timezone = fields.timezone.trim() || 'UTC'
  if (fields.kind === 'cron') return { cron: fields.cron.trim(), timezone }
  if (fields.kind === 'interval_hours') {
    const hours = Number(fields.hours)
    return { every: 'interval_hours',
      hours: Number.isFinite(hours) && hours > 0 ? hours : 24, timezone }
  }
  if (fields.kind === 'week') {
    return { every: 'week', at: fields.at, weekday: fields.weekday, timezone }
  }
  return { every: 'day', at: fields.at, timezone }
}

/**
 * The draft as the engine's pipeline object, with every argument parsed.
 * @param name - the name field.
 * @param steps - the rows.
 * @param schedule - the schedule fields.
 * @returns the pipeline to validate, preview, save or run.
 */
export function draftPipeline(
  name: string,
  steps: readonly StepDraft[],
  schedule: ScheduleFields,
): Pipeline {
  return {
    name: name.trim(),
    version: 1,
    schedule: scheduleOfFields(schedule),
    steps: steps.map((step, index) => {
      const parsed = parseArgs(step.args)
      const out: PipelineStep = {
        id: step.id.trim() || `s${String(index + 1)}`,
        tool: step.tool.trim(),
        args: parsed.value ?? {},
        depends_on: splitRefs(step.dependsOn),
      }
      if (step.action.trim() !== '') return { ...out, action: step.action.trim() }
      return out
    }),
  }
}

/**
 * The first argument box that is not a JSON object.
 * @param steps - the rows.
 * @returns its position and reason, or null.
 */
export function argsProblem(
  steps: readonly StepDraft[],
): { readonly index: number; readonly problem: string } | null {
  for (const [index, step] of steps.entries()) {
    const parsed = parseArgs(step.args)
    if (parsed.problem !== undefined) return { index, problem: parsed.problem }
  }
  return null
}

/**
 * A suggested recipe as form rows.
 * @param suggestion - the journal's sequence.
 * @returns rows with empty arguments, chained in order.
 */
export function recipeSteps(suggestion: PipelineSuggestion): StepDraft[] {
  const out: StepDraft[] = []
  for (const [index, step] of suggestion.steps.entries()) {
    out.push({
      key: draftKey(),
      id: `s${String(index + 1)}`,
      tool: step.tool,
      action: step.action ?? '',
      args: '{}',
      dependsOn: index === 0 ? '' : `s${String(index)}`,
    })
  }
  return out
}

/** The browser's zone, or UTC. */
export function localZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
}

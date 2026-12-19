/**
 * The editor's pure conversions: text in a form to the engine's pipeline, and
 * back. These carry the cases a rendered test would otherwise have to click
 * through (bad JSON, a stale dependency, a schedule shape), so they are pinned
 * directly.
 */
import { describe, expect, it } from 'vitest'
import {
  argsProblem, blankStep, draftPipeline, nextStepId, parseArgs, recipeSteps,
  scheduleOfFields, scheduleToFields, splitRefs, stepToDraft,
  type ScheduleFields, type StepDraft,
} from '../src/client/pipelineDraft.ts'

/** One step row with only the fields a case cares about changed. */
function stepOf(overrides: Partial<StepDraft> = {}): StepDraft {
  return {
    key: 'k', id: 's1', tool: 'shopping', action: 'create',
    args: '{"item":"milk"}', dependsOn: '', ...overrides,
  }
}

/** The schedule controls with a fixed zone. */
function scheduleOf(overrides: Partial<ScheduleFields> = {}): ScheduleFields {
  return {
    enabled: true, kind: 'day', at: '09:00', weekday: 'monday',
    hours: '24', cron: '0 9 * * *', timezone: 'UTC', ...overrides,
  }
}

describe('argument parsing', () => {
  it('reads an empty box as an empty object', () => {
    expect(parseArgs('  ')).toEqual({ value: {} })
  })

  it('reads a JSON object', () => {
    expect(parseArgs('{"item":"milk"}')).toEqual({ value: { item: 'milk' } })
  })

  it('names invalid JSON instead of throwing', () => {
    expect(parseArgs('{oops').problem).toContain('not valid JSON')
  })

  it('refuses a JSON array: arguments are an object', () => {
    expect(parseArgs('[1,2]').problem).toContain('must be a JSON object')
  })

  it('finds the first bad step', () => {
    expect(argsProblem([stepOf(), stepOf({ args: 'nope' })])?.index).toBe(1)
    expect(argsProblem([stepOf()])).toBeNull()
  })
})

describe('dependencies and ids', () => {
  it('splits, trims and dedupes the dependency box', () => {
    expect(splitRefs(' s1, s2 ,, s1 ')).toEqual(['s1', 's2'])
  })

  it('mints an id above every row, never reusing a removed one', () => {
    expect(nextStepId([])).toBe('s1')
    expect(nextStepId([stepOf(), stepOf({ id: 's2' })])).toBe('s3')
    expect(nextStepId([stepOf({ id: 's2' })])).toBe('s3')
  })

  it('chains a new step to the last one', () => {
    const first = blankStep([])
    const second = blankStep([first])
    expect(second.dependsOn).toBe(first.id)
  })

  it('round-trips a stored step with pretty arguments', () => {
    const draft = stepToDraft({ id: 's1', tool: 'shopping', action: 'create',
      args: { item: 'milk' }, depends_on: ['s0'] })
    expect(draft.id).toBe('s1')
    expect(draft.dependsOn).toBe('s0')
    expect(JSON.parse(draft.args)).toEqual({ item: 'milk' })
  })
})

describe('a recipe', () => {
  it('becomes chained rows with empty arguments', () => {
    const rows = recipeSteps({ name: 'suggested_1', count: 3,
      steps: [{ tool: 'shopping', action: 'create' }, { tool: 'shopping' }] })
    expect(rows.map(row => row.id)).toEqual(['s1', 's2'])
    expect(rows[1]?.dependsOn).toBe('s1')
    expect(rows[0]?.args).toBe('{}')
  })
})

describe('the schedule', () => {
  it('is absent when the switch is off', () => {
    expect(scheduleOfFields(scheduleOf({ enabled: false }))).toBeNull()
  })

  it('builds each shape the engine accepts', () => {
    expect(scheduleOfFields(scheduleOf())).toEqual(
      { every: 'day', at: '09:00', timezone: 'UTC' })
    expect(scheduleOfFields(scheduleOf({ kind: 'week', weekday: 'friday' })))
      .toEqual({ every: 'week', at: '09:00', weekday: 'friday', timezone: 'UTC' })
    expect(scheduleOfFields(scheduleOf({ kind: 'interval_hours', hours: '6' })))
      .toEqual({ every: 'interval_hours', hours: 6, timezone: 'UTC' })
    expect(scheduleOfFields(scheduleOf({ kind: 'cron' })))
      .toEqual({ cron: '0 9 * * *', timezone: 'UTC' })
  })

  it('falls back to a usable interval instead of sending NaN', () => {
    expect(scheduleOfFields(scheduleOf({ kind: 'interval_hours', hours: 'x' })))
      .toEqual({ every: 'interval_hours', hours: 24, timezone: 'UTC' })
  })

  it('reads a stored schedule back into the controls', () => {
    expect(scheduleToFields({ cron: '0 9 * * 1', timezone: 'UTC' }))
      .toMatchObject({ enabled: true, kind: 'cron', cron: '0 9 * * 1', timezone: 'UTC' })
    expect(scheduleToFields(null)).toMatchObject({ enabled: false, kind: 'day' })
  })
})

describe('the draft pipeline', () => {
  it('carries the name, parsed arguments, dependencies and schedule', () => {
    const pipeline = draftPipeline(' daily ', [
      stepOf(),
      stepOf({ id: 's2', action: ' ', dependsOn: 's1, s1', args: '{}' }),
    ], scheduleOf())
    expect(pipeline.name).toBe('daily')
    expect(pipeline.steps[0]?.args).toEqual({ item: 'milk' })
    expect(pipeline.steps[1]?.depends_on).toEqual(['s1'])
    // an empty action is omitted rather than stored as an empty string
    expect('action' in (pipeline.steps[1] ?? {})).toBe(false)
    expect(pipeline.schedule).toEqual({ every: 'day', at: '09:00', timezone: 'UTC' })
  })
})

import { describe, expect, it } from 'vitest'
import { readOutcome, verdictLine } from '../src/client/mathResult.ts'

describe('readOutcome', () => {
  it('reads a closed reading, its family and what it cost', () => {
    const outcome = readOutcome({
      solved: true,
      rung: "the catalogue's proof",
      seconds: 2.44,
      trace_summary: { kind: 'integral' },
    })
    expect(outcome.verdict).toBe('closed')
    expect(outcome.family).toBe('integral')
    expect(outcome.seconds).toBe(2.44)
    expect(verdictLine(outcome)).toBe("closed · the catalogue's proof · integral · 2.4 s")
  })

  it('reads a refusal as refused rather than as still open', () => {
    const outcome = readOutcome({ unknown: ['primes', 'continuum'], readings: [] })
    expect(outcome.verdict).toBe('refused')
    expect(outcome.unresolved).toEqual(['primes', 'continuum'])
  })

  it('reads a ladder that ran and lost', () => {
    const outcome = readOutcome({ solved: false, rungs: [{ name: 'rfl', ok: false, errors: ['no'] }] })
    expect(outcome.verdict).toBe('open')
    expect(outcome.rungs).toEqual([{ name: 'rfl', ok: false, detail: 'no' }])
  })

  it('keeps the first error of a rung as the reason it did not close', () => {
    const outcome = readOutcome({
      solved: true,
      rung: 'decide',
      rungs: [{ name: 'rfl', ok: false, errors: ['first', 'second'] }],
    })
    expect(outcome.rungs[0]?.detail).toBe('first')
  })

  it('answers empty for a call that recorded no data', () => {
    for (const meta of [undefined, null, 'text', 7, []]) {
      const outcome = readOutcome(meta)
      expect(outcome.verdict).toBeNull()
      expect(outcome.rungs).toEqual([])
      expect(verdictLine(outcome)).toBe('')
    }
  })

  it('ignores a rung that does not name itself', () => {
    expect(readOutcome({ rungs: [{ ok: true }, null, { name: '' }] }).rungs).toEqual([])
  })
})

describe('readOutcome of a nominated slice', () => {
  it('takes the verdict the server stated over what it would infer', () => {
    const outcome = readOutcome({ verdict: 'open', solved: true, unknown: ['x'] })
    expect(outcome.verdict).toBe('open')
  })

  it('does not take a verdict word it does not know', () => {
    expect(readOutcome({ verdict: 'almost', solved: true }).verdict).toBe('closed')
  })

  it('reads the family the slice states, without the trace beside it', () => {
    expect(readOutcome({ verdict: 'closed', family: 'integral' }).family).toBe('integral')
  })

  it('carries the shape and the part a refusal still needed', () => {
    const outcome = readOutcome({
      verdict: 'refused',
      unknown: ['integral', 'from', 'to'],
      shape: 'integral',
      needs: 'an integrand this table reads, and two bounds',
    })
    expect(outcome.shape).toBe('integral')
    expect(outcome.needs).toContain('integrand')
    expect(outcome.unresolved).toEqual(['integral', 'from', 'to'])
  })

  it('answers empty for a slice that states nothing', () => {
    const outcome = readOutcome({ verdict: 'closed' })
    expect(outcome.shape).toBe('')
    expect(outcome.needs).toBe('')
    expect(verdictLine(outcome)).toBe('closed')
  })

  it('names the route that closed it when a rung did not', () => {
    const outcome = readOutcome({
      verdict: 'closed',
      via: 'retrieval',
      seconds: 9.2,
      family: 'ladder',
    })
    expect(outcome.via).toBe('retrieval')
    expect(verdictLine(outcome)).toBe('closed · retrieval · ladder · 9.2 s')
  })
})

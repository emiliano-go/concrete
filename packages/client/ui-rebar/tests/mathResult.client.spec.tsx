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

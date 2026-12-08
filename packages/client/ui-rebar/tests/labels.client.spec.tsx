// @vitest-environment jsdom

/**
 * Two decisions that are easy to undo by accident: a tool name is a heading on
 * screen and a key in storage, and the composer tool picker is off until this
 * browser asks for it.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { toolName } from '../src/client/labels.ts'
import { TOOL_PICKER, readPref, writePref } from '../src/client/prefs.ts'

afterEach(() => {
  window.localStorage.clear()
})

describe('a tool name on screen', () => {
  it('capitalises the registry name', () => {
    expect(toolName('expenses')).toBe('Expenses')
    expect(toolName('invoices')).toBe('Invoices')
  })

  it('spells the one acronym in capitals', () => {
    expect(toolName('crm')).toBe('CRM')
  })

  it('stands in for a missing name', () => {
    expect(toolName('')).toBe('Tool')
  })
})

describe('the composer tool picker', () => {
  it('is off for a browser that never asked', () => {
    expect(readPref(TOOL_PICKER, false)).toBe(false)
  })

  it('remembers being turned on', () => {
    writePref(TOOL_PICKER, true)
    expect(readPref(TOOL_PICKER, false)).toBe(true)
  })

  it('remembers being turned off again', () => {
    writePref(TOOL_PICKER, true)
    writePref(TOOL_PICKER, false)
    expect(readPref(TOOL_PICKER, false)).toBe(false)
  })
})

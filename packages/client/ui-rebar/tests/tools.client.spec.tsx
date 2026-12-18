// @vitest-environment jsdom

/**
 * The tool picker is a menu, so it opens into its first row and the arrow keys
 * walk it as one Tab stop. Escape closes it and gives focus back to the chip.
 */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RebarTools, type RebarToolsProps } from '../src/client/RebarTools.tsx'
import { TOOL_PICKER } from '../src/client/prefs.ts'
import { TOOL_GROUPS } from '../src/client/tools.ts'

beforeEach(() => {
  window.localStorage.setItem(TOOL_PICKER, '1')
})

afterEach(() => {
  cleanup()
  window.localStorage.clear()
})

/** The picker with a stubbed composer action. */
function picker(): { view: ReturnType<typeof render>; setDraft: ReturnType<typeof vi.fn> } {
  const setDraft = vi.fn()
  // The row reads only inputActions; the rest of the Session props are not its business.
  const props = { inputActions: { setDraft } } as unknown as RebarToolsProps
  const view = render(<RebarTools {...props} />)
  return { view, setDraft }
}

describe('the tool picker', () => {
  it('opens into the first row and walks the menu with the arrow keys', () => {
    picker()
    const trigger = screen.getByRole('button', { name: /Tools, .* available/ })
    fireEvent.click(trigger)
    const menu = screen.getByRole('menu', { name: 'Rebar tools' })
    const rows = within(menu).getAllByRole('menuitem')
    expect(rows.length).toBeGreaterThan(1)
    expect(document.activeElement).toBe(rows[0])
    fireEvent.keyDown(rows[0]!, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(rows[1])
    fireEvent.keyDown(rows[1]!, { key: 'ArrowUp' })
    expect(document.activeElement).toBe(rows[0])
    fireEvent.keyDown(rows[0]!, { key: 'End' })
    expect(document.activeElement).toBe(rows[rows.length - 1])
    fireEvent.keyDown(rows[rows.length - 1]!, { key: 'Home' })
    expect(document.activeElement).toBe(rows[0])
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it('writes the picked request into the draft and closes without sending', () => {
    const { setDraft } = picker()
    fireEvent.click(screen.getByRole('button', { name: /Tools, .* available/ }))
    const first = within(screen.getByRole('menu')).getAllByRole('menuitem')[0]!
    fireEvent.click(first)
    expect(setDraft).toHaveBeenCalledWith(TOOL_GROUPS[0]?.tools[0]?.sample)
    expect(screen.queryByRole('menu')).toBeNull()
  })
})

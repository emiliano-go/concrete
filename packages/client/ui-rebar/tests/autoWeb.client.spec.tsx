// @vitest-environment jsdom

/**
 * The Web-on-miss switch writes straight to the organ. A person poking it
 * faster than the request settles must still produce one write and one
 * settled state: two clicks in one tick see the same rendered state.
 */
import { act, cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AutoWebChip } from '../src/client/AutoWebChip.tsx'

const read = vi.fn()
const write = vi.fn()

beforeEach(() => {
  localStorage.clear()
  read.mockReset().mockResolvedValue({ ok: true, json: async () => ({ auto_web: false }) })
  write.mockReset()
  vi.stubGlobal('fetch', vi.fn((_input: unknown, init?: RequestInit) => init?.method === 'POST' ? write() : read()))
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('the Web-on-miss switch', () => {
  it('posts once for a rapid double click', async () => {
    write.mockImplementation(() => new Promise(() => {}))
    const view = render(<AutoWebChip />)
    const chip = view.getByRole('switch', { name: 'Web on miss' })
    await waitFor(() => { expect(read).toHaveBeenCalledOnce() })
    act(() => {
      chip.click()
      chip.click()
    })
    expect(write).toHaveBeenCalledOnce()
  })

  it('shows the intended state while the write is pending, then the Host answer', async () => {
    let settle!: (value: unknown) => void
    write.mockImplementation(() => new Promise((resolve) => { settle = resolve }))
    const view = render(<AutoWebChip />)
    const chip = view.getByRole('switch', { name: 'Web on miss' })
    await waitFor(() => { expect(read).toHaveBeenCalledOnce() })
    act(() => { chip.click() })
    expect(chip.getAttribute('aria-checked')).toBe('true')
    await act(async () => { settle({ ok: true, json: async () => ({ auto_web: false }) }) })
    await waitFor(() => { expect(chip.getAttribute('aria-checked')).toBe('false') })
  })

  it('reverts a refused write and accepts the next attempt', async () => {
    write.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ ok: true, json: async () => ({ auto_web: true }) })
    const view = render(<AutoWebChip />)
    const chip = view.getByRole('switch', { name: 'Web on miss' })
    await waitFor(() => { expect(read).toHaveBeenCalledOnce() })
    act(() => { chip.click() })
    await waitFor(() => { expect(chip.getAttribute('aria-checked')).toBe('false') })
    act(() => { chip.click() })
    await waitFor(() => { expect(chip.getAttribute('aria-checked')).toBe('true') })
    expect(write).toHaveBeenCalledTimes(2)
  })
})

// @vitest-environment jsdom
/**
 * The model-window controls read and write the engine through the dashboard
 * proxy, keep the two windows separate in their words, and never turn an
 * engine string into markup.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ModelSettings } from '../src/client/ModelSettings.tsx'
import {
  ATTENTION_DEFAULT,
  DOCUMENT_DEFAULT,
  MODEL_SETTINGS_ENDPOINT,
  readModelWindows,
  formatWindow,
} from '../src/client/modelSettings.ts'

/** A readable answer without depending on jsdom's Response implementation. */
function answer(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response
}

/** What the engine reports before anything is changed. */
const CURRENT = {
  windows: {
    attention: { window: 128, source: 'default' },
    document: { window: 16384, source: 'auto' },
  },
  caps: {
    doc_context_window: { value: 16384, source: 'settings:harness_caps', default: 16384 },
  },
}

/** A write answer that reports both windows back. */
const SAVED = {
  report: {
    windows: {
      attention: { window: 2048, source: 'settings:window' },
      document: { window: 32768, source: 'settings:harness_caps' },
    },
  },
}

const fetchMock = vi.fn<typeof fetch>()

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('the model settings section', () => {
  it('draws the current effective windows and the 2K/32K defaults', async () => {
    fetchMock.mockResolvedValue(answer(CURRENT))
    render(<ModelSettings />)

    expect(await screen.findByText('source: default')).toBeTruthy()
    expect(screen.getByText('source: auto')).toBeTruthy()
    expect(screen.getByText(/Attention defaults to 2K; document context defaults to 32K/)).toBeTruthy()
    expect(screen.getByText(/This is the attention window/)).toBeTruthy()
    expect(screen.getByText(/This is document context/)).toBeTruthy()
    expect(screen.getByRole<HTMLInputElement>('radio', { name: '128 attention window' }).checked).toBe(true)
    expect(screen.getByRole<HTMLInputElement>('slider', { name: 'Document context window' }).value).toBe('16384')
    expect(screen.getAllByText('default').length).toBeGreaterThanOrEqual(2)
  })

  it('saves both windows as one caps batch and reports the new values', async () => {
    fetchMock.mockResolvedValueOnce(answer(CURRENT)).mockResolvedValueOnce(answer(SAVED))
    render(<ModelSettings />)

    fireEvent.click(await screen.findByRole('radio', { name: '2K attention window (default)' }))
    fireEvent.change(screen.getByRole('slider', { name: 'Document context window' }), { target: { value: '32768' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => { expect(fetchMock).toHaveBeenCalledTimes(2) })
    const [url, init] = fetchMock.mock.calls[1] ?? []
    expect(url).toBe(MODEL_SETTINGS_ENDPOINT)
    expect(init?.method).toBe('POST')
    expect(init?.body).toBe(JSON.stringify({ caps: { attention_window: 2048, doc_context_window: 32768 } }))
    expect(await screen.findByText(/Saved\. Attention applies at the next start/)).toBeTruthy()
    expect(screen.getByText('source: settings:window')).toBeTruthy()
    expect(screen.getByRole<HTMLInputElement>('slider', { name: 'Document context window' }).value).toBe('32768')
  })

  it('resets by saving the 2K/32K defaults and shows them', async () => {
    fetchMock.mockResolvedValueOnce(answer(CURRENT)).mockResolvedValueOnce(answer({
      report: {
        windows: {
          attention: { window: 2048, source: 'default' },
          document: { window: 32768, source: 'auto' },
        },
      },
    }))
    render(<ModelSettings />)

    fireEvent.click(await screen.findByRole('button', { name: 'Reset to defaults' }))

    await waitFor(() => { expect(fetchMock).toHaveBeenCalledTimes(2) })
    const [url, init] = fetchMock.mock.calls[1] ?? []
    expect(url).toBe(MODEL_SETTINGS_ENDPOINT)
    expect(init?.body).toBe(JSON.stringify({
      caps: { attention_window: 2048, doc_context_window: 32768 },
    }))
    expect(await screen.findByText(/Reset to defaults\. Attention applies/)).toBeTruthy()
    expect(screen.getByRole<HTMLInputElement>('radio', { name: '2K attention window (default)' }).checked).toBe(true)
    expect(screen.getByRole<HTMLInputElement>('slider', { name: 'Document context window' }).value).toBe('32768')
  })

  it('names a failed read and tries again', async () => {
    fetchMock
      .mockResolvedValueOnce(answer({ error: { message: 'engine offline' } }, 503))
      .mockResolvedValueOnce(answer(CURRENT))
    render(<ModelSettings />)

    const failed = await screen.findByRole('alert')
    expect(failed.textContent).toContain('http 503')
    expect(failed.textContent).toContain('engine offline')
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('source: default')).toBeTruthy()
  })

  it('keeps the controls when a save is refused, and says why', async () => {
    fetchMock
      .mockResolvedValueOnce(answer(CURRENT))
      .mockResolvedValueOnce(answer({ error: 'attention_window is not a cap' }, 400))
    render(<ModelSettings />)

    fireEvent.click(await screen.findByRole('radio', { name: '2K attention window (default)' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    const refused = await screen.findByRole('alert')
    expect(refused.textContent).toContain('http 400')
    expect(refused.textContent).toContain('attention_window is not a cap')
    expect(screen.getByRole('slider', { name: 'Document context window' })).toBeTruthy()
  })

  it('draws engine strings as text, never as markup', async () => {
    fetchMock.mockResolvedValue(answer({
      windows: {
        attention: { window: 2048, source: '<img src=x onerror="window.__xss=1">' },
        document: { window: 32768, source: '<script>bad()</script>' },
      },
    }))
    const { container } = render(<ModelSettings />)

    expect(await screen.findByText(/<img src=x/)).toBeTruthy()
    expect(container.querySelector('img')).toBeNull()
    expect(container.querySelector('script')).toBeNull()
    expect(container.textContent).toContain('<script>bad()</script>')
  })
})

describe('reading the engine answer', () => {
  it('accepts a wrapped report, and caps that stand in for a window record', () => {
    const settings = readModelWindows({
      report: {
        caps: {
          attention_window: { value: 2048, source: 'settings:window' },
          doc_context_window: { value: '32k', source: 'default' },
        },
      },
    })
    expect(settings.attention).toEqual({ value: 2048, source: 'settings:window', default: ATTENTION_DEFAULT })
    expect(settings.document).toEqual({ value: 32768, source: 'default', default: DOCUMENT_DEFAULT })
  })

  it('refuses an answer that names neither window', () => {
    expect(() => readModelWindows({ windows: {} })).toThrow(/without both model windows/)
  })

  it('labels the sizes the controls offer', () => {
    expect(formatWindow(128)).toBe('128')
    expect(formatWindow(2048)).toBe('2K')
    expect(formatWindow(16384)).toBe('16K')
    expect(formatWindow(32768)).toBe('32K')
  })
})

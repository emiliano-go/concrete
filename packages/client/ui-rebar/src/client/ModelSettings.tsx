/**
 * The two windows the engine serves with, and the one place a reader changes
 * them. Attention and document context are drawn as separate controls with
 * separate words, because they are separate budgets: selecting 32K of document
 * context does not widen the network's attention.
 */
import { useCallback, useEffect, useId, useState } from 'react'
import {
  ATTENTION_CHOICES,
  ATTENTION_DEFAULT,
  DOCUMENT_CHOICES,
  fetchModelWindows,
  formatWindow,
  resetModelWindows,
  saveModelWindows,
  type ModelWindowSettings,
  type ModelWindowValues,
} from './modelSettings.ts'
import css from './ModelSettings.module.css'

/** What the section is doing, in one place so the controls can disable together. */
type Phase = 'loading' | 'ready' | 'error' | 'saving' | 'resetting'

/**
 * The values a resolved setting carries into the controls.
 * @param settings - both windows.
 * @returns the selected values.
 */
function valuesOf(settings: ModelWindowSettings): ModelWindowValues {
  return { attention: settings.attention.value, document: settings.document.value }
}

/**
 * What to say about a source the engine did or did not name.
 * @param source - the engine's source field.
 * @returns one short phrase.
 */
function sourceText(source: string): string {
  return source === '' ? 'not named by the engine' : source
}

/**
 * The reason a promise failed, as a sentence.
 * @param why - whatever was thrown.
 * @returns its message.
 */
function reasonOf(why: unknown): string {
  return why instanceof Error ? why.message : String(why)
}

/** Both model windows, editable, under the Models page. */
export function ModelSettings() {
  const base = useId()
  const attentionHelp = `${base}-attention-help`
  const attentionCurrent = `${base}-attention-current`
  const documentHelp = `${base}-document-help`
  const documentCurrent = `${base}-document-current`
  const documentInput = `${base}-document`
  const [loaded, setLoaded] = useState<ModelWindowSettings | null>(null)
  const [draft, setDraft] = useState<ModelWindowValues | null>(null)
  const [phase, setPhase] = useState<Phase>('loading')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    let live = true
    setPhase('loading')
    setError('')
    setNotice('')
    void fetchModelWindows(controller.signal).then(
      (next) => {
        if (!live) return
        setLoaded(next)
        setDraft(valuesOf(next))
        setPhase('ready')
      },
      (why: unknown) => {
        if (!live || controller.signal.aborted) return
        setError(reasonOf(why))
        setPhase('error')
      },
    )
    return () => {
      live = false
      controller.abort()
    }
  }, [attempt])

  const reload = useCallback(() => { setAttempt(value => value + 1) }, [])

  const save = useCallback(async () => {
    if (draft === null) return
    setPhase('saving')
    setError('')
    setNotice('')
    try {
      const next = await saveModelWindows(draft)
      setLoaded(next)
      setDraft(valuesOf(next))
      setPhase('ready')
      setNotice('Saved. Attention applies at the next start; document context applies to the next turn.')
    } catch (why) {
      setError(reasonOf(why))
      setPhase('ready')
    }
  }, [draft])

  const reset = useCallback(async () => {
    setPhase('resetting')
    setError('')
    setNotice('')
    try {
      const next = await resetModelWindows()
      setLoaded(next)
      setDraft(valuesOf(next))
      setPhase('ready')
      setNotice('Reset to defaults. Attention applies at the next start; document context applies to the next turn.')
    } catch (why) {
      setError(reasonOf(why))
      setPhase('ready')
    }
  }, [])

  const busy = phase === 'loading' || phase === 'saving' || phase === 'resetting'
  const dirty = draft !== null && loaded !== null
    && (draft.attention !== loaded.attention.value || draft.document !== loaded.document.value)

  return (
    <section className={css.section} aria-labelledby={`${base}-title`} aria-busy={busy}>
      <div className={css.heading}>
        <h2 id={`${base}-title`} className={css.title}>Model settings</h2>
        <p className={css.subtitle}>
          Attention defaults to 2K; document context defaults to 32K. They are separate
          budgets: a larger document window does not widen attention.
        </p>
      </div>

      {phase === 'loading' ? (
        <p className={css.loading} role="status">Reading the model windows from the engine…</p>
      ) : null}

      {phase === 'error' ? (
        <div className={css.error} role="alert">
          <p className={css.errorText}>Could not read the model settings: {error}</p>
          <button type="button" className={css.secondary} onClick={reload}>Try again</button>
        </div>
      ) : null}

      {draft !== null && loaded !== null ? (
        <div className={css.controls}>
          <fieldset className={css.group} disabled={busy}>
            <legend className={css.label}>Attention window</legend>
            <p className={css.help} id={attentionHelp}>
              How far back the network looks at once. <strong>This is the attention window</strong>,
              not the document context budget.
            </p>
            <div className={css.segments}>
              {ATTENTION_CHOICES.map(choice => (
                <label
                  key={choice}
                  className={draft.attention === choice ? `${css.segment} ${css.segmentOn}` : css.segment}
                >
                  <input
                    className={css.radio}
                    type="radio"
                    name={`${base}-attention`}
                    value={choice}
                    checked={draft.attention === choice}
                    aria-label={`${formatWindow(choice)} attention window${choice === ATTENTION_DEFAULT ? ' (default)' : ''}`}
                    aria-describedby={`${attentionHelp} ${attentionCurrent}`}
                    onChange={() => {
                      setDraft(current => current === null ? current : { ...current, attention: choice })
                      setNotice('')
                    }}
                  />
                  <span className={css.segmentValue}>{formatWindow(choice)}</span>
                  {choice === ATTENTION_DEFAULT ? <span className={css.defaultTag}>default</span> : null}
                </label>
              ))}
            </div>
            <p className={css.current} id={attentionCurrent}>
              Current effective: <strong>{formatWindow(loaded.attention.value)}</strong>
              <span className={css.source}>source: {sourceText(loaded.attention.source)}</span>
            </p>
          </fieldset>

          <div className={css.group}>
            <label className={css.label} htmlFor={documentInput}>Document context window</label>
            <p className={css.help} id={documentHelp}>
              How much document evidence one turn may carry. <strong>This is document context</strong>,
              not the attention window.
            </p>
            <div className={css.rangeWrap}>
              <input
                id={documentInput}
                className={css.range}
                type="range"
                min={DOCUMENT_CHOICES[0]}
                max={DOCUMENT_CHOICES[1]}
                step={DOCUMENT_CHOICES[1] - DOCUMENT_CHOICES[0]}
                value={draft.document}
                disabled={busy}
                aria-describedby={`${documentHelp} ${documentCurrent}`}
                aria-valuetext={`${formatWindow(draft.document)} document context window`}
                onChange={(event) => {
                  const next = Number(event.target.value)
                  if (!DOCUMENT_CHOICES.includes(next as (typeof DOCUMENT_CHOICES)[number])) return
                  setDraft(current => current === null ? current : { ...current, document: next })
                  setNotice('')
                }}
              />
              <div className={css.ticks} aria-hidden="true">
                <span>{formatWindow(DOCUMENT_CHOICES[0])}</span>
                <span>
                  {formatWindow(DOCUMENT_CHOICES[1])}
                  {' '}
                  <span className={css.defaultTag}>default</span>
                </span>
              </div>
            </div>
            <p className={css.readout}>
              <span>Selected</span>
              <output htmlFor={documentInput}>{formatWindow(draft.document)}</output>
            </p>
            <p className={css.current} id={documentCurrent}>
              Current effective: <strong>{formatWindow(loaded.document.value)}</strong>
              <span className={css.source}>source: {sourceText(loaded.document.source)}</span>
            </p>
          </div>

          <div className={css.actions}>
            <button
              type="button"
              className={css.primary}
              disabled={busy || !dirty}
              onClick={() => { void save() }}
            >
              {phase === 'saving' ? 'Saving…' : 'Save'}
            </button>
            <button
              type="button"
              className={css.secondary}
              disabled={busy}
              onClick={() => { void reset() }}
            >
              {phase === 'resetting' ? 'Resetting…' : 'Reset to defaults'}
            </button>
            <button type="button" className={css.secondary} disabled={busy} onClick={reload}>
              Reload
            </button>
          </div>
        </div>
      ) : null}

      {error !== '' && phase !== 'error' ? <p className={css.errorText} role="alert">{error}</p> : null}
      {notice === '' ? null : <p className={css.notice} role="status">{notice}</p>}
    </section>
  )
}

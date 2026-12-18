/**
 * The organisation's model defaults, and the caps it adds to them.
 *
 * Attention and document context stay two separate controls with two separate
 * sentences, exactly as they are on the personal Models page: choosing 32K of
 * document context does not widen the network's attention. The defaults this
 * page writes are the organisation's, so they apply to every member's next
 * turn; a member sees the values read-only, because only an admin may change
 * what everyone gets.
 *
 * The caps editor is a list of name/value rows rather than a fixed form: the
 * engine owns which caps exist, and a page that hard-coded them would go stale
 * the first time the engine grew one. A cap the engine refuses is named in the
 * refusal, next to the row that sent it.
 */
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import {
  loadOrgSettings,
  reasonOf,
  saveOrgSettings,
  type OrgSettings,
  type OrgSettingsDraft,
} from './orgApi.ts'
import { formatWindow } from './modelSettings.ts'
import css from './Org.module.css'

/** What the section is doing, so its controls can disable together. */
type Phase = 'loading' | 'ready' | 'error' | 'saving'

/** One cap row being edited: the name and the raw value text. */
interface CapRow {
  readonly key: string
  readonly name: string
  readonly value: string
}

/**
 * The caps of a draft as editable rows.
 * @param caps - the saved caps.
 * @returns one row per cap, with a stable key for React.
 */
function rowsOf(caps: Readonly<Record<string, number>>): CapRow[] {
  return Object.entries(caps).map(([name, value], index) => ({
    key: `${name}-${index}`,
    name,
    value: String(value),
  }))
}

/**
 * The caps rows that hold a whole number, keyed by name.
 *
 * A row with an invalid value is left out here and refused by
 * {@link checkSettingsDraft} when the reader saves, so the message names the
 * row instead of the save silently dropping it.
 * @param rows - the edited rows.
 * @returns the parsed caps.
 */
function capsOf(rows: readonly CapRow[]): Record<string, number> {
  const caps: Record<string, number> = {}
  for (const row of rows) {
    const name = row.name.trim()
    if (name === '') continue
    const value = Number(row.value)
    if (!Number.isFinite(value)) continue
    caps[name] = Math.trunc(value)
  }
  return caps
}

/**
 * The organisation's model settings.
 * @param props.orgId - the active organisation.
 * @param props.canManage - whether this person may write them.
 * @returns the section.
 */
export function OrgSettingsPanel({ orgId, canManage }: {
  readonly orgId: string
  readonly canManage: boolean
}) {
  const base = useId()
  const [loaded, setLoaded] = useState<OrgSettings | null>(null)
  const [draft, setDraft] = useState<OrgSettingsDraft | null>(null)
  const [rows, setRows] = useState<CapRow[]>([])
  const [phase, setPhase] = useState<Phase>('loading')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [attempt, setAttempt] = useState(0)
  const capKeys = useRef(0)

  useEffect(() => {
    const controller = new AbortController()
    let live = true
    setPhase('loading')
    setError('')
    setNotice('')
    void loadOrgSettings(orgId, controller.signal).then(
      (next) => {
        if (!live) return
        setLoaded(next)
        setDraft({
          attentionWindow: next.attentionWindow,
          documentWindow: next.documentWindow,
          caps: next.caps,
        })
        setRows(rowsOf(next.caps))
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
  }, [orgId, attempt])

  const reload = useCallback(() => { setAttempt(value => value + 1) }, [])

  const edit = useCallback((change: (current: OrgSettingsDraft) => OrgSettingsDraft) => {
    setDraft(current => current === null ? current : change(current))
    setNotice('')
  }, [])

  const save = useCallback(async (values: OrgSettingsDraft) => {
    if (loaded === null) return
    setPhase('saving')
    setError('')
    setNotice('')
    try {
      const next = await saveOrgSettings(orgId, values, loaded)
      setLoaded(next)
      setDraft({
        attentionWindow: next.attentionWindow,
        documentWindow: next.documentWindow,
        caps: next.caps,
      })
      setRows(rowsOf(next.caps))
      setPhase('ready')
      setNotice('Saved. These defaults apply to every member’s next turn.')
    } catch (why) {
      setError(reasonOf(why))
      setPhase('ready')
    }
  }, [loaded, orgId])

  const allowed = canManage && loaded !== null && draft !== null
  const dirty = draft !== null && loaded !== null
    && (draft.attentionWindow !== loaded.attentionWindow
      || draft.documentWindow !== loaded.documentWindow
      || JSON.stringify(draft.caps) !== JSON.stringify(loaded.caps))

  if (phase === 'loading') {
    return <p className={css.loading} role="status">Reading the organization settings…</p>
  }

  if (phase === 'error') {
    return (
      <div className={css.alert} role="alert">
        <p>Could not read the organization settings: {error}</p>
        <button type="button" className={css.secondary} onClick={reload}>Try again</button>
      </div>
    )
  }

  if (draft === null || loaded === null) return null

  return (
    <div className={css.stack} aria-busy={phase === 'saving'}>
      {!canManage ? (
        <p className={css.note}>
          Only an organization admin can change these defaults. You are seeing what everyone is given.
        </p>
      ) : null}

      <fieldset className={css.group} disabled={!allowed || phase === 'saving'}>
        <legend className={css.groupTitle}>Attention window</legend>
        <p className={css.help} id={`${base}-attention-help`}>
          How far back the network looks at once. This is the attention window, not the document budget.
        </p>
        <div className={css.segments} role="radiogroup" aria-describedby={`${base}-attention-help`}>
          {loaded.attentionChoices.map(choice => (
            <label key={choice} className={draft.attentionWindow === choice ? `${css.segment} ${css.segmentOn}` : css.segment}>
              <input
                className={css.radio}
                type="radio"
                name={`${base}-attention`}
                value={choice}
                checked={draft.attentionWindow === choice}
                aria-label={`${formatWindow(choice)} attention window${choice === loaded.attentionDefault ? ' (default)' : ''}`}
                onChange={() => { edit(current => ({ ...current, attentionWindow: choice })) }}
              />
              <span>{formatWindow(choice)}</span>
              {choice === loaded.attentionDefault ? <span className={css.defaultTag}>default</span> : null}
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className={css.group} disabled={!allowed || phase === 'saving'}>
        <legend className={css.groupTitle}>Document context window</legend>
        <p className={css.help} id={`${base}-document-help`}>
          How much document evidence one turn may carry. This is document context, not the attention window.
        </p>
        <div className={css.segments} role="radiogroup" aria-describedby={`${base}-document-help`}>
          {loaded.documentChoices.map(choice => (
            <label key={choice} className={draft.documentWindow === choice ? `${css.segment} ${css.segmentOn}` : css.segment}>
              <input
                className={css.radio}
                type="radio"
                name={`${base}-document`}
                value={choice}
                checked={draft.documentWindow === choice}
                aria-label={`${formatWindow(choice)} document context window${choice === loaded.documentDefault ? ' (default)' : ''}`}
                onChange={() => { edit(current => ({ ...current, documentWindow: choice })) }}
              />
              <span>{formatWindow(choice)}</span>
              {choice === loaded.documentDefault ? <span className={css.defaultTag}>default</span> : null}
            </label>
          ))}
        </div>
      </fieldset>

      <div className={css.group}>
        <h3 className={css.groupTitle}>Engine caps</h3>
        <p className={css.help}>
          Extra limits this organization sets for its members. A cap name the engine does not
          know is refused when saved, with the name it refused.
        </p>
        {rows.length === 0 ? (
          <p className={css.emptyInline}>No organization caps are set.</p>
        ) : (
          <ul className={css.capList}>
            {rows.map((row, index) => (
              <li key={row.key} className={css.capRow}>
                <label className={css.srOnly} htmlFor={`${base}-cap-name-${index}`}>Cap name</label>
                <input
                  id={`${base}-cap-name-${index}`}
                  className={css.capName}
                  value={row.name}
                  disabled={!allowed || phase === 'saving'}
                  placeholder="cap_name"
                  onChange={(event) => {
                    const name = event.target.value
                    const next = rows.map((item, at) => at === index ? { ...item, name } : item)
                    setRows(next)
                    setDraft(current => current === null ? current : { ...current, caps: capsOf(next) })
                    setNotice('')
                  }}
                />
                <label className={css.srOnly} htmlFor={`${base}-cap-value-${index}`}>Cap value</label>
                <input
                  id={`${base}-cap-value-${index}`}
                  className={css.capValue}
                  inputMode="numeric"
                  value={row.value}
                  disabled={!allowed || phase === 'saving'}
                  placeholder="0"
                  onChange={(event) => {
                    const value = event.target.value
                    const next = rows.map((item, at) => at === index ? { ...item, value } : item)
                    setRows(next)
                    setDraft(current => current === null ? current : { ...current, caps: capsOf(next) })
                    setNotice('')
                  }}
                />
                <button
                  type="button"
                  className={css.secondary}
                  disabled={!allowed || phase === 'saving'}
                  aria-label={`Remove cap ${row.name === '' ? index + 1 : row.name}`}
                  onClick={() => {
                    const next = rows.filter((_, at) => at !== index)
                    setRows(next)
                    setDraft(current => current === null ? current : { ...current, caps: capsOf(next) })
                    setNotice('')
                  }}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
        <button
          type="button"
          className={css.secondary}
          disabled={!allowed || phase === 'saving'}
          onClick={() => {
            capKeys.current += 1
            setRows(current => [...current, { key: `new-${String(capKeys.current)}`, name: '', value: '' }])
          }}
        >
          Add a cap
        </button>
      </div>

      {canManage ? (
        <div className={css.actions}>
          <button
            type="button"
            className={css.primary}
            disabled={!dirty || phase === 'saving'}
            onClick={() => { void save(draft) }}
          >
            {phase === 'saving' ? 'Saving…' : 'Save organization defaults'}
          </button>
          <button
            type="button"
            className={css.secondary}
            disabled={phase === 'saving'}
            onClick={() => {
              const defaults: OrgSettingsDraft = {
                attentionWindow: loaded.attentionDefault,
                documentWindow: loaded.documentDefault,
                caps: {},
              }
              setRows([])
              setDraft(defaults)
              void save(defaults)
            }}
          >
            Reset to defaults
          </button>
          <button type="button" className={css.secondary} disabled={phase === 'saving'} onClick={reload}>
            Reload
          </button>
        </div>
      ) : null}

      {error === '' ? null : <p className={css.errorText} role="alert">{error}</p>}
      {notice === '' ? null : <p className={css.notice} role="status">{notice}</p>}
    </div>
  )
}

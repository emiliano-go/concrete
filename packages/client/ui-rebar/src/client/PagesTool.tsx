/**
 * One tool's page: what it stores, the phrase that reaches it, and its rows.
 *
 * This is the page the composer's tool list was standing in for. The list told
 * a reader that a tool existed; this says what it will keep, what is already in
 * it, and how to add to it from the conversation.
 */
import { useState } from 'react'
import { closePage, openPage } from './pagesRoute.ts'
import { titleCase, words } from './labels.ts'
import {
  copyText,
  groupFor,
  money,
  sampleFor,
  toolData,
  toolTotal,
  type Archive,
  type Loaded,
} from './pagesData.ts'
import { sendDraft } from './pagesBridge.ts'
import { FieldSchema } from './PagesTable.tsx'
import { RecordLines } from './RecordLines.tsx'
import css from './Pages.module.css'

/**
 * The phrase you would say, with a way to start saying it.
 * @param props - the phrase and nothing else.
 * @returns the callout, which copies when the composer is not there to take it.
 */
export function SayIt({ sample }: { sample: string }) {
  const [note, setNote] = useState('')
  if (sample === '') return null
  const use = (): void => {
    if (sendDraft(sample)) {
      closePage()
      return
    }
    void copyText(sample).then((ok) => {
      setNote(ok ? 'copied, paste it in' : 'could not copy')
      window.setTimeout(() => { setNote('') }, 2200)
    })
  }
  return (
    <div className={css.callout}>
      <span className={css.quote}>
        Say <q>{sample}</q>
      </span>
      {note === '' ? null : <span className={css.hint}>{note}</span>}
      <button type="button" className={`${css.action} ${css.primary}`} onClick={use}>
        Put in the editor
      </button>
    </div>
  )
}

/** What the page says when the tool cannot be shown, grouped by why. */
function MissingTool({ error, busy, name }: { error: string; busy: boolean; name: string }) {
  if (error !== '') {
    return (
      <p className={css.error}>
        The model is not answering ({error}), so this page has nothing to show.
        The tool itself is shipped; it is the archive that could not be read.
      </p>
    )
  }
  if (busy) return <p className={css.empty}>Reading the archive…</p>
  return <p className={css.empty}>The model has no tool called {words(name)}.</p>
}

/** How much the tool has stored, in one sentence. */
function storedLine(count: number, fieldCount: number): string {
  if (count === 0) {
    return 'Nothing stored here yet. The first phrase that reaches this tool creates its first row.'
  }
  const rows = count === 1 ? 'row' : 'rows'
  return `${count} ${rows} stored, across ${fieldCount} fields.`
}

/**
 * One tool, in full.
 * @param props - the archive and the tool's registry name.
 * @returns the tool page.
 */
export function PagesTool({ archive, name }: { archive: Loaded<Archive>; name: string }) {
  const tool = archive.data === null ? null : toolData(archive.data, name)
  const group = groupFor(name)
  const sample = sampleFor(name)

  return (
    <div className={css.sheet}>
      <div className={css.crumb}>
        <button
          type="button"
          className={css.crumbLink}
          onClick={() => { openPage({ kind: 'hub' }) }}
        >
          Overview
        </button>
        <span aria-hidden="true">/</span>
        <span>{titleCase(group ?? 'Tools')}</span>
      </div>

      <h1 className={css.h1}>{words(name)}</h1>

      {tool === null && (
        <MissingTool error={archive.error} busy={archive.busy} name={name} />
      )}
      {tool !== null && (
        <>
          <p className={css.lede}>
            {storedLine(tool.count, tool.fields.length)}
          </p>

          <div className={css.stats}>
            <div className={css.stat}>
              <span className={css.statValue}>{tool.count}</span>
              <span className={css.statLabel}>records</span>
            </div>
            {toolTotal(tool) > 0 ? (
              <div className={css.stat}>
                <span className={css.statValue}>{money(toolTotal(tool))}</span>
                <span className={css.statLabel}>tracked</span>
              </div>
            ) : null}
            <div className={css.stat}>
              <span className={css.statValue}>{tool.fields.length}</span>
              <span className={css.statLabel}>fields</span>
            </div>
            <div className={css.stat}>
              <span className={css.statValue}>{tool.actions.length}</span>
              <span className={css.statLabel}>actions</span>
            </div>
          </div>

          <SayIt sample={sample} />

          <h2 className={css.h2}>Fields</h2>
          <FieldSchema tool={tool} />
          {tool.actions.length > 0 ? (
            <p style={{ marginTop: 10 }}>
              <span className={css.hint} style={{ marginRight: 8 }}>actions</span>
              {tool.actions.map((action) => (
                <span key={action} className={css.pill} style={{ marginRight: 6 }}>
                  {action}
                </span>
              ))}
            </p>
          ) : null}

          <h2 className={css.h2}>Stored records</h2>
          <RecordLines tool={tool} />
        </>
      )}
    </div>
  )
}

/**
 * One tool's page: what it stores, the phrase that reaches it, and its rows.
 *
 * This is the page the composer's tool list was standing in for. The list told
 * a reader that a tool existed; this says what it will keep, what is already in
 * it, and how to add to it from the conversation.
 */
import { useState } from 'react'
import { closePage, openPage } from './pagesRoute.ts'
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
import { FieldSchema, RecordTable } from './PagesTable.tsx'
import css from './Pages.module.css'

/**
 * The phrase you would say, with a way to start saying it.
 * @param props - the phrase and nothing else.
 * @returns the callout, which copies when the composer is not there to take it.
 */
function SayIt({ sample }: { sample: string }) {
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
        <span>{group ?? 'tools'}</span>
      </div>

      <h1 className={css.h1}>{name}</h1>

      {tool === null ? (
        archive.error !== ''
          ? (
            <p className={css.error}>
              The model is not answering ({archive.error}), so this page has
              nothing to show. The tool itself is shipped; it is the archive
              that could not be read.
            </p>
          )
          : (
            <p className={css.empty}>
              {archive.busy
                ? 'Reading the archive…'
                : `The model has no tool called ${name}.`}
            </p>
          )
      ) : (
        <>
          <p className={css.lede}>
            {tool.count === 0
              ? 'Nothing stored here yet. The first phrase that reaches this tool creates its first row.'
              : `${tool.count} ${tool.count === 1 ? 'row' : 'rows'} stored, across ${tool.fields.length} fields.`}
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
          <RecordTable tool={tool} />
        </>
      )}
    </div>
  )
}

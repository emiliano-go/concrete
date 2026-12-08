/**
 * Every row, every tool, in one place, with a search over the lot.
 *
 * This is what the records drawer used to be, given the room to be read: the
 * drawer showed four rows per tool because a panel is not a page. Here each
 * tool keeps its own table, and one box narrows all of them at once.
 */
import { useMemo, useState } from 'react'
import { openPage } from './pagesRoute.ts'
import { words } from './labels.ts'
import { toolData, toolNames, type Archive, type Loaded } from './pagesData.ts'
import { columns, rowHaystack } from './PagesTable.tsx'
import { RecordLines } from './RecordLines.tsx'
import css from './Pages.module.css'

/**
 * The whole archive, filterable.
 * @param props - the archive, once loaded.
 * @returns the records page.
 */
export function PagesRecords({ archive }: { archive: Loaded<Archive> }) {
  const [query, setQuery] = useState('')
  const data = archive.data
  const needle = query.trim().toLowerCase()

  const sections = useMemo(() => {
    if (data === null) return []
    const out: Array<{ name: string; count: number; tool: NonNullable<ReturnType<typeof toolData>> }> = []
    for (const name of toolNames(data)) {
      const tool = toolData(data, name)
      if (tool === null) continue
      const rows = needle === ''
        ? tool.records
        : tool.records.filter((row) => rowHaystack(tool, row).includes(needle))
      if (needle !== '' && rows.length === 0) continue
      out.push({ name, count: rows.length, tool: { ...tool, records: rows } })
    }
    return out
  }, [data, needle])

  const matches = sections.reduce((sum, section) => sum + section.count, 0)
  let summary = 'Reading the archive…'
  if (data !== null) {
    const who = data.user === 'default' ? 'you' : data.user
    summary = `${data.total} records kept for ${who}, across ${Object.keys(data.tools).length} tools.`
  }

  return (
    <div className={css.sheet}>
      <p className={css.kicker}>The archive</p>
      <h1 className={css.h1}>Every record</h1>
      <p className={css.lede}>{summary}</p>

      <p style={{ marginTop: 18 }}>
        <input
          className={css.search}
          type="search"
          value={query}
          placeholder="Narrow by anything a row says"
          aria-label="Search every record"
          onChange={(event) => { setQuery(event.target.value) }}
        />
        {needle !== '' && (
          <span className={css.hint} style={{ marginLeft: 10 }}>
            {matches} {matches === 1 ? 'row' : 'rows'}
          </span>
        )}
      </p>

      {archive.error !== '' ? (
        <p className={css.error}>
          The model is not answering ({archive.error}), so there is nothing to
          list. This is a read failure, not an empty archive.
        </p>
      ) : null}

      {sections.length === 0 && needle !== '' && data !== null ? (
        <p className={css.empty}>Nothing stored says that.</p>
      ) : null}

      {sections.map((section) => (
        <section key={section.name}>
          <h2 className={css.h2}>
            <button
              type="button"
              className={css.crumbLink}
              onClick={() => { openPage({ kind: 'tool', name: section.name }) }}
              title={`Open the ${words(section.name)} page`}
            >
              {words(section.name)}
            </button>
            <span className={css.count} style={{ marginLeft: 8 }}>
              {section.count}
            </span>
          </h2>
          <RecordLines tool={section.tool} />
          <p className={css.hint} style={{ marginTop: 6 }}>
            {columns(section.tool).map((field) => words(field)).join(' · ')}
          </p>
        </section>
      ))}
    </div>
  )
}

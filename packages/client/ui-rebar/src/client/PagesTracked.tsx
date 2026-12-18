/**
 * The tables the organ keeps, one page each.
 *
 * The index groups the tools the way the composer groups them; a tool's page
 * draws its records exactly as the organ sent them, naming each row from the
 * field that names it and showing the fields it actually filled. Nothing is
 * renamed, retotalled or inferred: where the organ said nothing, the page says
 * nothing.
 */
import { useMemo } from 'react'
import { toolName } from './labels.ts'
import { SayIt } from './SayIt.tsx'
import { useSource } from './sources.ts'
import { TOOL_GROUPS, type RebarTool } from './tools.ts'
import type { OrganTool } from './organ.ts'
import { openPage } from './pagesRoute.ts'
import css from './Pages.module.css'

/** How many filled fields a row shows before it stops reading as a row. */
const FIELD_LIMIT = 4

/** Fields that name a row, in the order they are trusted. */
const NAME_KEYS = ['title', 'item', 'name', 'label']

/** A count said as words, since a lone figure reads as a total of nothing. */
function countText(count: number, one: string, many: string): string {
  return count === 1 ? one : `${count} ${many}`
}

/**
 * A value as text.
 * @param value - whatever the organ stored.
 * @returns the text to print, or an empty string.
 */
function text(value: unknown): string {
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') return String(value)
  return ''
}

/**
 * The field that names a row.
 * @param tool - the table.
 * @returns the naming field, or the first field, or an empty string.
 */
function nameKeyOf(tool: OrganTool): string {
  for (const key of NAME_KEYS) {
    if (tool.fields.includes(key)) return key
  }
  return tool.fields[0] ?? ''
}

/**
 * A row's name.
 * @param row - one record.
 * @param index - where it sits, for rows with no name.
 * @param key - the field that is meant to name it.
 * @returns the text for the first column.
 */
function nameOf(row: unknown, index: number, key: string): string {
  if (typeof row !== 'object' || row === null) return text(row)
  const record = row as Record<string, unknown>
  const named = text(record[key])
  if (named !== '') return named
  for (const candidate of NAME_KEYS) {
    const other = text(record[candidate])
    if (other !== '') return other
  }
  return `row ${index + 1}`
}

/**
 * One cell, as text.
 * @param row - one record.
 * @param field - the field to read.
 * @returns the cell, with figures grouped and flags spelled out.
 */
function cellOf(row: unknown, field: string): string {
  if (typeof row !== 'object' || row === null) return ''
  const value = (row as Record<string, unknown>)[field]
  if (typeof value === 'boolean') return value ? 'done' : 'open'
  if (typeof value === 'number') return new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(value)
  return text(value)
}

/**
 * Whether a cell is a figure, so the column can align right.
 * @param row - one record.
 * @param field - the field to read.
 * @returns true when the organ stored a number there.
 */
function isFigure(row: unknown, field: string): boolean {
  if (typeof row !== 'object' || row === null) return false
  return typeof (row as Record<string, unknown>)[field] === 'number'
}

/**
 * The columns beside the name: the fields the organ declares, in its own order,
 * so a column does not appear and disappear as rows come and go.
 * @param tool - the table.
 * @returns the fields to draw, at most FIELD_LIMIT of them.
 */
function columnsOf(tool: OrganTool): readonly string[] {
  const named = nameKeyOf(tool)
  return tool.fields.filter(field => field !== named).slice(0, FIELD_LIMIT)
}

/**
 * What the page says while it has no rows.
 * @param status - what the source is doing.
 * @param reason - why it failed, when it failed.
 * @returns the sentence to show.
 */
function notice(status: string, reason: string): string {
  if (status === 'waiting') return 'The organ has not answered yet.'
  if (status === 'loading') return 'Reading the organ.'
  if (status === 'error') return `The organ would not answer (${reason}).`
  return 'Nothing stored here yet.'
}

/**
 * The count, and the money the organ totalled.
 * @param tool - the table.
 * @returns one line, naming each total by the field it came from.
 */
function summaryOf(tool: OrganTool): string {
  const rows = countText(tool.count, '1 record', 'records')
  const totals = Object.entries(tool.money)
  if (totals.length === 0) return rows
  const numbers = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 })
  const shown = totals.map(([field, amount]) => `${field} ${numbers.format(amount)}`)
  return `${rows} · ${shown.join(', ')}`
}

/**
 * The tool tables inside the source rows.
 * @param rows - what the source returned.
 * @returns the tables, ignoring anything that is not one.
 */
function asTools(rows: readonly unknown[]): readonly OrganTool[] {
  const tools: OrganTool[] = []
  for (const row of rows) {
    if (typeof row !== 'object' || row === null) continue
    const table = row as Partial<OrganTool>
    if (typeof table.name !== 'string' || !Array.isArray(table.records)) continue
    tools.push(table as OrganTool)
  }
  return tools
}

/** One tool, as a row you can open. */
function ToolRow({ tool, stored }: { readonly tool: RebarTool; readonly stored: OrganTool | undefined }) {
  return (
    <button
      type="button"
      className={css.door}
      onClick={() => { openPage({ kind: 'tool', tool: tool.name }) }}
    >
      <span className={css.doorText}>
        <span className={css.doorName}>{toolName(tool.name)}</span>
      </span>
      <span className={css.doorCount}>{stored === undefined ? '' : String(stored.count)}</span>
      <span className={css.doorArrow} aria-hidden="true">
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
          <path
            d="M3.5 1.5 7 5l-3.5 3.5"
            stroke="currentColor"
            strokeWidth="1.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
    </button>
  )
}

/** One table, drawn as the organ sent it. */
function Table({ tool }: { readonly tool: OrganTool }) {
  const nameKey = nameKeyOf(tool)
  const columns = columnsOf(tool)
  const figures = new Set(columns.filter(field => tool.records.some(row => isFigure(row, field))))
  return (
    <div className={css.tableWrap}>
      <table className={css.table}>
        <thead>
          <tr>
            <th className={css.th}>{nameKey === '' ? 'row' : nameKey}</th>
            {columns.map(field => (
              <th key={field} className={figures.has(field) ? `${css.th} ${css.num}` : `${css.th} ${css.tight}`}>
                {field}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {tool.records.map((record, index) => (
            <tr key={index}>
              <td className={`${css.td} ${css.tdMain}`}>{nameOf(record, index, nameKey)}</td>
              {columns.map(field => (
                <td
                  key={field}
                  className={figures.has(field) ? `${css.td} ${css.num}` : `${css.td} ${css.tight}`}
                >
                  {cellOf(record, field)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** Every table the organ keeps, grouped the way the work clusters. */
export function PagesTracked() {
  const records = useSource('records')
  const tools = useMemo(() => asTools(records.rows), [records.rows])
  const byName = useMemo(() => new Map(tools.map(tool => [tool.name, tool])), [tools])
  const total = tools.reduce((sum, tool) => sum + tool.count, 0)
  const listed = new Set(TOOL_GROUPS.flatMap(group => group.tools.map(tool => tool.name)))
  const extra = tools.filter(tool => !listed.has(tool.name))
  return (
    <div className={css.sheet}>
      <div className={css.pageHead}>
        <div>
          <h1 className={css.h1}>Tracked</h1>
          {records.status === 'ready' && (
            <p className={css.pageSub}>
              {countText(total, '1 record', 'records')} across {countText(tools.length, '1 tool', 'tools')}
            </p>
          )}
        </div>
      </div>
      {records.status !== 'ready' && (
        <p className={css.empty} data-state={records.status}>{notice(records.status, records.reason)}</p>
      )}
      {TOOL_GROUPS.map(group => (
        <section key={group.title} className={css.block}>
          <div className={css.blockHead}>
            <h2 className={css.h2}>{group.title}</h2>
          </div>
          <div className={css.panel}>
            {group.tools.map(tool => (
              <ToolRow key={tool.name} tool={tool} stored={byName.get(tool.name)} />
            ))}
          </div>
        </section>
      ))}
      {extra.length === 0 ? null : (
        <section className={css.block}>
          <div className={css.blockHead}>
            <h2 className={css.h2}>Also tracked</h2>
          </div>
          <div className={css.panel}>
            {extra.map(tool => (
              <ToolRow key={tool.name} tool={{ name: tool.name, fields: tool.fields, sample: '' }} stored={tool} />
            ))}
          </div>
        </section>
      )}
    </div>
  )
}

/** One tool's table, with the phrase that reaches it. */
export function PagesTrackedTool({ tool }: { readonly tool: string }) {
  const records = useSource('records')
  const stored = useMemo(
    () => asTools(records.rows).find(row => row.name === tool),
    [records.rows, tool],
  )
  const meta = useMemo(
    () => TOOL_GROUPS.flatMap(group => group.tools).find(entry => entry.name === tool),
    [tool],
  )
  const crumb = (
    <div className={css.crumb}>
      <button type="button" className={css.crumbLink} onClick={() => { openPage({ kind: 'tracked' }) }}>
        Tracked
      </button>
      <span aria-hidden="true">/</span>
      <span>{toolName(tool)}</span>
    </div>
  )
  if (stored === undefined) {
    return (
      <div className={css.sheet}>
        {crumb}
        <div className={css.pageHead}>
          <div><h1 className={css.h1}>{toolName(tool)}</h1></div>
        </div>
        <p className={css.empty} data-state={records.status === 'ready' ? 'empty' : records.status}>
          {notice(records.status, records.reason)}
        </p>
      </div>
    )
  }
  return (
    <div className={css.sheet}>
      {crumb}
      <div className={css.pageHead}>
        <div>
          <h1 className={css.h1}>{toolName(tool)}</h1>
          <p className={css.pageSub}>{summaryOf(stored)}</p>
        </div>
      </div>
      {meta === undefined ? null : <SayIt sample={meta.sample} />}
      {stored.records.length === 0
        ? <p className={css.empty} data-state="empty">Nothing stored here yet.</p>
        : <Table tool={stored} />}
    </div>
  )
}

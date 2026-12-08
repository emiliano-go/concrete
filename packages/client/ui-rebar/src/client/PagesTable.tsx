/**
 * The two blocks every tool page is made of: what the tool keeps, and what is
 * in it.
 *
 * Both are drawn from the archive the model serves, so a column heading and a
 * row can never disagree with the thing that produced them.
 */
import type { ToolData } from './pagesData.ts'
import { words } from './labels.ts'
import { fieldKind, money, rowLabel, toolFields } from './pagesData.ts'
import css from './Pages.module.css'

/** Fields whose number is money, so the cell can carry a currency. */
const MONEY_FIELDS = new Set(['amount', 'value', 'price', 'cost'])

/** How many columns to draw before the table stops being readable. */
const MAX_COLUMNS = 6

/**
 * The field that names a row.
 * @param tool - the tool whose rows are being drawn.
 * @returns the first naming field the tool actually uses.
 */
export function labelField(tool: ToolData): string {
  for (const key of ['title', 'item', 'value', 'name']) {
    if (tool.fields.includes(key)) return key
    for (const row of tool.records) {
      if (row[key] !== undefined) return key
    }
  }
  return tool.fields[0] ?? 'id'
}

/**
 * True when a column holds figures, so its heading lines up with its values.
 * @param tool - the tool whose rows are being drawn.
 * @param field - the column.
 * @returns whether the column is numeric.
 */
function numericColumn(tool: ToolData, field: string): boolean {
  const kind = fieldKind(tool, field)
  if (kind === 'money' || kind === 'number') return true
  return tool.records.some((row) => typeof row[field] === 'number')
}

/**
 * The columns worth drawing: the name first, then whatever has been filled in.
 * @param tool - the tool whose rows are being drawn.
 * @returns field names, in table order.
 */
export function columns(tool: ToolData): string[] {
  const declared = toolFields(tool, [])
  const name = labelField(tool)
  const filled = declared.filter((field) => {
    if (field === name || field === 'id') return false
    return tool.records.some((row) => {
      const value = row[field]
      return value !== undefined && value !== null && value !== ''
    })
  })
  return [name, ...filled].slice(0, MAX_COLUMNS)
}

/**
 * One cell, written the way the value wants to be read.
 * @param props - the field, its value and the tool that owns it.
 * @returns the cell contents.
 */
function Cell({ field, value }: { field: string; value: unknown }) {
  if (value === undefined || value === null || value === '') {
    return <span className={css.muted}>-</span>
  }
  if (typeof value === 'boolean') {
    return value
      ? <span className={css.done}>done</span>
      : <span className={css.open}>open</span>
  }
  if (typeof value === 'number') {
    return <>{MONEY_FIELDS.has(field) ? money(value) : String(value)}</>
  }
  return <>{String(value)}</>
}

/**
 * The tool's schema, with the kind taken from the values it holds.
 * @param props - the tool to describe.
 * @returns a table of field, kind and how many rows use it.
 */
export function FieldSchema({ tool }: { tool: ToolData }) {
  const fields = toolFields(tool, [])
  if (fields.length === 0) {
    return <p className={css.empty}>This tool declares no fields.</p>
  }
  return (
    <div className={css.tableWrap}>
      <table className={css.table}>
        <thead>
          <tr>
            <th className={css.th}>Field</th>
            <th className={css.th}>Holds</th>
            <th className={`${css.th} ${css.num}`}>Filled in</th>
          </tr>
        </thead>
        <tbody>
          {fields.map((field) => {
            const filled = tool.records.filter((row) => {
              const value = row[field]
              return value !== undefined && value !== null && value !== ''
            }).length
            return (
              <tr key={field}>
                <td className={`${css.td} ${css.tdMain}`}>{words(field)}</td>
                <td className={`${css.td} ${css.muted}`}>{words(fieldKind(tool, field))}</td>
                <td className={`${css.td} ${css.num} ${filled === 0 ? css.muted : ''}`}>
                  {tool.records.length === 0 ? '-' : `${filled} of ${tool.records.length}`}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

/**
 * Every stored row, newest last, in the tool's own fields.
 * @param props - the tool whose rows to draw.
 * @returns the records table, or the reason there is none.
 */
export function RecordTable({ tool }: { tool: ToolData }) {
  if (tool.records.length === 0) {
    return <p className={css.empty}>Nothing stored here yet.</p>
  }
  const heads = columns(tool)
  const name = labelField(tool)
  const rows = [...tool.records].reverse()
  return (
    <div className={css.tableWrap}>
      <table className={css.table}>
        <thead>
          <tr>
            {heads.map((field) => (
              <th
                key={field}
                className={numericColumn(tool, field) ? `${css.th} ${css.num}` : css.th}
              >
                {field}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={String(row.id ?? index)}>
              {heads.map((field) => (
                <td
                  key={field}
                  className={[
                    css.td,
                    numericColumn(tool, field) ? css.num : '',
                    field === name ? css.tdMain : '',
                  ].filter(Boolean).join(' ')}
                >
                  <Cell field={field} value={row[field]} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/**
 * One row drawn as text, for the all-records search.
 * @param tool - the tool whose row it is.
 * @param row - the row.
 * @returns a lowercase haystack of everything the row says.
 */
export function rowHaystack(tool: ToolData, row: Record<string, unknown>): string {
  const parts = [rowLabel(row)]
  for (const field of toolFields(tool, [])) parts.push(String(row[field] ?? ''))
  return parts.join(' ').toLowerCase()
}

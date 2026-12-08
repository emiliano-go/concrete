/**
 * A tool's records, said as lines.
 *
 * The table answers "which columns does this tool have". Nobody reads a
 * calendar that way. Each row here becomes one line: what the model wrote
 * down, when it happens, whether it is settled, what it is worth, and the
 * remaining fields beside it.
 */
import { money, type ToolData } from './pagesData.ts'
import { lineWhen, linesFor, type Line } from './shape.ts'
import css from './Pages.module.css'

/**
 * Everything on a line that is not its name or its money.
 * @param line - the line.
 * @returns the parts joined, ready to print, or ''.
 */
function metaFor(line: Line): string {
  const parts: string[] = []
  const when = lineWhen(line)
  if (when !== '') parts.push(when)
  if (line.settled !== null) parts.push(line.settled ? 'Done' : 'Open')
  for (const extra of line.rest) parts.push(extra)
  return parts.join(' · ')
}

/**
 * Every stored row of a tool, in the order the tool's own subject implies.
 * @param props - the tool whose rows to draw.
 * @returns the lines, or the reason there are none.
 */
export function RecordLines({ tool }: { tool: ToolData }) {
  const lines = linesFor(tool)
  if (lines.length === 0) {
    return <p className={css.empty}>Nothing stored here yet.</p>
  }
  return (
    <ul className={css.lines}>
      {lines.map((line) => {
        const amount = line.amount === null ? '' : money(line.amount)
        const meta = metaFor(line)
        const done = line.settled === true ? 'yes' : 'no'
        return (
          <li key={line.key} className={css.line} data-done={done}>
            <span className={css.lineMain}>{line.label}</span>
            <span className={css.lineMeta}>{meta}</span>
            <span className={css.lineAmount}>{amount}</span>
          </li>
        )
      })}
    </ul>
  )
}

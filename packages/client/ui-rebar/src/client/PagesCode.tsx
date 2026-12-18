/**
 * One code tool's page: what it answers, what it takes, and what it is worse at.
 *
 * The same page the math tools get, for the same reason: a reader arriving here
 * wants to know whether to call it at all, so the arguments and the honest
 * comparison with its neighbours carry the page rather than a restatement of
 * the tool's name.
 */
import { CODE_GROUP_TITLE, type CodeTool } from './codeTools.ts'
import { words } from './labels.ts'
import { openPage } from './pagesRoute.ts'
import { SayIt } from './SayIt.tsx'
import css from './Pages.module.css'

/**
 * One code tool, in full.
 * @param props - the catalogue entry for the tool the route names.
 * @returns the tool page.
 */
export function PagesCode({ tool }: { tool: CodeTool }) {
  return (
    <div className={css.sheet}>
      <div className={css.crumb}>
        <button
          type="button"
          className={css.crumbLink}
          onClick={() => { openPage({ kind: 'hub' }) }}
        >
          Today
        </button>
        <span aria-hidden="true">/</span>
        <span>{CODE_GROUP_TITLE}</span>
      </div>

      <div className={css.pageHead}>
        <div>
          <h1 className={css.h1}>{words(tool.name)}</h1>
          <p className={css.pageSub}>Arguments, contract, and behaviour of this code tool.</p>
        </div>
      </div>

      <SayIt sample={tool.example} />

      <h2 className={css.h2}>Arguments</h2>
      {tool.args.length === 0 ? (
        <p className={css.hint}>It takes no arguments.</p>
      ) : (
        <div className={css.tableWrap}>
          <table className={css.table}>
            <thead>
              <tr>
                <th className={css.th}>argument</th>
                <th className={css.th}>when</th>
                <th className={css.th}>what it carries</th>
              </tr>
            </thead>
            <tbody>
              {tool.args.map(arg => (
                <tr key={arg.name}>
                  <td className={`${css.td} ${css.tdMain}`}>{arg.name}</td>
                  <td className={css.td}>{arg.required ? 'required' : 'optional'}</td>
                  <td className={css.td}>{arg.summary}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h2 className={css.h2}>What it does</h2>
      <p className={css.body}>{tool.body}</p>
    </div>
  )
}

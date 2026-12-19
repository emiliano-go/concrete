/**
 * The steps fieldset: one row per tool call, in the order they are listed.
 *
 * Rows are reorderable and removable, and a row's arguments are edited as JSON
 * because that is exactly what the engine stores: a form that flattened them
 * into guessed fields would silently drop the ones it did not know. A bad
 * argument box is named under the box, not swallowed until save.
 */
import { useId } from 'react'
import { parseArgs, type StepDraft } from './pipelineDraft.ts'
import css from './PipelineForm.module.css'

/** What the editor needs from its owner. */
export interface StepEditorProps {
  readonly steps: readonly StepDraft[]
  readonly tools: readonly string[]
  readonly onChange: (index: number, patch: Partial<Omit<StepDraft, 'key'>>) => void
  readonly onMove: (index: number, delta: number) => void
  readonly onRemove: (index: number) => void
  readonly onAdd: () => void
  readonly disabled: boolean
}

/**
 * The whole step list.
 * @param props - rows, tools and the edits the owner applies.
 * @returns the fieldset.
 */
export function StepEditor(props: StepEditorProps) {
  const { steps, tools, onChange, onMove, onRemove, onAdd, disabled } = props
  const toolsId = useId()
  return (
    <fieldset className={css.group} disabled={disabled}>
      <legend className={css.legend}>Steps</legend>
      <p className={css.help}>
        Each step is one tool call. A later step can use an earlier result with
        {' ${s1}'} and must list that step under “Depends on”.
      </p>
      {steps.length === 0
        ? <p className={css.empty}>No steps yet. Add one to make a pipeline.</p>
        : (
          <ol className={css.steps}>
            {steps.map((step, index) => {
              const parsed = parseArgs(step.args)
              const label = `Step ${String(index + 1)}`
              const problemId = `${toolsId}-args-${String(index)}`
              return (
                <li key={step.key} className={css.step}>
                  <div className={css.stepHead}>
                    <h4 className={css.stepTitle}>
                      {label} <code className={css.code}>{step.id || '?'}</code>
                    </h4>
                    <div className={css.stepButtons}>
                      <button type="button" className={css.small} disabled={index === 0}
                        aria-label={`Move ${label} up`} onClick={() => { onMove(index, -1) }}>↑</button>
                      <button type="button" className={css.small}
                        disabled={index === steps.length - 1}
                        aria-label={`Move ${label} down`} onClick={() => { onMove(index, 1) }}>↓</button>
                      <button type="button" className={css.small}
                        aria-label={`Remove ${label}`} onClick={() => { onRemove(index) }}>Remove</button>
                    </div>
                  </div>
                  <div className={css.two}>
                    <label className={css.field}>
                      <span className={css.fieldLabel}>Tool</span>
                      <input className={css.input} list={toolsId} value={step.tool}
                        placeholder="shopping"
                        onChange={(event) => { onChange(index, { tool: event.target.value }) }} />
                    </label>
                    <label className={css.field}>
                      <span className={css.fieldLabel}>Action</span>
                      <input className={css.input} value={step.action}
                        placeholder="create"
                        onChange={(event) => { onChange(index, { action: event.target.value }) }} />
                    </label>
                  </div>
                  <label className={css.field}>
                    <span className={css.fieldLabel}>Arguments (JSON object)</span>
                    <textarea className={css.textarea} rows={3} value={step.args}
                      aria-invalid={parsed.problem === undefined ? undefined : true}
                      aria-describedby={parsed.problem === undefined ? undefined : problemId}
                      onChange={(event) => { onChange(index, { args: event.target.value }) }} />
                  </label>
                  {parsed.problem === undefined
                    ? null
                    : <p className={css.fieldError} id={problemId}>{parsed.problem}</p>}
                  <label className={css.field}>
                    <span className={css.fieldLabel}>Depends on (step ids, comma separated)</span>
                    <input className={css.input} value={step.dependsOn}
                      placeholder={index === 0 ? '' : 's1'}
                      onChange={(event) => { onChange(index, { dependsOn: event.target.value }) }} />
                  </label>
                </li>
              )
            })}
          </ol>
        )}
      <div>
        <button type="button" className={css.secondary} onClick={onAdd}>
          Add step
        </button>
      </div>
      <datalist id={toolsId}>
        {tools.map(tool => <option key={tool} value={tool} />)}
      </datalist>
    </fieldset>
  )
}

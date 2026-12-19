/**
 * The optional schedule controls.
 *
 * The engine accepts a daily, weekly or interval wall time, or a five-field
 * cron, always with an explicit IANA zone. The form shows only the fields the
 * chosen shape uses, so an interval cannot carry a stray weekday and a cron
 * cannot look like it has an "at" time.
 */
import { localZone, WEEKDAYS, type ScheduleFields } from './pipelineDraft.ts'
import css from './PipelineForm.module.css'

/** What the schedule section needs from its owner. */
export interface ScheduleFieldsProps {
  readonly fields: ScheduleFields
  readonly onChange: (patch: Partial<ScheduleFields>) => void
  readonly disabled: boolean
}

/**
 * The schedule fieldset.
 * @param props - fields and the edit to apply.
 * @returns the fieldset.
 */
export function ScheduleFields(props: ScheduleFieldsProps) {
  const { fields, onChange, disabled } = props
  return (
    <fieldset className={css.group} disabled={disabled}>
      <legend className={css.legend}>Schedule (optional)</legend>
      <label className={css.check}>
        <input type="checkbox" checked={fields.enabled}
          onChange={(event) => { onChange({ enabled: event.target.checked }) }} />
        <span>Run this pipeline on a schedule</span>
      </label>
      {fields.enabled
        ? (
          <>
            <p className={css.help}>
              A scheduled run follows the proactive mode: prepare only checks it,
              act runs it. Pause it from the builder or the Proactive page.
            </p>
            <div className={css.two}>
              <label className={css.field}>
                <span className={css.fieldLabel}>Repeat</span>
                <select className={css.input} value={fields.kind}
                  onChange={(event) => {
                    const kind = event.target.value as ScheduleFields['kind']
                    onChange({ kind })
                  }}>
                  <option value="day">Every day</option>
                  <option value="week">Every week</option>
                  <option value="interval_hours">Every few hours</option>
                  <option value="cron">Cron expression</option>
                </select>
              </label>
              <label className={css.field}>
                <span className={css.fieldLabel}>Timezone (IANA)</span>
                <input className={css.input} value={fields.timezone}
                  placeholder="America/Montevideo"
                  onChange={(event) => { onChange({ timezone: event.target.value }) }} />
              </label>
            </div>
            <div>
              <button type="button" className={css.link}
                onClick={() => { onChange({ timezone: localZone() }) }}>
                Use this browser’s timezone ({localZone()})
              </button>
            </div>
            {fields.kind === 'cron'
              ? (
                <label className={css.field}>
                  <span className={css.fieldLabel}>Cron (minute hour day month weekday)</span>
                  <input className={css.input} value={fields.cron}
                    placeholder="0 9 * * 1"
                    onChange={(event) => { onChange({ cron: event.target.value }) }} />
                </label>
              )
              : fields.kind === 'interval_hours'
                ? (
                  <label className={css.field}>
                    <span className={css.fieldLabel}>Hours between runs</span>
                    <input className={css.input} type="number" min="0.25" step="0.25"
                      value={fields.hours}
                      onChange={(event) => { onChange({ hours: event.target.value }) }} />
                  </label>
                )
                : (
                  <div className={css.two}>
                    <label className={css.field}>
                      <span className={css.fieldLabel}>At</span>
                      <input className={css.input} type="time" value={fields.at}
                        onChange={(event) => { onChange({ at: event.target.value }) }} />
                    </label>
                    {fields.kind === 'week'
                      ? (
                        <label className={css.field}>
                          <span className={css.fieldLabel}>Weekday</span>
                          <select className={css.input} value={fields.weekday}
                            onChange={(event) => { onChange({ weekday: event.target.value }) }}>
                            {WEEKDAYS.map(day => (
                              <option key={day} value={day}>
                                {day.charAt(0).toUpperCase() + day.slice(1)}
                              </option>
                            ))}
                          </select>
                        </label>
                      )
                      : null}
                  </div>
                )}
          </>
        )
        : null}
    </fieldset>
  )
}

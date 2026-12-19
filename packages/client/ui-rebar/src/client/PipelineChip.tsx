/**
 * The pipeline mode switch in the composer's control row.
 *
 * It is one preference, shared with the builder the dock renders: turning it
 * on mounts the builder above the input and turning it off returns the chat to
 * exactly what it was. The switch never submits a turn, so flipping it cannot
 * post a message or wait on a model.
 */
import { usePref } from './prefs.ts'
import { PIPELINE_MODE } from './prefs.ts'
import css from './PipelineChip.module.css'

/**
 * Toggle the pipeline builder from the composer.
 * @returns the switch chip.
 */
export function PipelineChip() {
  const [on, setOn] = usePref(PIPELINE_MODE, false)
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label="Pipeline builder"
      title={on
        ? 'Pipeline builder: on - the composer above the input creates, previews and runs a pipeline'
        : 'Pipeline builder: off - the composer is ordinary chat'}
      className={on ? `${css.chip} ${css.chipOn}` : css.chip}
      onClick={() => { setOn(!on) }}
    >
      <span className={css.label}>Pipeline</span>
      <span className={on ? `${css.track} ${css.trackOn}` : css.track} aria-hidden>
        <span className={on ? `${css.knob} ${css.knobOn}` : css.knob} />
      </span>
    </button>
  )
}

/** Assistant reasoning disclosure, independent of Tool-call presentation. */
import { memo, useCallback, useMemo, useState } from 'react'
import { DisclosureRow, IconThinkOutlineRegular, TextShimmer } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsRenderSlots } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { ChatViewSlotProps, UseDisclosure, UsePresentation } from '../contract/slots.ts'
import { reasoningText } from '../reasoning-text.ts'
import a11yCss from './accessibility.module.css'
import css from './ReasoningRow.module.css'

const THINK_ICON = <IconThinkOutlineRegular size={14} />

function firstLine(text: string): string {
  const newline = text.indexOf('\n')
  return newline === -1 ? text : text.slice(0, newline)
}

function latestCompletedParagraphFirstLine(text: string): string {
  let summary = ''
  let paragraphStart = 0
  const separator = /\r?\n(?:[\t ]*\r?\n)+/g
  while (true) {
    const nextParagraph = separator.exec(text)
    const paragraphEnd = nextParagraph === null ? text.length
      : nextParagraph.index + nextParagraph[0].indexOf('\n')
    const newline = text.indexOf('\n', paragraphStart)
    if (newline !== -1 && newline <= paragraphEnd) {
      const candidate = text.slice(paragraphStart, newline).trim()
      if (candidate !== '') summary = candidate
    }
    if (nextParagraph === null) return summary
    paragraphStart = nextParagraph.index + nextParagraph[0].length
  }
}

/**
 * Render one assistant reasoning block open by default: the trace is content,
 * not a peek, so it is visible without a click and only the reader's own toggle
 * closes it. The collapsed summary omits double-asterisk markers; the open body
 * renders the complete Markdown with secondary typography. A streaming preview
 * advances when a paragraph's first line completes. Mode changes toggle CSS
 * display without unmounting collapsed summaries. The Body Slot receives both
 * original and display-ready text.
 * @param props.text - complete or streaming reasoning text.
 * @param props.running - whether this block is the streaming tail.
 * @param props.usePresentation - live display-policy selector for this reasoning row.
 * @param props.useDisclosure - independent disclosure state; the row starts
 *   open, so its enclosing-Turn reset never hides a trace the reader was shown.
 * @param props.renderSlot - framework renderer for the standard reasoning Body Slot.
 * @param props.t - conversation locale seat for the disclosure and running status.
 * @returns the reasoning disclosure.
 */
export const ReasoningRow = memo(function ReasoningRow({
  text: rawText, running, textInteractionSource = false, usePresentation, useDisclosure, renderSlot, t,
}: {
  text: string
  running: boolean
  textInteractionSource?: boolean
  useDisclosure: UseDisclosure
  usePresentation: UsePresentation
  t: ChatViewSlotProps['t']
} & Pick<PropsRenderSlots<'conversation.chat.reasoning.body'>, 'renderSlot'>) {
  // The shared hook keeps its bookkeeping (and any enclosing-Turn reset), but
  // this row owns its visible state: it starts open, and a reset must not fold
  // a trace back behind a click.
  const { toggle: toggleShared } = useDisclosure()
  const [expanded, setExpanded] = useState(true)
  const toggle = useCallback(() => {
    setExpanded(open => !open)
    toggleShared()
  }, [toggleShared])
  const { text, hidden } = useMemo(() => {
    const text = reasoningText(rawText)
    return { text, hidden: text !== rawText && text.trim() === '' }
  }, [rawText])
  const summaryText = running ? latestCompletedParagraphFirstLine(text) : firstLine(text)
  const summary = useMemo(() => summaryText.replaceAll('**', ''), [summaryText])
  // A running row always previews: even an unfinished first line (or none at
  // all) keeps the working dots visible, in every display mode.
  const preview = usePresentation(policy => !expanded
    && (running || (summary !== '' && policy.settledReasoningPreview)))
  const collapsedContent = useMemo(() => (
    <>
      {summary === '' ? undefined : <span className={css.separator} data-shimmer-decoration aria-hidden />}
      <span className={css.summary} data-streaming={running || undefined} data-empty={summary === '' || undefined}>
        <span className={css.summaryText}>
          <TextShimmer>{summary}</TextShimmer>
        </span>
      </span>
      {running ? <WorkingDots /> : undefined}
    </>
  ), [running, summary])
  const body = useMemo(
    () => expanded ? renderSlot('conversation.chat.reasoning.body', { rawText, text, running }) : undefined,
    [expanded, renderSlot, running, rawText, text],
  )
  // An open row whose body slot draws nothing keeps its one-line summary
  // instead of going blank; a normal body owns the text and the summary folds.
  const emptyBody = expanded && (body === null || body === undefined || body === false || body === '')
  const content = useMemo(() => expanded ? (
    <div className={css.thinkBody} data-text-interaction-source={textInteractionSource && !running ? '' : undefined}>
      {body}
    </div>
  ) : undefined, [body, expanded, textInteractionSource, running])

  if (hidden) return null

  return (
    <div
      className={css.root}
      data-variant="think"
      data-state={running ? 'running' : 'ok'}
      data-expanded={expanded || undefined}
      data-preview={preview || emptyBody || undefined}
    >
      {running && <span className={a11yCss.visuallyHidden}>{t('row.running')}</span>}
      <DisclosureRow
        rowClassName={css.row}
        leadingClassName={css.leading}
        titleClassName={css.title}
        icon={THINK_ICON}
        title={t('message.think')}
        running={running}
        open={expanded}
        expandable
        expandOnRowClick
        keepContentWhenOpen={emptyBody}
        onToggle={toggle}
        collapsedContent={collapsedContent}
      >
        {content}
      </DisclosureRow>
    </div>
  )
})

/** Three breathing dots: the row's turn is still working. */
function WorkingDots() {
  return (
    <span className={css.workingDots} data-working aria-hidden>
      <span className={css.workingDot} />
      <span className={css.workingDot} />
      <span className={css.workingDot} />
    </span>
  )
}

const NOOP = (): void => {}

/**
 * The Think row before any reasoning text exists: the same header shape and
 * shimmer, with the working dots where a summary would be. It is not
 * expandable because there is nothing to disclose yet, and it disappears when
 * the first reasoning block arrives.
 * @param props.t - conversation locale seat for the title and running status.
 * @returns the waiting reasoning row.
 */
export const ThinkingRow = memo(function ThinkingRow({ t }: { t: ChatViewSlotProps['t'] }) {
  return (
    <div className={css.root} data-variant="think" data-state="running" data-waiting>
      <span className={a11yCss.visuallyHidden}>{t('row.running')}</span>
      <DisclosureRow
        rowClassName={css.row}
        leadingClassName={css.leading}
        titleClassName={css.title}
        icon={THINK_ICON}
        title={t('message.think')}
        running
        open={false}
        expandable={false}
        onToggle={NOOP}
        collapsedContent={<WorkingDots />}
      />
    </div>
  )
})

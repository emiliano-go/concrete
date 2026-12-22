/**
 * Honest Abstention Card: replaces cold machine refusal codes (`no_value`,
 * `tool_ambiguous`, `no_tool`, `contradiction`) with a calm, human-readable
 * explanation and 1-click recovery actions.
 */
import { memo } from 'react'
import css from './RebarAbstainCard.module.css'

/** Built-in 1-click recovery action identifiers, extensible by callers. */
export type AbstainActionId = 'search_web' | 'inspect_workspace' | 'handoff_model' | (string & {})

/** One recovery action button shown on an abstention card. */
export interface RebarAbstainAction {
  readonly id: AbstainActionId
  readonly label: string
  readonly detail?: string | undefined
  readonly emphasis?: 'default' | 'primary' | undefined
}

/** Props for {@link RebarAbstainCard}. */
export interface RebarAbstainCardProps {
  /** Machine abstention code (e.g. `no_value`, `tool_ambiguous`, `no_tool`, `contradiction`). */
  readonly code?: string | undefined
  /** Optional custom heading; overrides the human-readable default for `code`. */
  readonly title?: string | undefined
  /** Optional custom explanation; overrides the default explanation for `code`. */
  readonly reason?: string | undefined
  /** Recovery actions to offer. Defaults to {@link DEFAULT_ABSTAIN_ACTIONS}. */
  readonly actions?: readonly RebarAbstainAction[] | undefined
  /** Invoked when the user clicks a recovery action button. */
  readonly onAction?: ((action: RebarAbstainAction) => void) | undefined
  /** Disables action buttons while a recovery flow is running or unavailable. */
  readonly disabled?: boolean | undefined
  /** Optional extra class name for layout composition. */
  readonly className?: string | undefined
}

/** Standard 1-click recovery options offered when local grounding abstains. */
export const DEFAULT_ABSTAIN_ACTIONS: readonly RebarAbstainAction[] = [
  {
    id: 'search_web',
    label: 'Search the web',
    detail: 'Look up current sources online',
  },
  {
    id: 'inspect_workspace',
    label: 'Inspect workspace',
    detail: 'Browse local files and tracked records',
  },
  {
    id: 'handoff_model',
    label: 'Hand off to large model',
    detail: 'Send this question to a generative model',
    emphasis: 'primary',
  },
]

/** Map a machine abstention code to calm, human-readable copy. */
export function describeAbstention(
  code?: string,
  title?: string,
  reason?: string,
): { readonly title: string; readonly reason: string; readonly severity: 'warn' | 'stop' } {
  const normalized = code?.trim().toLowerCase()
  let defaultTitle = 'Not found in your files'
  let defaultReason = 'Rebar could not verify a grounded answer from your local workspace.'
  let severity: 'warn' | 'stop' = 'warn'

  if (normalized === 'no_value' || normalized === 'not_found' || normalized === 'no_match') {
    defaultTitle = 'Not found in your files'
    defaultReason = 'Rebar checked your local workspace and found no direct match to quote.'
  } else if (normalized === 'tool_ambiguous' || normalized === 'ambiguous') {
    defaultTitle = 'Multiple tools could handle this'
    defaultReason = 'Rebar paused instead of guessing which tool or record you meant.'
  } else if (normalized === 'no_tool') {
    defaultTitle = 'No local tool matches this request'
    defaultReason = 'This request falls outside the local tools currently available.'
  } else if (normalized === 'contradiction') {
    defaultTitle = 'Answer withheld — source conflict'
    defaultReason = 'The candidate answer contradicted the retrieved evidence, so Rebar blocked it.'
    severity = 'stop'
  }

  return {
    title: title !== undefined && title.trim() !== '' ? title : defaultTitle,
    reason: reason !== undefined && reason.trim() !== '' ? reason : defaultReason,
    severity,
  }
}

export const RebarAbstainCard = memo(function RebarAbstainCard({
  code,
  title,
  reason,
  actions = DEFAULT_ABSTAIN_ACTIONS,
  onAction,
  disabled = false,
  className,
}: RebarAbstainCardProps) {
  const copy = describeAbstention(code, title, reason)
  const rootClass = className === undefined || className === '' ? css.card : `${css.card} ${className}`

  return (
    <section
      className={rootClass}
      data-rebar-abstain-card
      data-abstain-code={code}
      aria-label={copy.title}
    >
      <div className={css.header}>
        <span
          className={copy.severity === 'stop' ? `${css.indicator} ${css.indicatorStop}` : css.indicator}
          aria-hidden
        />
        <h3 className={css.title}>{copy.title}</h3>
      </div>
      <p className={css.reason}>{copy.reason}</p>
      {actions.length === 0 ? null : (
        <div className={css.actions} data-rebar-abstain-actions>
          {actions.map(action => (
            <button
              key={action.id}
              type="button"
              className={
                action.emphasis === 'primary'
                  ? `${css.actionButton} ${css.actionPrimary}`
                  : css.actionButton
              }
              data-abstain-action={action.id}
              title={action.detail}
              disabled={disabled || onAction === undefined}
              onClick={() => { onAction?.(action) }}
            >
              {action.label}
            </button>
          ))}
        </div>
      )}
    </section>
  )
})

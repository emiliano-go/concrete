// The composer remains in ConversationRoot so switching out of the blank-draft
// phase does not remount its textarea.

import type { ReactNode, Ref } from 'react'
import {
  IconChevronDownOutlineRegular, IconFolderCloseRegular, IconFolderOpenRegular,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import { workspaceTitleOf } from '@deepseek-ai/dsh-util-workspace-path'
import type { ConversationContentProps } from '../contract/slots.ts'
import css from './HeroShell.module.css'

/** The owner's locale seat type, passed to hero chrome as a plain prop. */
type HeroTranslate = ConversationContentProps['t']

/**
 * Basename label for the workspace chip (the shared derivation);
 * separator-only paths echo the raw cwd.
 * @param cwd - workspace directory path (non-empty).
 * @returns chip label.
 */
export function workspaceLabel(cwd: string): string {
  const base = workspaceTitleOf(cwd)
  return base !== '' ? base : cwd
}

/**
 * The workspace chip (folder + label + chevron), always interactive: before
 * the first message the workspace stays switchable — picking another one
 * moves the New Session flow to that workspace's blank session. Without a
 * label the chip renders its placeholder state: closed folder + the
 * "Choose workspace" call to action.
 * @param props.label - chip label (see {@link workspaceLabel}); omitted → placeholder.
 * @param props.menuOpen - menu expansion echo.
 * @param props.onClick - menu toggle.
 * @returns the chip button element.
 */
export function WorkspaceChip({ buttonRef, label, menuOpen = false, onClick, t }: {
  buttonRef?: Ref<HTMLButtonElement>
  label?: string | undefined
  menuOpen?: boolean
  onClick?: () => void
  t: HeroTranslate
}) {
  return (
    <button
      ref={buttonRef}
      type="button"
      className={css.workspace}
      aria-label={t('hero.chooseWorkspace')}
      aria-haspopup="menu"
      aria-expanded={menuOpen}
      onClick={onClick}
    >
      {label === undefined
        ? <IconFolderCloseRegular className={css.folder} size={16} />
        : <IconFolderOpenRegular className={css.folder} size={16} />}
      <span className={css.workspaceLabel}>{label ?? t('hero.chooseWorkspace')}</span>
      <IconChevronDownOutlineRegular className={css.chevron} size={12} />
    </button>
  )
}

/** Hero chrome props. The workspace row rides the InputBar accessory hole, not here. */
export interface HeroShellProps {
  /** The owner's locale seat, passed down as a plain prop. */
  t: HeroTranslate
  /** Authorized renderer for the hero brand-mark slot. */
  renderSlot: ConversationContentProps['renderSlot']
  /** Text shown instead of the default headline and preview badge. */
  headline?: string | undefined
  /** Overlay content after the stack (modals). */
  children?: ReactNode
}

/** Fallback Concrete geometric mark (reinforced by Rebar) when no brand slot occupant is mounted. */
function FallbackBrandMark() {
  return (
    <svg className={css.fish} width={34} height={34} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="2.5" y="2.5" width="19" height="19" rx="5" stroke="currentColor" strokeWidth="1.75" />
      <path d="M8 16.5V7.5h4.25a2.75 2.75 0 0 1 0 5.5H8m3.75 0 3.75 3.5" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

/**
 * Render the hero chrome (headline and tagline; no composer, no workspace row).
 * @param props - see {@link HeroShellProps}.
 * @returns the centered hero element tree.
 */
export function HeroShell({ t, renderSlot, headline, children }: HeroShellProps) {
  return (
    <div className={css.root}>
      <div className={css.stack}>
        <div className={css.headline}>
          <span className={css.fishHitbox}>
            {renderSlot('conversation.hero.brand.mark', { size: 34 }, {
              fallback: <FallbackBrandMark />,
            })}
          </span>
          <span className={css.titleGroup}>
            {/* Own element: keeps the headline text addressable apart from the badge. */}
            <span>{headline ?? t('hero.headline')}</span>
            {headline === undefined && <span className={css.previewBadge}>{t('hero.preview')}</span>}
          </span>
        </div>
        {headline === undefined && <p className={css.tagline}>{t('hero.tagline')}</p>}
        <div className={css.body}>
          {/* The composer remains mounted outside this component. */}
        </div>
      </div>
      {children}
    </div>
  )
}

const STARTER_PROMPT_KEYS = ['hero.prompt.1', 'hero.prompt.2', 'hero.prompt.3', 'hero.prompt.4'] as const

/**
 * Everyday Concrete starter prompt chips shown below the hero composer.
 * @param props - Locale translator, disabled state, and selection callback.
 * @returns clickable prompt chips.
 */
export function HeroStarterPrompts({ t, disabled, onSelect }: {
  t: HeroTranslate
  disabled?: boolean | undefined
  onSelect?: ((prompt: string) => void) | undefined
}) {
  return (
    <div className={css.starterPrompts}>
      {STARTER_PROMPT_KEYS.map((key) => {
        const text = t(key)
        return (
          <button
            key={key}
            type="button"
            className={css.starterChip}
            disabled={disabled}
            onClick={() => { onSelect?.(text) }}
          >
            {text}
          </button>
        )
      })}
    </div>
  )
}

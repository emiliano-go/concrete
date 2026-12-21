/** English chrome for the shared diff card, used by the Rebar rows that draw one. */
import type { DiffBlockLabels } from '@deepseek-ai/dsh-client-ui-primitives/client'

/**
 * Labels for a Rebar diff surface. These rows carry no locale seat of their
 * own, so the copy is English; a localized wrapper supplies its own labels
 * through the same primitive props.
 */
export const REBAR_DIFF_LABELS: DiffBlockLabels = {
  codeLabel: 'Diff',
  wrapLabel: 'Wrap lines',
  unwrapLabel: 'Unwrap lines',
  copy: 'Copy',
  copied: 'Copied',
  collapseAria: 'Collapse the diff',
  expandAria: hidden => `Show ${hidden} more diff lines`,
  collapse: 'Collapse',
  expand: hidden => `Show ${hidden} more diff lines`,
}

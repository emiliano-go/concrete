import type { SidebarBrandMarkOwnerProps } from '@deepseek-ai/dsh-client-ui-sidebar/client'

/**
 * Render the Rebar mark with the presentation requested by its host surface.
 * @param props - Host-supplied mark presentation.
 * @returns the Rebar mark.
 */
export function OfficialBrandMark({ size }: SidebarBrandMarkOwnerProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <text x="12" y="17" textAnchor="middle" fontSize="16" fontWeight="700" fill="currentColor">R</text>
    </svg>
  )
}

/**
 * Render the Rebar name without its independently slotted mark.
 * @returns the Rebar name.
 */
export function OfficialBrandName() {
  return <span>Rebar</span>
}

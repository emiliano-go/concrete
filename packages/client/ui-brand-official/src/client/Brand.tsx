import type { SidebarBrandMarkOwnerProps } from '@deepseek-ai/dsh-client-ui-sidebar/client'

/**
 * Render the Concrete mark (reinforced by Rebar) with the presentation requested by its host surface.
 * @param props - Host-supplied mark presentation.
 * @returns the Concrete mark.
 */
export function OfficialBrandMark({ size }: SidebarBrandMarkOwnerProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="2.5" y="2.5" width="19" height="19" rx="5" stroke="currentColor" strokeWidth="1.75" />
      <path d="M8 16.5V7.5h4.25a2.75 2.75 0 0 1 0 5.5H8m3.75 0 3.75 3.5" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

/**
 * Render the Concrete name without its independently slotted mark.
 * @returns the Concrete name.
 */
export function OfficialBrandName() {
  return <span>Concrete</span>
}

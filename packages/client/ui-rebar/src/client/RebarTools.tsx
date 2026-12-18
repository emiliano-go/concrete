/**
 * The model's whole toolset, reachable from the composer.
 *
 * Fifteen tools ship in `tools_registry.json`, and nothing in the chat surface
 * says so: a capability the reader cannot see is one they never reach for. This
 * puts the shipped list one click away, grouped by the work it clusters into,
 * each row carrying a request the model already routes and the fields it keeps.
 *
 * Picking a row fills the editor and stops there. It does not submit: a menu
 * that writes a shopping item into someone's list because they were browsing is
 * a menu nobody opens twice.
 *
 * Rebar is language first, so this is opt-in. The composer draws the chip only
 * after someone turns it on from the page layer; a request typed plainly needs
 * it no more than it needs a form, and the whole toolset is already listed
 * under Pages.
 */
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
// Type-only: pulls the ui-conversation SlotMap merge for the input.left seat
// and the `inputActions` it shares.
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
// The panel is a menu, so it wears the shared material every other menu wears.
import { MenuSurface } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { toolName } from './labels.ts'
import { TOOL_PICKER, usePref } from './prefs.ts'
import { TOOL_COUNT, TOOL_GROUPS } from './tools.ts'
import css from './RebarTools.module.css'

/** Full props of the composer tool picker. */
export type RebarToolsProps = PropsRuntime<'conversation.input.left'>

/**
 * Offer every shipped tool, one click from the editor.
 * @param props - the session's stable input actions.
 * @returns the tools chip and its panel.
 */
export function RebarTools({ inputActions }: RebarToolsProps) {
  // Off unless this browser has asked for it, which is the default everywhere.
  const [shown] = usePref(TOOL_PICKER, false)
  const [open, setOpen] = useState(false)
  const [spot, setSpot] = useState<{ left: number; bottom: number } | null>(null)
  const box = useRef<HTMLDivElement | null>(null)
  const trigger = useRef<HTMLButtonElement | null>(null)
  const menu = useRef<HTMLDivElement | null>(null)
  const menuId = useId()

  // The panel is fixed to the viewport and measured from the chip, because the
  // composer row scrolls and would otherwise cut the bottom of it off.
  useEffect(() => {
    if (!open || box.current === null) return
    const rect = box.current.getBoundingClientRect()
    setSpot({
      left: Math.max(8, rect.left),
      bottom: window.innerHeight - rect.top + 8,
    })
  }, [open])

  // A panel that opens over the transcript has to close the two ways people
  // expect, or it becomes a thing in the way of the message underneath it.
  useEffect(() => {
    if (!open) return undefined
    const onDown = (event: MouseEvent): void => {
      if (box.current === null) return
      if (event.target instanceof Node && !box.current.contains(event.target)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      setOpen(false)
      // Escape returns the reader to the control that opened the panel.
      trigger.current?.focus()
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  // Opening moves focus into the menu, so the arrow keys and Enter reach the
  // rows without a Tab through the rest of the composer first.
  useEffect(() => {
    if (!open || spot === null) return
    menu.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
  }, [open, spot])

  // A menu is one Tab stop: the arrow keys, Home and End move between rows.
  const onMenuKey = useCallback((event: ReactKeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])
    if (items.length === 0) return
    const at = items.indexOf(document.activeElement as HTMLElement)
    let next: number | undefined
    if (event.key === 'ArrowDown') next = (at + 1) % items.length
    else if (event.key === 'ArrowUp') next = (at - 1 + items.length) % items.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = items.length - 1
    if (next === undefined) return
    event.preventDefault()
    items[next]?.focus()
  }, [])

  const pick = useCallback((sample: string) => {
    setOpen(false)
    trigger.current?.focus()
    if (inputActions === undefined) return
    inputActions.setDraft(sample)
  }, [inputActions])

  // Opt-in: with the picker off there is nothing to draw, and every shipped tool
  // is still one click away under Pages.
  if (!shown) return null

  return (
    <div className={css.wrap} ref={box}>
      <button
        type="button"
        ref={trigger}
        className={open ? `${css.chip} ${css.chipOpen}` : css.chip}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-controls={open ? menuId : undefined}
        aria-label={`Tools, ${TOOL_COUNT} available`}
        title={`All ${TOOL_COUNT} things the model can keep track of`}
        onClick={() => { setOpen(v => !v) }}
      >
        <span className={open ? `${css.dot} ${css.dotOn}` : css.dot} aria-hidden />
        Tools
      </button>
      {open && spot !== null
        ? (
          <MenuSurface
            ref={menu}
            id={menuId}
            onKeyDown={onMenuKey}
            className={css.panel}
            role="menu"
            aria-label="Rebar tools"
            style={{ left: spot.left, bottom: spot.bottom }}
            compact
          >
            <p className={css.hint}>Pick a request, edit it, then send.</p>
            {TOOL_GROUPS.map(group => (
              <div key={group.title} className={css.group}>
                <p className={css.groupTitle}>{group.title}</p>
                {group.tools.map(tool => (
                  <button
                    key={tool.name}
                    type="button"
                    role="menuitem"
                    className={css.row}
                    title={`${toolName(tool.name)} keeps ${tool.fields.join(', ')}`}
                    onClick={() => { pick(tool.sample) }}
                  >
                    <span className={css.name}>{toolName(tool.name)}</span>
                    <span className={css.sample}>{tool.sample}</span>
                  </button>
                ))}
              </div>
            ))}
          </MenuSurface>
        )
        : null}
    </div>
  )
}

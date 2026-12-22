/**
 * Who the dashboard is acting as, and which workspace it is reading.
 *
 * One control in the dashboard chrome: a button that names the person, the
 * organisation (or the personal workspace) and whether organisation mode is
 * on, and a menu that switches between the organisations the engine says this
 * person belongs to. It never offers to change *who* you are: the identity
 * comes from the proxy's authentication, and a client that could name another
 * user would be a client that could impersonate one.
 */
import { Menu, type MenuEntry } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { useCallback, useState } from 'react'
import { initialsOf } from './orgApi.ts'
import type { OrgController } from './useOrg.ts'
import { openPage } from './pagesRoute.ts'
import css from './Org.module.css'

/** The row ids the switcher's menu understands. */
const PERSONAL = 'workspace:personal'
const SETTINGS = 'workspace:settings'
const RETRY = 'workspace:retry'
const ORG_PREFIX = 'org:'

/**
 * The identity button and its menu.
 * @param props.org - the shared controller owned by the dashboard frame.
 * @returns the switcher.
 */
export function WorkspaceSwitcher({ org }: { readonly org: OrgController }) {
  const [open, setOpen] = useState(false)
  const identity = org.identity
  const name = identity?.displayName ?? ''
  const orgName = identity?.org?.name ?? 'Personal workspace'
  const mode = identity?.orgMode === true

  const items: MenuEntry[] = []
  if (org.status === 'error') {
    items.push({ type: 'label', id: 'error', text: 'Workspace could not be read' })
    items.push({ id: RETRY, label: 'Try again' })
  } else if (identity === null) {
    items.push({ id: RETRY, label: 'Reading workspace…', disabled: true })
  } else {
    items.push({ type: 'label', id: 'who', text: `Signed in as ${identity.user}` })
    items.push({
      id: PERSONAL,
      label: 'Personal workspace',
      disabled: org.status !== 'ready',
    })
    for (const row of identity.orgs) {
      items.push({
        id: `${ORG_PREFIX}${row.id}`,
        label: `${row.name} · ${row.role}`,
        disabled: org.status !== 'ready',
      })
    }
    if (identity.orgs.length === 0) {
      items.push({ type: 'label', id: 'no-orgs', text: 'No organizations yet' })
    }
    items.push({ type: 'separator', id: 'sep' })
    items.push({ id: SETTINGS, label: 'Organization settings' })
  }

  const onSelect = useCallback((id: string): void => {
    setOpen(false)
    if (id === RETRY) { org.reload(); return }
    if (id === SETTINGS) { openPage({ kind: 'org' }); return }
    if (id === PERSONAL) { void org.chooseOrg(null).catch(() => { org.reload() }); return }
    if (id.startsWith(ORG_PREFIX)) {
      void org.chooseOrg(id.slice(ORG_PREFIX.length)).catch(() => { org.reload() })
    }
  }, [org])

  const toggle = useCallback(() => { setOpen(value => !value) }, [])
  const close = useCallback(() => { setOpen(false) }, [])

  const trigger = (
    <button
      type="button"
      className={css.identity}
      aria-haspopup="menu"
      aria-expanded={open}
      aria-label={identity === null ? 'Workspace identity' : `${name}, ${orgName}, ${mode ? 'organization mode' : 'personal mode'}`}
      onClick={toggle}
    >
      <span className={css.avatar} aria-hidden="true">{initialsOf(name === '' ? '?' : name)}</span>
      <span className={css.identityText}>
        <span className={css.identityName}>{identity === null ? 'Reading workspace…' : name}</span>
        <span className={css.identityMeta}>
          {mode ? <span className={css.modeDotOn} aria-hidden="true" /> : null}
          <span className={css.identityOrg}>{identity === null ? '…' : orgName}</span>
          {identity?.role === 'admin' ? <span className={css.roleTag}>admin</span> : null}
        </span>
      </span>
      <span className={css.chevron} aria-hidden="true">
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
          <path
            d="M3 4.5 6 7.5 9 4.5"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
    </button>
  )

  return (
    <Menu
      open={open}
      anchor={trigger}
      items={items}
      selectedId={identity?.org === null ? PERSONAL : `${ORG_PREFIX}${identity?.org?.id ?? ''}`}
      onSelect={onSelect}
      onClose={close}
      align="end"
      compact
    />
  )
}

/**
 * The organisation page: who you are, which workspace you are in, who shares
 * it, and what it gives everyone.
 *
 * The page is a member's view as much as an admin's. A member reads the
 * roster, the settings and their own role; an admin also gets the switches,
 * the invite form and the caps editor. Nothing here decides access on its own:
 * the role comes from the engine, the controls are hidden from people the
 * engine would refuse, and a refusal that still arrives is shown as the
 * engine's sentence rather than swallowed.
 *
 * The organisation API is expected, not guaranteed. When the engine does not
 * serve it, the page says so once, keeps showing the identity the records
 * answer already carries, and leaves every other dashboard page working.
 */
import { useCallback, useEffect, useId, useState } from 'react'
import { Switch } from '@deepseek-ai/dsh-client-ui-primitives/client'
import {
  initialsOf,
  listUsers,
  reasonOf,
  type DirectoryUser,
  type OrgSummary,
} from './orgApi.ts'
import { useWorkspaceScope } from './orgScope.ts'
import { OrgMembers } from './OrgMembers.tsx'
import { OrgSettingsPanel } from './OrgSettings.tsx'
import type { OrgController } from './useOrg.ts'
import css from './Org.module.css'

/**
 * One organisation in the list.
 * @param props.org - the organisation.
 * @param props.active - whether it is the one reads belong to.
 * @param props.busy - whether a switch is in flight.
 * @param props.onOpen - switch to it.
 * @returns the row.
 */
function OrgRow({ org, active, busy, onOpen }: {
  readonly org: OrgSummary
  readonly active: boolean
  readonly busy: boolean
  readonly onOpen: (orgId: string) => void
}) {
  const open = useCallback(() => { onOpen(org.id) }, [onOpen, org.id])
  return (
    <li className={active ? `${css.orgRow} ${css.orgRowOn}` : css.orgRow}>
      <span className={css.orgMain}>
        <span className={css.orgName}>{org.name}</span>
        <span className={css.orgMeta}>
          {org.role}
          {org.memberCount === 0 ? '' : ` · ${org.memberCount} ${org.memberCount === 1 ? 'member' : 'members'}`}
        </span>
      </span>
      {active ? (
        <span className={css.currentTag} aria-current="true">current</span>
      ) : (
        <button type="button" className={css.secondary} disabled={busy} onClick={open}>
          {busy ? 'Switching…' : 'Switch'}
        </button>
      )}
    </li>
  )
}

/**
 * The organisation page.
 * @param props.org - the shared controller owned by the dashboard frame.
 * @returns the page.
 */
export function PagesOrg({ org }: { readonly org: OrgController }) {
  const base = useId()
  const identity = org.identity
  const active = identity?.org ?? null
  const isAdmin = identity?.admin === true || identity?.role === 'admin'
  const supported = identity?.source === 'org'
  // Only an org that the engine answered for has a roster or settings; a
  // records-only identity has none, and asking would just be a 404.
  const orgId = supported ? active?.id ?? '' : ''
  const [scope, setScope] = useWorkspaceScope()
  const [createName, setCreateName] = useState('')
  const [creating, setCreating] = useState(false)
  const [switching, setSwitching] = useState('')
  const [actionError, setActionError] = useState('')
  const [notice, setNotice] = useState('')
  const [directory, setDirectory] = useState<readonly DirectoryUser[] | null>(null)
  const [directoryError, setDirectoryError] = useState('')
  const [directoryBusy, setDirectoryBusy] = useState(false)

  useEffect(() => {
    // A scope that names an organisation is meaningless without one; fall
    // back instead of quietly asking every page for a shared workspace that
    // does not exist.
    if (scope === 'org' && active === null) setScope('personal')
  }, [scope, active, setScope])

  const create = useCallback(async () => {
    setCreating(true)
    setActionError('')
    setNotice('')
    try {
      const created = await org.addOrg(createName)
      setCreateName('')
      setNotice(`Created ${created.name}.`)
      try {
        await org.chooseOrg(created.id)
      } catch (why) {
        setActionError(`Created ${created.name}, but could not switch to it: ${reasonOf(why)}`)
      }
    } catch (why) {
      setActionError(reasonOf(why))
    } finally {
      setCreating(false)
    }
  }, [createName, org])

  const switchTo = useCallback(async (orgIdToOpen: string | null) => {
    setSwitching(orgIdToOpen ?? 'personal')
    setActionError('')
    setNotice('')
    try {
      await org.chooseOrg(orgIdToOpen)
      setNotice(orgIdToOpen === null ? 'Opened the personal workspace.' : 'Switched workspace.')
    } catch (why) {
      setActionError(reasonOf(why))
    } finally {
      setSwitching('')
    }
  }, [org])

  const openOrg = useCallback((id: string) => { void switchTo(id) }, [switchTo])

  const toggleMode = useCallback(async (enabled: boolean) => {
    setActionError('')
    setNotice('')
    try {
      await org.setMode(enabled)
      setNotice(enabled ? 'Organization mode is on.' : 'Organization mode is off.')
    } catch (why) {
      setActionError(reasonOf(why))
    }
  }, [org])

  const loadDirectory = useCallback(async () => {
    setDirectoryBusy(true)
    setDirectoryError('')
    try {
      setDirectory(await listUsers())
    } catch (why) {
      setDirectoryError(reasonOf(why))
    } finally {
      setDirectoryBusy(false)
    }
  }, [])

  return (
    <div className={css.sheet}>
      <div className={css.pageHead}>
        <div>
          <h1 className={css.h1}>Organization</h1>
          <p className={css.pageSub}>
            Your identity, the workspace you read, and who shares it.
          </p>
        </div>
      </div>

      {identity !== null && !supported ? (
        <div className={css.callout} role="status">
          <strong>Organization management is not deployed on this engine.</strong>
          <p>
            The dashboard can still name the signed-in workspace, and every other page keeps
            working. An engine that serves the organization API answers under the same
            <code> /v1/rebar</code> proxy, so no dashboard change is needed when it ships.
          </p>
        </div>
      ) : null}

      {org.status === 'error' ? (
        <div className={css.alert} role="alert">
          <p>Could not read the workspace: {org.error}</p>
          <button type="button" className={css.secondary} onClick={org.reload}>Try again</button>
        </div>
      ) : null}

      {identity === null ? (
        <p className={css.loading} role="status">Reading your workspace…</p>
      ) : (
        <>
          <section className={css.block} aria-labelledby={`${base}-you`}>
            <h2 className={css.h2} id={`${base}-you`}>You</h2>
            <div className={css.identityCard}>
              <span className={css.bigAvatar} aria-hidden="true">{initialsOf(identity.displayName)}</span>
              <div className={css.identityBody}>
                <p className={css.identityName}>{identity.displayName}</p>
                <p className={css.identityLine}>
                  <span className={css.mono}>{identity.user}</span>
                  {identity.email === '' ? null : <> · {identity.email}</>}
                </p>
                <p className={css.identityLine}>
                  Workspace <span className={css.mono}>{identity.workspace}</span>
                  {' · '}
                  <span className={css.roleTag}>{identity.role}</span>
                  {identity.admin ? <span className={css.roleTag}>operator</span> : null}
                </p>
              </div>
              <div className={css.modeBox}>
                <span className={identity.orgMode ? `${css.modeBadge} ${css.modeBadgeOn}` : css.modeBadge}>
                  {identity.orgMode ? 'Org mode' : 'Personal mode'}
                </span>
                <Switch
                  checked={identity.orgMode}
                  label="Organization mode"
                  disabled={!supported || !isAdmin || active === null}
                  title={
                    !supported ? 'The organization API is not deployed on this engine'
                      : !isAdmin ? 'Only an organization admin can change organization mode'
                        : active === null ? 'Create or join an organization first' : undefined
                  }
                  onChange={toggleMode}
                />
              </div>
            </div>
          </section>

          <section className={css.block} aria-labelledby={`${base}-workspaces`}>
            <h2 className={css.h2} id={`${base}-workspaces`}>Workspaces</h2>
            <p className={css.sectionHelp}>
              Records, memory and pages are read from the workspace you open here.
            </p>
            <ul className={css.orgList}>
              <li className={active === null ? `${css.orgRow} ${css.orgRowOn}` : css.orgRow}>
                <span className={css.orgMain}>
                  <span className={css.orgName}>Personal workspace</span>
                  <span className={css.orgMeta}>only you</span>
                </span>
                {active === null ? (
                  <span className={css.currentTag} aria-current="true">current</span>
                ) : (
                  <button
                    type="button"
                    className={css.secondary}
                    disabled={switching !== '' || !supported}
                    onClick={() => { void switchTo(null) }}
                  >
                    {switching === 'personal' ? 'Switching…' : 'Switch'}
                  </button>
                )}
              </li>
              {(identity.orgs.length === 0 ? (active === null ? [] : [active]) : identity.orgs).map(row => (
                <OrgRow
                  key={row.id}
                  org={row}
                  active={active?.id === row.id}
                  busy={switching === row.id}
                  onOpen={openOrg}
                />
              ))}
            </ul>

            {supported ? (
              <form
                className={css.form}
                onSubmit={(event) => {
                  event.preventDefault()
                  if (createName.trim() === '') return
                  void create()
                }}
              >
                <label className={css.label} htmlFor={`${base}-new-org`}>Create an organization</label>
                <div className={css.formRow}>
                  <input
                    id={`${base}-new-org`}
                    className={css.input}
                    value={createName}
                    maxLength={64}
                    placeholder="Acme"
                    disabled={creating}
                    onChange={(event) => { setCreateName(event.target.value); setActionError('') }}
                  />
                  <button type="submit" className={css.primary} disabled={creating || createName.trim().length < 2}>
                    {creating ? 'Creating…' : 'Create'}
                  </button>
                </div>
                <p className={css.help}>2 to 64 characters. You become its first admin.</p>
              </form>
            ) : null}

            {actionError === '' ? null : <p className={css.errorText} role="alert">{actionError}</p>}
            {notice === '' ? null : <p className={css.notice} role="status">{notice}</p>}
          </section>

          {active !== null && supported ? (
            <section className={css.block} aria-labelledby={`${base}-members`}>
              <h2 className={css.h2} id={`${base}-members`}>Members of {active.name}</h2>
              <p className={css.sectionHelp}>
                {isAdmin
                  ? 'You are an admin here: you can invite, change roles and remove people.'
                  : 'Only admins can invite, change roles or remove people.'}
              </p>
              <OrgMembers orgId={orgId} canManage={isAdmin} currentUser={identity.user} />
            </section>
          ) : null}

          {active !== null && supported ? (
            <section className={css.block} aria-labelledby={`${base}-settings`}>
              <h2 className={css.h2} id={`${base}-settings`}>Organization defaults</h2>
              <p className={css.sectionHelp}>
                Attention defaults to 2K and document context to 32K. They are separate budgets,
                and these values apply to every member’s next turn.
              </p>
              <OrgSettingsPanel orgId={orgId} canManage={isAdmin} />
            </section>
          ) : null}

          <section className={css.block} aria-labelledby={`${base}-scope`}>
            <h2 className={css.h2} id={`${base}-scope`}>Data scope</h2>
            <p className={css.sectionHelp}>
              Which side of the workspace records, memory and pages are read from. Personal is
              your own archive; organization is the shared one. The engine ignores the choice
              when it does not know the scope.
            </p>
            <div className={css.segments} role="radiogroup" aria-label="Data scope">
              <label className={scope === 'personal' ? `${css.segment} ${css.segmentOn}` : css.segment}>
                <input
                  className={css.radio}
                  type="radio"
                  name={`${base}-scope`}
                  value="personal"
                  checked={scope === 'personal'}
                  onChange={() => { setScope('personal') }}
                />
                <span>Personal</span>
              </label>
              <label className={scope === 'org' ? `${css.segment} ${css.segmentOn}` : css.segment}>
                <input
                  className={css.radio}
                  type="radio"
                  name={`${base}-scope`}
                  value="org"
                  checked={scope === 'org'}
                  disabled={active === null}
                  onChange={() => { setScope('org') }}
                />
                <span>Organization</span>
                {active === null ? <span className={css.defaultTag}>no organization</span> : null}
              </label>
            </div>
          </section>

          {isAdmin && supported ? (
            <section className={css.block} aria-labelledby={`${base}-directory`}>
              <h2 className={css.h2} id={`${base}-directory`}>User directory</h2>
              <p className={css.sectionHelp}>
                Everyone this install knows, as an operator sees them. This is read-only.
              </p>
              {directory === null ? (
                <button type="button" className={css.secondary} disabled={directoryBusy} onClick={() => { void loadDirectory() }}>
                  {directoryBusy ? 'Reading…' : 'Show users'}
                </button>
              ) : directory.length === 0 ? (
                <p className={css.emptyInline}>No users are recorded yet.</p>
              ) : (
                <ul className={css.people}>
                  {directory.map(user => (
                    <li key={user.id} className={css.person}>
                      <span className={css.personMain}>
                        <span className={css.personName}>{user.name}</span>
                        <span className={css.personMeta}>
                          {[user.email, user.status, user.orgs.join(', ')].filter(part => part !== '').join(' · ')}
                        </span>
                      </span>
                      <span className={css.roleTag}>{user.role}</span>
                    </li>
                  ))}
                </ul>
              )}
              {directoryError === '' ? null : <p className={css.errorText} role="alert">{directoryError}</p>}
            </section>
          ) : null}
        </>
      )}
    </div>
  )
}

/**
 * Who belongs to the organisation, and who has been asked.
 *
 * A member sees the roster and nothing that changes it: role selects, the
 * invite form and removal are drawn only for an admin, and the engine is
 * expected to refuse them anyway - the page hides what the person cannot do,
 * it does not enforce it. Every row is the engine's own text drawn as text,
 * so an address or a display name that looks like markup stays a name.
 *
 * Removal is two steps (ask, then confirm) because it is the one action here
 * that cannot be undone from the page.
 */
import { useCallback, useEffect, useId, useState } from 'react'
import {
  changeMemberRole,
  checkEmail,
  inviteMember,
  listInvites,
  listMembers,
  reasonOf,
  removeMember,
  revokeInvite,
  type OrgInvite,
  type OrgMember,
  type OrgRole,
} from './orgApi.ts'
import css from './Org.module.css'

/** What the roster is doing. */
type Phase = 'loading' | 'ready' | 'error'

/**
 * The roster and the invitation list.
 * @param props.orgId - the active organisation.
 * @param props.canManage - whether this person may change it.
 * @param props.currentUser - the signed-in user, so their own row is marked.
 * @returns the section.
 */
export function OrgMembers({ orgId, canManage, currentUser }: {
  readonly orgId: string
  readonly canManage: boolean
  readonly currentUser: string
}) {
  const base = useId()
  const [members, setMembers] = useState<readonly OrgMember[]>([])
  const [invites, setInvites] = useState<readonly OrgInvite[]>([])
  const [phase, setPhase] = useState<Phase>('loading')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [email, setEmail] = useState('')
  const [inviteRole, setInviteRole] = useState<OrgRole>('member')
  const [busyId, setBusyId] = useState('')
  const [confirming, setConfirming] = useState('')
  const [draftRoles, setDraftRoles] = useState<Readonly<Record<string, OrgRole>>>({})

  useEffect(() => {
    const controller = new AbortController()
    let live = true
    setPhase('loading')
    setError('')
    void Promise.allSettled([
      listMembers(orgId, controller.signal),
      // Invitations are an admin read on the engine; a member asking would
      // only turn a hidden section into a visible 403.
      canManage ? listInvites(orgId, controller.signal) : Promise.resolve([]),
    ]).then(([memberAnswer, inviteAnswer]) => {
      if (!live) return
      const reasons: string[] = []
      if (memberAnswer.status === 'fulfilled') setMembers(memberAnswer.value)
      else reasons.push(reasonOf(memberAnswer.reason))
      if (inviteAnswer.status === 'fulfilled') setInvites(inviteAnswer.value)
      else reasons.push(reasonOf(inviteAnswer.reason))
      if (memberAnswer.status === 'rejected' && inviteAnswer.status === 'rejected') {
        setError(reasons.join('; '))
        setPhase('error')
        return
      }
      setError(reasons.join('; '))
      setPhase('ready')
    })
    return () => {
      live = false
      controller.abort()
    }
  }, [canManage, orgId, attempt])

  const reload = useCallback(() => { setAttempt(value => value + 1) }, [])

  const act = useCallback(async (id: string, work: () => Promise<unknown>, done: string) => {
    setBusyId(id)
    setError('')
    setNotice('')
    try {
      await work()
      setNotice(done)
      reload()
    } catch (why) {
      setError(reasonOf(why))
    } finally {
      setBusyId('')
      setConfirming('')
    }
  }, [reload])

  const sendInvite = useCallback(async () => {
    setBusyId('invite')
    setError('')
    setNotice('')
    try {
      const invite = await inviteMember(orgId, email, inviteRole)
      setEmail('')
      setNotice(invite.code === ''
        ? `Invited ${invite.email === '' ? 'the address' : invite.email} as ${invite.role}.`
        : `Invited ${invite.email === '' ? 'the address' : invite.email} as ${invite.role}. Share this code: ${invite.code}`)
      reload()
    } catch (why) {
      setError(reasonOf(why))
    } finally {
      setBusyId('')
    }
  }, [email, inviteRole, orgId, reload])

  const unsupported = phase === 'error' && /organization API/i.test(error)
  const pendingInvites = invites.filter(invite => invite.status === 'pending' || invite.status === '')

  return (
    <div className={css.stack}>
      {phase === 'loading' ? <p className={css.loading} role="status">Reading members…</p> : null}
      {unsupported ? (
        <p className={css.note}>This engine build does not expose membership management yet.</p>
      ) : null}
      {phase === 'error' && !unsupported ? (
        <div className={css.alert} role="alert">
          <p>Could not read the members: {error}</p>
          <button type="button" className={css.secondary} onClick={reload}>Try again</button>
        </div>
      ) : null}
      {error !== '' && phase !== 'error' ? <p className={css.errorText} role="alert">{error}</p> : null}
      {notice === '' ? null : <p className={css.notice} role="status">{notice}</p>}

      {phase === 'ready' ? (
        members.length === 0 ? (
          <p className={css.emptyInline}>No members are recorded for this organization yet.</p>
        ) : (
          <ul className={css.people} aria-label="Organization members">
            {members.map((member) => {
              const self = member.user === currentUser
              const role = draftRoles[member.id] ?? member.role
              return (
                <li key={member.id} className={css.person}>
                  <span className={css.personMain}>
                    <span className={css.personName}>{member.user}{self ? ' (you)' : ''}</span>
                    <span className={css.personMeta}>
                      {member.email === '' ? member.status : `${member.email} · ${member.status}`}
                    </span>
                  </span>
                  {canManage && !self ? (
                    <>
                      <label className={css.srOnly} htmlFor={`${base}-role-${member.id}`}>Role for {member.user}</label>
                      <select
                        id={`${base}-role-${member.id}`}
                        className={css.select}
                        value={role}
                        disabled={busyId !== ''}
                        onChange={(event) => {
                          const raw = event.target.value
                          const next = raw === 'admin' || raw === 'viewer' ? raw : 'member'
                          setDraftRoles(current => ({ ...current, [member.id]: next }))
                        }}
                      >
                        <option value="member">member</option>
                        <option value="viewer">viewer</option>
                        <option value="admin">admin</option>
                      </select>
                      <button
                        type="button"
                        className={css.secondary}
                        disabled={busyId !== '' || role === member.role}
                        onClick={() => { void act(member.id, () => changeMemberRole(orgId, member.id, role), `${member.user} is now ${role}.`) }}
                      >
                        {busyId === member.id ? 'Saving…' : 'Save role'}
                      </button>
                      {confirming === member.id ? (
                        <>
                          <button
                            type="button"
                            className={css.danger}
                            disabled={busyId !== ''}
                            onClick={() => { void act(member.id, () => removeMember(orgId, member.id), `${member.user} was removed.`) }}
                          >
                            Confirm remove
                          </button>
                          <button type="button" className={css.secondary} onClick={() => { setConfirming('') }}>
                            Keep
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className={css.secondary}
                          disabled={busyId !== ''}
                          onClick={() => { setConfirming(member.id) }}
                        >
                          Remove
                        </button>
                      )}
                    </>
                  ) : (
                    <span className={css.roleTag}>{member.role}</span>
                  )}
                </li>
              )
            })}
          </ul>
        )
      ) : null}

      {canManage && phase === 'ready' ? (
        <form
          className={css.form}
          onSubmit={(event) => {
            event.preventDefault()
            try {
              checkEmail(email)
            } catch (why) {
              setError(reasonOf(why))
              return
            }
            void sendInvite()
          }}
        >
          <h3 className={css.groupTitle}>Invite someone</h3>
          <div className={css.formRow}>
            <label className={css.srOnly} htmlFor={`${base}-invite-email`}>Email address</label>
            <input
              id={`${base}-invite-email`}
              className={css.input}
              type="email"
              autoComplete="email"
              placeholder="name@example.com"
              value={email}
              disabled={busyId !== ''}
              onChange={(event) => { setEmail(event.target.value); setError('') }}
            />
            <label className={css.srOnly} htmlFor={`${base}-invite-role`}>Role</label>
            <select
              id={`${base}-invite-role`}
              className={css.select}
              value={inviteRole}
              disabled={busyId !== ''}
              onChange={(event) => {
                const raw = event.target.value
                setInviteRole(raw === 'admin' || raw === 'viewer' ? raw : 'member')
              }}
            >
              <option value="member">member</option>
              <option value="viewer">viewer</option>
              <option value="admin">admin</option>
            </select>
            <button type="submit" className={css.primary} disabled={busyId !== '' || email.trim() === ''}>
              {busyId === 'invite' ? 'Inviting…' : 'Invite'}
            </button>
          </div>
        </form>
      ) : null}

      {pendingInvites.length > 0 ? (
        <div className={css.group}>
          <h3 className={css.groupTitle}>Pending invitations</h3>
          <ul className={css.people}>
            {pendingInvites.map(invite => (
              <li key={invite.id} className={css.person}>
                <span className={css.personMain}>
                  <span className={css.personName}>{invite.email === '' ? invite.id : invite.email}</span>
                  <span className={css.personMeta}>{invite.role} · {invite.status} · expires {invite.expiresAt === '' ? 'when accepted' : invite.expiresAt}</span>
                </span>
                {canManage ? (
                  <button
                    type="button"
                    className={css.secondary}
                    disabled={busyId !== ''}
                    onClick={() => { void act(invite.id, () => revokeInvite(orgId, invite.id), 'Invitation revoked.') }}
                  >
                    Revoke
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  )
}

/**
 * Canvas LMS connection page and upcoming-work display.
 */
import { useState, type FormEvent } from 'react'
import {
  IconCheckCircleOutlineRegular, IconRefreshOutlineRegular, IconRightUpOutlineRegular,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import { connectCanvas, disconnectCanvas, loadCanvas, useCanvas, type CanvasItem } from './canvas.ts'
import { externalHref } from './links.ts'
import css from './Pages.module.css'

function dueText(iso: string): string {
  if (iso === '') return 'No due date'
  const when = new Date(iso)
  if (Number.isNaN(when.getTime())) return iso
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  }).format(when)
}

function itemTypeLabel(type: string): string {
  const clean = type.replace(/_/g, ' ')
  return clean.charAt(0).toUpperCase() + clean.slice(1)
}

function DueRow({ item }: { readonly item: CanvasItem }) {
  return (
    <li className={css.canvasItem}>
      <span className={css.canvasItemDot} aria-hidden="true" />
      <div className={css.canvasItemBody}>
        <div className={css.canvasItemTop}>
          <span className={css.canvasItemTitle}>{item.title}</span>
          {item.points === null ? null : <span className={css.canvasPoints}>{item.points} pts</span>}
        </div>
        <div className={css.canvasItemMeta}>
          {item.courseName === '' ? null : <span>{item.courseName}</span>}
          <span>{itemTypeLabel(item.type)}</span>
          <span>{dueText(item.dueAt)}</span>
        </div>
      </div>
      {externalHref(item.url) === undefined ? null : (
        <a className={css.iconLink} href={externalHref(item.url)} target="_blank" rel="noreferrer" aria-label={`Open ${item.title} in Canvas`}>
          <IconRightUpOutlineRegular size={14} />
        </a>
      )}
    </li>
  )
}

/** The Canvas connection and upcoming-work page. */
export function PagesCanvas() {
  const state = useCanvas()
  const [baseUrl, setBaseUrl] = useState(state.connection?.baseUrl ?? '')
  const [token, setToken] = useState('')
  const [localError, setLocalError] = useState('')
  const connected = state.connection?.connected === true
  const profile = state.connection?.profile
  const error = localError || state.error

  const submit = (event: FormEvent): void => {
    event.preventDefault()
    setLocalError('')
    connectCanvas(baseUrl, token).then(() => { setToken('') }, (cause: unknown) => {
      setLocalError(cause instanceof Error ? cause.message : String(cause))
    })
  }

  return (
    <div className={css.sheet}>
      <div className={css.pageHead}>
        <div>
          <h1 className={css.h1}>Canvas</h1>
          <p className={css.pageSub}>Connect your Canvas LMS account and see upcoming assignments and events on your dashboard.</p>
        </div>
        {connected ? (
          <div className={css.pageActions}>
            <button type="button" className={css.ghostButton} onClick={() => { void loadCanvas(true) }}>
              <IconRefreshOutlineRegular size={14} /> Refresh
            </button>
            <button type="button" className={css.ghostButton} onClick={() => { void disconnectCanvas() }}>
              Disconnect
            </button>
          </div>
        ) : null}
      </div>

      {error === '' ? null : <p className={css.inlineError}>{error}</p>}
      {state.feedError === '' ? null : <p className={css.inlineError}>{state.feedError}</p>}

      {connected ? (
        <>
          <section className={css.canvasHero}>
            <span className={css.canvasLogo} aria-hidden="true"><IconCheckCircleOutlineRegular size={22} /></span>
            <div className={css.canvasHeroText}>
              <h2 className={css.canvasHeroTitle}>{profile?.name || profile?.shortName || 'Canvas connected'}</h2>
              <p className={css.canvasHeroMeta}>
                {state.connection?.baseUrl}
                {state.connection?.connectedAt ? ` · connected ${state.connection.connectedAt.replace('T', ' ')}` : ''}
              </p>
            </div>
            <span className={css.canvasConnectedPill}>Connected</span>
          </section>

          <section className={css.block}>
            <div className={css.blockHead}>
              <h2 className={css.h2}>Upcoming</h2>
              <span className={css.blockCount}>
                {state.items.length === 0 ? 'nothing due' : state.items.length === 1 ? '1 item' : `${state.items.length} items`}
              </span>
            </div>
            <div className={css.panel}>
              {state.status === 'loading' ? (
                <p className={css.empty} data-state="loading">Reading your Canvas feed...</p>
              ) : state.items.length === 0 ? (
                <div className={css.emptyBlock}>
                  <p className={css.emptyText}>No upcoming Canvas work was returned.</p>
                  <button type="button" className={css.emptyAction} onClick={() => { void loadCanvas(true) }}>
                    Refresh feed
                  </button>
                </div>
              ) : (
                <ul className={css.canvasItems}>
                  {state.items.map(item => <DueRow key={`${item.id}-${item.title}`} item={item} />)}
                </ul>
              )}
            </div>
          </section>
        </>
      ) : (
        <div className={css.canvasConnectGrid}>
          <form className={css.canvasConnectCard} onSubmit={submit}>
            <h2 className={css.canvasConnectTitle}>Connect Canvas</h2>
            <p className={css.canvasConnectText}>
              Enter your school&apos;s Canvas address and a personal access token.
              The token is stored locally by the REBAR organ and never exposed to the page again.
            </p>
            <label className={css.canvasField}>
              <span>Canvas URL</span>
              <input
                className={css.boardInput}
                type="url"
                placeholder="https://your-school.instructure.com"
                value={baseUrl}
                onChange={(event) => { setBaseUrl(event.target.value) }}
                required
              />
            </label>
            <label className={css.canvasField}>
              <span>Access token</span>
              <input
                className={css.boardInput}
                type="password"
                placeholder="Paste your Canvas access token"
                value={token}
                onChange={(event) => { setToken(event.target.value) }}
                required
              />
            </label>
            <div className={css.canvasFormActions}>
              <button type="submit" className={css.primaryButton} disabled={state.busy}>
                {state.busy ? 'Connecting...' : 'Connect Canvas'}
              </button>
            </div>
          </form>
          <aside className={css.canvasHelpCard}>
            <h3 className={css.canvasHelpTitle}>Where is my token?</h3>
            <ol className={css.canvasHelpList}>
              <li>Open Canvas and go to Account → Settings.</li>
              <li>Scroll to Approved Integrations and choose New Access Token.</li>
              <li>Copy the token and paste it here. You can revoke it from Canvas at any time.</li>
            </ol>
          </aside>
        </div>
      )}
    </div>
  )
}

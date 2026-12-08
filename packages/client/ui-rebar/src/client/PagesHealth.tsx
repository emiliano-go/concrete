/**
 * What the model says about itself, on its own page.
 *
 * The chat surface cannot show this without a turn: the reader would be asking
 * the model to describe its own plumbing, which costs a model call and a
 * paragraph. Here it is one request to the health endpoint, drawn as it is.
 */
import { duration, useHealth } from './pagesData.ts'
import css from './Pages.module.css'

/** The read endpoints the pages use, said plainly. */
const ENDPOINTS: ReadonlyArray<{ path: string; what: string }> = [
  { path: '/healthz', what: 'liveness, uptime, memory and in-flight work' },
  { path: '/v1/rebar/records', what: 'every record, grouped by tool' },
  { path: '/v1/models', what: 'the model name this build answers as' },
  { path: '/v1/chat/completions', what: 'a turn, in the OpenAI shape' },
  { path: '/metrics', what: 'counters in plain text' },
]

/** The word the status figure shows, or a dash while nothing has answered. */
function statusWord(body: { ok?: boolean } | null): string {
  if (body === null) return '-'
  if (body.ok === false) return 'down'
  return 'up'
}

/**
 * A figure the endpoint reported, or the plain truth that it did not.
 *
 * `/healthz` may leave these out, and a page that formatted `undefined` would
 * report a machine that had just started with no memory at all, which is a
 * guess dressed as a measurement.
 */
function figure(value: number | undefined, show: (value: number) => string): string {
  if (value === undefined || !Number.isFinite(value)) return 'not reported'
  return show(value)
}

/** Megabytes, in the unit the endpoint already reports. */
function megabytes(value: number): string {
  return `${Math.round(value)} MB`
}

/**
 * The model's own health report.
 * @returns the health page.
 */
export function PagesHealth() {
  const health = useHealth()
  const body = health.data

  return (
    <div className={css.sheet}>
      <p className={css.kicker}>The model, running</p>
      <h1 className={css.h1}>Health</h1>
      <p className={css.lede}>
        rebar serves these pages and the conversation from the same process, so
        what is below is the state of the thing answering you, not a status page
        kept somewhere else.
      </p>

      <div className={css.stats}>
        <div className={css.stat}>
          <span className={css.statValue}>
            {statusWord(body)}
          </span>
          <span className={css.statLabel}>Status</span>
        </div>
        <div className={css.stat}>
          <span className={css.statValue}>
            {body === null ? '-' : figure(body.uptime_s, duration)}
          </span>
          <span className={css.statLabel}>Uptime</span>
        </div>
        <div className={css.stat}>
          <span className={css.statValue}>
            {body === null ? '-' : figure(body.rss_mb, megabytes)}
          </span>
          <span className={css.statLabel}>Resident</span>
        </div>
        <div className={css.stat}>
          <span className={css.statValue}>
            {body === null ? '-' : figure(body.inflight, String)}
          </span>
          <span className={css.statLabel}>In flight</span>
        </div>
      </div>

      {health.error !== '' ? (
        <p className={css.error}>
          No answer from the model ({health.error}). If the conversation is also
          silent, its service is down; if only this page is, the health endpoint
          moved.
        </p>
      ) : null}

      {body !== null ? (
        <div className={css.kv}>
          <div className={css.kvKey}>Model</div>
          <div className={css.kvValue}>{body.model}</div>
          <div className={css.kvKey}>Workspace</div>
          <div className={css.kvValue}>{body.user}</div>
          <div className={css.kvKey}>Uptime, seconds</div>
          <div className={css.kvValue}>{figure(body.uptime_s, (value) => value.toFixed(1))}</div>
          <div className={css.kvKey}>Resident, MB</div>
          <div className={css.kvValue}>{figure(body.rss_mb, megabytes)}</div>
          <div className={css.kvKey}>Requests in flight</div>
          <div className={css.kvValue}>{figure(body.inflight, String)}</div>
        </div>
      ) : null}

      {body === null && health.busy ? (
        <p className={css.empty}>Asking the model…</p>
      ) : null}

      <h2 className={css.h2}>What the pages read</h2>
      <div className={css.kv}>
        {ENDPOINTS.map((endpoint) => (
          <div key={endpoint.path} style={{ display: 'contents' }}>
            <div className={css.kvKey}>{endpoint.path}</div>
            <div className={css.kvValue}>{endpoint.what}</div>
          </div>
        ))}
      </div>

      <p className={css.lede} style={{ marginTop: 18 }}>
        These are read over loopback only. The model binds 127.0.0.1, which is
        also why the browser can reach them without a key of its own.
      </p>

      <p style={{ marginTop: 16 }}>
        <button type="button" className={css.action} onClick={health.reload}>
          {health.busy ? 'Asking…' : 'Ask again'}
        </button>
      </p>
    </div>
  )
}

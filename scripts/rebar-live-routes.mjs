/**
 * Walk every rebar route in a running app and report what each one rendered.
 *
 * The client cannot prove its own coverage: a route only means something when
 * the running shell resolves it and paints a page. This drives a real headless
 * Chrome against a live server, addresses each route on the hash, and reads the
 * heading back.
 *
 * Route names are taken from the catalogues themselves, so adding a tool to
 * tools.ts or mathTools.ts adds it here without a second list to forget.
 *
 * Usage:
 *   node scripts/rebar-live-routes.mjs 'http://127.0.0.1:3095/?token=...'
 *
 * Exits 1 when any route fails to serve its own page, so it can guard a release.
 */
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'

const TARGET = process.argv[2]
if (!TARGET) {
  console.error('usage: node scripts/rebar-live-routes.mjs <url-with-token>')
  process.exit(2)
}

const CLIENT = new URL('../packages/client/ui-rebar/src/client/', import.meta.url)
const PORT = 9252
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** The tool names a catalogue file declares. */
function namesIn(file) {
  const text = readFileSync(new URL(file, CLIENT), 'utf8')
  return [...text.matchAll(/^\s+name: '([a-z0-9_]+)',$/gm)].map((m) => m[1])
}

const recordTools = namesIn('tools.ts')
const mathTools = namesIn('mathTools.ts')
const tools = [...recordTools, ...mathTools]
if (tools.length === 0) throw new Error('the catalogues named no tools, so this check would pass vacuously')

/**
 * Tools the running model serves that no catalogue knows about.
 *
 * This is the case a static list cannot catch: a tool registered at runtime has
 * a route and a card only because the pages fall back to the archive. If the
 * organ is not up the check still runs, but it says so rather than passing
 * quietly with a narrower sweep.
 */
async function servedExtras() {
  try {
    const res = await fetch('http://127.0.0.1:8791/v1/rebar/records', { signal: AbortSignal.timeout(4000) })
    if (!res.ok) return []
    const body = await res.json()
    return Object.keys(body.tools ?? {}).filter((name) => !tools.includes(name))
  } catch {
    console.log('note: the model did not answer, so tools it alone serves are not covered here')
    return []
  }
}

const extras = await servedExtras()

const ROUTES = [
  { hash: '#/rebar', want: 'Everything the model keeps' },
  { hash: '#/rebar/records', want: 'Every record' },
  { hash: '#/rebar/health', want: 'Health' },
  ...[...tools, ...extras].map((name) => ({ hash: `#/rebar/tools/${name}`, want: name })),
  { hash: '#/rebar/nope', want: 'There is nothing at that address' },
]

async function devtoolsUrl() {
  for (let i = 0; i < 80; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/version`)
      if (res.ok) return (await res.json()).webSocketDebuggerUrl
    } catch {}
    await sleep(250)
  }
  throw new Error(`no devtools endpoint on ${PORT}`)
}

const chrome = spawn(process.env.CHROME_BIN ?? 'chromium', [
  '--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
  '--window-size=1440,1000', `--remote-debugging-port=${PORT}`, 'about:blank',
], { stdio: 'ignore' })

await devtoolsUrl()
const opened = await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent(TARGET)}`, { method: 'PUT' })
const target = await opened.json()
const sock = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((r) => sock.addEventListener('open', r, { once: true }))

let nextId = 1
const pending = new Map()
sock.addEventListener('message', (event) => {
  const message = JSON.parse(event.data)
  const slot = pending.get(message.id)
  if (!slot) return
  pending.delete(message.id)
  if (message.error) slot.reject(new Error(JSON.stringify(message.error)))
  else slot.resolve(message.result)
})

function send(method, params = {}) {
  const id = nextId++
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject })
    sock.send(JSON.stringify({ id, method, params }))
  })
}

async function evaluate(expression) {
  const res = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (res.exceptionDetails) return { failed: res.exceptionDetails.text }
  return res.result?.value
}

await send('Page.enable')
await send('Runtime.enable')
await sleep(5000)
await evaluate(`window.__errs = []; window.addEventListener('error', (e) => window.__errs.push(String(e.message))); 'ok'`)

const READ = `(() => {
  const region = document.querySelector('[role="region"][aria-label="rebar"]');
  if (!region) return { region: false };
  const h1 = region.querySelector('h1');
  return {
    region: true,
    h1: (h1 ? h1.textContent : '').trim(),
    rows: region.querySelectorAll('table tbody tr').length,
    scriptErrors: window.__errs.length,
  };
})()`

let failed = 0
for (const route of ROUTES) {
  await evaluate(`location.hash = ${JSON.stringify(route.hash)}`)
  await sleep(520)
  const got = await evaluate(READ)
  const served = Boolean(got && got.region && got.h1 === route.want)
  if (!served) failed += 1
  const label = route.hash.replace('#/rebar', '') || 'overview'
  console.log(
    `${served ? 'PASS' : 'FAIL'} ${label.padEnd(26)}`
    + ` heading=${JSON.stringify(got?.h1 ?? null)} rows=${got?.rows ?? 0}`
    + ` errors=${got?.scriptErrors ?? 0}`,
  )
}

console.log(`\n${ROUTES.length} routes, ${failed} failing`)
chrome.kill('SIGKILL')
process.exit(failed === 0 ? 0 : 1)

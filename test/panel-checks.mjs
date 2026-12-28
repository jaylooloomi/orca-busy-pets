// Browser checks for the panel (plan section 6: speeds, waiting, error, hidden, reduced motion,
// light and dark, narrow and wide). Runs the real panel/index.html + panel/app.js in headless
// Microsoft Edge, driven over the Chrome DevTools protocol, with a mock `window.orca` that only
// answers `busy.state` and `busy.changed`. Synthetic counts only; real time, about 1 minute.
//
// Usage:
//   node test/panel-checks.mjs            run every check; exit 1 on any failure
//   node test/panel-checks.mjs --shots    also write PNG screenshots to screenshots/
//
// Needs Microsoft Edge (set EDGE_PATH to override). Generated pages go to .panel-test/ at the repo root (git-ignored).

import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, extname, join, normalize, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const gen = join(root, '.panel-test')
const shotsDir = join(root, 'screenshots')
const SHOTS = process.argv.includes('--shots')
const EDGE = process.env.EDGE_PATH ?? 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
const panelHtml = readFileSync(join(root, 'panel', 'index.html'), 'utf8')

// ---- static server (this run only, repo root only) ----
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.json': 'application/json' }
const server = createServer((req, res) => {
  const file = normalize(join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname)))
  if (!file.startsWith(root) || !existsSync(file)) return void res.writeHead(404).end()
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' })
  res.end(readFileSync(file))
})
await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
const port = server.address().port

// ---- page generation: real markup + mock orca + frame spy ----
function buildPage({ theme, reduced, locale = 'en', initial, script }) {
  const mock = `<script>
  window.__initial = ${JSON.stringify(initial)};
  window.matchMedia = (q) => {
    const reduce = /prefers-reduced-motion/.test(q);
    const dark = /prefers-color-scheme: dark/.test(q);
    return { matches: reduce ? ${reduced ? 'true' : 'false'} : dark ? ${theme === 'dark' ? 'true' : 'false'} : false,
      addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} };
  };
  window.__handlers = {};
  window.orca = {
    locale: ${JSON.stringify(locale)},
    plugin: {
      on(ev, fn) { (window.__handlers[ev] ||= []).push(fn); return { dispose() {} }; },
      request(name, input) {
        (window.__requests ||= []).push({ name, input });
        if (name === 'busy.locale') return Promise.resolve({ locale: input && input.locale });
        return name === 'busy.state' ? Promise.resolve(stamp(window.__initial)) : Promise.reject(new Error('unknown'));
      }
    }
  };
  // The worker stamps every reading with the time it was read. Scenarios that do not say a time get
  // "now", so only the stale check sends an old one.
  const stamp = (s) => (s && s.status === 'ok' && s.updatedAt === undefined ? { ...s, updatedAt: Date.now() } : s);
  window.__emit = (state) => (window.__handlers['busy.changed'] || []).forEach((f) => f(stamp(state)));
  window.__hidden = (value) => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => value });
    document.dispatchEvent(new Event('visibilitychange'));
  };
  window.__wait = (ms) => new Promise((r) => setTimeout(r, ms));
  // Counts changes of the cat's sprite position: one change per animation frame shown.
  let last = null;
  window.__frames = 0;
  setInterval(() => {
    const bp = document.getElementById('cat').style.backgroundPosition;
    if (bp !== last) { window.__frames += 1; last = bp; }
  }, 5);
</script>`
  const body = script ? `<script>window.__done = (async () => { await window.__wait(100); ${script} })();</script>` : ''
  return panelHtml
    .replace('<html lang="en">', `<html lang="en" class="${theme === 'dark' ? 'dark' : 'light'}">`)
    .replace('<script type="module" src="./app.js"></script>', `${mock}\n<script type="module" src="../panel/app.js"></script>\n${body}`)
}

function writePage(name, opts) {
  mkdirSync(gen, { recursive: true })
  const file = join(gen, `${name}.html`)
  writeFileSync(file, buildPage(opts))
  return `http://127.0.0.1:${port}/${file.slice(root.length + 1).split('\\').join('/')}`
}

// ---- minimal CDP client over Node's built-in WebSocket ----
const profile = join(tmpdir(), `busy-pets-edge-${process.pid}`)
const debugPort = 9400 + (process.pid % 500)
const edge = spawn(EDGE, [
  '--headless=new',
  '--disable-gpu',
  '--no-sandbox',
  '--hide-scrollbars',
  '--no-first-run',
  `--remote-debugging-port=${debugPort}`,
  `--user-data-dir=${profile}`,
  'about:blank'
], { stdio: 'ignore' })

async function waitForBrowser() {
  for (let i = 0; i < 100; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${debugPort}/json/version`)
      if (r.ok) return
    } catch {}
    await new Promise((r) => setTimeout(r, 150))
  }
  throw new Error('Edge did not start with a debugging port')
}

async function openPage(url, width, height) {
  if (process.env.PANEL_DEBUG) console.error('open', url)
  const target = await (await fetch(`http://127.0.0.1:${debugPort}/json/new?about:blank`, { method: 'PUT' })).json()
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((ok, bad) => { ws.onopen = ok; ws.onerror = bad })
  let id = 0
  const pending = new Map()
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data)
    if (msg.id && pending.has(msg.id)) {
      const { ok, bad } = pending.get(msg.id)
      pending.delete(msg.id)
      msg.error ? bad(new Error(msg.error.message)) : ok(msg.result)
    }
  }
  const send = (method, params = {}) =>
    new Promise((ok, bad) => { const i = ++id; pending.set(i, { ok, bad }); ws.send(JSON.stringify({ id: i, method, params })) })
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
  const loaded = new Promise((ok) => {
    const prev = ws.onmessage
    ws.onmessage = (ev) => { prev(ev); if (JSON.parse(ev.data).method === 'Page.loadEventFired') ok() }
  })
  await send('Page.navigate', { url })
  await loaded
  await new Promise((r) => setTimeout(r, 300))
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? 'evaluate failed')
    return r.result.value
  }
  const shot = async (file) => {
    const { data } = await send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(file, Buffer.from(data, 'base64'))
  }
  const close = async () => {
    ws.close()
    await fetch(`http://127.0.0.1:${debugPort}/json/close/${target.id}`).catch(() => {})
  }
  return { evaluate, shot, close }
}

// ---- checks ----
const checks = []
const check = (name, ok, detail = '') => { checks.push({ name, ok: Boolean(ok), detail: String(detail) }); if (process.env.PANEL_DEBUG) console.error(ok ? 'PASS' : 'FAIL', name, ok ? '' : String(detail)) }

const initial = { status: 'ok', working: 0, waiting: 0, animation: 'sleep' }
const speedCases = [
  { working: 0, caption: 'Sleeping' },
  { working: 1, caption: 'Walking' },
  { working: 2, caption: 'Walking' },
  { working: 3, caption: 'Trotting' },
  { working: 5, caption: 'Trotting' },
  { working: 6, caption: 'Sprinting' }
]

const mainScript = `
  const out = { speeds: [] };
  for (const c of ${JSON.stringify(speedCases)}) {
    const animation = c.working === 0 ? 'sleep' : c.working <= 2 ? 'walk' : c.working <= 5 ? 'trot' : 'sprint';
    window.__emit({ status: 'ok', working: c.working, waiting: 0, animation });
    await window.__wait(60);
    const before = window.__frames;
    await window.__wait(1000);
    out.speeds.push({ working: c.working, caption: document.getElementById('caption').textContent,
      frames1s: window.__frames - before, workingText: document.getElementById('working').textContent });
  }
  window.__emit({ status: 'ok', working: 0, waiting: 2, animation: 'sleep' });
  await window.__wait(60);
  out.waiting = { waitingText: document.getElementById('waiting').textContent, waitingHidden: document.getElementById('waiting').hidden,
    bang: document.getElementById('runway').classList.contains('has-bang'), caption: document.getElementById('caption').textContent };
  window.__emit({ status: 'error', working: 0, waiting: 0, animation: 'sleep' });
  await window.__wait(60);
  out.error = { workingText: document.getElementById('working').textContent, waitingHidden: document.getElementById('waiting').hidden,
    bang: document.getElementById('runway').classList.contains('has-bang'), errorClass: document.getElementById('runway').classList.contains('error') };
  // A reading two minutes old: the worker has stopped sending, so the panel must say unable to read.
  window.__emit({ status: 'ok', working: 3, waiting: 0, animation: 'trot', updatedAt: Date.now() - 120000 });
  await window.__wait(60);
  out.stale = { workingText: document.getElementById('working').textContent, errorClass: document.getElementById('runway').classList.contains('error'),
    caption: document.getElementById('caption').textContent };
  window.__emit({ status: 'ok', working: 3, waiting: 0, animation: 'trot' });
  await window.__wait(100);
  window.__hidden(true);
  await window.__wait(50);
  const h0 = window.__frames;
  await window.__wait(1000);
  out.hiddenFrames = window.__frames - h0;
  window.__emit({ status: 'ok', working: 7, waiting: 1, animation: 'sprint' });
  await window.__wait(60);
  out.hiddenUpdate = document.getElementById('working').textContent;
  window.__hidden(false);
  await window.__wait(600);
  const s0 = window.__frames;
  await window.__wait(600);
  out.shownFrames = window.__frames - s0;
  return out;
`

const reducedScript = `
  const cat = document.getElementById('cat');
  window.__emit({ status: 'ok', working: 6, waiting: 0, animation: 'sprint' });
  await window.__wait(60);
  const f0 = window.__frames, l0 = cat.style.left;
  await window.__wait(1500);
  const out = { frameChanges: window.__frames - f0, leftStart: l0, leftEnd: cat.style.left };
  window.__emit({ status: 'ok', working: 4, waiting: 0, animation: 'trot' });
  await window.__wait(60);
  out.workingText = document.getElementById('working').textContent;
  out.caption = document.getElementById('caption').textContent;
  return out;
`

// Frame continuity: sample the sprite column every 10 ms across a speed change. Each visible change
// must step by exactly one frame (mod the frame count), so a switch never skips or repeats one.
const continuityScript = `
  const cat = document.getElementById('cat');
  const col = () => Math.round(-parseFloat(cat.style.backgroundPosition.split(' ')[0]) / 96);
  const samples = [];
  window.__emit({ status: 'ok', working: 2, waiting: 0, animation: 'walk' });
  await window.__wait(400);
  for (let i = 0; i < 160; i++) {
    if (i === 60) window.__emit({ status: 'ok', working: 6, waiting: 0, animation: 'sprint' });
    samples.push(col());
    await window.__wait(10);
  }
  // Steps between distinct consecutive samples: each must be +1 (mod 4); a switch may not jump.
  const steps = [];
  for (let i = 1; i < samples.length; i++) {
    if (samples[i] !== samples[i - 1]) steps.push((samples[i] - samples[i - 1] + 4) % 4);
  }
  const out = { steps, changes: steps.length, distinct: [...new Set(samples)] };
  return out;
`

// Mirror: the "!" offset follows the head when the cat walks left (dir -1). Narrow runway, trot.
const mirrorScript = `
  const cat = document.getElementById('cat');
  const bang = document.getElementById('bang');
  window.__emit({ status: 'ok', working: 4, waiting: 1, animation: 'trot' });
  const offsets = {};
  const started = Date.now();
  while (Date.now() - started < 12000 && !(offsets.right && offsets.left)) {
    await window.__wait(50);
    const dir = /scaleX\\((-?1)\\)/.exec(cat.style.transform);
    const offset = parseFloat(bang.style.left) - parseFloat(cat.style.left);
    if (dir) offsets[dir[1] === '1' ? 'right' : 'left'] = offset;
  }
  return offsets;
`

const states = {
  sleep: { status: 'ok', working: 0, waiting: 0, animation: 'sleep' },
  walk: { status: 'ok', working: 2, waiting: 0, animation: 'walk' },
  trot: { status: 'ok', working: 4, waiting: 0, animation: 'trot' },
  sprint: { status: 'ok', working: 7, waiting: 3, animation: 'sprint' },
  waiting: { status: 'ok', working: 0, waiting: 2, animation: 'sleep' },
  capped: { status: 'ok', working: 50, waiting: 0, capped: true, animation: 'sprint' },
  error: { status: 'error', working: 0, waiting: 0, animation: 'sleep' }
}

try {
  await waitForBrowser()
  if (SHOTS) mkdirSync(shotsDir, { recursive: true })

  // 1. Speeds, waiting, error, hidden, reconnect (wide).
  {
    const page = await openPage(writePage('main', { theme: 'light', reduced: false, initial, script: mainScript }), 900, 400)
    const r = await page.evaluate('window.__done')
    await page.close()
    for (const s of r.speeds) {
      const want = speedCases.find((c) => c.working === s.working).caption
      check(`speed: ${s.working} working shows "${want}"`, s.caption === want, s.caption)
      check(`speed: ${s.working} working count text`, s.workingText === `${s.working} working`, s.workingText)
    }
    const f = Object.fromEntries(r.speeds.map((s) => [s.working, s.frames1s]))
    check('speed: sleep changes frames slowly (≤2/s)', f[0] <= 2, `frames/s=${f[0]}`)
    check('speed: walk faster than sleep', f[1] > f[0], `sleep=${f[0]} walk=${f[1]}`)
    check('speed: trot faster than walk', f[3] > f[1], `walk=${f[1]} trot=${f[3]}`)
    check('speed: sprint faster than trot', f[6] > f[3], `trot=${f[3]} sprint=${f[6]}`)
    check('waiting: shows "2 waiting for you", bang on, speed text kept (sleeping at 0)',
      r.waiting.waitingText === '2 waiting for you' && !r.waiting.waitingHidden && r.waiting.bang && r.waiting.caption === 'Sleeping', JSON.stringify(r.waiting))
    check('error: shows "unable to read", never 0', r.error.workingText === 'unable to read' && r.error.waitingHidden && !r.error.bang && r.error.errorClass, JSON.stringify(r.error))
    check('stale reading (2 min old) shows "unable to read", not the old count (review M2)',
      r.stale.workingText === 'unable to read' && r.stale.errorClass && r.stale.caption === 'unable to read', JSON.stringify(r.stale))
    check('hidden: animation stops (0 frames in 1 s hidden)', r.hiddenFrames === 0, `frames=${r.hiddenFrames}`)
    check('hidden: numbers still update while hidden', r.hiddenUpdate === '7 working', r.hiddenUpdate)
    check('shown again: animation resumes', r.shownFrames > 0, `frames=${r.shownFrames}`)
  }

  // 2. Reduced motion: still frame, no travel, numbers still update.
  {
    const page = await openPage(writePage('reduced', { theme: 'light', reduced: true, initial, script: reducedScript }), 900, 400)
    const r = await page.evaluate('window.__done')
    await page.close()
    check('reduced motion: no frame changes', r.frameChanges === 0, `changes=${r.frameChanges}`)
    check('reduced motion: no travel', r.leftStart === r.leftEnd, `${r.leftStart} -> ${r.leftEnd}`)
    check('reduced motion: numbers still update', r.workingText === '4 working' && r.caption === 'Trotting', `${r.workingText} / ${r.caption}`)
  }

  // 2b. Frame continuity across a speed change: no frame skipped or repeated.
  {
    const page = await openPage(writePage('continuity', { theme: 'light', reduced: false, initial, script: continuityScript }), 900, 400)
    const r = await page.evaluate('window.__done')
    await page.close()
    check('continuity: a speed change steps exactly one frame at a time', r.changes > 10 && r.steps.every((d) => d === 1), JSON.stringify(r.steps))
    check('continuity: all four frames of the walk and sprint rows appear', r.distinct.length === 4, JSON.stringify(r.distinct))
  }

  // 2c. Mirror: the "!" follows the head when the cat walks left (narrow runway, so it turns soon).
  {
    const page = await openPage(writePage('mirror', { theme: 'light', reduced: false, initial, script: mirrorScript }), 320, 400)
    const r = await page.evaluate('window.__done')
    await page.close()
    // Head centre is 66 px into the 96 px cell facing right, 30 px facing left. The mark's centre
    // is 48 px from its cell's left edge, so the offset is +18 facing right and -18 facing left.
    check('mirror: "!" offset is +18 px facing right', r.right === 18, JSON.stringify(r))
    check('mirror: "!" offset is -18 px facing left (mirrored)', r.left === -18, JSON.stringify(r))
  }

  // 3. Locale: Traditional Chinese.
  {
    const page = await openPage(writePage('zh', { theme: 'light', reduced: false, locale: 'zh-TW', initial: states.trot }), 900, 400)
    const working = await page.evaluate("document.getElementById('working').textContent")
    const caption = await page.evaluate("document.getElementById('caption').textContent")
    const title = await page.evaluate("document.getElementById('title').textContent")
    const requested = await page.evaluate("JSON.stringify((window.__requests || []).filter((r) => r.name === 'busy.locale'))")
    await page.close()
    check('locale zh-TW: count in Traditional Chinese', working === '4 個工作中', working)
    check('locale zh-TW: caption in Traditional Chinese', caption === '小跑', caption)
    check('locale zh-TW: title is 忙碌小寵物', title === '忙碌小寵物', title)
    check('locale zh-TW: the panel sends its locale to the worker', requested === JSON.stringify([{ name: 'busy.locale', input: { locale: 'zh-TW' } }]), requested)
  }

  // 3b. Traditional Chinese screenshots for the README.
  for (const [name, st, theme, width] of [
    ['zh-trot-light-900', states.trot, 'light', 900],
    ['zh-waiting-dark-320', states.waiting, 'dark', 320]
  ]) {
    const page = await openPage(writePage(name, { theme, reduced: false, locale: 'zh-TW', initial: st }), width, 420)
    await new Promise((r) => setTimeout(r, 400))
    await page.shot(SHOTS ? join(shotsDir, `panel-${name}.png`) : join(gen, `${name}.png`))
    await page.close()
  }

  // 4. Renders: every state, light and dark, narrow (320) and wide (900).
  for (const [label, st] of Object.entries(states)) {
    for (const theme of ['light', 'dark']) {
      for (const width of [320, 900]) {
        const name = `${label}-${theme}-${width}`
        const page = await openPage(writePage(name, { theme, reduced: false, initial: st }), width, 420)
        await new Promise((r) => setTimeout(r, 400))
        const working = await page.evaluate("document.getElementById('working').textContent")
        const waiting = await page.evaluate("document.getElementById('waiting').textContent")
        const waitingHidden = await page.evaluate("document.getElementById('waiting').hidden")
        const overflow = await page.evaluate('document.documentElement.scrollWidth > window.innerWidth')
        const expected = st.status === 'error' ? 'unable to read' : `${st.working}${st.capped ? '+' : ''} working`
        check(`render ${name}: count text`, working === expected, working)
        // Both numbers always show on a readable state, "0 waiting" included.
        if (st.status === 'ok') check(`render ${name}: waiting chip`, waiting === `${st.waiting}${st.capped ? '+' : ''} waiting for you` && !waitingHidden, waiting)
        if (st.status === 'error') check(`render ${name}: no 0 shown`, !/\b0 working\b/.test(working) && waitingHidden, working)
        check(`render ${name}: no horizontal overflow`, !overflow, '')
        if (SHOTS) await page.shot(join(shotsDir, `panel-${name}.png`))
        else await page.shot(join(gen, `${name}.png`))
        await page.close()
      }
    }
  }
} catch (err) {
  check('harness ran to completion', false, err.stack ?? String(err))
} finally {
  edge.kill()
  server.close()
  // Edge may still hold its profile for a moment; a leftover temp folder is harmless.
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }) } catch {}
}

for (const c of checks) console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name}${c.ok ? '' : `  [${c.detail}]`}`)
const failed = checks.filter((c) => !c.ok).length
console.log(`\n${checks.length - failed}/${checks.length} checks passed`)
if (SHOTS) console.log(`screenshots written to ${shotsDir}`)
process.exit(failed ? 1 : 0)

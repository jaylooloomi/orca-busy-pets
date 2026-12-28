// Browser checks for the panel (plan section 6: speeds, waiting, error, hidden, reduced motion,
// light and dark, narrow and wide, and the choice of pet). Runs the real panel/index.html + panel/app.js in headless
// Microsoft Edge, driven over the Chrome DevTools protocol, with a mock `window.orca` that only
// answers `busy.state`, `busy.pet` and `busy.changed`. Synthetic counts only; real time, about 1 minute.
// Every page has its own origin (<name>.localhost), so its own localStorage, like a plugin's panels in Orca.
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
import { PETS } from '../src/pets.js'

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
// `saved`: what localStorage holds before the panel starts (null: nothing; 'keep': leave it as it is).
// `storage: false`: localStorage throws, as in a browser client's sandboxed frame.
function buildPage({ theme, reduced, locale = 'en', initial, script, saved = null, storage = true }) {
  const mock = `<script>
  ${saved === 'keep' ? '' : 'localStorage.clear();'}
  ${saved && saved !== 'keep' ? `localStorage.setItem('busy-pets.pet', ${JSON.stringify(saved)});` : ''}
  ${storage ? '' : "Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('denied', 'SecurityError'); } });"}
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
        // The pet part of the worker (src/worker.ts): it keeps the choice in memory and tells every open panel.
        // Panels in frames of one page share the worker of the top page.
        const w = window.top.__worker;
        if (name === 'busy.pet') {
          return window.__wait(0).then(() => {
            if (w.pet !== input.pet) { w.pet = input.pet; for (const post of w.panels) post(); }
            return { pet: w.pet };
          });
        }
        return name === 'busy.state' ? Promise.resolve({ ...stamp(window.__initial), pet: w.pet }) : Promise.reject(new Error('unknown'));
      }
    }
  };
  // The worker stamps every reading with the time it was read. Scenarios that do not say a time get
  // "now", so only the stale check sends an old one.
  const stamp = (s) => (s && s.status === 'ok' && s.updatedAt === undefined ? { ...s, updatedAt: Date.now() } : s);
  let latest = window.__initial;
  window.top.__worker ||= { pet: null, panels: [] };
  window.__emit = (state) => {
    latest = state;
    (window.__handlers['busy.changed'] || []).forEach((f) => f({ pet: window.top.__worker.pet, ...stamp(state) }));
  };
  window.top.__worker.panels.push(() => window.__emit(latest));
  window.__pets = () => (window.__requests || []).filter((r) => r.name === 'busy.pet').map((r) => r.input.pet);
  // What the panel shows of the pet.
  window.__look = () => {
    const el = document.getElementById('pet'), runway = document.getElementById('runway');
    return { sheet: /([a-z]+)-sheet/.exec(getComputedStyle(el).backgroundImage)?.[1], bangSheet: /([a-z]+)-sheet/.exec(getComputedStyle(document.getElementById('bang')).backgroundImage)?.[1],
      stage: runway.dataset.stage, label: el.getAttribute('aria-label'), checked: [...document.querySelectorAll('#pets input:checked')].map((i) => i.value).join(),
      caption: document.getElementById('caption').textContent, working: document.getElementById('working').textContent };
  };
  window.__hidden = (value) => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => value });
    document.dispatchEvent(new Event('visibilitychange'));
  };
  window.__wait = (ms) => new Promise((r) => setTimeout(r, ms));
  // Counts changes of the cat's sprite position: one change per animation frame shown.
  let last = null;
  window.__frames = 0;
  setInterval(() => {
    const bp = document.getElementById('pet').style.backgroundPosition;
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
  return `http://${name.toLowerCase()}.localhost:${port}/${file.slice(root.length + 1).split('\\').join('/')}`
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
    new Promise((ok, bad) => {
      const i = ++id
      // An answer that never comes fails the run with its name, instead of hanging it.
      const timer = setTimeout(() => bad(new Error(`${method} got no answer in 30 s: ${url}`)), 30_000)
      pending.set(i, { ok: (v) => { clearTimeout(timer); ok(v) }, bad: (e) => { clearTimeout(timer); bad(e) } })
      ws.send(JSON.stringify({ id: i, method, params }))
    })
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
  const loaded = new Promise((ok) => {
    const prev = ws.onmessage
    ws.onmessage = (ev) => { prev(ev); if (JSON.parse(ev.data).method === 'Page.loadEventFired') ok() }
  })
  await send('Page.navigate', { url })
  await Promise.race([loaded, new Promise((_, bad) => setTimeout(() => bad(new Error(`no load event in 30 s: ${url}`)), 30_000).unref())])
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
  const key = async (key, code, keyCode) => {
    for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode: keyCode })
  }
  return { evaluate, shot, close, key, send }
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
  const cat = document.getElementById('pet');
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
  const cat = document.getElementById('pet');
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
  const cat = document.getElementById('pet');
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

// The same speeds for every pet: frames shown and pixels travelled in one second, per state.
const petSpeedScript = `
  const el = document.getElementById('pet');
  const out = {};
  for (const [animation, working] of [['walk', 1], ['trot', 3], ['sprint', 6]]) {
    window.__emit({ status: 'ok', working, waiting: 0, animation });
    await window.__wait(60);
    const f = window.__frames, x = parseFloat(el.style.left), t = performance.now();
    await window.__wait(1000);
    out[animation] = { frames: window.__frames - f, pxPerSec: Math.round((parseFloat(el.style.left) - x) / (performance.now() - t) * 1000), caption: document.getElementById('caption').textContent };
  }
  return out;
`

/** Runs `fn` over `items`, at most `limit` at a time. */
async function pool(items, limit, fn) {
  const queue = [...items]
  await Promise.all(Array.from({ length: limit }, async () => {
    while (queue.length) await fn(queue.shift())
  }))
}

// Colours and boxes of one render. The water's two colours come from the page's own variables.
const lookScript = `(() => {
  const rgb = (c) => (c.match(/[\\d.]+/g) || []).map(Number);
  const hex = (name) => { const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim(); return [1, 3, 5].map((i) => parseInt(v.slice(i, i + 2), 16)); };
  const on = getComputedStyle(document.querySelector('#pets input:checked + span')), off = getComputedStyle(document.querySelector('#pets input:not(:checked) + span'));
  const labels = [...document.querySelectorAll('#pets span')];
  return { overflow: document.documentElement.scrollWidth > innerWidth,
    inside: labels.every((l) => { const b = l.getBoundingClientRect(); return b.left >= 0 && b.right <= innerWidth && b.height > 0 && l.scrollWidth <= l.clientWidth; }),
    names: labels.map((l) => l.textContent), caption: document.getElementById('caption').textContent,
    on: { color: rgb(on.color), background: rgb(on.backgroundColor) }, off: { color: rgb(off.color) },
    chip: rgb(getComputedStyle(document.getElementById('pets')).backgroundColor), water: [hex('--sea-top'), hex('--sea-deep')] };
})()`

/** WCAG contrast of two opaque colours, [r, g, b]. */
function contrast(a, b) {
  const lum = (c) => {
    const [r, g, bl] = c.slice(0, 3).map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4))
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl
  }
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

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

  // 2d. The choice of pet, by keyboard, at 320 px. The worker of the mock remembers it like the real one.
  {
    const url = writePage('choice', { theme: 'light', reduced: false, initial: states.trot, saved: 'keep' })
    let page = await openPage(url, 320, 420)
    const cat = await page.evaluate('window.__look()')
    check('pet: the default is the cat', cat.sheet === 'cat' && cat.stage === 'track' && cat.checked === 'cat' && cat.caption === 'Trotting', JSON.stringify(cat))
    check('pet: nothing chosen, nothing sent to the worker', (await page.evaluate('window.__pets().length')) === 0)
    const { nodes } = await page.send('Accessibility.getFullAXTree')
    const named = nodes.filter((n) => ['radio', 'group', 'radiogroup'].includes(n.role?.value) && !n.ignored).map((n) => `${n.role.value}:${n.name?.value}`)
    check('pet: a screen reader gets a named group and a named radio button per pet', ['group:Choose a pet', 'radio:Cat', 'radio:Little orca'].every((n) => named.includes(n)), JSON.stringify(named))
    await page.key('Tab', 'Tab', 9)
    const focus = await page.evaluate(`(() => { const i = document.activeElement; const s = i.nextElementSibling && getComputedStyle(i.nextElementSibling);
      return { value: i.value, outline: s && s.outlineStyle + ' ' + s.outlineWidth } })()`)
    check('pet: one Tab reaches the choice, with a visible focus ring', focus.value === 'cat' && focus.outline === 'solid 2px', JSON.stringify(focus))
    // All in the same task as the change, before the worker can answer: what the panel shows at once, and
    // then a reading the worker sent before it heard of the choice, which still says cat and must not undo it.
    await page.evaluate(`document.getElementById('pets').addEventListener('change', () => {
      window.__atOnce = window.__look();
      window.__emit({ status: 'ok', working: 4, waiting: 0, animation: 'trot', pet: 'cat' });
      window.__afterOld = window.__look().sheet;
    }, { once: true })`)
    await page.key('ArrowRight', 'ArrowRight', 39)
    const atOnce = await page.evaluate('window.__atOnce')
    check('pet: the arrow key changes the panel at once (sheet, "!" sheet, sea, words, label)',
      atOnce?.sheet === 'orca' && atOnce.bangSheet === 'orca' && atOnce.stage === 'sea' && atOnce.checked === 'orca' && atOnce.caption === 'Swimming fast' && atOnce.label === 'Busy Pets: Little orca', JSON.stringify(atOnce))
    check('pet: the counts do not change', atOnce?.working === cat.working, atOnce?.working)
    await page.evaluate('window.__wait(200)')
    const old = await page.evaluate('({ after: window.__afterOld, later: window.__look().sheet })')
    check('pet: an older report does not undo a choice on its way', old.after === 'orca' && old.later === 'orca', JSON.stringify(old))
    check('pet: the worker is told once', JSON.stringify(await page.evaluate('window.__pets()')) === '["orca"]', JSON.stringify(await page.evaluate('window.__pets()')))
    // The worker restarts while the panel is open: it reports null and gets the choice again, once.
    await page.evaluate("window.__worker.pet = null; window.__emit({ status: 'ok', working: 4, waiting: 0, animation: 'trot' })")
    await page.evaluate('window.__wait(100)')
    const again = await page.evaluate('({ pets: window.__pets(), worker: window.__worker.pet, sheet: window.__look().sheet })')
    check('pet: a restarted worker gets the choice again from the open panel', again.worker === 'orca' && again.pets.length === 2 && again.sheet === 'orca', JSON.stringify(again))
    await page.evaluate("window.__emit({ status: 'ok', working: 4, waiting: 0, animation: 'trot', pet: 'dragon' })")
    check('pet: an unknown id from the worker is the cat', (await page.evaluate('window.__look().sheet')) === 'cat')
    await page.evaluate("document.querySelector('#pets input[value=orca]').click()")
    await page.close()
    // The same address again: a new page and a new worker, the storage left alone.
    page = await openPage(url, 320, 420)
    const back = await page.evaluate('({ ...window.__look(), pets: window.__pets(), worker: window.__worker.pet })')
    await page.close()
    check('pet: a reopened panel shows the remembered orca and tells the new worker', back.sheet === 'orca' && back.checked === 'orca' && back.worker === 'orca' && back.pets.length === 1, JSON.stringify(back))
  }

  // 2e. An unknown remembered id, no storage at all, and two open copies of the panel.
  await pool([
    async () => {
      const page = await openPage(writePage('unknown', { theme: 'light', reduced: false, initial: states.trot, saved: 'dragon' }), 320, 420)
      const r = await page.evaluate('({ ...window.__look(), sent: window.__pets().length })')
      await page.close()
      check('pet: an unknown remembered id is the cat, and is not sent', r.sheet === 'cat' && r.checked === 'cat' && r.sent === 0, JSON.stringify(r))
    },
    async () => {
      const page = await openPage(writePage('nostorage', { theme: 'light', reduced: false, initial: states.trot, storage: false }), 320, 420)
      await page.evaluate("document.querySelector('#pets input[value=orca]').click()")
      await page.evaluate("window.__wait(50).then(() => { window.__worker.pet = null; window.__emit({ status: 'ok', working: 4, waiting: 0, animation: 'trot' }); return window.__wait(50) })")
      const r = await page.evaluate('({ ...window.__look(), worker: window.__worker.pet })')
      await page.close()
      check('pet: without storage the choice still works while the panel is open', r.sheet === 'orca' && r.worker === 'orca' && r.working === '4 working', JSON.stringify(r))
    },
    async () => {
      const inner = new URL(writePage('copies', { theme: 'light', reduced: false, initial: states.trot }))
      const file = join(gen, 'copies-top.html')
      writeFileSync(file, `<!doctype html><script>window.__worker = { pet: null, panels: [] }</script><iframe src="copies.html" width="340" height="400"></iframe><iframe src="copies.html" width="340" height="400"></iframe>`)
      const page = await openPage(new URL('copies-top.html', inner).href, 760, 420)
      await page.evaluate("frames[0].document.querySelector('#pets input[value=orca]').click()")
      await new Promise((r) => setTimeout(r, 150))
      const r = await page.evaluate('({ other: frames[1].__look(), sent: [frames[0].__pets().length, frames[1].__pets().length] })')
      await page.close()
      check('pet: another open copy follows, and does not answer back', r.other.sheet === 'orca' && r.other.checked === 'orca' && r.other.stage === 'sea' && r.sent.join() === '1,0', JSON.stringify(r))
    }
  ], 3, (run) => run())

  // 2f. The orca moves like the cat: same speeds, still under reduced motion, "!" over its head.
  {
    const speeds = {}
    for (const pet of Object.keys(PETS)) {
      const page = await openPage(writePage(`speed-${pet}`, { theme: 'dark', reduced: false, initial, saved: pet, script: petSpeedScript }), 900, 420)
      speeds[pet] = await page.evaluate('window.__done')
      await page.close()
    }
    for (const animation of ['walk', 'trot', 'sprint']) {
      const a = speeds.cat[animation], b = speeds.orca[animation]
      check(`orca: ${animation} is as fast as the cat's`, Math.abs(a.frames - b.frames) <= 1 && a.pxPerSec > 0 && Math.abs(a.pxPerSec - b.pxPerSec) <= Math.max(3, a.pxPerSec * 0.08), JSON.stringify({ cat: a, orca: b }))
      check(`orca: ${animation} has its own word`, b.caption === PETS.orca.words.en[animation], b.caption)
    }
    const page = await openPage(writePage('orca-reduced', { theme: 'light', reduced: true, initial, saved: 'orca', script: reducedScript }), 900, 420)
    const r = await page.evaluate('window.__done')
    await page.close()
    check('orca: reduced motion is a still frame, no travel, numbers still update', r.frameChanges === 0 && r.leftStart === r.leftEnd && r.workingText === '4 working' && r.caption === 'Swimming fast', JSON.stringify(r))
    const turn = await openPage(writePage('orca-mirror', { theme: 'light', reduced: false, initial, saved: 'orca', script: mirrorScript }), 320, 420)
    const m = await turn.evaluate('window.__done')
    const bang = await turn.evaluate("getComputedStyle(document.getElementById('bang')).display !== 'none'")
    await turn.close()
    // Head centre 37 of 48: 74 px in the 96 px cell facing right, 22 px facing left; the mark's centre is 48.
    check('orca: the "!" shows over the head on both sides (+26, -26 px)', bang && m.right === 26 && m.left === -26, JSON.stringify(m))
  }

  // 2g. Fit and contrast at 320 px: both pets, both languages, both themes. Screenshots of the orca.
  const looks = []
  for (const pet of Object.keys(PETS)) for (const theme of ['light', 'dark']) for (const locale of ['en', 'zh-TW']) looks.push({ pet, theme, locale })
  await pool(looks, 4, async ({ pet, theme, locale }) => {
    const name = `look-${pet}-${theme}-${locale}`
    const page = await openPage(writePage(name, { theme, reduced: false, locale, initial: states.sprint, saved: pet }), 320, 420)
    const r = await page.evaluate(lookScript)
    await page.close()
    check(`${name}: nothing overflows 320 px and the choice is whole`, !r.overflow && r.inside, JSON.stringify(r))
    check(`${name}: names in the language`, r.names.join() === Object.values(PETS).map((p) => p.name[locale]).join(), r.names.join())
    check(`${name}: word in the language`, r.caption === PETS[pet].words[locale].sprint, r.caption)
    // Orca's own panel backgrounds: white, and #0a0a0a / #302824 in dark themes.
    const panels = theme === 'light' ? [[255, 255, 255]] : [[10, 10, 10], [48, 40, 36]]
    const text = Math.min(contrast(r.on.color, r.on.background), contrast(r.off.color, r.chip))
    check(`${name}: choice text contrast is at least 4.5`, text >= 4.5, text.toFixed(2))
    const ring = Math.min(...panels.map((p) => contrast(r.on.background, p)), contrast(r.on.background, r.chip))
    check(`${name}: chosen pill and focus ring stand out at least 3 to 1`, ring >= 3, ring.toFixed(2))
    if (pet === 'orca') {
      // The orca's edge against the water: its black body in light water, its pale rim in dark water.
      const edge = theme === 'light' ? [24, 28, 40] : [156, 190, 222]
      const water = Math.min(...r.water.map((c) => contrast(edge, c)))
      check(`${name}: the orca stands out from the water at least 3 to 1, top and bottom`, water >= 3, water.toFixed(2))
    }
  })
  await pool([
    ['orca-sleep-light-900', states.sleep, 'light', 900, 'en'],
    ['orca-walk-dark-320', states.walk, 'dark', 320, 'en'],
    ['orca-trot-dark-900', states.trot, 'dark', 900, 'en'],
    ['orca-sprint-light-320', states.sprint, 'light', 320, 'en'],
    ['orca-error-dark-320', states.error, 'dark', 320, 'en'],
    ['orca-zh-trot-light-320', states.trot, 'light', 320, 'zh-TW'],
    ['orca-zh-waiting-dark-320', states.waiting, 'dark', 320, 'zh-TW']
  ], 1, async ([name, st, theme, width, locale]) => {
    const page = await openPage(writePage(name, { theme, reduced: false, locale, initial: st, saved: 'orca' }), width, 420)
    await new Promise((r) => setTimeout(r, 400))
    const seen = await page.evaluate('window.__look()')
    check(`render ${name}: the orca in its sea`, seen.sheet === 'orca' && seen.stage === 'sea', JSON.stringify(seen))
    await page.shot(SHOTS ? join(shotsDir, `panel-${name}.png`) : join(gen, `${name}.png`))
    await page.close()
  })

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
  const renders = Object.entries(states).flatMap(([label, st]) => ['light', 'dark'].flatMap((theme) => [320, 900].map((width) => ({ label, st, theme, width }))))
  await pool(renders, 4, async ({ label, st, theme, width }) => {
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
  })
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

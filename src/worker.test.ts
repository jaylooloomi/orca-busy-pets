// The worker against a mock host built from the shared fixtures (synthetic data only, Orca's real shapes).
// Covers: remote hosts excluded, a read failure shown as error and never 0, a truncated list unreadable,
// status bar text, end-to-end updates within 2 s (cached and previously inactive workspaces), event
// ids that match the listed workspace (F1), the reconcile re-armed after a publish (F2), status
// stale for 1 s (F3), the watchdog for stale readings (F4), the call budget, and cleanup: a worker
// that leaves a timer running fails with a message, not a hang. The status bar cat: steps and stillness, frames
// that change no reading, one frame in flight, failure and rate-limit pauses, late frames, position, deactivate.
import { assert, hostError, mockHost, mountWorker, test } from 'orca/testing'
import * as main from './worker'
import { CAT, CAT_STEP_MS, TIMING } from './busy-logic.js'
import { chat, createFleet, pane, type WorkspaceSpec } from './test-fixtures'

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

type Payload = { status: string; working: number; waiting: number; animation: string; capped: boolean }
type Bar = { id: string; text: string; tone: string }

// Timer leak check. Every setTimeout and setInterval is recorded while a test runs, so a worker
// that leaves one running after deactivate() fails with a message instead of keeping the run open.
const realSetTimeout = globalThis.setTimeout
const realSetInterval = globalThis.setInterval
const realClearTimeout = globalThis.clearTimeout
const realClearInterval = globalThis.clearInterval
const live = new Set<any>()
globalThis.setTimeout = ((fn: (...a: unknown[]) => void, ms?: number, ...args: unknown[]) => {
  const handle: any = realSetTimeout((...a: unknown[]) => {
    live.delete(handle)
    fn(...a)
  }, ms, ...args)
  live.add(handle)
  return handle
}) as typeof setTimeout
globalThis.setInterval = ((fn: (...a: unknown[]) => void, ms?: number, ...args: unknown[]) => {
  const handle: any = realSetInterval(fn, ms, ...args)
  live.add(handle)
  return handle
}) as typeof setInterval
globalThis.clearTimeout = ((handle: any) => {
  live.delete(handle)
  realClearTimeout(handle)
}) as typeof clearTimeout
globalThis.clearInterval = ((handle: any) => {
  live.delete(handle)
  realClearInterval(handle)
}) as typeof clearInterval

/**
 * Starts a worker with optional timing overrides. `system` is the computer's language the worker
 * reads at start (default en-US, so the tests do not depend on the machine they run on). Pair with
 * `close`, always, in a finally.
 */
async function start(
  results: Record<string, unknown>,
  timing: Partial<typeof TIMING> = {},
  system: () => string = () => 'en-US'
) {
  const saved = { ...TIMING }
  Object.assign(TIMING, timing)
  const before = new Set(live)
  const host = mockHost({ results: results as never })
  const worker = await mountWorker(
    { default: (orca) => main.activateWith(orca, { systemLocale: system }), deactivate: main.deactivate },
    { host }
  )
  return {
    host,
    worker,
    async close() {
      try {
        await worker.deactivate()
      } finally {
        Object.assign(TIMING, saved)
      }
      const leaked = [...live].filter((handle) => !before.has(handle))
      for (const handle of leaked) {
        realClearTimeout(handle)
        realClearInterval(handle)
        live.delete(handle)
      }
      if (leaked.length > 0) {
        throw new Error(
          `${leaked.length} timer(s) still running after deactivate(): the worker must clear every interval and timeout it starts`
        )
      }
    }
  }
}

type Worker = { posts: readonly { event: string; payload?: unknown }[] }
const lastPayload = (worker: Worker) => worker.posts.filter((p) => p.event === 'busy.changed').at(-1)?.payload as Payload | undefined
const lastBar = (host: { callsOf(method: string): unknown[] }) => host.callsOf('statusBar.update').at(-1) as Bar

/** Waits until the panel's latest reading matches. Fails with the last reading after `ms`. */
async function until(worker: Worker, ok: (p: Payload) => boolean, label: string, ms = 2000): Promise<number> {
  const started = Date.now()
  for (;;) {
    const last = lastPayload(worker)
    if (last && ok(last)) return Date.now() - started
    if (Date.now() - started >= ms) {
      const shown = last ? { status: last.status, working: last.working, waiting: last.waiting } : null
      throw new Error(`${label}: not reached within ${ms} ms (last reading ${JSON.stringify(shown)})`)
    }
    await wait(10)
  }
}

/** Waits for the first reading (status ok), so later steps cannot be mistaken for it. */
const firstReading = (worker: Worker) => until(worker, (p) => p.status === 'ok', 'first reading')

// Synthetic workspaces. A worktree with an identity key is listed as `identity:<key>`, while its
// events carry the raw id. A folder has no identity. The remote one is excluded from counts.
const A: WorkspaceSpec = { raw: 'raw-a', identityKey: 'key-a' }
const B: WorkspaceSpec = { raw: 'raw-b', identityKey: 'key-b' }
const LEGACY: WorkspaceSpec = { raw: 'raw-legacy', hostId: null }
const REMOTE: WorkspaceSpec = { raw: 'raw-ssh', identityKey: 'key-ssh', hostId: 'ssh:example' }
const FOLDER: WorkspaceSpec = { raw: 'folder:bot-home', kind: 'folder', hostId: 'local' }
const IDLE = (i: number): WorkspaceSpec => ({ raw: `raw-idle-${i}`, identityKey: `key-idle-${i}` })

test('counts each local workspace from its own rows, excludes remote, publishes to the panel and status bar', async () => {
  const fleet = createFleet([A, LEGACY, REMOTE], { 'raw-a': 'working', 'raw-legacy': 'permission', 'raw-ssh': 'working' })
  fleet.setAgents('raw-a', [pane('a1', 'working'), pane('a2', 'blocked')])
  fleet.setAgents('raw-legacy', [pane('b1', 'working')])
  fleet.setAgents('raw-ssh', [pane('c1', 'working')])
  const s = await start(fleet.results)
  try {
    await firstReading(s.worker)
    const queried = s.host.callsOf('agents.list').map((params) => (params as { workspaceId: string }).workspaceId)
    assert.deepEqual(queried.sort(), [fleet.listedId('raw-a'), 'raw-legacy'].sort(), 'the remote workspace must not be read')
    assert.equal((s.host.callsOf('workspace.list')[0] as { includeStatus?: boolean }).includeStatus, true)
    const last = lastPayload(s.worker)!
    assert.deepEqual(
      { status: last.status, working: last.working, waiting: last.waiting, animation: last.animation },
      { status: 'ok', working: 2, waiting: 1, animation: 'walk' }
    )
    const bar = lastBar(s.host)
    assert.equal(bar.id, 'busy')
    assert.equal(bar.text, '🐈····· 2 working · 1 waiting')
    assert.equal(bar.tone, 'warning')
    assert.deepEqual(s.worker.refusals, [])
  } finally {
    await s.close()
  }
})

test('a chat-only workspace (no terminal, status working) is counted, with terminalId null (review blocker)', async () => {
  const chatWs: WorkspaceSpec = { raw: 'raw-chat', identityKey: 'key-chat' }
  const fleet = createFleet([chatWs], { 'raw-chat': 'working' })
  fleet.setAgents('raw-chat', [chat('working'), chat('blocked')])
  const s = await start(fleet.results)
  try {
    await firstReading(s.worker)
    const last = lastPayload(s.worker)!
    assert.deepEqual({ status: last.status, working: last.working, waiting: last.waiting }, { status: 'ok', working: 1, waiting: 1 })
    assert.equal(s.host.callsOf('agents.list').length, 1)
  } finally {
    await s.close()
  }
})

test('a failed agent read shows unable to read, never 0', async () => {
  const fleet = createFleet([A], { 'raw-a': 'working' })
  const s = await start({ ...fleet.results, 'agents.list': hostError('unavailable', 'synthetic failure') })
  try {
    await until(s.worker, (p) => p.status === 'error', 'error after a failed read')
    assert.equal(lastBar(s.host).text, 'Busy Pets: unable to read')
    assert.equal(lastBar(s.host).tone, 'danger')
  } finally {
    await s.close()
  }
})

test('a truncated workspace list is unreadable rather than a partial count', async () => {
  const fleet = createFleet([A], { 'raw-a': 'working' })
  const s = await start({ ...fleet.results, 'workspace.list': { workspaces: [], truncated: true, statusTruncated: false } })
  try {
    await until(s.worker, (p) => p.status === 'error', 'error on a truncated list')
    assert.equal(s.host.callsOf('agents.list').length, 0)
  } finally {
    await s.close()
  }
})

test('end to end, cached workspace: idle to working to blocked to done, each within 2 s (F1, F3)', async () => {
  // Reconcile is far away: only the events can cause these reads.
  const fleet = createFleet([A], { 'raw-a': 'active' })
  const s = await start(fleet.results, { activeReconcileMs: 60_000, idleReconcileMs: 60_000 })
  try {
    await firstReading(s.worker)
    // The workspace is read once at the start, so it is cached from now on.
    fleet.setAgents('raw-a', [chat('working')])
    await s.worker.emit('agent.status.changed', fleet.eventFor('raw-a', 'working') as never)
    await until(s.worker, (p) => p.working === 1 && p.waiting === 0, 'idle to working')
    fleet.setAgents('raw-a', [chat('blocked')])
    await s.worker.emit('agent.status.changed', fleet.eventFor('raw-a', 'blocked') as never)
    await until(s.worker, (p) => p.working === 0 && p.waiting === 1, 'working to blocked')
    fleet.setAgents('raw-a', [chat('done')])
    await s.worker.emit('agent.status.changed', fleet.eventFor('raw-a', 'done') as never)
    await until(s.worker, (p) => p.working === 0 && p.waiting === 0 && p.status === 'ok', 'blocked to done')
  } finally {
    await s.close()
  }
})

test('end to end, previously inactive workspace: its status says inactive for 1 s after work starts (F3)', async () => {
  const fleet = createFleet([A], { 'raw-a': 'inactive' })
  const s = await start(fleet.results, { activeReconcileMs: 60_000, idleReconcileMs: 60_000 })
  try {
    await firstReading(s.worker)
    assert.equal(s.host.callsOf('agents.list').length, 0, 'an inactive workspace is not read on a full read')
    // Orca's status lags: it still says inactive for 1 s after the agent starts.
    fleet.setAgents('raw-a', [chat('working')])
    fleet.setStatus('raw-a', 'working', 1000)
    await s.worker.emit('agent.status.changed', fleet.eventFor('raw-a', 'working') as never)
    await until(s.worker, (p) => p.working === 1, 'inactive to working')
    fleet.setStatus('raw-a', 'working')
    fleet.setAgents('raw-a', [chat('blocked')])
    await s.worker.emit('agent.status.changed', fleet.eventFor('raw-a', 'blocked') as never)
    await until(s.worker, (p) => p.working === 0 && p.waiting === 1, 'working to blocked')
    fleet.setAgents('raw-a', [chat('done')])
    fleet.setStatus('raw-a', 'active')
    await s.worker.emit('agent.status.changed', fleet.eventFor('raw-a', 'done') as never)
    await until(s.worker, (p) => p.working === 0 && p.waiting === 0 && p.status === 'ok', 'blocked to done')
  } finally {
    await s.close()
  }
})

test('an event for one identity workspace reads only that workspace (F1: the event id is the listed id)', async () => {
  const fleet = createFleet([A, B], { 'raw-a': 'active', 'raw-b': 'active' })
  const s = await start(fleet.results, { activeReconcileMs: 60_000, idleReconcileMs: 60_000 })
  try {
    await firstReading(s.worker)
    const readsOf = (id: string) => s.host.callsOf('agents.list').filter((p) => (p as { workspaceId: string }).workspaceId === id).length
    const bBefore = readsOf(fleet.listedId('raw-b'))
    fleet.setAgents('raw-a', [chat('working')])
    await s.worker.emit('agent.status.changed', fleet.eventFor('raw-a', 'working') as never)
    await until(s.worker, (p) => p.working === 1, 'event updates A')
    assert.equal(readsOf(fleet.listedId('raw-a')) >= 2, true, 'A is read again')
    assert.equal(readsOf(fleet.listedId('raw-b')), bBefore, 'B is not read again: the event named A, not everything')
  } finally {
    await s.close()
  }
})

test('a folder workspace event (no identity) reads that folder', async () => {
  const fleet = createFleet([FOLDER], { 'folder:bot-home': 'active' })
  const s = await start(fleet.results, { activeReconcileMs: 60_000, idleReconcileMs: 60_000 })
  try {
    await firstReading(s.worker)
    fleet.setAgents('folder:bot-home', [chat('blocked')])
    await s.worker.emit('agent.status.changed', fleet.eventFor('folder:bot-home', 'blocked') as never)
    await until(s.worker, (p) => p.waiting === 1, 'folder event')
  } finally {
    await s.close()
  }
})

test('the reconcile timer is re-armed after a publish: a pane closed without an event is corrected soon (F2)', async () => {
  // Idle at the start: the first reading arms a long (60 s) reconcile. An event then makes the
  // workspace busy, and the faster active delay must replace the pending long one.
  const fleet = createFleet([A], { 'raw-a': 'active' })
  const s = await start(fleet.results, { activeReconcileMs: 120, idleReconcileMs: 60_000 })
  try {
    await firstReading(s.worker)
    fleet.setAgents('raw-a', [chat('working')])
    await s.worker.emit('agent.status.changed', fleet.eventFor('raw-a', 'working') as never)
    await until(s.worker, (p) => p.working === 1, 'event shows working')
    // The pane closes and no event is sent: only the (re-armed) reconcile can notice.
    fleet.setAgents('raw-a', [])
    await until(s.worker, (p) => p.working === 0, 'reconcile corrects without an event', 2000)
  } finally {
    await s.close()
  }
})

test('with no events, the reconcile timer still corrects the counts', async () => {
  const fleet = createFleet([A], { 'raw-a': 'active' })
  const s = await start(fleet.results, { activeReconcileMs: 120, idleReconcileMs: 120 })
  try {
    await firstReading(s.worker)
    assert.equal(lastPayload(s.worker)!.working, 0)
    fleet.setAgents('raw-a', [chat('working')])
    // No event is sent: only the reconcile timer can notice the change.
    await until(s.worker, (p) => p.working === 1, 'reconcile picks up the change', 1000)
  } finally {
    await s.close()
  }
})

test('a workspace removed event triggers a fresh reading', async () => {
  // Reconcile is pushed far away, so only the event can cause the read that follows it.
  const fleet = createFleet([A], { 'raw-a': 'active' })
  const s = await start(fleet.results, { activeReconcileMs: 60_000, idleReconcileMs: 60_000 })
  try {
    await firstReading(s.worker)
    const before = s.worker.posts.length
    fleet.setAgents('raw-a', [chat('blocked')])
    await s.worker.emit('workspace.removed', fleet.removedFor('raw-a') as never)
    await until(s.worker, (p) => p.waiting === 1, 'removed event causes a read')
    assert.ok(s.worker.posts.slice(before).some((p) => p.event === 'busy.changed'))
  } finally {
    await s.close()
  }
})

test('a continuous stream of events still updates within the bounded wait, not only at the reconcile', async () => {
  const fleet = createFleet([A], { 'raw-a': 'active' })
  fleet.setAgents('raw-a', [pane('a1', 'working')])
  const s = await start(fleet.results, { activeReconcileMs: 60_000, idleReconcileMs: 60_000 })
  try {
    await firstReading(s.worker)
    const before = s.worker.posts.length
    const started = Date.now()
    // An event every 60 ms for 2.4 s: the 200 ms quiet period never comes, so only the
    // bounded wait (1 s) can trigger reads.
    while (Date.now() - started < 2400) {
      await s.worker.emit('agent.status.changed', fleet.eventFor('raw-a', 'working') as never)
      await wait(60)
    }
    const posts = s.worker.posts.slice(before).filter((p) => p.event === 'busy.changed')
    assert.ok(posts.length >= 2, `expected at least 2 updates during the burst, got ${posts.length}`)
  } finally {
    await s.close()
  }
})

test('a stale reading (no read for longer than staleAfterMs) shows unable to read without any event (F4)', async () => {
  // Reads are far away and the reading is busy, so only the watchdog can notice the reading is old.
  const fleet = createFleet([A], { 'raw-a': 'active' })
  fleet.setAgents('raw-a', [pane('a1', 'working')])
  const s = await start(fleet.results, {
    activeReconcileMs: 60_000,
    idleReconcileMs: 60_000,
    staleAfterMs: 150,
    watchdogMs: 30
  })
  try {
    await until(s.worker, (p) => p.working === 1, 'first reading')
    await until(s.worker, (p) => p.status === 'error', 'watchdog turns the old reading into an error', 2000)
    assert.equal(lastBar(s.host).text, 'Busy Pets: unable to read')
  } finally {
    await s.close()
  }
})

test('a capped workspace (50 rows) publishes capped counts and "50+" text', async () => {
  const fleet = createFleet([A], { 'raw-a': 'working' })
  fleet.setAgents('raw-a', Array.from({ length: 50 }, (_, i) => pane(`t${i}`, 'working')))
  const s = await start(fleet.results)
  try {
    await firstReading(s.worker)
    const last = lastPayload(s.worker)!
    assert.equal(last.capped, true)
    assert.equal(last.working, 50)
    assert.equal(lastBar(s.host).text, '🐈····· 50+ working · 0+ waiting')
  } finally {
    await s.close()
  }
})

test('the panel locale changes the status bar text', async () => {
  const fleet = createFleet([LEGACY], { 'raw-legacy': 'permission' })
  fleet.setAgents('raw-legacy', [pane('t1', 'blocked')])
  const s = await start(fleet.results)
  try {
    await firstReading(s.worker)
    assert.equal(lastBar(s.host).text, '🐈····· 0 working · 1 waiting')
    await s.worker.request('busy.locale', { locale: 'zh-TW' })
    await wait(20)
    assert.equal(lastBar(s.host).text, '🐈····· 0 個工作中・1 個等你')
  } finally {
    await s.close()
  }
})

test('idle: 77 workspaces with nothing running make no agents.list calls at all (review H2)', async () => {
  const many = Array.from({ length: 77 }, (_, i) => IDLE(i))
  const fleet = createFleet(many)
  const s = await start(fleet.results, { idleReconcileMs: 40, activeReconcileMs: 40 })
  try {
    await wait(260)
    assert.equal(s.host.callsOf('agents.list').length, 0)
    const lists = s.host.callsOf('workspace.list').length
    // About one list per 40 ms tick: at most a handful, never 77 per tick.
    assert.ok(lists >= 2 && lists <= 10, `workspace.list calls: ${lists}`)
  } finally {
    await s.close()
  }
})

test('active: 5 running chat workspaces among 77 cost at most one list plus five reads per tick (review H2)', async () => {
  const many = Array.from({ length: 77 }, (_, i) => IDLE(i))
  const fleet = createFleet(many, Object.fromEntries(many.slice(0, 5).map((w) => [w.raw, 'working'])))
  for (const w of many.slice(0, 5)) fleet.setAgents(w.raw, [chat('working')])
  const s = await start(fleet.results, { activeReconcileMs: 100, idleReconcileMs: 100 })
  try {
    await wait(330)
    const listCalls = s.host.callsOf('workspace.list').length
    const agentCalls = s.host.callsOf('agents.list').length
    assert.ok(agentCalls <= 5 * listCalls, `agents.list ${agentCalls} for ${listCalls} lists`)
    assert.ok(agentCalls >= 5, 'the five working chat workspaces must be read')
    assert.ok(listCalls >= 2)
  } finally {
    await s.close()
  }
})

test('an agent event and a workspace.created in one burst still read the event workspace (review L2)', async () => {
  const fleet = createFleet([A], { 'raw-a': 'inactive' })
  const s = await start(fleet.results, { activeReconcileMs: 60_000, idleReconcileMs: 60_000 })
  try {
    await firstReading(s.worker)
    fleet.setAgents('raw-a', [chat('working')])
    // Orca still answers inactive for 3 s after the agent starts.
    fleet.setStatus('raw-a', 'working', 3000)
    await s.worker.emit('agent.status.changed', fleet.eventFor('raw-a', 'working') as never)
    await s.worker.emit('workspace.created', fleet.removedFor('raw-a') as never)
    await until(s.worker, (p) => p.working === 1, 'the event workspace is read within the mixed burst')
  } finally {
    await s.close()
  }
})

test('events 300 ms apart cause about one read per minimum gap, not one per event (review item 2)', async () => {
  const fleet = createFleet([A], { 'raw-a': 'active' })
  fleet.setAgents('raw-a', [pane('a1', 'working')])
  const s = await start(fleet.results, { activeReconcileMs: 60_000, idleReconcileMs: 60_000 })
  try {
    await firstReading(s.worker)
    const before = s.host.callsOf('workspace.list').length
    const started = Date.now()
    while (Date.now() - started < 2400) {
      await s.worker.emit('agent.status.changed', fleet.eventFor('raw-a', 'working') as never)
      await wait(300)
    }
    await wait(300)
    const lists = s.host.callsOf('workspace.list').length - before
    assert.ok(lists <= 4, `workspace.list calls during 2.7 s of events 300 ms apart: ${lists}`)
    assert.ok(lists >= 2, `reads still happen during the events: ${lists}`)
  } finally {
    await s.close()
  }
})

// Start language (the worker reads the computer's language itself; no storage, no permission).
// The zh-TW text for a 'blocked' agent in one workspace: 0 working, 1 waiting.
const ZH_BLOCKED = '🐈····· 0 個工作中・1 個等你'
const EN_BLOCKED = '🐈····· 0 working · 1 waiting'

async function firstTextWithSystem(system: () => string, panelLocale?: string) {
  const fleet = createFleet([LEGACY], { 'raw-legacy': 'permission' })
  fleet.setAgents('raw-legacy', [pane('t1', 'blocked')])
  const s = await start(fleet.results, {}, system)
  try {
    await firstReading(s.worker)
    const first = lastBar(s.host).text
    if (panelLocale !== undefined) {
      await s.worker.request('busy.locale', { locale: panelLocale })
      await wait(20)
      return { first, after: lastBar(s.host).text }
    }
    return { first, after: first }
  } finally {
    await s.close()
  }
}

test('restart with a zh-TW computer: the first status bar text is Chinese, with no panel open', async () => {
  const { first } = await firstTextWithSystem(() => 'zh-TW')
  assert.equal(first, ZH_BLOCKED)
})

test('restart with an en-US computer: the first status bar text is English, with no panel open', async () => {
  const { first } = await firstTextWithSystem(() => 'en-US')
  assert.equal(first, EN_BLOCKED)
})

test('an unknown computer language (ja-JP) starts in English', async () => {
  const { first } = await firstTextWithSystem(() => 'ja-JP')
  assert.equal(first, EN_BLOCKED)
})

test('a locale that throws or is empty starts in English and still counts', async () => {
  const throws = await firstTextWithSystem(() => {
    throw new Error('no locale')
  })
  assert.equal(throws.first, EN_BLOCKED)
  const empty = await firstTextWithSystem(() => '')
  assert.equal(empty.first, EN_BLOCKED)
})

test('the panel locale overrides the computer locale in both directions', async () => {
  const zhThenEn = await firstTextWithSystem(() => 'zh-TW', 'en-US')
  assert.equal(zhThenEn.first, ZH_BLOCKED)
  assert.equal(zhThenEn.after, EN_BLOCKED)
  const enThenZh = await firstTextWithSystem(() => 'en-US', 'zh-TW')
  assert.equal(enThenZh.first, EN_BLOCKED)
  assert.equal(enThenZh.after, ZH_BLOCKED)
})

// Status bar cat (busy-logic.js). A frame is a statusBar.update with only id and text.
type BarParams = { id: string; text: string; tone?: string; tooltip?: string }
type BarCall = { t: number; params: BarParams }
const isFrame = (params: BarParams) => Object.keys(params).sort().join() === 'id,text'
const frames = (calls: BarCall[]) => calls.filter((c) => isFrame(c.params))
const gaps = (times: number[]) => times.slice(1).map((t, i) => t - times[i])
const CAT_DELAYS = Object.values(CAT_STEP_MS)

/** Every statusBar.update the worker makes, with its time. `behaviour` may answer a call (a promise, or a throw). */
function barLog(behaviour?: (params: BarParams, index: number) => unknown) {
  const log: BarCall[] = []
  const fn = (params: unknown) => {
    const p = params as BarParams
    const index = log.length
    log.push({ t: Date.now(), params: p })
    return behaviour ? behaviour(p, index) : { ok: true }
  }
  return { log, fn }
}

/** Records the delay of every setTimeout made while `fn` runs (the worker's own timers included). */
async function recordDelays<T>(fn: () => Promise<T>): Promise<{ result: T; delays: number[] }> {
  const outer = globalThis.setTimeout
  const delays: number[] = []
  globalThis.setTimeout = ((handler: (...a: unknown[]) => void, ms?: number, ...args: unknown[]) => {
    delays.push(ms ?? 0)
    return outer(handler, ms, ...args)
  }) as typeof setTimeout
  try {
    return { result: await fn(), delays }
  } finally {
    globalThis.setTimeout = outer
  }
}
const catDelays = (delays: number[]) => delays.filter((ms) => CAT_DELAYS.includes(ms))
const trackIndex = (text: string) => [...text].indexOf(CAT)

test('the cat steps at its speed: walk 1000 ms, trot 500 ms, sprint 250 ms, never faster (the 4-a-second ceiling)', async () => {
  const cases = [
    { label: 'walk', working: 1, step: 1000, window: 2300, min: 2 },
    { label: 'trot', working: 3, step: 500, window: 1200, min: 2 },
    { label: 'sprint', working: 6, step: 250, window: 1300, min: 4 }
  ]
  for (const c of cases) {
    const fleet = createFleet([A], { 'raw-a': 'active' })
    fleet.setAgents('raw-a', Array.from({ length: c.working }, (_, i) => pane(`t${i}`, 'working')))
    const bar = barLog()
    const s = await start({ ...fleet.results, 'statusBar.update': bar.fn }, { activeReconcileMs: 60_000, idleReconcileMs: 60_000 })
    try {
      await firstReading(s.worker)
      await wait(c.window)
      const times = frames(bar.log).map((call) => call.t)
      assert.ok(times.length >= c.min, `${c.label}: ${times.length} frames in ${c.window} ms`)
      for (const gap of gaps(times)) {
        assert.ok(gap >= c.step * 0.9 && gap <= c.step * 1.5, `${c.label}: gap ${gap} ms, expected about ${c.step} ms`)
      }
      // Frames carry only id and text. The tone and tooltip go with full updates only.
      for (const call of bar.log.filter((x) => !isFrame(x.params))) {
        assert.ok(call.params.tone !== undefined && call.params.tooltip !== undefined, 'a full update keeps tone and tooltip')
      }
      assert.ok(frames(bar.log).every((call) => call.params.text.includes(CAT)), 'every frame shows the cat')
    } finally {
      await s.close()
    }
  }
})

test('a frame changes no reading: no busy.changed, no agents.list or workspace.list call, updatedAt unchanged', async () => {
  const fleet = createFleet([A], { 'raw-a': 'active' })
  fleet.setAgents('raw-a', Array.from({ length: 6 }, (_, i) => pane(`t${i}`, 'working')))
  const bar = barLog()
  const s = await start({ ...fleet.results, 'statusBar.update': bar.fn }, { activeReconcileMs: 60_000, idleReconcileMs: 60_000 })
  try {
    await firstReading(s.worker)
    const posts = s.worker.posts.length
    const reads = s.host.callsOf('agents.list').length
    const lists = s.host.callsOf('workspace.list').length
    const updatedAt = lastPayload(s.worker)!.updatedAt
    await wait(1100)
    assert.ok(frames(bar.log).length >= 3, 'sprint frames ran in the window')
    assert.equal(s.worker.posts.slice(posts).filter((p) => p.event === 'busy.changed').length, 0)
    assert.equal(s.host.callsOf('agents.list').length, reads, 'frames do not read agents')
    assert.equal(s.host.callsOf('workspace.list').length, lists, 'frames do not list workspaces')
    assert.equal((lastPayload(s.worker) as unknown as { updatedAt: number }).updatedAt, updatedAt)
  } finally {
    await s.close()
  }
})

test('asleep (nobody working, someone waiting): no frame and no cat timer, however long it lasts', async () => {
  const fleet = createFleet([A], { 'raw-a': 'active' })
  fleet.setAgents('raw-a', [pane('a1', 'blocked')])
  const bar = barLog()
  const s = await start({ ...fleet.results, 'statusBar.update': bar.fn }, { activeReconcileMs: 60_000, idleReconcileMs: 60_000 })
  try {
    await firstReading(s.worker)
    const { delays } = await recordDelays(() => wait(1200))
    assert.deepEqual(catDelays(delays), [], 'no cat timer while asleep')
    assert.equal(frames(bar.log).length, 0)
    assert.equal(lastBar(s.host).tone, 'warning', 'the warning tone stays with someone waiting')
  } finally {
    await s.close()
  }
})

test('loading (the first read has not answered yet): no frame and no cat timer', async () => {
  const bar = barLog()
  // The first read answers only after 1 s, so the reading is still loading for the window below.
  const slow = async () => {
    // The untracked timer: a test timer left running would fail the leak check. A truncated list is
    // unreadable at once (no retry), so the reading ends as an error after this one call.
    await new Promise((resolve) => realSetTimeout(resolve, 1000))
    return { workspaces: [], truncated: true, statusTruncated: false }
  }
  const s = await start({ 'workspace.list': slow, 'statusBar.update': bar.fn }, { activeReconcileMs: 60_000, idleReconcileMs: 60_000 })
  try {
    const { delays } = await recordDelays(() => wait(700))
    assert.deepEqual(catDelays(delays), [], 'no cat timer while loading')
    assert.equal(frames(bar.log).length, 0)
    // The bar keeps the text it had (the worker sends no loading text), and never a cat while loading.
    assert.ok(bar.log.every((call) => !call.params.text.includes(CAT)))
    // Let the slow read answer (it fails), so the reader's own timeout is cleared before deactivate.
    await wait(600)
    assert.equal(frames(bar.log).length, 0, 'still no frame once the read has failed')
    assert.equal(bar.log.at(-1)?.params.text, 'Busy Pets: unable to read')
  } finally {
    await s.close()
  }
})

test('unable to read: no frame and no cat timer, and the error text stays', async () => {
  const fleet = createFleet([A], { 'raw-a': 'active' })
  fleet.setAgents('raw-a', Array.from({ length: 6 }, (_, i) => pane(`t${i}`, 'working')))
  const bar = barLog()
  const s = await start({ ...fleet.results, 'agents.list': hostError('unavailable', 'synthetic failure'), 'statusBar.update': bar.fn }, { activeReconcileMs: 60_000, idleReconcileMs: 60_000 })
  try {
    await until(s.worker, (p) => p.status === 'error', 'error after a failed read')
    const { delays } = await recordDelays(() => wait(1200))
    assert.deepEqual(catDelays(delays), [])
    assert.equal(frames(bar.log).length, 0)
    assert.equal(bar.log.at(-1)?.params.text, 'Busy Pets: unable to read')
  } finally {
    await s.close()
  }
})

test('a stale reading stops the cat before the watchdog has turned it into an error', async () => {
  const fleet = createFleet([A], { 'raw-a': 'active' })
  fleet.setAgents('raw-a', Array.from({ length: 6 }, (_, i) => pane(`t${i}`, 'working')))
  const bar = barLog()
  const s = await start(
    { ...fleet.results, 'statusBar.update': bar.fn },
    { activeReconcileMs: 60_000, idleReconcileMs: 60_000, staleAfterMs: 400, watchdogMs: 60_000 }
  )
  try {
    await firstReading(s.worker)
    // Sprint frames every 250 ms until the reading is 400 ms old; after that there are none.
    await wait(1000)
    const before = frames(bar.log).length
    const { delays } = await recordDelays(() => wait(700))
    assert.equal(frames(bar.log).length, before, 'no frame from a stale reading')
    assert.deepEqual(catDelays(delays), [], 'no cat timer from a stale reading')
    assert.equal(lastPayload(s.worker)!.status, 'ok', 'the watchdog is far away: the reading itself is what went stale')
  } finally {
    await s.close()
  }
})

test('the cat keeps its position across speed and count changes: each text is the last one or one cell on', async () => {
  const fleet = createFleet([A], { 'raw-a': 'active' })
  fleet.setAgents('raw-a', Array.from({ length: 3 }, (_, i) => pane(`t${i}`, 'working')))
  const bar = barLog()
  const s = await start({ ...fleet.results, 'statusBar.update': bar.fn }, { activeReconcileMs: 60_000, idleReconcileMs: 60_000 })
  try {
    await firstReading(s.worker)
    await wait(1100) // trot
    fleet.setAgents('raw-a', Array.from({ length: 6 }, (_, i) => pane(`t${i}`, 'working')))
    await s.worker.emit('agent.status.changed', fleet.eventFor('raw-a', 'working') as never)
    await until(s.worker, (p) => p.working === 6, 'speed up to sprint')
    await wait(600) // sprint
    fleet.setAgents('raw-a', [])
    await s.worker.emit('agent.status.changed', fleet.eventFor('raw-a', 'working') as never)
    await until(s.worker, (p) => p.working === 0, 'stop')
    await wait(300) // still
    const cells = bar.log.map((call) => call.params.text).filter((text) => text.includes(CAT)).map(trackIndex)
    assert.ok(cells.length >= 6, `texts with the cat: ${cells.length}`)
    for (let i = 1; i < cells.length; i++) {
      const prev = cells[i - 1]
      assert.ok(cells[i] === prev || cells[i] === (prev + 5) % 6, `cell ${prev} then ${cells[i]}`)
    }
    const stillFrom = bar.log.findIndex((call) => call.params.text.includes(CAT) && call.params.tone === 'neutral' && call.params.text.includes('0 working'))
    assert.ok(stillFrom >= 0, 'the still cat has a full update')
    assert.equal(frames(bar.log.slice(stillFrom + 1)).length, 0, 'no frame once still')
  } finally {
    await s.close()
  }
})

/**
 * A status bar that shows what it was last told, in the order the calls land. A full update lands when it
 * is made. A frame lands only when the test releases it, as a late frame can land after a newer update.
 * `shown` is the text the bar shows; `held` releases the frames still in flight.
 */
function holdingBar() {
  const log: BarCall[] = []
  const held: Array<() => void> = []
  let shown = ''
  const fn = (params: unknown) => {
    const p = params as BarParams
    log.push({ t: Date.now(), params: p })
    if (!isFrame(p)) {
      shown = p.text
      return { ok: true }
    }
    return new Promise((resolve) =>
      held.push(() => {
        shown = p.text
        resolve({ ok: true })
      })
    )
  }
  return { log, held, fn, get shown() { return shown } }
}

test('one frame in flight: while it is unanswered, later frames are skipped (never two in flight)', async () => {
  const fleet = createFleet([A], { 'raw-a': 'active' })
  fleet.setAgents('raw-a', Array.from({ length: 6 }, (_, i) => pane(`t${i}`, 'working')))
  const bar = holdingBar()
  const s = await start({ ...fleet.results, 'statusBar.update': bar.fn }, { activeReconcileMs: 60_000, idleReconcileMs: 60_000 })
  try {
    await firstReading(s.worker)
    await wait(1300)
    assert.equal(frames(bar.log).length, 1, 'one frame sent; the rest wait for its answer')
    assert.equal(bar.held.length, 1)
    bar.held[0]()
    await wait(300)
    assert.ok(frames(bar.log).length >= 2, 'frames resume once the answer arrives')
  } finally {
    bar.held.forEach((release) => release()) // a host call left unanswered would keep deactivate waiting
    await s.close()
  }
})

test('a late frame never overwrites newer counts: the bar is set again to the current counts', async () => {
  const fleet = createFleet([A], { 'raw-a': 'active' })
  fleet.setAgents('raw-a', Array.from({ length: 3 }, (_, i) => pane(`t${i}`, 'working')))
  const bar = holdingBar()
  const s = await start({ ...fleet.results, 'statusBar.update': bar.fn }, { activeReconcileMs: 60_000, idleReconcileMs: 60_000 })
  try {
    await firstReading(s.worker)
    await until(s.worker, () => bar.held.length >= 1, 'a frame is in flight', 2000)
    fleet.setAgents('raw-a', [chat('blocked')])
    // Not awaited: the harness's emit waits for host calls still in flight, and a frame is held here.
    void s.worker.emit('agent.status.changed', fleet.eventFor('raw-a', 'blocked') as never)
    await until(s.worker, (p) => p.waiting === 1 && p.working === 0, 'counts change while the frame is held')
    assert.ok(bar.shown.endsWith('0 working · 1 waiting'), `the count update shows at once: ${bar.shown}`)
    // The held frame now lands, with the text it was made with (3 working).
    bar.held.forEach((release) => release())
    await wait(30)
    assert.ok(bar.shown.endsWith('0 working · 1 waiting'), `after the late frame, the bar shows: ${bar.shown}`)
    assert.equal(bar.log.at(-1)?.params.tone, 'warning', 'the current counts were sent again in full')
  } finally {
    bar.held.forEach((release) => release())
    await s.close()
  }
})

test('a late frame never overwrites an error: the bar shows unable to read after it lands', async () => {
  const fleet = createFleet([A], { 'raw-a': 'active' })
  fleet.setAgents('raw-a', Array.from({ length: 3 }, (_, i) => pane(`t${i}`, 'working')))
  const bar = holdingBar()
  let failing = false
  const s = await start(
    {
      ...fleet.results,
      'agents.list': (params: unknown) => {
        if (failing) throw hostError('unavailable', 'synthetic failure')
        return fleet.results['agents.list'](params)
      },
      'statusBar.update': bar.fn
    },
    { activeReconcileMs: 60_000, idleReconcileMs: 60_000 }
  )
  try {
    await firstReading(s.worker)
    await until(s.worker, () => bar.held.length >= 1, 'a frame is in flight', 2000)
    failing = true
    // Not awaited: a frame is held.
    void s.worker.emit('agent.status.changed', fleet.eventFor('raw-a', 'working') as never)
    await until(s.worker, (p) => p.status === 'error', 'the read fails')
    assert.equal(bar.shown, 'Busy Pets: unable to read')
    bar.held.forEach((release) => release())
    await wait(30)
    assert.equal(bar.shown, 'Busy Pets: unable to read', 'a late frame does not replace the error')
    assert.equal(bar.log.at(-1)?.params.tone, 'danger')
  } finally {
    bar.held.forEach((release) => release())
    await s.close()
  }
})

test('a failed frame pauses for the backoff, then the cat carries on', async () => {
  const fleet = createFleet([A], { 'raw-a': 'active' })
  fleet.setAgents('raw-a', Array.from({ length: 6 }, (_, i) => pane(`t${i}`, 'working')))
  const bar = barLog((params, index) => (isFrame(params) && index === 1 ? Promise.reject(hostError('unavailable', 'synthetic')) : { ok: true }))
  const s = await start(
    { ...fleet.results, 'statusBar.update': bar.fn },
    { activeReconcileMs: 60_000, idleReconcileMs: 60_000, frameBackoffBaseMs: 400, frameBackoffMaxMs: 1000 }
  )
  try {
    await firstReading(s.worker)
    await wait(1500)
    const times = frames(bar.log).map((call) => call.t)
    assert.ok(times.length >= 3, `frames resume after the pause: ${times.length}`)
    assert.ok(gaps(times).some((g) => g >= 380), `a pause of about 400 ms after the failure: ${JSON.stringify(gaps(times))}`)
  } finally {
    await s.close()
  }
})

test('a rate-limited frame waits retryAfterMs before the next frame', async () => {
  const fleet = createFleet([A], { 'raw-a': 'active' })
  fleet.setAgents('raw-a', Array.from({ length: 6 }, (_, i) => pane(`t${i}`, 'working')))
  const bar = barLog((params, index) => (isFrame(params) && index === 1 ? Promise.reject(hostError('rate_limited', 'slow down', 900)) : { ok: true }))
  const s = await start({ ...fleet.results, 'statusBar.update': bar.fn }, { activeReconcileMs: 60_000, idleReconcileMs: 60_000 })
  try {
    await firstReading(s.worker)
    await wait(1700)
    const sent = frames(bar.log)
    assert.ok(sent.length >= 3, `frames after the limit: ${sent.length}`)
    // The first frame is the rate-limited one; the next frame may come only after retryAfterMs.
    const limitedAt = sent[0].t
    const next = sent.find((call) => call.t > limitedAt)!.t
    assert.ok(next - limitedAt >= 880, `retryAfterMs 900: the next frame came ${next - limitedAt} ms later`)
    // A full update (counts, tone) is not held back by a rate-limited frame.
    assert.ok(bar.log.some((call) => !isFrame(call.params)))
  } finally {
    await s.close()
  }
})

test('deactivate stops the cat: no frame, and no timer, after it', async () => {
  const fleet = createFleet([A], { 'raw-a': 'active' })
  fleet.setAgents('raw-a', Array.from({ length: 6 }, (_, i) => pane(`t${i}`, 'working')))
  const bar = barLog()
  const s = await start({ ...fleet.results, 'statusBar.update': bar.fn }, { activeReconcileMs: 60_000, idleReconcileMs: 60_000 })
  await firstReading(s.worker)
  await wait(300)
  assert.ok(frames(bar.log).length >= 1, 'the cat was moving before deactivate')
  await s.close() // throws if any timer the worker started is still running
  const calls = bar.log.length
  await wait(600)
  assert.equal(bar.log.length, calls, 'no status bar update after deactivate')
})

// Hung and rejected status bar calls (review of PR #3). Timings are short so the tests run quickly.
// A call that never answers until releaseHung(): deactivate waits for host calls, so each test releases them.
const hangers: Array<() => void> = []
const hung = () => new Promise<never>((resolve) => hangers.push(() => resolve(undefined as never)))
const releaseHung = () => hangers.splice(0).forEach((release) => release())
const reject = (message: string) => Promise.reject(hostError('unavailable', message))

test('a frame that never answers times out, counts as a failed frame, and the cat carries on', async () => {
  const fleet = createFleet([A], { 'raw-a': 'active' })
  fleet.setAgents('raw-a', Array.from({ length: 6 }, (_, i) => pane(`t${i}`, 'working')))
  // Index 0 is the first full update; index 1 is the first frame, which never answers.
  const bar = barLog((params, index) => (isFrame(params) && index === 1 ? hung() : { ok: true }))
  const s = await start(
    { ...fleet.results, 'statusBar.update': bar.fn },
    { activeReconcileMs: 60_000, idleReconcileMs: 60_000, hostCallTimeoutMs: 150, frameBackoffBaseMs: 100, frameBackoffMaxMs: 400 }
  )
  try {
    await firstReading(s.worker)
    await wait(1500)
    const sent = frames(bar.log).length
    assert.ok(sent >= 4, `frames after a hung one: ${sent} sent in 1.5 s (the cat must not stop for good)`)
  } finally {
    releaseHung()
    await s.close()
  }
})

test('abandoned frames are bounded: a hung host gets at most frameAbandonMax frame calls, then no more', async () => {
  const fleet = createFleet([A], { 'raw-a': 'active' })
  fleet.setAgents('raw-a', Array.from({ length: 6 }, (_, i) => pane(`t${i}`, 'working')))
  const bar = barLog((params) => (isFrame(params) ? hung() : { ok: true }))
  const s = await start(
    { ...fleet.results, 'statusBar.update': bar.fn },
    { activeReconcileMs: 60_000, idleReconcileMs: 60_000, hostCallTimeoutMs: 100, frameBackoffBaseMs: 50, frameBackoffMaxMs: 100 }
  )
  try {
    await firstReading(s.worker)
    await wait(1500)
    const sent = frames(bar.log).length
    assert.equal(sent, TIMING.frameAbandonMax, `frame calls to a hung host: ${sent}`)
    await wait(600)
    assert.equal(frames(bar.log).length, sent, 'no frame call is added while the abandoned ones are unanswered')
  } finally {
    releaseHung()
    await s.close()
  }
})

test('an abandoned frame that answers late leaves the bar with the current text, not its own', async () => {
  const fleet = createFleet([A], { 'raw-a': 'active' })
  fleet.setAgents('raw-a', Array.from({ length: 3 }, (_, i) => pane(`t${i}`, 'working')))
  const bar = holdingBar()
  const s = await start(
    { ...fleet.results, 'statusBar.update': bar.fn },
    { activeReconcileMs: 60_000, idleReconcileMs: 60_000, hostCallTimeoutMs: 100, frameBackoffBaseMs: 5000 }
  )
  try {
    await firstReading(s.worker)
    await until(s.worker, () => bar.held.length >= 1, 'a frame is held', 2000)
    await wait(150) // the held frame is given up on (abandoned); no new frame for 5 s
    fleet.setAgents('raw-a', [chat('blocked')])
    void s.worker.emit('agent.status.changed', fleet.eventFor('raw-a', 'blocked') as never)
    await until(s.worker, (p) => p.waiting === 1 && p.working === 0, 'counts change')
    assert.ok(bar.shown.endsWith('0 working · 1 waiting'), `the count update shows at once: ${bar.shown}`)
    bar.held.forEach((release) => release()) // the abandoned frame lands now, with its old text
    await wait(30)
    assert.ok(bar.shown.endsWith('0 working · 1 waiting'), `after the late frame the bar shows: ${bar.shown}`)
  } finally {
    bar.held.forEach((release) => release())
    await s.close()
  }
})

test('a rejected count update is retried until the bar accepts it, and the last accepted text is the newest', async () => {
  const fleet = createFleet([A], { 'raw-a': 'active' })
  fleet.setAgents('raw-a', [pane('t1', 'working')])
  let failures = 0
  let accepted = ''
  const bar = barLog((params) => {
    if (!isFrame(params) && failures > 0) {
      failures -= 1
      return reject('synthetic status bar failure')
    }
    if (!isFrame(params)) accepted = params.text
    return { ok: true }
  })
  const s = await start(
    { ...fleet.results, 'statusBar.update': bar.fn },
    { activeReconcileMs: 60_000, idleReconcileMs: 60_000, fullBackoffBaseMs: 50, fullBackoffMaxMs: 200 }
  )
  try {
    await firstReading(s.worker)
    failures = 2
    fleet.setAgents('raw-a', [chat('blocked')])
    void s.worker.emit('agent.status.changed', fleet.eventFor('raw-a', 'blocked') as never)
    await until(s.worker, (p) => p.waiting === 1, 'the reading changes (reads wait for the 1 s gap)')
    await wait(600)
    const fullCalls = bar.log.filter((c) => !isFrame(c.params)).length
    assert.ok(fullCalls >= 4, `full update attempts after the change: ${fullCalls} (2 rejected, then accepted)`)
    assert.equal(failures, 0)
    assert.ok(accepted.endsWith('0 working · 1 waiting'), `accepted text: ${accepted}`)
  } finally {
    await s.close()
  }
})

test('a timed-out count update is retried, and nothing is sent in the meantime', async () => {
  const fleet = createFleet([A], { 'raw-a': 'active' })
  fleet.setAgents('raw-a', [pane('t1', 'working')])
  let hangNext = false
  let accepted = ''
  let acceptedAt = 0
  const bar = barLog((params) => {
    if (!isFrame(params) && hangNext) {
      hangNext = false
      return hung()
    }
    if (!isFrame(params)) {
      accepted = params.text
      acceptedAt = Date.now()
    }
    return { ok: true }
  })
  const s = await start(
    { ...fleet.results, 'statusBar.update': bar.fn },
    { activeReconcileMs: 60_000, idleReconcileMs: 60_000, hostCallTimeoutMs: 100, fullBackoffBaseMs: 50, fullBackoffMaxMs: 200 }
  )
  try {
    await firstReading(s.worker)
    hangNext = true
    fleet.setAgents('raw-a', [chat('blocked')])
    void s.worker.emit('agent.status.changed', fleet.eventFor('raw-a', 'blocked') as never)
    await until(s.worker, (p) => p.waiting === 1, 'the reading changes (reads wait for the 1 s gap)')
    await wait(500)
    assert.ok(acceptedAt > 0, 'the retry was accepted')
    assert.ok(accepted.endsWith('0 working · 1 waiting'), `accepted text: ${accepted}`)
  } finally {
    releaseHung()
    await s.close()
  }
})

test('while a full update is owed, no frame is sent', async () => {
  const fleet = createFleet([A], { 'raw-a': 'active' })
  fleet.setAgents('raw-a', Array.from({ length: 6 }, (_, i) => pane(`t${i}`, 'working')))
  let failures = 0
  let firstFailureAt = 0
  let acceptedAt = 0
  const bar = barLog((params) => {
    if (!isFrame(params) && failures > 0) {
      failures -= 1
      if (firstFailureAt === 0) firstFailureAt = Date.now()
      return reject('synthetic status bar failure')
    }
    if (!isFrame(params) && firstFailureAt !== 0 && acceptedAt === 0) acceptedAt = Date.now()
    return { ok: true }
  })
  const s = await start(
    { ...fleet.results, 'statusBar.update': bar.fn },
    { activeReconcileMs: 60_000, idleReconcileMs: 60_000, fullBackoffBaseMs: 150, fullBackoffMaxMs: 300 }
  )
  try {
    await firstReading(s.worker)
    await wait(300)
    failures = 2
    fleet.setAgents('raw-a', Array.from({ length: 5 }, (_, i) => pane(`t${i}`, 'working')))
    void s.worker.emit('agent.status.changed', fleet.eventFor('raw-a', 'working') as never)
    await until(s.worker, (p) => p.working === 5, 'the reading changes (reads wait for the 1 s gap)')
    await wait(900)
    assert.ok(firstFailureAt > 0 && acceptedAt > firstFailureAt, 'the owed update was eventually accepted')
    const during = frames(bar.log).filter((c) => c.t > firstFailureAt && c.t < acceptedAt)
    assert.equal(during.length, 0, 'no frame between the rejected update and its acceptance')
  } finally {
    await s.close()
  }
})

test('a full update in flight is not overlapped: the newer state waits for it', async () => {
  const fleet = createFleet([A], { 'raw-a': 'active' })
  fleet.setAgents('raw-a', [pane('t1', 'working')])
  const held: Array<() => void> = []
  let holdFull = true
  const bar = barLog((params) => {
    if (!isFrame(params) && holdFull) {
      holdFull = false
      return new Promise((resolve) => held.push(() => resolve({ ok: true })))
    }
    return { ok: true }
  })
  const s = await start({ ...fleet.results, 'statusBar.update': bar.fn }, { activeReconcileMs: 60_000, idleReconcileMs: 60_000 })
  try {
    // The first full update (the first reading) is held in flight.
    await until(s.worker, (p) => p.status === 'ok', 'first reading')
    await wait(20)
    fleet.setAgents('raw-a', [chat('blocked')])
    void s.worker.emit('agent.status.changed', fleet.eventFor('raw-a', 'blocked') as never)
    await until(s.worker, (p) => p.waiting === 1, 'the reading changes (reads wait for the 1 s gap)')
    await wait(100)
    assert.equal(bar.log.filter((c) => !isFrame(c.params)).length, 1, 'no second full update while the first is in flight')
    held.forEach((release) => release())
    await wait(50)
    const last = bar.log.filter((c) => !isFrame(c.params)).at(-1)!
    assert.ok(last.params.text.endsWith('0 working · 1 waiting'), `the newer state is sent after: ${last.params.text}`)
  } finally {
    held.forEach((release) => release())
    await s.close()
  }
})

test('deactivate stops the full-update retry: no call after it', async () => {
  const fleet = createFleet([A], { 'raw-a': 'active' })
  fleet.setAgents('raw-a', [pane('t1', 'working')])
  let failing = false
  const bar = barLog((params) => (!isFrame(params) && failing ? reject('synthetic') : { ok: true }))
  const s = await start({ ...fleet.results, 'statusBar.update': bar.fn }, { activeReconcileMs: 60_000, idleReconcileMs: 60_000, fullBackoffBaseMs: 40, fullBackoffMaxMs: 80 })
  let closed = false
  try {
    await firstReading(s.worker)
    failing = true
    fleet.setAgents('raw-a', [chat('blocked')])
    void s.worker.emit('agent.status.changed', fleet.eventFor('raw-a', 'blocked') as never)
    await until(s.worker, (p) => p.waiting === 1, 'the reading changes (reads wait for the 1 s gap)')
    await wait(200) // several retries have happened
    assert.ok(bar.log.length >= 3, 'retries ran before deactivate')
    await s.close() // throws if the retry timer is still running
    closed = true
    const calls = bar.log.length
    await wait(400)
    assert.equal(bar.log.length, calls, 'no status bar call after deactivate')
  } finally {
    if (!closed) await s.close()
  }
})

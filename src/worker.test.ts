// The worker against a mock host built from the shared fixtures (synthetic data only, Orca's real shapes).
// Covers: remote hosts excluded, a read failure shown as error and never 0, a truncated list unreadable,
// status bar text, end-to-end updates within 2 s (cached and previously inactive workspaces), event
// ids that match the listed workspace (F1), the reconcile re-armed after a publish (F2), status
// stale for 1 s (F3), the watchdog for stale readings (F4), the call budget, and cleanup: a worker
// that leaves a timer running fails with a message, not a hang.
import { assert, hostError, mockHost, mountWorker, test } from 'orca/testing'
import * as main from './worker'
import { TIMING } from './busy-logic.js'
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
    assert.equal(bar.text, 'Busy Pets: 2 working · 1 waiting')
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
    assert.equal(lastBar(s.host).text, 'Busy Pets: 50+ working · 0+ waiting')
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
    assert.equal(lastBar(s.host).text, 'Busy Pets: 0 working · 1 waiting')
    await s.worker.request('busy.locale', { locale: 'zh-TW' })
    await wait(20)
    assert.equal(lastBar(s.host).text, '忙碌小寵物：0 個工作中・1 個等你')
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
const ZH_BLOCKED = '忙碌小寵物：0 個工作中・1 個等你'
const EN_BLOCKED = 'Busy Pets: 0 working · 1 waiting'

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

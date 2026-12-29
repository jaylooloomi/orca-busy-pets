// The worker against a mock host built from the shared fixtures (synthetic data only, Orca's real shapes).
// Covers: remote hosts excluded, a read failure shown as error and never 0, a truncated list unreadable,
// status bar text, end-to-end updates within 2 s (cached and previously inactive workspaces), event
// ids that match the listed workspace (F1), the reconcile re-armed after a publish (F2), status
// stale for 1 s (F3), the watchdog for stale readings (F4), the call budget, and cleanup: a worker
// that leaves a timer running fails with a message, not a hang. The status bar writer: steps and stillness, the
// gap, one live call, failures and pauses, late answers, position, deactivate.
import { assert, hostError, mockHost, mountWorker, test } from 'orca/testing'
import * as main from './worker'
import { PET_STEP_MS, TIMING } from './timing.js'
import { petTrack, petsFor, trackCells } from './track.js'
import { DEFAULT_PET, PETS } from './pets.js'
import { chat, createFleet, pane, type WorkspaceSpec } from './test-fixtures'

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const PET = PETS[DEFAULT_PET].emoji
type Payload = { status: string; working: number; waiting: number; animation: string; capped: boolean; updatedAt: number | null }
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
  const readings: Payload[] = []
  const onReading = (state: Payload) => void readings.push(state)
  const worker = await mountWorker(
    { default: (orca) => main.activateWith(orca, { systemLocale: system, onReading }), deactivate: main.deactivate },
    { host }
  )
  readingsOf.set(worker, readings)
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

type Worker = object
/** Every reading each worker published, in order. */
const readingsOf = new WeakMap<Worker, Payload[]>()
const lastPayload = (worker: Worker) => readingsOf.get(worker)?.at(-1)
const lastBar = (host: { callsOf(method: string): unknown[] }) => host.callsOf('statusBar.update').at(-1) as Bar

/** Waits until the latest reading matches. Fails with the last reading after `ms`. */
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

// Publishing a reading only schedules the writer. Wait for the first actual
// call, then assert its content so an incorrect initial zero cannot slip by.
async function firstBar(s: Awaited<ReturnType<typeof start>>) {
  await until(s.worker, () => s.host.callsOf('statusBar.update').length > 0, 'first status bar update')
  return s.host.callsOf('statusBar.update')[0] as Bar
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

test('counts each local workspace from its own rows, excludes remote, publishes to busy.state and the status bar', async () => {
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
    const bar = await firstBar(s)
    assert.equal(bar.id, 'busy')
    assert.equal(bar.text, '🐋∿∿∿∿∿∿∿∿∿∿∿ 2 working · 1 waiting')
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
    const bar = await firstBar(s)
    assert.equal(bar.text, 'Busy Pets: unable to read')
    assert.equal(bar.tone, 'danger')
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
    // The sweep reads an inactive workspace once after the first reading; a full read does not read it again.
    await wait(50)
    assert.equal(s.host.callsOf('agents.list').length, 1, 'an inactive workspace is read once by the sweep')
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
    const before = readingsOf.get(s.worker)!.length
    fleet.setAgents('raw-a', [chat('blocked')])
    await s.worker.emit('workspace.removed', fleet.removedFor('raw-a') as never)
    await until(s.worker, (p) => p.waiting === 1, 'removed event causes a read')
    assert.ok(readingsOf.get(s.worker)!.length > before)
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
    const before = readingsOf.get(s.worker)!.length
    const started = Date.now()
    // An event every 60 ms for 2.4 s: the 200 ms quiet period never comes, so only the
    // bounded wait (1 s) can trigger reads.
    while (Date.now() - started < 2400) {
      await s.worker.emit('agent.status.changed', fleet.eventFor('raw-a', 'working') as never)
      await wait(60)
    }
    const posts = readingsOf.get(s.worker)!.slice(before)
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
    await wait(300) // the writer sends the error after the 250 ms gap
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
    assert.equal((await firstBar(s)).text, '🐋∿∿∿∿🐋∿∿∿∿🐋∿∿∿∿ 50+ working · 0+ waiting')
  } finally {
    await s.close()
  }
})

test('idle: 77 workspaces with nothing running: one sweep read each, once, and then no agents.list calls (review H2)', async () => {
  const many = Array.from({ length: 77 }, (_, i) => IDLE(i))
  const fleet = createFleet(many)
  const s = await start(fleet.results, { idleReconcileMs: 40, activeReconcileMs: 40 })
  try {
    // The sweep runs in the background, at most two at a time: wait for its 77 reads, then check nothing more comes.
    for (let i = 0; i < 400 && s.host.callsOf('agents.list').length < 77; i++) await wait(10)
    await wait(300)
    assert.equal(s.host.callsOf('agents.list').length, 77, 'one sweep read per inactive workspace, no more')
    const lists = s.host.callsOf('workspace.list').length
    // About one list per 40 ms tick over the ~0.75 s of this test: never 77 per tick (the sweep adds no list).
    assert.ok(lists >= 2 && lists <= 30, `workspace.list calls: ${lists}`)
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
    // 72 of them are inactive: each is swept once. Only the five working ones are read on every tick.
    assert.ok(agentCalls <= 72 + 5 * listCalls, `agents.list ${agentCalls} for ${listCalls} lists`)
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
const ZH_BLOCKED = '🐋∿∿∿∿∿∿∿∿∿∿∿ 0 個工作中・1 個等你'
const EN_BLOCKED = '🐋∿∿∿∿∿∿∿∿∿∿∿ 0 working · 1 waiting'

async function firstTextWithSystem(system: () => string) {
  const fleet = createFleet([LEGACY], { 'raw-legacy': 'permission' })
  fleet.setAgents('raw-legacy', [pane('t1', 'blocked')])
  const s = await start(fleet.results, {}, system)
  try {
    await firstReading(s.worker)
    return { first: (await firstBar(s)).text }
  } finally {
    await s.close()
  }
}

test('restart with a zh-TW computer: the first status bar text is Chinese', async () => {
  const { first } = await firstTextWithSystem(() => 'zh-TW')
  assert.equal(first, ZH_BLOCKED)
})

test('restart with an en-US computer: the first status bar text is English', async () => {
  const { first } = await firstTextWithSystem(() => 'en-US')
  assert.equal(first, EN_BLOCKED)
})

test('a computer language Busy Pets speaks (ja-JP) starts in Japanese; an unknown one (nl-NL) in English', async () => {
  const ja = await firstTextWithSystem(() => 'ja-JP')
  assert.equal(ja.first, '🐋∿∿∿∿∿∿∿∿∿∿∿ 0 件作業中・1 件入力待ち')
  const nl = await firstTextWithSystem(() => 'nl-NL')
  assert.equal(nl.first, EN_BLOCKED)
})

test('a locale that throws or is empty starts in English and still counts', async () => {
  const throws = await firstTextWithSystem(() => {
    throw new Error('no locale')
  })
  assert.equal(throws.first, EN_BLOCKED)
  const empty = await firstTextWithSystem(() => '')
  assert.equal(empty.first, EN_BLOCKED)
})

// The status bar writer (worker.ts). Every statusBar.update carries the complete newest state: id, text with
// the pet's position, tone, and the tooltip until one send has been accepted. Timings are overridden where a
// test needs a long run to finish quickly; the 250 ms gap is checked at the default.
type BarParams = { id: string; text: string; tone?: string; tooltip?: string }
type BarCall = { t: number; params: BarParams }
const PET_DELAYS = Object.values(PET_STEP_MS)
const gaps = (times: number[]) => times.slice(1).map((t, i) => t - times[i])
const quiet = { activeReconcileMs: 60_000, idleReconcileMs: 60_000, watchdogMs: 60_000 }

// A call that never answers until releaseHung(). Deactivate waits for host calls, so each test releases them.
const hangers: Array<() => void> = []
const hung = () => new Promise<never>((resolve) => hangers.push(() => resolve(undefined as never)))
const releaseHung = () => hangers.splice(0).forEach((release) => release())
const reject = (message: string) => Promise.reject(hostError('unavailable', message))
const rejectAfter = (retryAfterMs: number) => Promise.reject(hostError('rate_limited', 'slow down', retryAfterMs))
const answerLater = (ms: number) => new Promise<{ ok: true }>((resolve) => setTimeout(() => resolve({ ok: true }), ms))

/**
 * Every statusBar.update the worker makes, with its time (performance.now). `behaviour(params, index)`
 * answers a call: a value, or a promise. `maxLive` is the most calls the host has not yet answered at once.
 */
function barLog(behaviour?: (params: BarParams, index: number) => unknown) {
  const log: BarCall[] = []
  let live = 0
  let maxLive = 0
  const fn = (params: unknown) => {
    const p = params as BarParams
    const index = log.length
    log.push({ t: performance.now(), params: p })
    live += 1
    maxLive = Math.max(maxLive, live)
    const answer = behaviour ? behaviour(p, index) : { ok: true }
    return Promise.resolve(answer).finally(() => {
      live -= 1
    })
  }
  return { log, fn, get maxLive() { return maxLive } }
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
const petDelays = (delays: number[]) => delays.filter((ms) => PET_DELAYS.includes(ms))
const trackIndex = (text: string) => [...text].indexOf(PET)
const textsWithPet = (log: BarCall[]) => log.map((c) => c.params.text).filter((text) => text.includes(PET))
const lastAccepted = (accepted: string[]) => accepted.at(-1) ?? ''

/** A fleet with `n` working pane agents in workspace A. */
function working(n: number) {
  const fleet = createFleet([A], { 'raw-a': 'active' })
  fleet.setAgents('raw-a', Array.from({ length: n }, (_, i) => pane(`t${i}`, 'working')))
  return fleet
}

test('the pet walks at its speed: walk 1000 ms, trot 750 ms, sprint 250 ms; each step is a full send', async () => {
  const cases = [
    { label: 'walk', working: 1, step: 1000, window: 2300, min: 2 },
    { label: 'trot', working: 5, step: 750, window: 1700, min: 2 },
    { label: 'sprint', working: 20, step: 250, window: 1300, min: 4 }
  ]
  for (const c of cases) {
    const fleet = working(c.working)
    const bar = barLog()
    const s = await start({ ...fleet.results, 'statusBar.update': bar.fn }, quiet)
    try {
      await firstReading(s.worker)
      await wait(c.window)
      const times = bar.log.map((call) => call.t)
      assert.ok(times.length >= c.min, `${c.label}: ${times.length} sends in ${c.window} ms`)
      for (const gap of gaps(times)) {
        assert.ok(gap >= c.step * 0.9 && gap <= c.step * 1.5, `${c.label}: gap ${gap} ms, expected about ${c.step} ms`)
      }
      assert.ok(bar.log.every((call) => call.params.tone !== undefined), 'every send carries the tone')
    } finally {
      await s.close()
    }
  }
})

test('a pet step carries the newest hover text too: every step is a whole state, and no extra call is made for the hover text', async () => {
  const fleet = working(1)
  const bar = barLog()
  const s = await start({ ...fleet.results, 'statusBar.update': bar.fn }, quiet)
  try {
    await firstReading(s.worker)
    await wait(3200)
    assert.ok(bar.log.length >= 3, `steps went out: ${bar.log.length}`)
    assert.ok(bar.log.every((call) => call.params.tooltip === 'Waiting on you 0 · Working 1 · Just done 0 · Press to switch pets'), 'every call carries the hover text')
  } finally {
    await s.close()
  }
})

test('readings that change nothing the bar shows send nothing: a walking pet makes about one call a second', async () => {
  const fleet = working(1)
  const bar = barLog()
  // Reads every 300 ms, so about ten readings in the window; none changes the text or tone.
  const s = await start({ ...fleet.results, 'statusBar.update': bar.fn }, { ...quiet, activeReconcileMs: 300 })
  try {
    await firstReading(s.worker)
    const from = bar.log.length
    await wait(3000)
    const calls = bar.log.length - from
    assert.ok(calls >= 2 && calls <= 4, `walk steps only (about 3 in 3 s), got ${calls}`)
  } finally {
    await s.close()
  }
})

test('every send names the newest state, and carries its hover text', async () => {
  const fleet = working(1)
  const bar = barLog()
  const s = await start({ ...fleet.results, 'statusBar.update': bar.fn }, quiet)
  try {
    await firstReading(s.worker)
    fleet.setAgents('raw-a', Array.from({ length: 2 }, (_, i) => pane(`t${i}`, 'working')))
    await s.worker.emit('agent.status.changed', fleet.eventFor('raw-a', 'working') as never)
    await until(s.worker, (p) => p.working === 2, 'the count changes')
    await wait(300)
    assert.ok(bar.log.length >= 2)
    // Every call carries the hover text of its own state: one working agent, then two in one workspace ("×2").
    // The start is the fixture's epoch, so no time is shown.
    assert.equal(bar.log[0].params.tooltip, 'Waiting on you 0 · Working 1 · Just done 0 · Press to switch pets', 'the first send names the one working agent')
    assert.ok(bar.log.every((call) => call.params.tooltip !== undefined), 'no call leaves the hover text out')
    assert.equal(bar.log.at(-1)!.params.tooltip, 'Waiting on you 0 · Working 2 · Just done 0 · Press to switch pets')
    assert.ok(bar.log.at(-1)!.params.text.endsWith('2 working · 0 waiting'), `newest: ${bar.log.at(-1)!.params.text}`)
  } finally {
    await s.close()
  }
})

test('the 250 ms gap holds in a burst of count changes and steps: no two calls less than 249 ms apart', async () => {
  const fleet = working(1)
  const bar = barLog()
  const s = await start({ ...fleet.results, 'statusBar.update': bar.fn }, { ...quiet, minReadGapMs: 20 })
  try {
    await firstReading(s.worker)
    for (let i = 0; i < 25; i++) {
      fleet.setAgents('raw-a', Array.from({ length: 1 + (i % 6) }, (_, k) => pane(`t${k}`, 'working')))
      await s.worker.emit('agent.status.changed', fleet.eventFor('raw-a', 'working') as never)
      await wait(60)
    }
    await wait(300)
    const times = bar.log.map((call) => call.t)
    assert.ok(times.length >= 4, `calls during the burst: ${times.length}`)
    for (const gap of gaps(times)) assert.ok(gap >= 249, `gap ${gap.toFixed(1)} ms`)
  } finally {
    await s.close()
  }
})

test('at most one call is live at any moment', async () => {
  const fleet = working(1)
  const bar = barLog(() => answerLater(60))
  const s = await start({ ...fleet.results, 'statusBar.update': bar.fn }, { ...quiet, minReadGapMs: 20 })
  try {
    await firstReading(s.worker)
    for (let i = 0; i < 12; i++) {
      fleet.setAgents('raw-a', Array.from({ length: 1 + (i % 3) }, (_, k) => pane(`t${k}`, 'working')))
      void s.worker.emit('agent.status.changed', fleet.eventFor('raw-a', 'working') as never)
      await wait(90)
    }
    await wait(400)
    assert.ok(bar.log.length >= 2, `calls: ${bar.log.length}`)
    assert.equal(bar.maxLive, 1, 'never two calls at the host at once')
  } finally {
    await s.close()
  }
})

test('a host that never answers for a long run, then recovers: bounded calls, the newest text shown, the pet moves again', async () => {
  const fleet = working(3)
  let recovered = false
  const accepted: string[] = []
  const bar = barLog((params) => {
    if (recovered) {
      accepted.push(params.text)
      return { ok: true }
    }
    return hung()
  })
  const s = await start(
    { ...fleet.results, 'statusBar.update': bar.fn },
    { ...quiet, hostCallTimeoutMs: 150, statusBackoffBaseMs: 100, statusBackoffMaxMs: 400, statusPauseMinMs: 100 }
  )
  try {
    await firstReading(s.worker)
    await wait(2000)
    // Each call is given up after 150 ms and then waits at least 100 ms: at most 2000 / 250 + 1 calls.
    const hungCalls = bar.log.length
    assert.ok(hungCalls <= 9, `calls to a hung host in 2 s: ${hungCalls}`)
    fleet.setAgents('raw-a', Array.from({ length: 6 }, (_, i) => pane(`t${i}`, 'working')))
    void s.worker.emit('agent.status.changed', fleet.eventFor('raw-a', 'working') as never) // not awaited: the emit waits for the hung call
    await until(s.worker, (p) => p.working === 6, 'the count changes while the host is hung')
    recovered = true
    await wait(1200)
    assert.ok(lastAccepted(accepted).endsWith('6 working · 0 waiting'), `newest text after recovery: ${lastAccepted(accepted)}`)
    const cells = accepted.filter((t) => t.includes(PET)).map(trackIndex)
    assert.ok(new Set(cells).size >= 2, 'the pet moves again after recovery')
  } finally {
    releaseHung()
    await s.close()
  }
})

test('a host that always rejects: calls are bounded, retries carry the newest state, and it is shown once the host recovers', async () => {
  const fleet = working(1)
  let recovered = false
  const accepted: string[] = []
  const bar = barLog((params) => {
    if (recovered) {
      accepted.push(params.text)
      return { ok: true }
    }
    return reject('synthetic: always rejects')
  })
  const s = await start({ ...fleet.results, 'statusBar.update': bar.fn }, { ...quiet, statusBackoffBaseMs: 100, statusBackoffMaxMs: 400, statusPauseMinMs: 100 })
  try {
    await firstReading(s.worker)
    await wait(2000)
    const rejected = bar.log.length
    assert.ok(rejected >= 3 && rejected <= 10, `calls to a rejecting host in 2 s: ${rejected}`)
    fleet.setAgents('raw-a', Array.from({ length: 2 }, (_, i) => pane(`t${i}`, 'working')))
    await s.worker.emit('agent.status.changed', fleet.eventFor('raw-a', 'working') as never)
    await until(s.worker, (p) => p.working === 2, 'the count changes during the pauses')
    recovered = true
    await wait(800)
    assert.ok(lastAccepted(accepted).endsWith('2 working · 0 waiting'), `newest accepted: ${lastAccepted(accepted)}`)
  } finally {
    await s.close()
  }
})

test('retryAfterMs 1 still waits the 1000 ms minimum: calls are at least 1 s apart', async () => {
  const fleet = working(1)
  const bar = barLog(() => rejectAfter(1))
  const s = await start({ ...fleet.results, 'statusBar.update': bar.fn }, quiet)
  try {
    await firstReading(s.worker)
    await wait(2600)
    const times = bar.log.map((call) => call.t)
    assert.ok(times.length >= 2 && times.length <= 4, `calls in 2.6 s with retryAfterMs 1: ${times.length}`)
    for (const gap of gaps(times)) assert.ok(gap >= 990, `gap ${gap.toFixed(0)} ms`)
  } finally {
    await s.close()
  }
})

test('retryAfterMs 5000 is respected: the next call waits 5 s', async () => {
  const fleet = working(1)
  const bar = barLog(() => rejectAfter(5000))
  const s = await start({ ...fleet.results, 'statusBar.update': bar.fn }, quiet)
  try {
    await firstReading(s.worker)
    await wait(5600)
    const times = bar.log.map((call) => call.t)
    assert.equal(times.length, 2, `calls in 5.6 s with retryAfterMs 5000: ${times.length}`)
    assert.ok(gaps(times)[0] >= 4900, `gap ${gaps(times)[0].toFixed(0)} ms`)
  } finally {
    await s.close()
  }
})

test('retryAfterMs 10 minutes is capped: the worker waits the cap, not 10 minutes', async () => {
  const fleet = working(1)
  const bar = barLog(() => rejectAfter(600_000))
  const s = await start({ ...fleet.results, 'statusBar.update': bar.fn }, { ...quiet, statusRetryAfterMaxMs: 400, statusPauseMinMs: 100 })
  try {
    await firstReading(s.worker)
    await wait(1100)
    const times = bar.log.map((call) => call.t)
    assert.ok(times.length >= 2, `calls: ${times.length}`)
    const gap = gaps(times)[0]
    assert.ok(gap >= 380 && gap <= 700, `gap ${gap.toFixed(0)} ms with the cap at 400 ms`)
  } finally {
    await s.close()
  }
})

test('every answer later than the timeout: no storm, bounded calls, late answers do not chain', async () => {
  const fleet = working(3)
  const bar = barLog(() => answerLater(300))
  const s = await start(
    { ...fleet.results, 'statusBar.update': bar.fn },
    { ...quiet, minReadGapMs: 20, hostCallTimeoutMs: 100, statusBackoffBaseMs: 100, statusBackoffMaxMs: 400, statusPauseMinMs: 100 }
  )
  try {
    await firstReading(s.worker)
    for (let i = 0; i < 16; i++) {
      fleet.setAgents('raw-a', Array.from({ length: 1 + (i % 6) }, (_, k) => pane(`t${k}`, 'working')))
      void s.worker.emit('agent.status.changed', fleet.eventFor('raw-a', 'working') as never)
      await wait(200)
    }
    await wait(400)
    // Each call is given up after 100 ms and then waits at least 100 ms: at most 3.2 s / 200 ms + 1 calls.
    assert.ok(bar.log.length <= 17, `calls with every answer late: ${bar.log.length} in about 3.6 s`)
  } finally {
    await s.close()
  }
})

test('counts changing during a live call and during a pause end on the newest state', async () => {
  const fleet = working(1)
  const accepted: string[] = []
  const bar = barLog((params, index) => {
    if (index === 0) return reject('synthetic: first call fails') // the first reading
    if (params.text) accepted.push(params.text)
    return answerLater(150)
  })
  const s = await start(
    { ...fleet.results, 'statusBar.update': bar.fn },
    { ...quiet, minReadGapMs: 50, statusPauseMinMs: 600, statusBackoffBaseMs: 600 }
  )
  try {
    await firstReading(s.worker)
    await wait(100) // in the pause after the failed call
    fleet.setAgents('raw-a', Array.from({ length: 2 }, (_, i) => pane(`t${i}`, 'working')))
    await s.worker.emit('agent.status.changed', fleet.eventFor('raw-a', 'working') as never)
    await until(s.worker, (p) => p.working === 2, 'change during the pause')
    await wait(900) // the send after the pause is now live (150 ms)
    fleet.setAgents('raw-a', Array.from({ length: 3 }, (_, i) => pane(`t${i}`, 'working')))
    await s.worker.emit('agent.status.changed', fleet.eventFor('raw-a', 'working') as never)
    await until(s.worker, (p) => p.working === 3, 'change during a live call')
    await wait(700)
    assert.ok(lastAccepted(accepted).endsWith('3 working · 0 waiting'), `newest accepted: ${lastAccepted(accepted)}`)
  } finally {
    await s.close()
  }
})

test('an error during a pause is shown once the pause ends', async () => {
  const fleet = working(1)
  const bar = barLog((_, index) => (index === 0 ? reject('synthetic: first call fails') : { ok: true }))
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
    { ...quiet, minReadGapMs: 50, statusPauseMinMs: 1500 },
    () => 'zh-TW'
  )
  try {
    await firstReading(s.worker)
    failing = true
    await s.worker.emit('agent.status.changed', fleet.eventFor('raw-a', 'working') as never)
    await until(s.worker, (p) => p.status === 'error', 'the read fails', 1200)
    await wait(20)
    assert.equal(bar.log.length, 1, 'still pausing: nothing is sent')
    await wait(1600)
    assert.equal(bar.log.length, 2)
    assert.equal(bar.log[1].params.text, '忙碌小寵物：無法讀取')
    assert.equal(bar.log[1].params.tone, 'danger')
  } finally {
    await s.close()
  }
})

test('a loading reading (no answer yet) sends nothing and steps nothing', async () => {
  const bar = barLog()
  const slow = async () => {
    // The untracked timer: a test timer left running would fail the leak check.
    await new Promise((resolve) => realSetTimeout(resolve, 1000))
    return { workspaces: [], truncated: true, statusTruncated: false }
  }
  const s = await start({ 'workspace.list': slow, 'statusBar.update': bar.fn }, quiet)
  try {
    const { delays } = await recordDelays(() => wait(700))
    assert.deepEqual(petDelays(delays), [], 'no pet timer while loading')
    assert.equal(bar.log.length, 0, 'nothing is sent while loading')
    await wait(600)
  } finally {
    await s.close()
  }
})

test('asleep: after the first send, nothing is sent and no pet timer runs, however long it lasts', async () => {
  const fleet = createFleet([A], { 'raw-a': 'active' })
  fleet.setAgents('raw-a', [pane('a1', 'blocked')])
  const bar = barLog()
  const s = await start({ ...fleet.results, 'statusBar.update': bar.fn }, quiet)
  try {
    await firstReading(s.worker)
    await wait(100)
    const sent = bar.log.length
    const { delays } = await recordDelays(() => wait(1200))
    assert.deepEqual(petDelays(delays), [], 'no pet timer while asleep')
    assert.equal(bar.log.length, sent, 'no send while asleep')
    assert.equal(bar.log.at(-1)!.params.tone, 'warning', 'the warning tone stays with someone waiting')
  } finally {
    await s.close()
  }
})

test('unable to read: the error text is sent, then nothing moves and no pet timer runs', async () => {
  const fleet = working(6)
  const bar = barLog()
  const s = await start({ ...fleet.results, 'agents.list': hostError('unavailable', 'synthetic failure'), 'statusBar.update': bar.fn }, quiet)
  try {
    await until(s.worker, (p) => p.status === 'error', 'error after a failed read')
    await wait(100)
    const sent = bar.log.length
    const { delays } = await recordDelays(() => wait(1050)) // not 1000: the test's own wait would be recorded
    assert.deepEqual(petDelays(delays), [])
    assert.equal(bar.log.length, sent)
    assert.equal(bar.log.at(-1)!.params.text, 'Busy Pets: unable to read')
    assert.equal(bar.log.at(-1)!.params.tone, 'danger')
  } finally {
    await s.close()
  }
})

test('a stale reading stops the pet before the watchdog has turned it into an error', async () => {
  const fleet = working(6)
  const bar = barLog()
  const s = await start({ ...fleet.results, 'statusBar.update': bar.fn }, { ...quiet, staleAfterMs: 400 })
  try {
    await firstReading(s.worker)
    await wait(1000)
    const before = bar.log.length
    const { delays } = await recordDelays(() => wait(700))
    assert.equal(bar.log.length, before, 'no step from a stale reading')
    assert.deepEqual(petDelays(delays), [], 'no pet timer from a stale reading')
    assert.equal(lastPayload(s.worker)!.status, 'ok', 'the watchdog is far away: the reading itself went stale')
  } finally {
    await s.close()
  }
})

test('the pet keeps its position across speed and count changes: each send is the last cell or one cell on', async () => {
  const fleet = working(3)
  const bar = barLog()
  const s = await start({ ...fleet.results, 'statusBar.update': bar.fn }, quiet)
  try {
    await firstReading(s.worker)
    await wait(1100)
    fleet.setAgents('raw-a', Array.from({ length: 6 }, (_, i) => pane(`t${i}`, 'working')))
    await s.worker.emit('agent.status.changed', fleet.eventFor('raw-a', 'working') as never)
    await until(s.worker, (p) => p.working === 6, 'speed up')
    await wait(1700)
    fleet.setAgents('raw-a', [])
    await s.worker.emit('agent.status.changed', fleet.eventFor('raw-a', 'working') as never)
    await until(s.worker, (p) => p.working === 0, 'stop')
    await wait(300)
    const cells = textsWithPet(bar.log).map(trackIndex)
    assert.ok(cells.length >= 6, `sends with the pet: ${cells.length}`)
    for (let i = 1; i < cells.length; i++) {
      const prev = cells[i - 1]
      assert.ok(cells[i] === prev || cells[i] === (prev + trackCells(1) - 1) % trackCells(1), `cell ${prev} then ${cells[i]}`)
    }
  } finally {
    await s.close()
  }
})

const petsIn = (text: string) => [...text].filter((c) => c === PET).length

test('the pets change tier in the same send as the count that caused it: 6 working is one pet, 10 two, and 9 one again', async () => {
  const fleet = working(6)
  const bar = barLog()
  const s = await start({ ...fleet.results, 'statusBar.update': bar.fn }, quiet)
  try {
    await firstReading(s.worker)
    await wait(300)
    fleet.setAgents('raw-a', Array.from({ length: 10 }, (_, i) => pane(`t${i}`, 'working')))
    await s.worker.emit('agent.status.changed', fleet.eventFor('raw-a', 'working') as never)
    await until(s.worker, (p) => p.working === 10, 'up to 10')
    await wait(400)
    const up = bar.log.findIndex((c) => c.params.text.includes(' 10 working'))
    assert.ok(up >= 0, 'a send shows 10 working')
    assert.equal(petsIn(bar.log[up].params.text), petsFor(10), 'the same send has the two pets of its tier')
    assert.equal(bar.log[up].params.text.length, petTrack(0, DEFAULT_PET, 2).length + ' 10 working · 0 waiting'.length)
    fleet.setAgents('raw-a', Array.from({ length: 9 }, (_, i) => pane(`t${i}`, 'working')))
    await s.worker.emit('agent.status.changed', fleet.eventFor('raw-a', 'working') as never)
    await until(s.worker, (p) => p.working === 9, 'down to 9')
    await wait(400)
    const down = bar.log.findIndex((c, i) => i > up && c.params.text.includes(' 9 working'))
    assert.ok(down > up, 'a send shows 9 working after the change')
    assert.equal(petsIn(bar.log[down].params.text), 1, 'the same send has one pet again')
    // No send mixes a count with another tier: every send's pets are the tier of the count it shows.
    for (const c of bar.log) {
      const shown = /(\d+)\+? working/.exec(c.params.text)
      if (shown) assert.equal(petsIn(c.params.text), petsFor(Number(shown[1])), c.params.text)
    }
  } finally {
    await s.close()
  }
})

test('a tier change keeps the place: after one walking step with one pet, two pets start from that cell, not from cell 0', async () => {
  const fleet = working(1) // walk: one cell a second, so the first step is at 1 s and the next at 2 s
  const bar = barLog()
  const s = await start({ ...fleet.results, 'statusBar.update': bar.fn }, quiet)
  try {
    await firstReading(s.worker)
    const stepped = await (async () => {
      for (let i = 0; i < 300; i++) {
        const found = bar.log.find((c) => trackIndex(c.params.text) === 11 && petsIn(c.params.text) === 1)
        if (found) return found
        await wait(10)
      }
      return undefined
    })()
    assert.ok(stepped, 'the pet has stepped from cell 0 to cell 11')
    const before = bar.log.length
    fleet.setAgents('raw-a', Array.from({ length: 11 }, (_, i) => pane(`t${i}`, 'working')))
    await s.worker.emit('agent.status.changed', fleet.eventFor('raw-a', 'working') as never)
    let first: BarCall | undefined
    for (let i = 0; i < 200 && !first; i++) {
      first = bar.log.slice(before).find((c) => petsIn(c.params.text) === 2)
      if (!first) await wait(10)
    }
    assert.ok(first, 'a send with two pets')
    // From cell 11 on the two-pet track (14 cells). A send or two may have stepped on meanwhile.
    const cellsOf = (text: string) => [...text].flatMap((c, i) => (c === PET ? [i] : [])).join(',')
    const fromPlace = [11, 10, 9].map((q) => cellsOf(petTrack(q, DEFAULT_PET, 2)))
    assert.ok(fromPlace.includes(cellsOf(first!.params.text)), `two pets from the place: cells ${cellsOf(first!.params.text)}`)
    assert.notEqual(cellsOf(first!.params.text), cellsOf(petTrack(0, DEFAULT_PET, 2)), 'not restarted at cell 0')
  } finally {
    await s.close()
  }
})

test('two pets make a whole lap without a jump: each send moves both pets one cell left, and after 14 steps the track is back', async () => {
  const fleet = working(20) // sprint: one cell every 250 ms
  const bar = barLog()
  const s = await start({ ...fleet.results, 'statusBar.update': bar.fn }, quiet)
  try {
    await firstReading(s.worker)
    const twoPetSends = () => bar.log.map((c) => c.params.text).filter((text) => petsIn(text) === 2)
    for (let i = 0; i < 400 && twoPetSends().length < 16; i++) await wait(20)
    const sends = twoPetSends()
    assert.ok(sends.length >= 16, `sends with two pets: ${sends.length}`)
    const cellsOf = (text: string) => [...text].flatMap((c, i) => (c === PET ? [i] : []))
    const cells = trackCells(2)
    assert.equal(cells, 14)
    for (let i = 1; i < 15; i++) {
      const prev = cellsOf(sends[i - 1])
      const expected = prev.map((c) => (c - 1 + cells) % cells).sort((a, b) => a - b)
      assert.deepEqual(cellsOf(sends[i]), expected, `send ${i}: from cells ${prev.join(',')}`)
    }
    assert.deepEqual(cellsOf(sends[14]), cellsOf(sends[0]), 'after 14 steps the pets are where they started')
  } finally {
    await s.close()
  }
})

test('deactivate during a live call: nothing is sent afterwards', async () => {
  const fleet = working(6)
  const bar = barLog(() => hung())
  const s = await start({ ...fleet.results, 'statusBar.update': bar.fn }, quiet)
  let closed = false
  try {
    await firstReading(s.worker)
    await wait(100) // the first send is live and unanswered
    const before = bar.log.length
    // deactivate() waits for the live call, so let that call answer shortly after it starts.
    const release = setTimeout(releaseHung, 200)
    try {
      await s.close()
    } catch (error) {
      // The worker's own call timeout timer is still running when the call answers; that is the only expected complaint here.
      if (!String(error).includes('timer(s) still running')) throw error
    } finally {
      clearTimeout(release)
    }
    closed = true
    await wait(600)
    assert.equal(bar.log.length, before, 'no send after deactivate')
  } finally {
    releaseHung()
    if (!closed) await s.close().catch(() => {})
  }
})

test('deactivate during a pause: nothing is sent when the pause ends', async () => {
  const fleet = working(1)
  const bar = barLog(() => reject('synthetic'))
  const s = await start({ ...fleet.results, 'statusBar.update': bar.fn }, { ...quiet, statusPauseMinMs: 500, statusBackoffBaseMs: 500 })
  await firstReading(s.worker)
  await wait(100) // the first send has failed; the worker is pausing
  const before = bar.log.length
  await s.close()
  await wait(800)
  assert.equal(bar.log.length, before, 'no send after deactivate')
})

test('deactivate stops the pet: no step after it', async () => {
  const fleet = working(6)
  const bar = barLog()
  const s = await start({ ...fleet.results, 'statusBar.update': bar.fn }, quiet)
  await firstReading(s.worker)
  await wait(300)
  assert.ok(bar.log.length >= 1, 'the pet was moving before deactivate')
  await s.close() // throws if any timer the worker started is still running
  const calls = bar.log.length
  await wait(600)
  assert.equal(bar.log.length, calls, 'no status bar call after deactivate')
})

// The computer's clock set back or forward by an hour while the worker runs. Gaps, pauses and due times are on
// performance.now(), so only a reading's age notices, and the next read puts that right.
const HOUR = 3_600_000
const SHIFTS = [['back', -HOUR], ['forward', HOUR]] as const
const realNow = Date.now
/** Moves Date.now by `ms` from here on. Undo with `Date.now = realNow`, always, in a finally. */
const setClock = (ms: number) => void (Date.now = () => realNow() + ms)

for (const [label, shift] of SHIFTS) {
  test(`clock ${label} an hour: a press still shows within the gap, and a pause keeps its length`, async () => {
    const fleet = createFleet([A], { 'raw-a': 'active' })
    fleet.setAgents('raw-a', [pane('a1', 'blocked')])
    const bar = barLog((_, index) => (index === 1 ? reject('synthetic: second call fails') : { ok: true }))
    const s = await start({ ...fleet.results, 'statusBar.update': bar.fn }, quiet)
    try {
      await firstReading(s.worker)
      await wait(20)
      setClock(shift)
      await s.worker.command('busy.switchPet')
      await wait(300)
      assert.equal(bar.log.length, 2, 'the press was sent')
      assert.ok(gaps(bar.log.map((c) => c.t))[0] >= 249, 'and kept the gap')
      Date.now = realNow // the failed call has started a 1 s pause; move the clock during it
      setClock(shift * 2)
      await s.worker.command('busy.switchPet')
      await wait(500)
      assert.equal(bar.log.length, 2, 'still pausing')
      await wait(600)
      assert.equal(bar.log.length, 3, 'sent when the pause ends')
    } finally {
      Date.now = realNow
      await s.close()
    }
  })

  test(`clock ${label} an hour: the pet goes on at its speed after the next read`, async () => {
    const fleet = working(20)
    const bar = barLog()
    const s = await start({ ...fleet.results, 'statusBar.update': bar.fn }, { ...quiet, activeReconcileMs: 200 })
    try {
      await firstReading(s.worker)
      setClock(shift)
      await wait(500)
      const from = bar.log.length
      await wait(1100)
      const steps = bar.log.slice(from)
      assert.ok(steps.length >= 3 && steps.length <= 5, `steps in 1.1 s: ${steps.length}`)
      for (const gap of gaps(steps.map((c) => c.t))) assert.ok(gap >= 249, `gap ${gap.toFixed(1)} ms`)
    } finally {
      Date.now = realNow
      await s.close()
    }
  })

  test(`clock ${label} an hour: an event is read once the 1 s read gap ends, not earlier or an hour later`, async () => {
    const fleet = working(1)
    const reads: number[] = []
    const list = (params: unknown) => (reads.push(performance.now()), fleet.results['workspace.list'](params))
    const s = await start({ ...fleet.results, 'workspace.list': list }, quiet)
    try {
      await firstReading(s.worker)
      setClock(shift)
      fleet.setAgents('raw-a', [pane('a1', 'working'), pane('a2', 'working')])
      await s.worker.emit('agent.status.changed', fleet.eventFor('raw-a', 'working') as never)
      await wait(1300)
      assert.equal(lastPayload(s.worker)!.working, 2, 'the event was read')
      const gap = reads[1] - reads[0]
      assert.ok(gap >= 990 && gap <= 1300, `read gap ${gap.toFixed(0)} ms`)
    } finally {
      Date.now = realNow
      await s.close()
    }
  })

  test(`clock ${label} an hour during a burst: the bounded wait still ends it, at its own time`, async () => {
    const fleet = working(1)
    const reads: number[] = []
    const list = (params: unknown) => (reads.push(performance.now()), fleet.results['workspace.list'](params))
    const s = await start({ ...fleet.results, 'workspace.list': list }, { ...quiet, minReadGapMs: 20 })
    try {
      await firstReading(s.worker)
      const began = performance.now()
      for (let i = 0; performance.now() - began < 1500; i++) {
        if (i === 2) setClock(shift)
        await s.worker.emit('agent.status.changed', fleet.eventFor('raw-a', 'working') as never)
        await wait(50)
      }
      assert.ok(reads.length >= 2, 'a read during the burst')
      const waited = reads[1] - began
      assert.ok(waited >= TIMING.maxWaitMs - 20 && waited <= TIMING.maxWaitMs + 300, `read after ${waited.toFixed(0)} ms`)
    } finally {
      Date.now = realNow
      await s.close()
    }
  })

  test(`clock ${label} an hour: a shorter re-read delay still replaces the longer one`, async () => {
    const fleet = createFleet([A], { 'raw-a': 'active' })
    const s = await start(fleet.results, { ...quiet, minReadGapMs: 20, activeReconcileMs: 300 })
    try {
      await firstReading(s.worker) // idle: the next full read is 60 s away
      await wait(20)
      setClock(shift)
      fleet.setAgents('raw-a', [pane('a1', 'working')])
      await s.worker.emit('agent.status.changed', fleet.eventFor('raw-a', 'working') as never)
      await until(s.worker, (p) => p.working === 1, 'the event is read', 1000)
      fleet.setAgents('raw-a', []) // no event for this
      await until(s.worker, (p) => p.working === 0, 'the timed re-read corrects it', 1000)
    } finally {
      Date.now = realNow
      await s.close()
    }
  })

  test(`clock ${label} an hour: an old reading becomes "unable to read", and the next read puts it right`, async () => {
    const fleet = working(1)
    const s = await start(fleet.results, { ...quiet, minReadGapMs: 20, watchdogMs: 50 })
    try {
      await firstReading(s.worker)
      setClock(shift)
      await until(s.worker, (p) => p.status === 'error', 'the reading no longer counts as fresh', 500)
      await s.worker.emit('agent.status.changed', fleet.eventFor('raw-a', 'working') as never)
      await until(s.worker, (p) => p.status === 'ok' && p.working === 1, 'the next read', 1000)
      await wait(200)
      assert.equal(lastPayload(s.worker)!.status, 'ok', 'and it stays right')
    } finally {
      Date.now = realNow
      await s.close()
    }
  })
}

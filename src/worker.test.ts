// The worker against a mock host (synthetic data only). Each workspace answers with its own rows.
// Covers: remote hosts excluded, a read failure shown as error and never 0, a truncated list
// unreadable, status bar text, events within 2 s, bounded debounce, the reconcile timer, the
// call budget, and cleanup: a worker that leaves a timer running fails with a message, not a hang.
import { assert, hostError, mockHost, mountWorker, test } from 'orca/testing'
import * as main from './worker'
import { TIMING } from './busy-logic.js'

const LOCAL_A = {
  id: 'ws-local-a',
  kind: 'worktree',
  name: 'synthetic-a',
  path: '/x/a',
  branch: 'a',
  hostId: 'local',
  status: { state: 'working', unread: false, terminalCount: 2, lastActivityAt: null }
}
const LOCAL_B = {
  id: 'ws-local-b',
  kind: 'worktree',
  name: 'synthetic-b',
  path: '/x/b',
  branch: 'b',
  hostId: null,
  status: { state: 'permission', unread: false, terminalCount: 1, lastActivityAt: null }
}
const REMOTE = {
  id: 'ws-ssh-c',
  kind: 'worktree',
  name: 'synthetic-c',
  path: '/x/c',
  branch: 'c',
  hostId: 'ssh:example',
  status: { state: 'working', unread: false, terminalCount: 1, lastActivityAt: null }
}
const IDLE_WS = (i: number) => ({
  id: `ws-idle-${i}`,
  kind: 'worktree',
  name: `synthetic-idle-${i}`,
  path: `/x/idle-${i}`,
  branch: `idle-${i}`,
  hostId: 'local',
  status: { state: 'inactive', unread: false, terminalCount: 0, lastActivityAt: null }
})
// A chat-mode workspace: working status, no terminal (liveTerminalCount 0), chat agents with terminalId null.
const CHAT_WS = {
  id: 'ws-chat',
  kind: 'worktree',
  name: 'synthetic-chat',
  path: '/x/chat',
  branch: 'chat',
  hostId: 'local',
  status: { state: 'working', unread: false, terminalCount: 0, lastActivityAt: null }
}

/** Rows per workspace id, so each workspace answers with different agents. */
const ROWS: Record<string, Array<{ terminalId: string; state: string }>> = {
  'ws-local-a': [
    { terminalId: 'a1', state: 'working' },
    { terminalId: 'a2', state: 'blocked' }
  ],
  'ws-local-b': [{ terminalId: 'b1', state: 'working' }],
  'ws-ssh-c': [{ terminalId: 'c1', state: 'working' }]
}
const rowsFor = (params: unknown) => {
  const id = (params as { workspaceId: string }).workspaceId
  return { agents: (ROWS[id] ?? []).map((r) => ({ ...r, title: null, agent: null, stateStartedAt: 1 })) }
}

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

/** Starts a worker with optional timing overrides. Pair with `close`, always, in a finally. */
async function start(results: Record<string, unknown>, timing: Partial<typeof TIMING> = {}) {
  const saved = { ...TIMING }
  Object.assign(TIMING, timing)
  const before = new Set(live)
  const host = mockHost({ results: results as never })
  const worker = await mountWorker(main, { host })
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

const lastPayload = (worker: { posts: readonly { event: string; payload?: unknown }[] }) =>
  worker.posts.filter((p) => p.event === 'busy.changed').at(-1)?.payload as Payload

test('counts each local workspace from its own rows, excludes remote, publishes to the panel and status bar', async () => {
  const s = await start({
    'workspace.list': { workspaces: [LOCAL_A, LOCAL_B, REMOTE], truncated: false, statusTruncated: false },
    'agents.list': rowsFor
  })
  try {
    await wait(20)
    const queried = s.host.callsOf('agents.list').map((params) => (params as { workspaceId: string }).workspaceId)
    assert.deepEqual(queried.sort(), ['ws-local-a', 'ws-local-b'], 'the remote workspace must not be read')
    const listParams = s.host.callsOf('workspace.list')[0] as { includeStatus?: boolean } | undefined
    assert.equal(listParams?.includeStatus, true, 'the workspace list asks for status')
    const last = lastPayload(s.worker)
    assert.deepEqual(
      { status: last.status, working: last.working, waiting: last.waiting, animation: last.animation },
      { status: 'ok', working: 2, waiting: 1, animation: 'walk' }
    )
    const bar = s.host.callsOf('statusBar.update').at(-1) as Bar
    assert.equal(bar.id, 'busy')
    assert.equal(bar.text, 'Busy Pets: 2 working · 1 waiting')
    assert.equal(bar.tone, 'warning')
    assert.deepEqual(s.worker.refusals, [])
  } finally {
    await s.close()
  }
})

test('a chat-only workspace (no terminal, status working) is counted, with terminalId null (review blocker)', async () => {
  const s = await start({
    'workspace.list': { workspaces: [CHAT_WS], truncated: false, statusTruncated: false },
    'agents.list': {
      agents: [
        { terminalId: null, title: null, agent: 'claude', state: 'working', stateStartedAt: 1 },
        { terminalId: null, title: null, agent: 'codex', state: 'blocked', stateStartedAt: 1 }
      ]
    }
  })
  try {
    await wait(20)
    const last = lastPayload(s.worker)
    assert.deepEqual({ status: last.status, working: last.working, waiting: last.waiting }, { status: 'ok', working: 1, waiting: 1 })
    assert.equal(s.host.callsOf('agents.list').length, 1)
  } finally {
    await s.close()
  }
})

test('a failed agent read shows unable to read, never 0', async () => {
  const s = await start({
    'workspace.list': { workspaces: [LOCAL_A], truncated: false, statusTruncated: false },
    'agents.list': hostError('unavailable', 'synthetic failure')
  })
  try {
    await wait(20)
    assert.equal(lastPayload(s.worker).status, 'error')
    const bar = s.host.callsOf('statusBar.update').at(-1) as Bar
    assert.equal(bar.text, 'Busy Pets: unable to read')
    assert.equal(bar.tone, 'danger')
  } finally {
    await s.close()
  }
})

test('a truncated workspace list is unreadable rather than a partial count', async () => {
  const s = await start({
    'workspace.list': { workspaces: [LOCAL_A], truncated: true },
    'agents.list': rowsFor
  })
  try {
    await wait(20)
    assert.equal(lastPayload(s.worker).status, 'error')
  } finally {
    await s.close()
  }
})

test('an agent status event for one workspace updates the counts within 2 s', async () => {
  const s = await start({
    'workspace.list': { workspaces: [LOCAL_A], truncated: false, statusTruncated: false },
    'agents.list': { agents: [] }
  })
  try {
    await wait(20)
    assert.equal(lastPayload(s.worker).working, 0)
    s.host.respond('agents.list', {
      agents: [
        { terminalId: 't1', title: null, agent: null, state: 'working', stateStartedAt: 1 },
        { terminalId: 't2', title: null, agent: null, state: 'working', stateStartedAt: 1 },
        { terminalId: 't3', title: null, agent: null, state: 'working', stateStartedAt: 1 }
      ]
    })
    const started = Date.now()
    await s.worker.emit('agent.status.changed', {
      workspaceId: 'ws-local-a',
      paneKey: 'p1',
      state: 'working',
      receivedAt: started
    })
    let working = -1
    while (Date.now() - started < 2000 && working !== 3) {
      await wait(25)
      working = lastPayload(s.worker).working
    }
    assert.equal(working, 3)
    assert.ok(Date.now() - started < 2000, 'the update must land within 2 s')
  } finally {
    await s.close()
  }
})

test('a workspace removed event triggers a fresh reading (subscription, review M3)', async () => {
  // Reconcile is pushed far away, so only the event can cause the read that follows it.
  const s = await start(
    {
      'workspace.list': { workspaces: [LOCAL_A], truncated: false, statusTruncated: false },
      'agents.list': { agents: [] }
    },
    { activeReconcileMs: 60_000, idleReconcileMs: 60_000 }
  )
  try {
    // Wait for the first reading to land before the change, so it cannot be mistaken for the event's.
    const firstReadBy = Date.now() + 2000
    while (s.worker.posts.filter((p) => p.event === 'busy.changed').length === 0) {
      assert.ok(Date.now() < firstReadBy, 'the first reading never arrived')
      await wait(5)
    }
    const before = s.worker.posts.length
    s.host.respond('agents.list', { agents: [{ terminalId: 't9', title: null, agent: null, state: 'blocked', stateStartedAt: 1 }] })
    await s.worker.emit('workspace.removed', { ...LOCAL_A, id: 'ws-gone', workspaceId: 'ws-gone', workspaceListId: 'ws-gone' } as never)
    await wait(300)
    const after = s.worker.posts.slice(before).filter((p) => p.event === 'busy.changed')
    assert.ok(after.length >= 1, 'workspace.removed must cause a read')
    assert.equal(lastPayload(s.worker).waiting, 1)
  } finally {
    await s.close()
  }
})

test('with no events, the reconcile timer still corrects the counts (review M3)', async () => {
  const s = await start(
    {
      'workspace.list': { workspaces: [LOCAL_A], truncated: false, statusTruncated: false },
      'agents.list': { agents: [] }
    },
    { activeReconcileMs: 120, idleReconcileMs: 120 }
  )
  try {
    await wait(20)
    assert.equal(lastPayload(s.worker).working, 0)
    s.host.respond('agents.list', { agents: [{ terminalId: 't1', title: null, agent: null, state: 'working', stateStartedAt: 1 }] })
    // No event is sent: only the reconcile timer can notice the change.
    await wait(400)
    assert.equal(lastPayload(s.worker).working, 1)
  } finally {
    await s.close()
  }
})

test('a continuous stream of events still updates within the bounded wait, not only at the reconcile', async () => {
  const s = await start(
    {
      'workspace.list': { workspaces: [LOCAL_A], truncated: false, statusTruncated: false },
      'agents.list': rowsFor
    },
    { activeReconcileMs: 60_000, idleReconcileMs: 60_000 }
  )
  try {
    await wait(20)
    const before = s.worker.posts.length
    const started = Date.now()
    // An event every 60 ms for 2.4 s: the 200 ms quiet period never comes, so only the
    // bounded wait (1 s) can trigger reads. The reconcile is set far away for this test.
    while (Date.now() - started < 2400) {
      await s.worker.emit('agent.status.changed', { workspaceId: 'ws-local-a', paneKey: 'p1', state: 'working', receivedAt: Date.now() })
      await wait(60)
    }
    const posts = s.worker.posts.slice(before).filter((p) => p.event === 'busy.changed')
    assert.ok(posts.length >= 2, `expected at least 2 updates during the burst, got ${posts.length}`)
  } finally {
    await s.close()
  }
})

test('a capped workspace (50 rows) publishes capped counts and "50+" text', async () => {
  const agents = Array.from({ length: 50 }, (_, i) => ({ terminalId: `t${i}`, title: null, agent: null, state: 'working', stateStartedAt: 1 }))
  const s = await start({
    'workspace.list': { workspaces: [LOCAL_A], truncated: false, statusTruncated: false },
    'agents.list': { agents }
  })
  try {
    await wait(20)
    const last = lastPayload(s.worker)
    assert.equal(last.capped, true)
    assert.equal(last.working, 50)
    const bar = s.host.callsOf('statusBar.update').at(-1) as Bar
    assert.equal(bar.text, 'Busy Pets: 50+ working · 0+ waiting')
  } finally {
    await s.close()
  }
})

test('the panel locale changes the status bar text', async () => {
  const s = await start({
    'workspace.list': { workspaces: [LOCAL_B], truncated: false, statusTruncated: false },
    'agents.list': { agents: [{ terminalId: 't1', title: null, agent: null, state: 'blocked', stateStartedAt: 1 }] }
  })
  try {
    await wait(20)
    assert.equal((s.host.callsOf('statusBar.update').at(-1) as Bar).text, 'Busy Pets: 0 working · 1 waiting')
    await s.worker.request('busy.locale', { locale: 'zh-TW' })
    await wait(20)
    assert.equal((s.host.callsOf('statusBar.update').at(-1) as Bar).text, '忙碌小寵物：0 個工作中・1 個等你')
  } finally {
    await s.close()
  }
})

test('idle: 77 workspaces with no live terminal make no agents.list calls at all (review H2)', async () => {
  const many = Array.from({ length: 77 }, (_, i) => IDLE_WS(i))
  const s = await start(
    {
      'workspace.list': { workspaces: many, truncated: false, statusTruncated: false },
      'agents.list': rowsFor
    },
    { idleReconcileMs: 40, activeReconcileMs: 40 }
  )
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

test('active: 5 live agents among 77 workspaces cost at most one list plus five reads per tick (review H2)', async () => {
  const many = Array.from({ length: 77 }, (_, i) =>
    i < 5
      ? { ...IDLE_WS(i), id: `ws-live-${i}`, status: { state: 'working', unread: false, terminalCount: 0, lastActivityAt: null } }
      : IDLE_WS(i)
  )
  const s = await start(
    {
      'workspace.list': { workspaces: many, truncated: false, statusTruncated: false },
      // Chat agents: no terminal, so terminalId is null (dedupe then uses the workspace and row).
      'agents.list': { agents: [{ terminalId: null, title: null, agent: null, state: 'working', stateStartedAt: 1 }] }
    },
    { activeReconcileMs: 100, idleReconcileMs: 100 }
  )
  try {
    await wait(330)
    const listCalls = s.host.callsOf('workspace.list').length
    const agentCalls = s.host.callsOf('agents.list').length
    // Per tick at most 1 list + 5 reads: the total can never reach the old 78 per tick.
    assert.ok(agentCalls <= 5 * listCalls, `agents.list ${agentCalls} for ${listCalls} lists`)
    assert.ok(agentCalls >= 5, 'the five working chat workspaces must be read')
    assert.ok(listCalls >= 2)
  } finally {
    await s.close()
  }
})

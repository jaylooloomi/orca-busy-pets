// Counting, reading and speed rules (plan sections 3 and 6). Synthetic data only.
import { assert, describe, hostError, test } from 'orca/testing'
import {
  CAT_STEP_MS,
  TRACK_WAVES,
  WAVE,
  TIMING,
  animationFor,
  catStepMs,
  catTrack,
  petStarts,
  petsFor,
  trackCells,
  writerPauseFor,
  nextCatPosition,
  countAgents,
  createCoalescer,
  createReader,
  effectiveState,
  isLocalRow,
  makeState,
  nextReconcileMs,
  statusText,
  toneFor,
  withTimeout
} from './busy-logic.js'
import { DEFAULT_PET, PETS } from './pets.js'

/** The default pet's emoji: these rules are the same for every pet (pets.test.ts). */
const PET = PETS[DEFAULT_PET].emoji

const tick = () => new Promise((resolve) => setTimeout(resolve, 0))
const isLocal = (row: { hostId: string | null }) => row.hostId === null || row.hostId === 'local'

/** A fake Orca host for the reader: `workspaces` as workspace.list answers them. */
function fakeHost(opts: {
  workspaces: Array<{ id: string; hostId: string | null; status?: { state: string; terminalCount: number } }>
  agents?: Record<string, Array<{ terminalId: string | null; state: string }>>
  truncatedStatus?: boolean
  noStatus?: boolean
  fail?: Set<string>
  hang?: Set<string>
}) {
  const calls: Array<{ method: string; workspaceId?: string }> = []
  let inFlight = 0
  let maxInFlight = 0
  const call = async (method: string, params?: { workspaceId?: string }) => {
    calls.push({ method, workspaceId: params?.workspaceId })
    if (method === 'workspace.list') {
      const workspaces = opts.noStatus
        ? opts.workspaces.map(({ status: _status, ...rest }) => rest)
        : opts.workspaces
      return opts.noStatus
        ? { workspaces, truncated: false }
        : { workspaces, truncated: false, statusTruncated: opts.truncatedStatus === true }
    }
    const id = params?.workspaceId ?? ''
    if (opts.hang?.has(id)) return new Promise(() => {})
    inFlight += 1
    maxInFlight = Math.max(maxInFlight, inFlight)
    try {
      await tick()
      if (opts.fail?.has(id)) throw new Error('synthetic failure')
      return { agents: opts.agents?.[id] ?? [] }
    } finally {
      inFlight -= 1
    }
  }
  return {
    call,
    calls,
    agentCalls: () => calls.filter((c) => c.method === 'agents.list').length,
    listCalls: () => calls.filter((c) => c.method === 'workspace.list').length,
    maxInFlight: () => maxInFlight
  }
}

/**
 * n local workspaces; the first `active` ones have one working chat agent. Shapes follow the real
 * `worktree.ps` rows: a chat agent has no terminal (terminalId null) and the workspace's
 * liveTerminalCount is 0, while the workspace status is "working".
 */
function fleet(n: number, active: number) {
  const workspaces = Array.from({ length: n }, (_, i) => ({
    id: `ws-${i}`,
    hostId: 'local',
    status: { state: i < active ? 'working' : 'inactive', terminalCount: 0 }
  }))
  const agents: Record<string, Array<{ terminalId: string | null; state: string }>> = {}
  for (let i = 0; i < active; i++) agents[`ws-${i}`] = [{ terminalId: null, state: 'working' }]
  return { workspaces, agents }
}

describe('speed buckets', () => {
  test('0 sleeps, 1 and 2 walk, 3 to 5 trot, 6 and up sprint', () => {
    assert.equal(animationFor(0), 'sleep')
    assert.equal(animationFor(1), 'walk')
    assert.equal(animationFor(2), 'walk')
    assert.equal(animationFor(3), 'trot')
    assert.equal(animationFor(5), 'trot')
    assert.equal(animationFor(6), 'sprint')
    assert.equal(animationFor(40), 'sprint')
  })

  test('a missing or negative count sleeps', () => {
    assert.equal(animationFor(-1), 'sleep')
    assert.equal(animationFor(Number.NaN), 'sleep')
  })
})

describe('counting', () => {
  test('working counts state working only', () => {
    const counts = countAgents([
      {
        workspaceId: 'ws-a',
        agents: [
          { terminalId: 't1', state: 'working' },
          { terminalId: 't2', state: 'working' },
          { terminalId: 't3', state: 'done' }
        ]
      }
    ])
    assert.deepEqual(counts, { working: 2, waiting: 0, done: 0, capped: false })
  })

  test('blocked and waiting both count as waiting for the owner', () => {
    const counts = countAgents([
      {
        workspaceId: 'ws-a',
        agents: [
          { terminalId: 't1', state: 'blocked' },
          { terminalId: 't2', state: 'waiting' },
          { terminalId: 't3', state: 'working' }
        ]
      }
    ])
    assert.deepEqual(counts, { working: 1, waiting: 2, done: 0, capped: false })
  })

  test('done is excluded and unknown states are ignored', () => {
    const counts = countAgents([
      { workspaceId: 'ws-a', agents: [{ terminalId: 't1', state: 'done' }, { terminalId: 't2', state: 'mystery' }] }
    ])
    assert.deepEqual(counts, { working: 0, waiting: 0, done: 0, capped: false })
  })

  test('sums across workspaces', () => {
    const counts = countAgents([
      { workspaceId: 'ws-a', agents: [{ terminalId: 't1', state: 'working' }] },
      { workspaceId: 'ws-b', agents: [{ terminalId: 't2', state: 'working' }, { terminalId: 't3', state: 'blocked' }] }
    ])
    assert.deepEqual(counts, { working: 2, waiting: 1, done: 0, capped: false })
  })

  test('an agent listed twice is counted once', () => {
    const counts = countAgents([
      { workspaceId: 'ws-a', agents: [{ terminalId: 't1', state: 'working' }] },
      { workspaceId: 'ws-a', agents: [{ terminalId: 't1', state: 'working' }] }
    ])
    assert.deepEqual(counts, { working: 1, waiting: 0, done: 0, capped: false })
  })

  test('without a terminal id, the workspace and row position identify the agent', () => {
    const counts = countAgents([
      { workspaceId: 'ws-a', agents: [{ terminalId: null, state: 'working' }, { terminalId: null, state: 'working' }] }
    ])
    assert.deepEqual(counts, { working: 2, waiting: 0, done: 0, capped: false })
  })
})

describe('published state', () => {
  test('a failed read is status error with no counts, never a zero reading', () => {
    const state = makeState(null, 1)
    assert.equal(state.status, 'error')
    assert.equal(statusText(state), 'Busy Pets: unable to read')
    assert.equal(toneFor(state), 'danger')
  })

  test('an ok reading carries the speed bucket', () => {
    const state = makeState({ working: 6, waiting: 1, done: 0, capped: false }, 2)
    assert.deepEqual(state, { status: 'ok', working: 6, waiting: 1, done: 0, capped: false, doneCapped: false, animation: 'sprint', updatedAt: 2 })
    assert.equal(statusText(state), '🐋∿∿∿∿∿∿∿∿∿∿∿ 6 working · 1 waiting')
  })

})

describe('loading is not an error (review L2)', () => {
  test('before the first reading the status bar says loading, neutral, not unable to read', () => {
    const loading = { status: 'loading', working: 0, waiting: 0, done: 0, capped: false, animation: 'sleep', updatedAt: null }
    assert.equal(statusText(loading), 'Busy Pets: loading…')
    assert.equal(statusText(loading, 'zh-Hant'), '忙碌小寵物：讀取中…')
    assert.equal(toneFor(loading), 'neutral')
  })

  test('a stale reading is not loading: it is unable to read', () => {
    const now = 1_000_000
    const loading = { status: 'loading', working: 0, waiting: 0, done: 0, capped: false, animation: 'sleep', updatedAt: null }
    assert.equal(effectiveState(loading, now).status, 'loading')
  })
})

describe('staleness (review M2)', () => {
  test('a reading older than staleAfterMs is shown as unable to read', () => {
    const now = 1_000_000
    const fresh = makeState({ working: 2, waiting: 0, done: 0, capped: false }, now - TIMING.staleAfterMs + 1)
    const stale = makeState({ working: 2, waiting: 0, done: 0, capped: false }, now - TIMING.staleAfterMs - 1)
    assert.equal(effectiveState(fresh, now).status, 'ok')
    assert.equal(effectiveState(stale, now).status, 'error')
    assert.equal(effectiveState(stale, now).working, 2, 'the stored numbers stay; only the status changes')
  })

  test('a reading far in the future (the clock was set back) is unable to read; a small correction is not', () => {
    const now = 10_000_000
    const busy = { working: 6, waiting: 0, done: 0, capped: false }
    const slightly = makeState(busy, now + 2000)
    const hour = makeState(busy, now + 3_600_000)
    assert.equal(effectiveState(slightly, now).status, 'ok')
    assert.equal(effectiveState(hour, now).status, 'error')
    assert.equal(catStepMs(hour, now), null, 'the pet stops too')
  })

  test('reconcile runs fast while agents are counted and slow while none are', () => {
    assert.equal(nextReconcileMs(makeState({ working: 1, waiting: 0, done: 0, capped: false }, 1)), TIMING.activeReconcileMs)
    assert.equal(nextReconcileMs(makeState({ working: 0, waiting: 0, done: 0, capped: false }, 1)), TIMING.idleReconcileMs)
    assert.equal(nextReconcileMs(makeState(null, 1)), TIMING.activeReconcileMs, 'a failed read is retried quickly')
    assert.ok(TIMING.idleReconcileMs > TIMING.activeReconcileMs)
  })
})

describe('host call timeout (review M2)', () => {
  test('a call that never settles rejects within the timeout', async () => {
    const started = Date.now()
    let rejected = false
    try {
      await withTimeout(new Promise(() => {}), 40)
    } catch {
      rejected = true
    }
    assert.ok(rejected, 'a never-settling call must reject')
    assert.ok(Date.now() - started < 1000)
  })

  test('a read whose host call never settles returns unreadable, not a frozen total', async () => {
    const saved = TIMING.hostCallTimeoutMs
    TIMING.hostCallTimeoutMs = 40
    try {
      const f = fleet(3, 2)
      const host = fakeHost({ ...f, hang: new Set(['ws-1']) })
      const started = Date.now()
      const counts = await createReader({ call: host.call, isLocal })(null)
      assert.equal(counts, null)
      assert.ok(Date.now() - started < 1000, 'the read must give up on its own')
    } finally {
      TIMING.hostCallTimeoutMs = saved
    }
  })
})

describe('review 3: stalls, slots, burst ids, folder hosts', () => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  /** Records which workspaces agents.list was asked about, in order. */
  function recording(host) {
    const asked = []
    const call = (method, params) => {
      if (method === 'agents.list') asked.push(params.workspaceId)
      return host.call(method, params)
    }
    return { call, asked }
  }
  const listedOne = { workspaces: [{ id: 'ws-0', hostId: 'local', status: { state: 'working', terminalCount: 1 } }], truncated: false, statusTruncated: false }

  test('calls that time out together are one stall: the backoff starts once (review M1)', async () => {
    const saved = { ...TIMING }
    Object.assign(TIMING, { hostCallTimeoutMs: 30, hostCallTimeoutMaxMs: 30, backoffBaseMs: 300 })
    try {
      const f = fleet(5, 5)
      // Four calls run at once (READ_CONCURRENCY) and all time out together.
      const host = fakeHost({ ...f, hang: new Set(['ws-0', 'ws-1', 'ws-2', 'ws-3', 'ws-4']) })
      const read = createReader({ call: host.call, isLocal })
      assert.equal(await read(null), null)
      // The read ends at the first timeout; the other calls time out a moment later. Wait for them.
      await sleep(60)
      const left = read.backoffLeftMs()
      assert.ok(left > 0 && left <= TIMING.backoffBaseMs, `backoff left ${left} ms after one stall (base ${TIMING.backoffBaseMs} ms)`)
    } finally {
      Object.assign(TIMING, saved)
    }
  })

  test('an unanswered call stops holding a slot after abandonAfterMs, so a recovered host is read again (review L3)', async () => {
    const saved = { ...TIMING }
    Object.assign(TIMING, { hostCallTimeoutMs: 20, hostCallTimeoutMaxMs: 20, backoffBaseMs: 0, maxInFlight: 2, abandonAfterMs: 100 })
    try {
      const f = fleet(2, 2)
      const hang = new Set(['ws-0', 'ws-1'])
      const read = createReader({ call: fakeHost({ ...f, hang }).call, isLocal })
      // Both calls hang and fill the two slots.
      assert.equal(await read(null), null)
      hang.clear()
      const started = Date.now()
      let counts = null
      while (counts === null && Date.now() - started < 2000) {
        counts = await read(null)
        if (counts === null) await sleep(20)
      }
      assert.equal(counts?.working, 2, 'the reading recovers once the abandoned slots are released')
    } finally {
      Object.assign(TIMING, saved)
    }
  })

  test('the call timeout grows after a stall, so a host slower than the base timeout is still read (review L3)', async () => {
    const saved = { ...TIMING }
    Object.assign(TIMING, { hostCallTimeoutMs: 20, hostCallTimeoutMaxMs: 400, backoffBaseMs: 0 })
    try {
      const call = async (method) => {
        if (method === 'workspace.list') return listedOne
        // Each agents.list answers after 60 ms: slower than the base 20 ms timeout.
        await sleep(60)
        return { agents: [{ terminalId: 't1', state: 'working' }] }
      }
      const read = createReader({ call, isLocal })
      let counts = null
      const started = Date.now()
      while (counts === null && Date.now() - started < 2000) counts = await read(null)
      assert.equal(counts?.working, 1, 'a read succeeds once the timeout has grown past the host answer')
    } finally {
      Object.assign(TIMING, saved)
    }
  })

  test('a workspace counted by an event stays counted after another event, while its status lags (review L1)', async () => {
    const f = {
      workspaces: [
        { id: 'ws-a', hostId: 'local', status: { state: 'inactive', terminalCount: 0 } },
        { id: 'ws-b', hostId: 'local', status: { state: 'inactive', terminalCount: 0 } }
      ],
      agents: { 'ws-a': [{ terminalId: null, state: 'working' }], 'ws-b': [{ terminalId: null, state: 'working' }] }
    }
    const read = createReader({ call: fakeHost(f).call, isLocal })
    assert.equal((await read(null))?.working, 0)
    assert.equal((await read(new Set(['ws-a'])))?.working, 1)
    // Orca's status for ws-a still says inactive (it lags) when the second event arrives.
    assert.equal((await read(new Set(['ws-b'])))?.working, 2, 'ws-a is not dropped by the next event read')
  })

  test('an event id is read even when the same burst also asks for a full read (review L2)', async () => {
    const f = fleet(2, 1)
    f.agents['ws-1'] = [{ terminalId: null, state: 'working' }]
    const host = fakeHost(f)
    const rec = recording(host)
    const read = createReader({ call: rec.call, isLocal })
    assert.equal((await read(null))?.working, 1)
    rec.asked.length = 0
    // ws-1 is inactive in Orca's status, but an event named it in the same burst as a full read.
    assert.equal((await read({ all: true, ids: ['ws-1'] }))?.working, 2)
    assert.ok(rec.asked.includes('ws-1'), 'the named workspace is read although its status is inactive')
  })

  test('a bot-home folder with no host and a working chat agent is counted; ssh and runtime rows are not (review L4 reverted)', async () => {
    assert.equal(isLocalRow({ hostId: 'local', kind: 'worktree' }), true)
    assert.equal(isLocalRow({ hostId: null, kind: 'worktree' }), true)
    assert.equal(isLocalRow({ hostId: null, kind: 'folder' }), true, 'a folder with no host is local in Orca')
    assert.equal(isLocalRow({ hostId: 'ssh:example', kind: 'worktree' }), false)
    assert.equal(isLocalRow({ hostId: 'runtime:example', kind: 'folder' }), false)
    const f = {
      workspaces: [
        { id: 'folder:bot-home', kind: 'folder', hostId: null, status: { state: 'working', terminalCount: 0 } },
        { id: 'folder:remote-bot', kind: 'folder', hostId: 'ssh:example', status: { state: 'working', terminalCount: 0 } },
        { id: 'folder:runtime-bot', kind: 'folder', hostId: 'runtime:example', status: { state: 'working', terminalCount: 0 } }
      ],
      agents: {
        'folder:bot-home': [{ terminalId: null, state: 'working' }],
        'folder:remote-bot': [{ terminalId: null, state: 'working' }],
        'folder:runtime-bot': [{ terminalId: null, state: 'working' }]
      }
    }
    const host = fakeHost(f)
    const rec = recording(host)
    const counts = await createReader({ call: rec.call })(null)
    assert.equal(counts?.working, 1, 'only the local bot-home folder is counted')
    assert.deepEqual(rec.asked, ['folder:bot-home'], 'the ssh and runtime folders are not read')
  })
})

describe('cap and minimum totals', () => {
  test('a workspace returning 50 rows makes the count a minimum', () => {
    const agents = Array.from({ length: 50 }, (_, i) => ({ terminalId: `t${i}`, state: 'working' }))
    const counts = countAgents([{ workspaceId: 'ws-a', agents }])
    assert.deepEqual(counts, { working: 50, waiting: 0, done: 0, capped: true })
    assert.equal(statusText(makeState(counts, 1)), '🐋∿∿∿∿∿∿🐋∿∿∿∿∿∿ 50+ working · 0+ waiting', '50 is the top of the two-pet tier')
  })

  test('49 rows is not capped', () => {
    const agents = Array.from({ length: 49 }, (_, i) => ({ terminalId: `t${i}`, state: 'working' }))
    assert.equal(countAgents([{ workspaceId: 'ws-a', agents }]).capped, false)
  })

  test('50 done rows in a workspace Orca reports inactive are never read, so never "50+" (review L3)', async () => {
    const done = Array.from({ length: 50 }, (_, i) => ({ terminalId: `t${i}`, state: 'done' }))
    const host = fakeHost({
      workspaces: [{ id: 'ws-old', hostId: 'local', status: { terminalCount: 0, state: 'inactive' } }],
      agents: { 'ws-old': done }
    })
    const counts = await createReader({ call: host.call, isLocal })(null)
    assert.deepEqual(counts, { working: 0, waiting: 0, done: 0, capped: false })
    assert.equal(host.agentCalls(), 0)
  })

  test('50 done rows in an active workspace stay honest: "50+", since a live row could be hidden', async () => {
    const done = Array.from({ length: 50 }, (_, i) => ({ terminalId: `t${i}`, state: 'done' }))
    const host = fakeHost({
      workspaces: [{ id: 'ws-live', hostId: 'local', status: { terminalCount: 1, state: 'active' } }],
      agents: { 'ws-live': done }
    })
    const counts = await createReader({ call: host.call, isLocal })(null)
    assert.equal(counts?.capped, true)
  })
})

describe('reading: which workspaces are asked (review H2)', () => {
  test('chat agents with no terminal are counted: working, blocked and waiting (review blocker)', async () => {
    const workspaces = [
      { id: 'ws-w', hostId: 'local', status: { state: 'working', terminalCount: 0 } },
      { id: 'ws-p', hostId: 'local', status: { state: 'permission', terminalCount: 0 } }
    ]
    const host = fakeHost({
      workspaces,
      agents: {
        'ws-w': [{ terminalId: null, state: 'working' }],
        'ws-p': [
          { terminalId: null, state: 'blocked' },
          { terminalId: null, state: 'waiting' }
        ]
      }
    })
    const counts = await createReader({ call: host.call, isLocal })(null)
    assert.deepEqual(counts, { working: 1, waiting: 2, done: 0, capped: false })
    assert.equal(host.agentCalls(), 2)
  })

  test('an inactive workspace is not read, even if its list still holds a working row (stale or restored)', async () => {
    const host = fakeHost({
      workspaces: [{ id: 'ws-i', hostId: 'local', status: { state: 'inactive', terminalCount: 0 } }],
      agents: { 'ws-i': [{ terminalId: null, state: 'working' }] }
    })
    const counts = await createReader({ call: host.call, isLocal })(null)
    assert.deepEqual(counts, { working: 0, waiting: 0, done: 0, capped: false })
    assert.equal(host.agentCalls(), 0)
  })

  test('idle: 77 workspaces Orca reports inactive cost one call, the workspace list', async () => {
    const f = fleet(77, 0)
    const host = fakeHost(f)
    const counts = await createReader({ call: host.call, isLocal })(null)
    assert.deepEqual(counts, { working: 0, waiting: 0, done: 0, capped: false })
    assert.equal(host.calls.length, 1)
    assert.equal(host.agentCalls(), 0)
  })

  test('5 active agents among 77 workspaces: one list plus one call per live workspace', async () => {
    const f = fleet(77, 5)
    const host = fakeHost(f)
    const counts = await createReader({ call: host.call, isLocal })(null)
    assert.deepEqual(counts, { working: 5, waiting: 0, done: 0, capped: false })
    assert.equal(host.calls.length, 6)
    assert.equal(host.agentCalls(), 5)
  })

  test('agents.list calls never run more than READ_CONCURRENCY (4) at once', async () => {
    const f = fleet(12, 12)
    const host = fakeHost(f)
    await createReader({ call: host.call, isLocal })(null)
    assert.equal(host.agentCalls(), 12)
    assert.ok(host.maxInFlight() <= 4, `max in flight was ${host.maxInFlight()}`)
  })

  test('an event for one workspace reads only that workspace (dirty ids), reusing the cache for the rest', async () => {
    const f = fleet(5, 3)
    const host = fakeHost(f)
    const read = createReader({ call: host.call, isLocal })
    await read(null)
    host.calls.length = 0
    const counts = await read(new Set(['ws-1']))
    assert.equal(host.agentCalls(), 1)
    assert.deepEqual(host.calls.filter((c) => c.method === 'agents.list').map((c) => c.workspaceId), ['ws-1'])
    assert.deepEqual(counts, { working: 3, waiting: 0, done: 0, capped: false })
  })

  test('a workspace whose status turns inactive drops out of the count on a full read', async () => {
    const f = fleet(2, 2)
    const host = fakeHost(f)
    const read = createReader({ call: host.call, isLocal })
    assert.equal((await read(null))?.working, 2)
    f.workspaces[1] = { id: 'ws-1', hostId: 'local', status: { state: 'inactive', terminalCount: 0 } }
    assert.equal((await read(null))?.working, 1)
  })

  /** Records which workspaces agents.list was asked about, in order. */
  function recording(host) {
    const asked = []
    const call = (method, params) => {
      if (method === 'agents.list') asked.push(params.workspaceId)
      return host.call(method, params)
    }
    return { call, asked }
  }

  test('an event id is read on its own: other cached workspaces are not asked again (review F1)', async () => {
    const f = fleet(3, 3)
    const host = fakeHost(f)
    const rec = recording(host)
    const read = createReader({ call: rec.call, isLocal })
    await read(null)
    rec.asked.length = 0
    assert.equal((await read(new Set(['ws-1'])))?.working, 3)
    assert.deepEqual(rec.asked, ['ws-1'])
  })

  test('an event id that no listed workspace has reads every candidate instead (review F1)', async () => {
    const f = fleet(3, 3)
    const host = fakeHost(f)
    const rec = recording(host)
    const read = createReader({ call: rec.call, isLocal })
    await read(null)
    rec.asked.length = 0
    await read(new Set(['raw-id-that-is-not-listed']))
    assert.deepEqual(rec.asked.slice().sort(), ['ws-0', 'ws-1', 'ws-2'])
  })

  test('a workspace an event marked is read whatever its status says (review F3)', async () => {
    const f = fleet(2, 2)
    const host = fakeHost(f)
    const rec = recording(host)
    const read = createReader({ call: rec.call, isLocal })
    await read(null)
    // Orca's status can lag the agents: it says inactive while the agent works.
    f.workspaces[1] = { id: 'ws-1', hostId: 'local', status: { state: 'inactive', terminalCount: 0 } }
    rec.asked.length = 0
    await read(new Set(['ws-1']))
    assert.deepEqual(rec.asked, ['ws-1'], 'the marked workspace is read although its status is inactive')
  })

  test('after a timed-out call, no new host call until the backoff ends, then the reading recovers (review F5)', async () => {
    const saved = { hostCallTimeoutMs: TIMING.hostCallTimeoutMs, backoffBaseMs: TIMING.backoffBaseMs }
    Object.assign(TIMING, { hostCallTimeoutMs: 30, backoffBaseMs: 300 })
    try {
      const f = fleet(2, 2)
      const hang = new Set(['ws-1'])
      const host = fakeHost({ ...f, hang })
      const rec = recording(host)
      const read = createReader({ call: rec.call, isLocal })
      assert.equal(await read(null), null, 'a hung agents.list makes the read unreadable')
      const callsAfterFirst = rec.asked.length
      // One round of agents.list calls (ws-0 and ws-1 at once), and no retry round after the timeout.
      assert.equal(callsAfterFirst, 2, 'no immediate retry after a timeout')
      assert.equal(await read(null), null)
      assert.equal(rec.asked.length, callsAfterFirst, 'no call during the backoff')
      assert.ok(read.backoffLeftMs() > 0)
      hang.delete('ws-1')
      await new Promise((resolve) => setTimeout(resolve, 350))
      assert.equal(read.backoffLeftMs(), 0)
      assert.equal((await read(null))?.working, 2, 'the reading recovers once Orca answers')
    } finally {
      Object.assign(TIMING, saved)
    }
  })

  test('calls not yet answered are bounded by maxInFlight, abandoned timeouts included (review F5)', async () => {
    const saved = { hostCallTimeoutMs: TIMING.hostCallTimeoutMs, hostCallTimeoutMaxMs: TIMING.hostCallTimeoutMaxMs, backoffBaseMs: TIMING.backoffBaseMs, maxInFlight: TIMING.maxInFlight }
    Object.assign(TIMING, { hostCallTimeoutMs: 20, hostCallTimeoutMaxMs: 20, backoffBaseMs: 0, maxInFlight: 3 })
    try {
      const listed = { workspaces: [{ id: 'ws-0', hostId: 'local', status: { state: 'working', terminalCount: 1 } }], truncated: false, statusTruncated: false }
      let agentCalls = 0
      // Orca never answers agents.list here: every call is abandoned at its timeout and still counts.
      const call = (method) => {
        if (method === 'workspace.list') return Promise.resolve(listed)
        agentCalls += 1
        return new Promise(() => {})
      }
      const read = createReader({ call, isLocal })
      for (let i = 0; i < 6; i++) assert.equal(await read(null), null)
      assert.ok(agentCalls <= 3, `agents.list calls ${agentCalls}: at most maxInFlight unanswered calls`)
    } finally {
      Object.assign(TIMING, saved)
    }
  })

  for (const [label, shift] of [['back', -3_600_000], ['forward', 3_600_000]] as const) {
    test(`the clock set ${label} an hour does not change the backoff or the abandoned calls' slots`, async () => {
      const saved = { ...TIMING }
      const real = Date.now
      Object.assign(TIMING, { hostCallTimeoutMs: 30, hostCallTimeoutMaxMs: 30, backoffBaseMs: 300, maxInFlight: 1, abandonAfterMs: 500 })
      try {
        const listed = { workspaces: [{ id: 'ws-0', hostId: 'local', status: { state: 'working', terminalCount: 1 } }], truncated: false, statusTruncated: false }
        let hang = true
        let calls = 0
        const call = (method: string) => {
          calls += 1
          if (method === 'workspace.list') return Promise.resolve(listed)
          return hang ? new Promise(() => {}) : Promise.resolve({ agents: [{ terminalId: 't1', state: 'working' }] })
        }
        const read = createReader({ call, isLocal })
        assert.equal(await read(null), null, 'agents.list hangs: a backoff starts and the one slot stays taken')
        hang = false
        Date.now = () => real() + shift
        assert.equal(calls, 2)
        const left = read.backoffLeftMs()
        assert.ok(left > 200 && left <= 300, `backoff left ${left} ms`)
        await new Promise((resolve) => setTimeout(resolve, 350))
        assert.equal(read.backoffLeftMs(), 0)
        assert.equal(await read(null), null)
        assert.equal(calls, 2, 'the backoff is over, but the unanswered call still holds its slot')
        await new Promise((resolve) => setTimeout(resolve, 250))
        assert.equal((await read(null))?.working, 1, 'the slot is free after abandonAfterMs')
      } finally {
        Date.now = real
        Object.assign(TIMING, saved)
      }
    })
  }

  test('a host without status (before host API 1.7) reads every local workspace', async () => {
    const f = fleet(3, 1)
    const host = fakeHost({ ...f, noStatus: true })
    await createReader({ call: host.call, isLocal })(null)
    assert.equal(host.agentCalls(), 3)
  })

  test('a status list cut short reads the rows that have no status', async () => {
    const workspaces = [
      { id: 'ws-a', hostId: 'local', status: { terminalCount: 0, state: 'inactive' } },
      { id: 'ws-b', hostId: 'local' }
    ]
    const host = fakeHost({ workspaces, truncatedStatus: true, agents: { 'ws-b': [{ terminalId: 't1', state: 'working' }] } })
    const counts = await createReader({ call: host.call, isLocal })(null)
    assert.equal(counts?.working, 1)
    assert.deepEqual(host.calls.filter((c) => c.method === 'agents.list').map((c) => c.workspaceId), ['ws-b'])
  })
})

describe('reading with one retry', () => {
  const LOCAL = { id: 'ws-a', hostId: 'local', status: { terminalCount: 1, state: 'working' } }
  const REMOTE = { id: 'ws-r', hostId: 'ssh:example', status: { terminalCount: 1, state: 'working' } }

  test('a workspace removed between the two lists is retried once with a fresh list', async () => {
    let listCalls = 0
    const call = async (method: string, params?: { workspaceId?: string }) => {
      if (method === 'workspace.list') {
        listCalls += 1
        // First listing still includes a workspace that has just been removed.
        return {
          workspaces: listCalls === 1 ? [LOCAL, { id: 'ws-gone', hostId: 'local', status: { terminalCount: 1, state: 'working' } }] : [LOCAL],
          truncated: false,
          statusTruncated: false
        }
      }
      if (params?.workspaceId === 'ws-gone') throw new Error('no workspace has this id')
      return { agents: [{ terminalId: 't1', state: 'working' }] }
    }
    const counts = await createReader({ call, isLocal })(null)
    assert.deepEqual(counts, { working: 1, waiting: 0, done: 0, capped: false })
    assert.equal(listCalls, 2)
  })

  test('a failure on both attempts is unreadable (null), never zero', async () => {
    let listCalls = 0
    const call = async (method: string) => {
      if (method === 'workspace.list') {
        listCalls += 1
        return { workspaces: [LOCAL], truncated: false, statusTruncated: false }
      }
      throw new Error('unavailable')
    }
    assert.equal(await createReader({ call, isLocal })(null), null)
    assert.equal(listCalls, 2)
  })

  test('remote workspaces are not asked for at all', async () => {
    const asked: string[] = []
    const call = async (method: string, params?: { workspaceId?: string }) => {
      if (method === 'workspace.list') return { workspaces: [LOCAL, REMOTE], truncated: false, statusTruncated: false }
      asked.push(params?.workspaceId ?? '')
      return { agents: [] }
    }
    await createReader({ call, isLocal })(null)
    assert.deepEqual(asked, ['ws-a'])
  })

  test('a truncated workspace list is unreadable without a retry', async () => {
    let listCalls = 0
    const call = async () => {
      listCalls += 1
      return { workspaces: [LOCAL], truncated: true }
    }
    assert.equal(await createReader({ call, isLocal })(null), null)
    assert.equal(listCalls, 1)
  })

  test('after a failed read the cache is forgotten, so the next read asks again', async () => {
    let fail = true
    let agentCalls = 0
    const call = async (method: string) => {
      if (method === 'workspace.list') return { workspaces: [LOCAL], truncated: false, statusTruncated: false }
      agentCalls += 1
      if (fail) throw new Error('unavailable')
      return { agents: [{ terminalId: 't1', state: 'working' }] }
    }
    const read = createReader({ call, isLocal })
    assert.equal(await read(null), null)
    fail = false
    assert.equal((await read(new Set()))?.working, 1, 'an empty dirty set must still read a workspace missing from the cache')
    assert.ok(agentCalls >= 3)
  })
})

describe('coalescing: a request during a read is not lost (review M3)', () => {
  test('a request made during a read runs one more read after it', async () => {
    const reads: Array<(v: unknown) => void> = []
    let calls = 0
    const published: unknown[] = []
    const coalescer = createCoalescer(
      () => {
        calls += 1
        return new Promise((resolve) => reads.push(resolve))
      },
      (counts) => published.push(counts)
    )
    const first = coalescer.request({ all: true })
    coalescer.request({ ids: ['ws-x'] })
    coalescer.request({ ids: ['ws-y'] })
    assert.equal(calls, 1, 'the second request waits for the first read')
    reads[0]({ working: 1, waiting: 0, done: 0, capped: false })
    await tick()
    assert.equal(calls, 2, 'the request made during the read must run again')
    assert.deepEqual(published, [{ working: 1, waiting: 0, done: 0, capped: false }])
    reads[1]({ working: 2, waiting: 0, done: 0, capped: false })
    await first
    assert.equal(published.length, 2)
  })

  test('the follow-up read carries the ids requested during the first read', async () => {
    const scopes = []
    const reads = []
    const coalescer = createCoalescer(
      (request) => {
        scopes.push(request)
        return new Promise((resolve) => reads.push(resolve))
      },
      () => {}
    )
    const first = coalescer.request({ all: true })
    coalescer.request({ ids: ['ws-late'] })
    reads[0](null)
    await tick()
    reads[1](null)
    await first
    assert.equal(scopes[0].all, true)
    // The "all" request stays apart from the ids: the follow-up read is an event read of ws-late (review L2).
    assert.equal(scopes[1].all, false)
    assert.deepEqual(scopes[1].ids, ['ws-late'])
  })
})

describe('status text locale', () => {
  test('Traditional Chinese text for zh-Hant', () => {
    const state = makeState({ working: 2, waiting: 0, done: 0, capped: false }, 1)
    assert.equal(statusText(state, 'zh-Hant'), '🐋∿∿∿∿∿∿∿∿∿∿∿ 2 個工作中・0 個等你')
    assert.equal(statusText(makeState(null, 1), 'zh-Hant'), '忙碌小寵物：無法讀取')
  })
})

describe('status bar cat: text', () => {
  const cats = (text: string) => [...text].filter((c) => c === PET).length
  const ok = (working: number, waiting: number, done: 0, capped = false) => makeState({ working, waiting, done: 0, capped }, 1)

  test('the track is twelve cells with one pet: one pet (U+1F40B by default, one code point, no variation selector) and "∿" in the rest', () => {
    assert.equal(PET.codePointAt(0), 0x1f40b)
    assert.equal([...PET].length, 1)
    assert.equal(trackCells(1), 12)
    for (let p = 0; p < trackCells(1); p++) {
      const track = catTrack(p)
      assert.equal([...track].length, 12, `cells at ${p}`)
      assert.equal(cats(track), 1)
      assert.equal([...track][p], PET)
      assert.equal(track.includes('\uFE0F'), false)
      assert.equal(track.includes(' '), false, 'a space would collapse in the status bar')
    }
  })

  test('the track has pets + waves cells for each pet count: 12, 14, 15, 16 and 20 cells, with that many pets', () => {
    assert.deepEqual(TRACK_WAVES, { 1: 11, 2: 12, 3: 12, 4: 12, 5: 15 })
    assert.deepEqual([1, 2, 3, 4, 5].map(trackCells), [12, 14, 15, 16, 20])
    for (const pets of [1, 2, 3, 4, 5]) {
      for (let p = 0; p < trackCells(pets); p++) {
        const track = catTrack(p, DEFAULT_PET, pets)
        assert.equal([...track].length, trackCells(pets), `${pets} pets at ${p}: cells`)
        assert.equal(cats(track), pets, `${pets} pets at ${p}: pets`)
        assert.equal(track.replaceAll(PET, '').length, trackCells(pets) - pets, `${pets} pets at ${p}: the rest is "∿"`)
        assert.ok(/^[∿🐋]+$/u.test(track), `${pets} pets at ${p}: only "∿" and the pet`)
        // Each pet is two UTF-16 units and each "∿" one: the same width as the cells and pets in the bar.
        assert.equal(track.length, trackCells(pets) + pets, `${pets} pets at ${p}: UTF-16 units`)
      }
    }
  })

  test('the wave is U+223F SINE WAVE, one UTF-16 unit, and Orca\'s display-text cleaning keeps it (a math symbol, not a control, format or separator)', () => {
    assert.equal(WAVE, '\u223F')
    assert.equal(WAVE.length, 1)
    assert.equal(WAVE.includes('~'), false)
    assert.ok(/\p{Sm}/u.test(WAVE), 'category Sm')
    // Orca's stripUnsafeDisplayCharacters (shared/text/display-text-safety.js) removes these categories only.
    const orcaUnsafe = /(?![\u200c\u200d])[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/gu
    assert.equal(WAVE.replace(orcaUnsafe, ''), WAVE)
    assert.equal(catTrack(0, DEFAULT_PET, 1), `${PET}${WAVE.repeat(11)}`)
  })

  test('the tiers by working count: 1 to 10 is one pet, 11 to 50 two, 51 to 100 three, 101 to 500 four, over 500 five', () => {
    const pairs: [number, number][] = [
      [0, 1], [1, 1], [9, 1], [10, 1], [11, 2], [49, 2], [50, 2], [51, 3], [99, 3], [100, 3],
      [101, 4], [499, 4], [500, 4], [501, 5], [9998, 5], [9999, 5], [10 ** 6, 5]
    ]
    for (const [working, pets] of pairs) assert.equal(petsFor(working), pets, `working ${working}`)
    // The same at the text: each boundary's bar shows its tier's pets, and waiting does not change them.
    for (const [working, pets] of pairs) {
      const text = statusText(makeState({ working, waiting: 7, done: 0, capped: false }, 1))
      assert.equal([...text].filter((c) => c === PET).length, pets, `text at working ${working}`)
    }
  })

  test('the pets are evenly spaced on the track, as the simulation has them: whole-cell gaps for every pet count', () => {
    assert.deepEqual(petStarts(1), [0])
    assert.deepEqual(petStarts(2), [0, 7])
    assert.deepEqual(petStarts(3), [0, 5, 10])
    assert.deepEqual(petStarts(4), [0, 4, 8, 12])
    assert.deepEqual(petStarts(5), [0, 4, 8, 12, 16])
    assert.deepEqual(catTrack(0, DEFAULT_PET, 2), `${PET}∿∿∿∿∿∿${PET}∿∿∿∿∿∿`)
    assert.deepEqual(catTrack(0, DEFAULT_PET, 5), `${PET}∿∿∿${PET}∿∿∿${PET}∿∿∿${PET}∿∿∿${PET}∿∿∿`)
    for (const pets of [2, 3, 4, 5]) {
      const len = trackCells(pets)
      const gap = len / pets
      for (let p = 0; p < len; p++) {
        const at = [...catTrack(p, DEFAULT_PET, pets)].flatMap((c, i) => (c === PET ? [i] : []))
        // Consecutive pets, round the ring (the last to the first): the same gap every time.
        const steps = at.map((cell, i) => (at[(i + 1) % at.length] - cell + len) % len)
        assert.deepEqual(steps, Array(pets).fill(gap), `${pets} pets at ${p}`)
      }
    }
  })

  test('the pets wrap round the whole track: a pet at cell 0 goes to the last cell, and every pet moves one cell a step', () => {
    for (const pets of [1, 2, 3, 4, 5]) {
      const len = trackCells(pets)
      const cellsOf = (p: number) => [...catTrack(p, DEFAULT_PET, pets)].flatMap((c, i) => (c === PET ? [i] : []))
      // The first step from 0 puts the pet at cell 0 into the last cell (wrapping), and the others move left too.
      const first = cellsOf(0)
      const next = cellsOf(nextCatPosition(0, DEFAULT_PET, pets))
      assert.deepEqual(next, first.map((c) => (c - 1 + len) % len).sort((a, b) => a - b), `${pets} pets: one cell left, wrapping`)
      assert.ok(next.includes(len - 1), `${pets} pets: a pet from cell 0 is in the last cell`)
      // A full lap: the position returns to 0 after exactly `len` steps, and the track is the same as at the start.
      let position = 0
      const seen = [0]
      for (let i = 0; i < len; i++) {
        position = nextCatPosition(position, DEFAULT_PET, pets)
        seen.push(position)
      }
      assert.equal(position, 0, `${pets} pets: back at 0 after ${len} steps`)
      assert.deepEqual(seen.slice(0, len), Array.from({ length: len }, (_, i) => (len - i) % len), `${pets} pets: lap order`)
      assert.equal(catTrack(position, DEFAULT_PET, pets), catTrack(0, DEFAULT_PET, pets))
    }
  })

  test('a tier change mid-lap keeps the place: the new track is drawn at the same position, then one cell on', () => {
    // Up: one pet (12 cells) at position 5 becomes three pets (15 cells) at the same position. The pets are at
    // 5, 10 and 0 on the new track, and the text of that very call shows them.
    assert.equal(catTrack(5, DEFAULT_PET, 1), `${'∿'.repeat(5)}${PET}${'∿'.repeat(6)}`)
    const threeAt5 = `${PET}${'∿'.repeat(4)}${PET}${'∿'.repeat(4)}${PET}${'∿'.repeat(4)}`
    assert.equal(catTrack(5, DEFAULT_PET, 3), threeAt5)
    assert.equal(statusText(ok(60, 0), 'en', 5), `${threeAt5} 60 working · 0 waiting`)
    // The next step, still three pets: the place is 4, so the pets are at 4, 9 and 14.
    assert.equal(nextCatPosition(5, DEFAULT_PET, 3), 4)
    assert.equal(catTrack(4, DEFAULT_PET, 3), `${'∿'.repeat(4)}${PET}${'∿'.repeat(4)}${PET}${'∿'.repeat(4)}${PET}`)
    // Down: five pets (20 cells) at position 7, then two pets (14 cells). The place is kept as 7, so the pets are
    // at 7 and 0 on the new track; the text of that call shows them, and the next step is 6.
    assert.equal(catTrack(7, DEFAULT_PET, 5).length, 25)
    assert.equal(catTrack(7, DEFAULT_PET, 2), `${PET}${'∿'.repeat(6)}${PET}${'∿'.repeat(6)}`)
    assert.equal(statusText(ok(5, 0), 'en', 7), `${'∿'.repeat(7)}${PET}${'∿'.repeat(4)} 5 working · 0 waiting`)
    assert.equal(nextCatPosition(7, DEFAULT_PET, 2), 6)
    // The place is a cell of whichever track is drawn: 19 is 5 on a track of 14 cells.
    assert.equal(catTrack(19, DEFAULT_PET, 2), catTrack(5, DEFAULT_PET, 2))
  })

  test('ok text in both languages, at the start and in the middle of the track', () => {
    assert.equal(statusText(ok(2, 0)), '🐋∿∿∿∿∿∿∿∿∿∿∿ 2 working · 0 waiting')
    assert.equal(statusText(ok(2, 0), 'zh-Hant'), '🐋∿∿∿∿∿∿∿∿∿∿∿ 2 個工作中・0 個等你')
    assert.equal(statusText(ok(0, 1), 'zh-Hant', 3), '∿∿∿🐋∿∿∿∿∿∿∿∿ 0 個工作中・1 個等你')
    assert.equal(statusText(ok(0, 1), 'en', 11), '∿∿∿∿∿∿∿∿∿∿∿🐋 0 working · 1 waiting')
  })

  test('every state in both languages is at most 64 characters, even with large capped counts', () => {
    const states = {
      loading: { status: 'loading', working: 0, waiting: 0, done: 0, capped: false, animation: 'sleep', updatedAt: null },
      error: makeState(null, 1),
      sleep: ok(0, 0),
      walk: ok(1, 0),
      trot: ok(3, 0),
      sprint: ok(6, 0),
      waiting: ok(0, 2),
      capped: ok(50, 50, true),
      // Counts above 9999 show as "9999+", so the largest working count is in the five-pet tier.
      huge: ok(10 ** 14 - 1, 10 ** 14 - 1, true)
    }
    for (const locale of ['en', 'zh-Hant']) {
      for (const [name, state] of Object.entries(states)) {
        for (let p = 0; p < trackCells(5); p++) {
          const text = statusText(state, locale, p)
          assert.ok([...text].length <= 64, `${locale} ${name} at ${p}: ${[...text].length} characters`)
          assert.ok(text.length <= 64, `${locale} ${name} at ${p}: ${text.length} UTF-16 units`)
        }
      }
    }
  })

  test('loading and unreadable texts are unchanged and have no cat', () => {
    const loading = { status: 'loading', working: 0, waiting: 0, done: 0, capped: false, animation: 'sleep', updatedAt: null }
    assert.equal(statusText(loading), 'Busy Pets: loading…')
    assert.equal(statusText(makeState(null, 1)), 'Busy Pets: unable to read')
    assert.equal(cats(statusText(loading, 'zh-Hant', 2)), 0)
    assert.equal(cats(statusText(makeState(null, 1), 'en', 2)), 0)
  })
})

describe('status bar cat: speed and stillness', () => {
  test('walk, trot and sprint step at 1000, 500 and 250 ms (250 ms is the ceiling)', () => {
    assert.deepEqual(CAT_STEP_MS, { walk: 1000, trot: 500, sprint: 250 })
    const now = 1_000_000
    assert.equal(catStepMs(makeState({ working: 1, waiting: 0, done: 0, capped: false }, now), now), 1000)
    assert.equal(catStepMs(makeState({ working: 3, waiting: 0, done: 0, capped: false }, now), now), 500)
    assert.equal(catStepMs(makeState({ working: 6, waiting: 0, done: 0, capped: false }, now), now), 250)
    assert.equal(catStepMs(makeState({ working: 6, waiting: 9, done: 0, capped: false }, now), now), 250, 'waiting does not change the speed')
  })

  test('asleep: nobody working, with or without people waiting, is still', () => {
    const now = 1_000_000
    assert.equal(catStepMs(makeState({ working: 0, waiting: 0, done: 0, capped: false }, now), now), null)
    assert.equal(catStepMs(makeState({ working: 0, waiting: 2, done: 0, capped: false }, now), now), null)
  })

  test('loading, unreadable and stale readings are still', () => {
    const now = 1_000_000
    const loading = { status: 'loading', working: 0, waiting: 0, done: 0, capped: false, animation: 'sleep', updatedAt: null }
    assert.equal(catStepMs(loading, now), null)
    assert.equal(catStepMs(makeState(null, now), now), null)
    const busy = { working: 6, waiting: 0, done: 0, capped: false }
    assert.equal(catStepMs(makeState(busy, now - TIMING.staleAfterMs - 1), now), null, 'a stale reading stops the cat')
    assert.equal(catStepMs(makeState(busy, now - 1000), now), 250, 'a fresh reading moves it')
  })

  test('the cat moves right to left and wraps from the first cell to the last', () => {
    const seen = [0]
    for (let i = 0; i < 7; i++) seen.push(nextCatPosition(seen[seen.length - 1]))
    assert.deepEqual(seen, [0, 11, 10, 9, 8, 7, 6, 5])
  })
})

describe('status bar writer: pauses after a failed or timed-out call', () => {
  test('the pause is at least statusPauseMinMs (1000 ms); the backoff doubles to statusBackoffMaxMs and resets on success', () => {
    const base = TIMING.statusBackoffBaseMs
    const first = writerPauseFor(new Error('synthetic'), base)
    assert.equal(first.pauseMs, Math.max(base, TIMING.statusPauseMinMs))
    assert.equal(first.backoffMs, Math.min(base * 2, TIMING.statusBackoffMaxMs))
    const capped = writerPauseFor(new Error('synthetic'), TIMING.statusBackoffMaxMs)
    assert.equal(capped.pauseMs, TIMING.statusBackoffMaxMs)
    assert.equal(capped.backoffMs, TIMING.statusBackoffMaxMs)
  })

  test('retryAfterMs 1 still waits the 1000 ms minimum', () => {
    assert.equal(writerPauseFor(hostError('rate_limited', 'slow', 1), TIMING.statusBackoffBaseMs).pauseMs, TIMING.statusPauseMinMs)
  })

  test('retryAfterMs 5000 is respected', () => {
    assert.equal(writerPauseFor(hostError('rate_limited', 'slow', 5000), TIMING.statusBackoffBaseMs).pauseMs, 5000)
  })

  test('retryAfterMs 10 minutes is capped at statusRetryAfterMaxMs (60 s)', () => {
    const limited = writerPauseFor(hostError('rate_limited', 'slow', 600_000), TIMING.statusBackoffMaxMs)
    assert.equal(limited.pauseMs, TIMING.statusRetryAfterMaxMs)
    assert.equal(TIMING.statusRetryAfterMaxMs, 60_000)
  })

  test('the gap between calls is 250 ms', () => {
    assert.equal(TIMING.statusGapMs, 250)
  })
})

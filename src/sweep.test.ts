// The sweep: inactive local workspaces read once for the just-finished count. Synthetic data only; a fake host
// with real timers. Each test restores TIMING.
import { assert, describe, test } from 'orca/testing'
import { TIMING } from './timing.js'
import { createReader } from './reader.js'

const DAY = 24 * 60 * 60 * 1000
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
async function until(pred: () => boolean, ms = 3000): Promise<void> {
  const start = Date.now()
  while (!pred()) {
    if (Date.now() - start > ms) throw new Error('timed out waiting')
    await sleep(5)
  }
}

type Row = { id: string; hostId: string; path: string; status: { state: string; terminalCount: number; lastActivityAt: number | null } }
type Agent = { terminalId: string | null; state: string; stateStartedAt: number }

/** A fake host. `workspaces` and `agents` are read at each call, so a test changes them between reads. */
function fakeHost(spec: {
  workspaces: Row[]
  agents: Record<string, Agent[]>
  /** Milliseconds an agents.list call takes, per workspace id. */
  delay?: (id: string) => number
  /** Workspace ids whose next agents.list call fails (each id fails once per entry). */
  failOnce?: Set<string>
}) {
  const calls: { method: string; workspaceId?: string; at: number }[] = []
  let inFlight = 0
  let maxInFlight = 0
  const call = async (method: string, params?: { workspaceId?: string }) => {
    calls.push({ method, workspaceId: params?.workspaceId, at: Date.now() })
    if (method === 'workspace.list') return { workspaces: spec.workspaces.map((w) => ({ ...w, status: { ...w.status } })), truncated: false, statusTruncated: false }
    if (method !== 'agents.list') throw new Error(method)
    const id = params!.workspaceId!
    inFlight += 1
    maxInFlight = Math.max(maxInFlight, inFlight)
    try {
      await sleep(spec.delay?.(id) ?? 0)
      if (spec.failOnce?.has(id)) {
        spec.failOnce.delete(id)
        throw new Error('boom')
      }
      return { agents: (spec.agents[id] ?? []).map((a) => ({ ...a })) }
    } finally {
      inFlight -= 1
    }
  }
  return {
    call,
    calls,
    listCalls: () => calls.filter((c) => c.method === 'workspace.list').length,
    agentCalls: (id?: string) => calls.filter((c) => c.method === 'agents.list' && (id === undefined || c.workspaceId === id)).length,
    maxInFlight: () => maxInFlight
  }
}

const row = (id: string, state: string, extra: { path?: string; lastActivityAt?: number | null } = {}): Row => ({
  id,
  hostId: 'local',
  path: extra.path ?? `/p/${id}`,
  status: { state, terminalCount: 0, lastActivityAt: extra.lastActivityAt ?? null }
})
const done = (terminalId: string, minutesAgo = 5): Agent => ({ terminalId, state: 'done', stateStartedAt: Date.now() - minutesAgo * 60_000 })
const working = (terminalId: string): Agent => ({ terminalId, state: 'working', stateStartedAt: Date.now() - 60_000 })

const saved = { ...TIMING }
function withTiming(over: Partial<typeof TIMING>) {
  Object.assign(TIMING, { backoffBaseMs: 20, backoffMaxMs: 40, hostCallTimeoutMs: 2000, ...over })
}

describe('one sweep', () => {
  test('N inactive workspaces: the first read makes one list and no sweep call; the sweep then reads each once, two at a time', async () => {
    withTiming({})
    const N = 6
    const workspaces = Array.from({ length: N }, (_, i) => row(`ws-${i}`, 'inactive'))
    const agents = Object.fromEntries(workspaces.map((w, i) => [w.id, [done(`t${i}`)]]))
    const host = fakeHost({ workspaces, agents, delay: () => 15 })
    const read = createReader({ call: host.call as never, isLocal: (r: { hostId: string | null }) => r.hostId === 'local', onSweep: () => {} })
    const first = await read(null)
    assert.deepEqual(first, { working: 0, waiting: 0, done: 0, capped: false }, 'the first read counts no sweep rows yet')
    assert.equal(host.listCalls(), 1)
    assert.equal(host.agentCalls(), 0, 'no sweep call before the first read has been answered')
    assert.equal(read.sweepPending(), N)
    await until(() => read.sweepPending() === 0)
    assert.equal(host.agentCalls(), N, 'each inactive workspace is read exactly once')
    for (const w of workspaces) assert.equal(host.agentCalls(w.id), 1, w.id)
    assert.ok(host.maxInFlight() <= 2, `at most two sweep calls at once: ${host.maxInFlight()}`)
    assert.equal(read.recount(Date.now())!.done, N, 'the swept rows count as just finished')
    read.close()
  })

  test('steady state after the sweep: a full read is one list plus one call per counted workspace, and no sweep call', async () => {
    withTiming({})
    const workspaces = [row('live', 'working'), row('old-1', 'inactive'), row('old-2', 'inactive')]
    const host = fakeHost({ workspaces, agents: { live: [working('w')], 'old-1': [done('a')], 'old-2': [done('b')] } })
    const read = createReader({ call: host.call as never, isLocal: (r: { hostId: string | null }) => r.hostId === 'local' })
    await read(null)
    await until(() => read.sweepPending() === 0)
    const agentsBefore = host.agentCalls()
    const listsBefore = host.listCalls()
    for (let i = 0; i < 5; i++) await read(null)
    assert.equal(host.listCalls() - listsBefore, 5, 'one list per read')
    assert.equal(host.agentCalls() - agentsBefore, 5, 'one call per read: the working workspace, and no sweep call')
    read.close()
  })

  test('a change of lastActivityAt gives exactly one read for that workspace, then none', async () => {
    withTiming({})
    const workspaces = [row('old-1', 'inactive', { lastActivityAt: 100 }), row('old-2', 'inactive', { lastActivityAt: 100 })]
    const host = fakeHost({ workspaces, agents: { 'old-1': [done('a')], 'old-2': [done('b')] } })
    const read = createReader({ call: host.call as never, isLocal: (r: { hostId: string | null }) => r.hostId === 'local' })
    await read(null)
    await until(() => read.sweepPending() === 0)
    assert.equal(host.agentCalls(), 2)
    workspaces[0].status.lastActivityAt = 200
    await read(null)
    await until(() => host.agentCalls() === 3)
    await sleep(120)
    await read(null)
    await sleep(120)
    assert.equal(host.agentCalls('old-1'), 2, 'one read for the changed workspace')
    assert.equal(host.agentCalls('old-2'), 1, 'the unchanged one is not read again')
    read.close()
  })

  test('removal: a workspace that is no longer listed is dropped, with its rows, and never read again', async () => {
    withTiming({})
    const workspaces = [row('old-1', 'inactive'), row('old-2', 'inactive')]
    const host = fakeHost({ workspaces, agents: { 'old-1': [done('a')], 'old-2': [done('b')] } })
    const read = createReader({ call: host.call as never, isLocal: (r: { hostId: string | null }) => r.hostId === 'local' })
    await read(null)
    await until(() => read.sweepPending() === 0)
    assert.equal(read.recount(Date.now())!.done, 2)
    workspaces.splice(0, 1)
    await read(null)
    assert.equal(read.sweepStats().total, 1)
    assert.equal(read.recount(Date.now())!.done, 1)
    await sleep(120)
    assert.equal(host.agentCalls('old-1'), 1, 'the removed workspace is not read again')
    read.close()
  })

  test('a failed sweep read is retried for that workspace only; it does not hold back the reads', async () => {
    withTiming({})
    const workspaces = [row('live', 'working'), row('flaky', 'inactive')]
    const host = fakeHost({ workspaces, agents: { live: [working('w')], flaky: [done('a')] }, failOnce: new Set(['flaky']) })
    const read = createReader({ call: host.call as never, isLocal: (r: { hostId: string | null }) => r.hostId === 'local' })
    await read(null)
    await until(() => host.agentCalls('flaky') === 1)
    await sleep(5)
    assert.equal(read.sweepPending(), 1, 'the failed one is still pending: the count shows a minimum')
    const again = await read(null)
    assert.ok(again !== null, 'the next read is not held back by the failure')
    assert.equal(again!.working, 1)
    await until(() => read.sweepPending() === 0)
    assert.equal(host.agentCalls('flaky'), 2, 'retried once and answered')
    assert.equal(read.recount(Date.now())!.done, 1)
    read.close()
  })

  test('an event for a counted workspace during the sweep is read at once, and the sweep does not delay it', async () => {
    withTiming({})
    const swept = Array.from({ length: 6 }, (_, i) => row(`old-${i}`, 'inactive'))
    const workspaces = [row('live', 'working'), ...swept]
    const agents = Object.fromEntries([['live', [working('w')]], ...swept.map((w, i) => [w.id, [done(`t${i}`)]])])
    const host = fakeHost({ workspaces, agents, delay: (id) => (id === 'live' ? 0 : 400) })
    const read = createReader({ call: host.call as never, isLocal: (r: { hostId: string | null }) => r.hostId === 'local' })
    await read(null)
    await sleep(20) // the sweep has started: its calls are slow
    const started = Date.now()
    const counts = await read(new Set(['live']))
    const took = Date.now() - started
    assert.ok(took < 150, `the event read took ${took} ms while the sweep was waiting on slow calls`)
    assert.equal(counts!.working, 1)
    assert.ok(read.sweepPending() > 0, 'the sweep is still going')
    read.close()
  })

  test('an event that names a swept workspace counts it as before (its rows come from that read)', async () => {
    withTiming({})
    const workspaces = [row('old-1', 'inactive')]
    const host = fakeHost({ workspaces, agents: { 'old-1': [working('w')] } })
    const read = createReader({ call: host.call as never, isLocal: (r: { hostId: string | null }) => r.hostId === 'local' })
    await read(null)
    await until(() => read.sweepPending() === 0)
    assert.equal(read.sweepStats().workingOrWaiting, 1, 'the sweep saw a working agent in an inactive workspace: reported, not counted')
    const counts = await read(new Set(['old-1']))
    assert.equal(counts!.working, 1, 'an event that names it counts it, as the event read always did')
    assert.equal(read.sweepStats().total, 0, 'a counted workspace is not swept')
    read.close()
  })

  test('active to inactive: the last rows are kept and the workspace is read once more; no double count', async () => {
    withTiming({})
    const workspaces = [row('ws', 'active')]
    const host = fakeHost({ workspaces, agents: { ws: [done('t1')] } })
    const read = createReader({ call: host.call as never, isLocal: (r: { hostId: string | null }) => r.hostId === 'local' })
    assert.equal((await read(null))!.done, 1)
    workspaces[0].status.state = 'inactive'
    const counts = await read(null)
    assert.equal(counts!.done, 1, 'the kept row counts at once, from the last read')
    await until(() => host.agentCalls('ws') === 2)
    assert.equal(host.agentCalls('ws'), 2, 'one read more, after it went inactive')
    assert.equal(read.recount(Date.now())!.done, 1, 'the same agent counted once')
    read.close()
  })
})

describe('the rules that keep the sweep small', () => {
  test('a bot home is never swept, whether or not Orca flags it: no agents.list for it', async () => {
    withTiming({})
    const workspaces = [row('bot', 'inactive', { path: 'C:\\Users\\u\\.orca\\bots\\b1' }), row('plain', 'inactive')]
    const host = fakeHost({ workspaces, agents: { bot: [done('b')], plain: [done('p')] } })
    const read = createReader({ call: host.call as never, isLocal: (r: { hostId: string | null }) => r.hostId === 'local' })
    await read(null)
    await until(() => read.sweepPending() === 0)
    assert.equal(host.agentCalls('bot'), 0)
    assert.equal(host.agentCalls('plain'), 1)
    assert.equal(read.recount(Date.now())!.done, 1)
    read.close()
  })

  test('the 24-hour edge moves with the clock from kept rows, with no host call', async () => {
    withTiming({})
    const realNow = Date.now
    try {
      const workspaces = [row('old', 'inactive')]
      const host = fakeHost({ workspaces, agents: { old: [{ terminalId: 't', state: 'done', stateStartedAt: realNow() - DAY + 60_000 }] } })
      const read = createReader({ call: host.call as never, isLocal: (r: { hostId: string | null }) => r.hostId === 'local' })
      await read(null)
      await until(() => read.sweepPending() === 0)
      assert.equal(read.recount(realNow())!.done, 1, 'inside the window')
      const calls = host.calls.length
      assert.equal(read.recount(realNow() + 2 * 60_000)!.done, 0, 'two minutes later it has left the window')
      assert.equal(host.calls.length, calls, 'no host call for the recount')
      read.close()
    } finally {
      Date.now = realNow
    }
  })

  test('the same agent in a counted and a swept list counts once', async () => {
    withTiming({})
    const workspaces = [row('live', 'working'), row('old', 'inactive')]
    const host = fakeHost({ workspaces, agents: { live: [working('w'), done('same')], old: [done('same')] } })
    const read = createReader({ call: host.call as never, isLocal: (r: { hostId: string | null }) => r.hostId === 'local' })
    await read(null)
    await until(() => read.sweepPending() === 0)
    assert.equal(read.recount(Date.now())!.done, 1)
    read.close()
  })

  test('a closed reader makes no further sweep call', async () => {
    withTiming({})
    const workspaces = Array.from({ length: 4 }, (_, i) => row(`old-${i}`, 'inactive'))
    const host = fakeHost({ workspaces, agents: {}, delay: () => 30 })
    const read = createReader({ call: host.call as never, isLocal: (r: { hostId: string | null }) => r.hostId === 'local' })
    await read(null)
    read.close()
    await sleep(200)
    assert.ok(host.agentCalls() <= 2, `calls after close: ${host.agentCalls()}`)
  })
})

describe('restore', () => {
  test('TIMING is restored after these tests', () => {
    Object.assign(TIMING, saved)
    assert.equal(TIMING.backoffBaseMs, saved.backoffBaseMs)
  })
})

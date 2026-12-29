// The hover text at the status bar writer: every call carries it; a call given up on that Orca applies late is
// checked against the newest state; a change of hover text alone is sent. Orca is a fake: it applies a call's
// tooltip when the call is ANSWERED, so a late answer can land after a newer call. Synthetic data only.
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import * as main from './worker'
import { TIMING } from './timing.js'
import { createFleet, pane, type WorkspaceSpec } from './test-fixtures'

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const A: WorkspaceSpec = { raw: 'raw-a', identityKey: 'key-a' }
const quiet = { activeReconcileMs: 60_000, idleReconcileMs: 60_000, watchdogMs: 60_000 }
const IDLE = 'Waiting on you 0 · Working 0 · Just done 0 · Press to switch pets'
const WAITING = 'Waiting on you 1 · Working 0 · Just done 0 · Press for next waiting agent, or switch pets if unavailable'
const WORKING = 'Waiting on you 0 · Working 1 · Just done 0 · Press to switch pets'

type Call = { text: string; tooltip: string | undefined; t: number }

/** The fake status bar: call `hangIndex` is held until released; Orca stores its tooltip when it answers. */
function fakeOrca(hangIndex: number) {
  const calls: Call[] = []
  const releases: Array<() => void> = []
  const orcaTip: { value: string | null } = { value: null }
  const fn = (params: { text: string; tooltip?: string }) => {
    const index = calls.length
    calls.push({ text: params.text, tooltip: params.tooltip, t: Date.now() })
    if (index !== hangIndex) {
      if (params.tooltip !== undefined) orcaTip.value = params.tooltip
      return Promise.resolve({ ok: true })
    }
    return new Promise((resolve) =>
      releases.push(() => {
        if (params.tooltip !== undefined) orcaTip.value = params.tooltip
        resolve({ ok: true })
      })
    )
  }
  return { calls, releases, orcaTip, fn }
}

async function start(results: Record<string, unknown>) {
  const host = mockHost({ results: results as never })
  const worker = await mountWorker(
    { default: (orca: never) => main.activateWith(orca, { systemLocale: () => 'en-US' }), deactivate: main.deactivate },
    { host }
  )
  return worker
}

async function withTiming(run: () => Promise<void>) {
  const saved = { ...TIMING }
  Object.assign(TIMING, { ...quiet, hostCallTimeoutMs: 150, statusBackoffBaseMs: 100, statusPauseMinMs: 100, minReadGapMs: 20 })
  try {
    await run()
  } finally {
    Object.assign(TIMING, saved)
  }
}

// The reviewer's sequence (probe-a): an agent is waiting; its status bar call hangs and is given up; the agent
// settles to the newest state (idle, or one working) while the call hangs; Orca applies the hung call's text
// and tooltip either before the next send ("before") or after it ("after").
for (const kind of ['idle', 'working'] as const) {
  for (const order of ['before', 'after'] as const) {
    test(`late hover text (${kind}, applied ${order} the next call): Orca ends on the newest hover text, and the writer does not loop`, async () => {
      await withTiming(async () => {
        const fleet = createFleet([A], { 'raw-a': 'active' })
        const o = fakeOrca(1)
        const worker = await start({ ...fleet.results, 'statusBar.update': o.fn })
        try {
          await wait(400)
          assert.equal(o.orcaTip.value, IDLE, 'the first call shows the idle hover text')
          // 1) waiting: call 1 (WAITING) hangs and is given up.
          fleet.setAgents('raw-a', [pane('b', 'blocked')])
          void worker.emit('agent.status.changed', fleet.eventFor('raw-a', 'blocked') as never)
          for (let i = 0; i < 100 && o.calls.length < 2; i++) await wait(10)
          assert.equal(o.calls[1].tooltip, WAITING)
          // 2) the newest state while call 1 hangs.
          fleet.setAgents('raw-a', kind === 'idle' ? [] : [pane('w', 'working')])
          void worker.emit('agent.status.changed', fleet.eventFor('raw-a', kind === 'idle' ? 'done' : 'working') as never)
          const newest = kind === 'idle' ? IDLE : WORKING
          if (order === 'before') {
            // Released after the give-up (150 ms) and before the pause ends (250 ms): applied before the next call.
            await wait(Math.max(0, 180 - (Date.now() - o.calls[1].t)))
            o.releases.forEach((r) => r())
            await wait(600)
          } else {
            // The next call goes out (after the pause), and only then is the hung one answered.
            for (let i = 0; i < 200 && o.calls.length < 3; i++) await wait(10)
            assert.equal(o.calls.at(-1)!.tooltip, newest, 'the call after the pause carries the newest hover text')
            o.releases.forEach((r) => r())
            await wait(600)
          }
          // Whichever order, Orca ends on the newest hover text.
          assert.equal(o.orcaTip.value, newest, `Orca shows the newest hover text (${order})`)
          // No loop: after things settle, nothing more goes out for a while.
          const settled = o.calls.length
          await wait(1500)
          // Idle sends nothing; a working agent only has its pet steps (one a second at walk speed).
          assert.ok(o.calls.length - settled <= (kind === 'working' ? 2 : 0), `calls after settling: ${o.calls.length - settled}`)
          assert.equal(o.orcaTip.value, newest)
        } finally {
          o.releases.forEach((r) => r())
          await worker.deactivate()
        }
      })
    })
  }
}

test('names are not in the hover text: a workspace renamed while one agent waits sends nothing', async () => {
  const fleet = createFleet([A], { 'raw-a': 'active' })
  fleet.setAgents('raw-a', [pane('b', 'blocked')])
  let label = 'synthetic-raw-a'
  const list = async (p: unknown) => {
    const r = (await (fleet.results['workspace.list'] as (p: unknown) => unknown)(p)) as { workspaces: { name: string }[] }
    return { ...r, workspaces: r.workspaces.map((w) => ({ ...w, name: label })) }
  }
  const o = fakeOrca(-1)
  const worker = await start({ ...fleet.results, 'workspace.list': list, 'statusBar.update': o.fn })
  try {
    await wait(400)
    assert.equal(o.orcaTip.value, WAITING)
    const before = o.calls.length
    label = 'renamed'
    void worker.emit('agent.status.changed', fleet.eventFor('raw-a', 'blocked') as never)
    await wait(400)
    assert.equal(o.calls.length, before, 'a rename changes neither the counts nor the hover text, so nothing is sent')
    assert.equal(o.orcaTip.value, WAITING)
    assert.ok(!o.orcaTip.value?.includes('renamed'), 'no workspace name in the hover text')
  } finally {
    await worker.deactivate()
  }
})

// The worker against a mock host (synthetic data only). Covers: remote hosts excluded, a read
// failure shown as error and never 0, a truncated list treated as unreadable, status bar text,
// and an update after an event arriving within 2 s.
import { assert, hostError, mockHost, mountWorker, test } from 'orca/testing'
import * as main from './worker'

const LOCAL_A = { id: 'ws-local-a', kind: 'worktree', name: 'synthetic-a', path: '/x/a', branch: 'a', hostId: 'local' }
const LOCAL_B = { id: 'ws-local-b', kind: 'worktree', name: 'synthetic-b', path: '/x/b', branch: 'b', hostId: null }
const REMOTE = { id: 'ws-ssh-c', kind: 'worktree', name: 'synthetic-c', path: '/x/c', branch: 'c', hostId: 'ssh:example' }

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

type Payload = { status: string; working: number; waiting: number; animation: string }
type Bar = { id: string; text: string; tone: string }

test('counts local agents, excludes remote workspaces, and publishes to the panel and status bar', async () => {
  const host = mockHost({
    results: {
      'workspace.list': { workspaces: [LOCAL_A, LOCAL_B, REMOTE], truncated: false },
      'agents.list': {
        agents: [
          { terminalId: 't1', title: null, agent: 'claude', state: 'working', stateStartedAt: 1 },
          { terminalId: 't2', title: null, agent: 'codex', state: 'blocked', stateStartedAt: 1 },
          { terminalId: 't3', title: null, agent: null, state: 'done', stateStartedAt: 1 }
        ]
      }
    }
  })
  const worker = await mountWorker(main, { host })
  try {
    await wait(20)
    // The answer is the same for both local workspaces, so each terminal id is counted once.
    const queried = host.callsOf('agents.list').map((params) => (params as { workspaceId: string }).workspaceId)
    assert.deepEqual(queried, ['ws-local-a', 'ws-local-b'], 'the remote workspace must not be read')
    const last = worker.posts.at(-1)?.payload as Payload
    assert.deepEqual(
      { status: last.status, working: last.working, waiting: last.waiting, animation: last.animation },
      { status: 'ok', working: 1, waiting: 1, animation: 'walk' }
    )
    const bar = host.callsOf('statusBar.update').at(-1) as Bar
    assert.equal(bar.id, 'busy')
    assert.equal(bar.text, 'Busy Pets: 1 working · 1 waiting')
    assert.deepEqual(worker.refusals, [])
  } finally {
    await worker.deactivate()
  }
})

test('a failed agent read shows unable to read, never 0', async () => {
  const host = mockHost({
    results: {
      'workspace.list': { workspaces: [LOCAL_A], truncated: false },
      'agents.list': hostError('unavailable', 'synthetic failure')
    }
  })
  const worker = await mountWorker(main, { host })
  try {
    await wait(20)
    const last = worker.posts.at(-1)?.payload as Payload
    assert.equal(last.status, 'error')
    const bar = host.callsOf('statusBar.update').at(-1) as Bar
    assert.equal(bar.text, 'Busy Pets: unable to read')
    assert.equal(bar.tone, 'danger')
  } finally {
    await worker.deactivate()
  }
})

test('a truncated workspace list is unreadable rather than a partial count', async () => {
  const host = mockHost({
    results: {
      'workspace.list': { workspaces: [LOCAL_A], truncated: true },
      'agents.list': { agents: [{ terminalId: 't1', title: null, agent: null, state: 'working', stateStartedAt: 1 }] }
    }
  })
  const worker = await mountWorker(main, { host })
  try {
    await wait(20)
    assert.equal((worker.posts.at(-1)?.payload as Payload).status, 'error')
  } finally {
    await worker.deactivate()
  }
})

test('an agent status event updates the published counts within 2 s', async () => {
  const host = mockHost({
    results: {
      'workspace.list': { workspaces: [LOCAL_A], truncated: false },
      'agents.list': { agents: [] }
    }
  })
  const worker = await mountWorker(main, { host })
  try {
    await wait(20)
    assert.equal((worker.posts.at(-1)?.payload as Payload).working, 0)
    host.respond('agents.list', {
      agents: [
        { terminalId: 't1', title: null, agent: null, state: 'working', stateStartedAt: 1 },
        { terminalId: 't2', title: null, agent: null, state: 'working', stateStartedAt: 1 },
        { terminalId: 't3', title: null, agent: null, state: 'working', stateStartedAt: 1 }
      ]
    })
    const started = Date.now()
    await worker.emit('agent.status.changed', {
      workspaceId: 'ws-local-a',
      paneKey: 'p1',
      state: 'working',
      receivedAt: started
    })
    let working = -1
    while (Date.now() - started < 2000 && working !== 3) {
      await wait(25)
      working = (worker.posts.at(-1)?.payload as Payload).working
    }
    assert.equal(working, 3)
    assert.ok(Date.now() - started < 2000, 'the update must land within 2 s')
  } finally {
    await worker.deactivate()
  }
})

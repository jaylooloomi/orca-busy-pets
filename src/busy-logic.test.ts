// Counting and speed rules (plan sections 3 and 6). Synthetic data only.
import { assert, describe, test } from 'orca/testing'
import { animationFor, countAgents, makeState, statusText, pickLocale, readCounts, frameAfterSwitch, TEXT } from './busy-logic.js'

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
    assert.deepEqual(counts, { working: 2, waiting: 0, capped: false })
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
    assert.deepEqual(counts, { working: 1, waiting: 2, capped: false })
  })

  test('done is excluded and unknown states are ignored', () => {
    const counts = countAgents([
      { workspaceId: 'ws-a', agents: [{ terminalId: 't1', state: 'done' }, { terminalId: 't2', state: 'mystery' }] }
    ])
    assert.deepEqual(counts, { working: 0, waiting: 0, capped: false })
  })

  test('sums across workspaces', () => {
    const counts = countAgents([
      { workspaceId: 'ws-a', agents: [{ terminalId: 't1', state: 'working' }] },
      { workspaceId: 'ws-b', agents: [{ terminalId: 't2', state: 'working' }, { terminalId: 't3', state: 'blocked' }] }
    ])
    assert.deepEqual(counts, { working: 2, waiting: 1, capped: false })
  })

  test('an agent listed twice is counted once', () => {
    const counts = countAgents([
      { workspaceId: 'ws-a', agents: [{ terminalId: 't1', state: 'working' }] },
      { workspaceId: 'ws-a', agents: [{ terminalId: 't1', state: 'working' }] }
    ])
    assert.deepEqual(counts, { working: 1, waiting: 0, capped: false })
  })

  test('without a terminal id, the workspace and row position identify the agent', () => {
    const counts = countAgents([
      { workspaceId: 'ws-a', agents: [{ terminalId: null, state: 'working' }, { terminalId: null, state: 'working' }] }
    ])
    assert.deepEqual(counts, { working: 2, waiting: 0, capped: false })
  })
})

describe('published state', () => {
  test('a failed read is status error with no counts, never a zero reading', () => {
    const state = makeState(null, 1)
    assert.equal(state.status, 'error')
    assert.equal(statusText(state), 'Busy Pets: unable to read')
  })

  test('an ok reading carries the speed bucket', () => {
    const state = makeState({ working: 6, waiting: 1 }, 2)
    assert.deepEqual(state, { status: 'ok', working: 6, waiting: 1, capped: false, animation: 'sprint', updatedAt: 2 })
    assert.equal(statusText(state), 'Busy Pets: 6 working · 1 waiting')
  })

  test('locale: Traditional Chinese for zh tags, English otherwise', () => {
    assert.equal(pickLocale('zh-TW'), 'zh-TW')
    assert.equal(pickLocale('zh-Hant-HK'), 'zh-TW')
    assert.equal(pickLocale('en-US'), 'en')
    assert.equal(pickLocale(undefined), 'en')
  })
})

describe('cap and minimum totals', () => {
  test('a workspace returning 50 rows makes the count a minimum', () => {
    const agents = Array.from({ length: 50 }, (_, i) => ({ terminalId: `t${i}`, state: 'working' }))
    const counts = countAgents([{ workspaceId: 'ws-a', agents }])
    assert.deepEqual(counts, { working: 50, waiting: 0, capped: true })
    assert.equal(statusText(makeState(counts, 1)), 'Busy Pets: 50+ working · 0+ waiting')
    assert.equal(TEXT.en.working(50, true), '50+ working')
    assert.equal(TEXT['zh-TW'].waiting(50, true), '50+ 個等你')
  })

  test('49 rows is not capped', () => {
    const agents = Array.from({ length: 49 }, (_, i) => ({ terminalId: `t${i}`, state: 'working' }))
    assert.equal(countAgents([{ workspaceId: 'ws-a', agents }]).capped, false)
  })
})

describe('reading with one retry', () => {
  const LOCAL = { id: 'ws-a', hostId: 'local' }
  const REMOTE = { id: 'ws-r', hostId: 'ssh:example' }
  const isLocal = (row) => row.hostId === null || row.hostId === 'local'

  test('a workspace removed between the two lists is retried once with a fresh list', async () => {
    let listCalls = 0
    const call = async (method, params) => {
      if (method === 'workspace.list') {
        listCalls += 1
        // First listing still includes a workspace that has just been removed.
        return { workspaces: listCalls === 1 ? [LOCAL, { id: 'ws-gone', hostId: 'local' }] : [LOCAL], truncated: false }
      }
      if (params.workspaceId === 'ws-gone') throw new Error('no workspace has this id')
      return { agents: [{ terminalId: 't1', state: 'working' }] }
    }
    const counts = await readCounts(call, isLocal)
    assert.deepEqual(counts, { working: 1, waiting: 0, capped: false })
    assert.equal(listCalls, 2)
  })

  test('a failure on both attempts is unreadable (null), never zero', async () => {
    let listCalls = 0
    const call = async (method) => {
      if (method === 'workspace.list') {
        listCalls += 1
        return { workspaces: [LOCAL], truncated: false }
      }
      throw new Error('unavailable')
    }
    assert.equal(await readCounts(call, isLocal), null)
    assert.equal(listCalls, 2)
  })

  test('remote workspaces are not asked for at all', async () => {
    const asked = []
    const call = async (method, params) => {
      if (method === 'workspace.list') return { workspaces: [LOCAL, REMOTE], truncated: false }
      asked.push(params.workspaceId)
      return { agents: [] }
    }
    await readCounts(call, isLocal)
    assert.deepEqual(asked, ['ws-a'])
  })

  test('a truncated workspace list is unreadable without a retry', async () => {
    let listCalls = 0
    const call = async () => {
      listCalls += 1
      return { workspaces: [LOCAL], truncated: true }
    }
    assert.equal(await readCounts(call, isLocal), null)
    assert.equal(listCalls, 1)
  })
})

describe('speed changes keep the frame sequence', () => {
  test('the frame index carries across a switch and wraps into the new frame count', () => {
    assert.equal(frameAfterSwitch(3, 'walk'), 3) // walk has 4 frames
    assert.equal(frameAfterSwitch(3, 'sleep'), 1) // sleep has 2 frames
    assert.equal(frameAfterSwitch(0, 'sprint'), 0)
  })
})

describe('status text locale', () => {
  test('Traditional Chinese text when the panel reported zh-TW', () => {
    const state = makeState({ working: 2, waiting: 0, capped: false }, 1)
    assert.equal(statusText(state, 'zh-TW'), '忙碌小寵物：2 個工作中・0 個等你')
    assert.equal(statusText(makeState(null, 1), 'zh-TW'), '忙碌小寵物：無法讀取')
  })
})

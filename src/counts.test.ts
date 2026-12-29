// Counting rules and the published state (plan sections 3 and 6). Synthetic data only.
import { assert, describe, test } from 'orca/testing'
import { animationFor, countAgents, makeState } from './counts.js'
import { statusText, toneFor } from './track.js'

describe('speed buckets', () => {
  test('0 sleeps, five speeds up to 20', () => {
    assert.equal(animationFor(0), 'sleep')
    assert.equal(animationFor(1), 'walk')
    assert.equal(animationFor(2), 'walk')
    assert.equal(animationFor(3), 'walk')
    assert.equal(animationFor(5), 'trot')
    assert.equal(animationFor(10), 'run')
    assert.equal(animationFor(15), 'dash')
    assert.equal(animationFor(20), 'sprint')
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
    assert.deepEqual(state, { status: 'ok', working: 6, waiting: 1, done: 0, capped: false, doneCapped: false, animation: 'trot', updatedAt: 2 })
    assert.equal(statusText(state), '🐋∿∿∿∿∿∿∿∿∿∿∿ 6 working · 1 waiting')
  })

})

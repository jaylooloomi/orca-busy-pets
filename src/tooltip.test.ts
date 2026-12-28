// The hover text and the three counts behind it: waiting for you, working, just finished. Synthetic data only; no
// title, task, session or name is used anywhere here.
import { assert, describe, test } from 'orca/testing'
import { DONE_WINDOW_MS, countAgents, isBotPath, isRecentDone, makeState } from './counts.js'
import { createReader } from './reader.js'
import { TIP_MAX, statusText, tooltipText } from './track.js'
import { LOCALES, TABLE } from './i18n.js'

const NOW = Date.UTC(2026, 11, 28, 12, 0, 0)
const MIN = 60_000
const state = (working: number, waiting: number, done: number, capped = false) => ({
  status: 'ok',
  working,
  waiting,
  done,
  capped,
  animation: 'sleep',
  updatedAt: NOW
})

describe('wording', () => {
  test('Traditional Chinese: the owner\u2019s line, 等我回覆 0・進行中 6・剛完成 16', () => {
    assert.equal(tooltipText(state(6, 0, 16), 'zh-Hant'), '等我回覆 0・進行中 6・剛完成 16')
  })

  test('Simplified Chinese: the same three counts in the same order', () => {
    assert.equal(tooltipText(state(6, 0, 16), 'zh'), '等我回复 0・进行中 6・刚完成 16')
  })

  test('English: Waiting on you, Working, Just done, with " · " between', () => {
    assert.equal(tooltipText(state(6, 0, 16), 'en'), 'Waiting on you 0 · Working 6 · Just done 16')
  })

  test('all three are always shown, zeros included, in every language and in this order', () => {
    for (const locale of LOCALES) {
      const text = tooltipText(state(0, 0, 0), locale)
      const T = TABLE[locale]
      const wait = text.indexOf(T.tipWait.split('{n}')[0])
      const work = text.indexOf(T.tipWork.split('{n}')[0])
      const done = text.indexOf(T.tipDone.split('{n}')[0])
      assert.ok(wait === 0 && work > wait && done > work, `${locale}: ${text}`)
      assert.equal(text, [T.tipWait, T.tipWork, T.tipDone].map((t) => t.replace('{n}', '0')).join(T.tipSep), locale)
    }
  })

  test('the empty reading no longer says "No agents working"', () => {
    for (const locale of LOCALES) assert.ok(!('tipNone' in TABLE[locale]), locale)
    assert.equal(tooltipText(state(0, 0, 0), 'en'), 'Waiting on you 0 · Working 0 · Just done 0')
  })

  test('loading and unreadable give their own texts, in every language', () => {
    for (const locale of LOCALES) {
      assert.equal(tooltipText({ status: 'loading', working: 0, waiting: 0, done: 0, capped: false }, locale), TABLE[locale].tipLoading)
      assert.equal(tooltipText(makeState(null, NOW), locale), TABLE[locale].tipUnreadable)
    }
    assert.equal(tooltipText(makeState(null, NOW), 'en'), 'Unable to read. It tries again by itself.')
  })

  test('an unknown language is English', () => {
    assert.equal(tooltipText(state(1, 2, 3), 'xx'), 'Waiting on you 2 · Working 1 · Just done 3')
  })
})

describe('the numbers are the bar\u2019s', () => {
  test('a capped reading shows "+" on all three counts, as the bar does on its two', () => {
    assert.equal(tooltipText(state(50, 1, 3, true), 'en'), 'Waiting on you 1+ · Working 50+ · Just done 3+')
    assert.ok(statusText(makeState({ working: 50, waiting: 1, done: 3, capped: true }, NOW), 'en', 0, 'orca').endsWith('50+ working · 1+ waiting'))
  })

  test('a count above 9999 shows as "9999+" in the hover text and the bar, in every language', () => {
    for (const locale of LOCALES) {
      const text = tooltipText(state(12345, 10000, 9999), locale)
      assert.ok(!text.includes('12345') && !text.includes('10000'), locale)
      assert.equal(text.split('9999+').length - 1, 2, locale)
      assert.ok(statusText(state(12345, 10000, 0), locale, 0, 'sauropod').includes('9999+'), locale)
    }
  })

  test('9999 itself shows as is, and a capped 9999 as "9999+"', () => {
    assert.equal(tooltipText(state(9999, 0, 0), 'en'), 'Waiting on you 0 · Working 9999 · Just done 0')
    assert.equal(tooltipText(state(9999, 0, 0, true), 'en'), 'Waiting on you 0+ · Working 9999+ · Just done 0+')
  })

  test('the widest case fits 256 units in every language, with all three counts at 9999+ and capped', () => {
    for (const locale of LOCALES) {
      const text = tooltipText(state(99999, 99999, 99999, true), locale)
      assert.ok(text.length <= TIP_MAX, `${locale}: ${text.length}`)
      assert.equal(text.split('9999+').length - 1, 3, locale)
    }
  })
})

describe('until the first sweep is complete', () => {
  test('the just-finished count is a minimum: "+" on it alone, while the others stay exact', () => {
    const counts = { working: 2, waiting: 1, done: 3, capped: false }
    assert.equal(tooltipText(makeState(counts, NOW, true), 'en'), 'Waiting on you 1 · Working 2 · Just done 3+')
    assert.equal(tooltipText(makeState(counts, NOW, false), 'en'), 'Waiting on you 1 · Working 2 · Just done 3')
    assert.equal(statusText(makeState(counts, NOW, true), 'en', 0, 'orca').endsWith('2 working · 1 waiting'), true, 'the bar has no "+"')
  })
})

describe('just finished: what counts', () => {
  const done = (minutesAgo: number, terminalId = 'd') => ({ terminalId, state: 'done', stateStartedAt: NOW - minutesAgo * MIN })

  test('a done agent whose state began within the last 24 hours counts', () => {
    assert.deepEqual(countAgents([{ workspaceId: 'ws', agents: [done(1), done(600, 'e')] }], NOW), { working: 0, waiting: 0, done: 2, capped: false })
  })

  test('exactly 24 hours counts, one millisecond more does not', () => {
    const at = (age: number) => [{ workspaceId: 'ws', agents: [{ terminalId: 't', state: 'done', stateStartedAt: NOW - age }] }]
    assert.equal(countAgents(at(DONE_WINDOW_MS), NOW).done, 1)
    assert.equal(countAgents(at(DONE_WINDOW_MS + 1), NOW).done, 0)
    assert.equal(DONE_WINDOW_MS, 24 * 60 * MIN)
  })

  test('a start in the future does not count; a missing or non-numeric start does not count', () => {
    assert.equal(countAgents([{ workspaceId: 'ws', agents: [done(-5)] }], NOW).done, 0)
    assert.equal(countAgents([{ workspaceId: 'ws', agents: [{ terminalId: 't', state: 'done' }] }], NOW).done, 0)
    assert.equal(countAgents([{ workspaceId: 'ws', agents: [{ terminalId: 't', state: 'done', stateStartedAt: '1' }] }], NOW).done, 0)
  })

  test('isRecentDone: only the done state, inside the window, not in the future', () => {
    assert.equal(isRecentDone({ state: 'working', stateStartedAt: NOW }, NOW), false)
    assert.equal(isRecentDone({ state: 'done', stateStartedAt: NOW }, NOW), true)
  })

  test('a done agent in a bot\u2019s home never counts: there "done" only means a chat turn ended', () => {
    const lists = [{ workspaceId: 'bot', agents: [done(1), done(2, 'e')], inBot: true }]
    assert.deepEqual(countAgents(lists, NOW), { working: 0, waiting: 0, done: 0, capped: false })
  })

  test('a bot\u2019s working and waiting agents still count; only its done ones are left out', () => {
    const lists = [{ workspaceId: 'bot', agents: [{ terminalId: 'w', state: 'working' }, { terminalId: 'b', state: 'blocked' }, done(1)], inBot: true }]
    assert.deepEqual(countAgents(lists, NOW), { working: 1, waiting: 1, done: 0, capped: false })
  })

  test('the same agent in two lists counts once, the first list\u2019s place decides', () => {
    const lists = [
      { workspaceId: 'ws-a', agents: [done(1, 'same')] },
      { workspaceId: 'ws-a', agents: [done(1, 'same')] }
    ]
    assert.equal(countAgents(lists, NOW).done, 1)
  })

  test('a path under .orca/bots/ is a bot\u2019s home, with either kind of slash, in any case', () => {
    assert.equal(isBotPath('/home/u/.orca/bots/abc'), true)
    assert.equal(isBotPath('C:\\Users\\u\\.orca\\bots\\abc'), true)
    assert.equal(isBotPath('C:/Users/u/.ORCA/Bots/abc'), true)
    assert.equal(isBotPath('/home/u/.orca/botsy/abc'), false)
    assert.equal(isBotPath('/home/u/project/bots/abc'), false)
    assert.equal(isBotPath('/home/u/.orca/bots'), false)
    assert.equal(isBotPath(undefined), false)
  })
})

describe('just finished: what the reader reads (no new calls)', () => {
  // Real clock: the reader measures the 24 hours from Date.now().
  const ago = (minutes: number) => Date.now() - minutes * MIN
  const fleet = (workspaces: unknown[], agents: Record<string, unknown[]>) => {
    const calls: string[] = []
    const call = async (method: string, params?: { workspaceId?: string }) => {
      calls.push(method + (params?.workspaceId ? `:${params.workspaceId}` : ''))
      if (method === 'workspace.list') return { workspaces, truncated: false, statusTruncated: false }
      if (method === 'agents.list') return { agents: agents[params!.workspaceId!] }
      throw new Error(method)
    }
    return { call, calls }
  }
  const row = (id: string, path: string, status: string) => ({ id, kind: 'worktree', hostId: 'local', path, status: { state: status, terminalCount: 0 } })

  test('a done agent in a working workspace counts; the counts come from the same read', async () => {
    const f = fleet([row('ws-1', '/p/one', 'working')], { 'ws-1': [{ terminalId: 't1', state: 'working', stateStartedAt: ago(1) }, { terminalId: 't2', state: 'done', stateStartedAt: ago(30) }] })
    const counts = await createReader({ call: f.call as never })(null)
    assert.deepEqual(counts, { working: 1, waiting: 0, done: 1, capped: false })
    assert.equal(tooltipText(makeState(counts, Date.now()), 'en'), 'Waiting on you 0 · Working 1 · Just done 1')
  })

  test('a done agent in a bot\u2019s home is not counted, and its working sibling still is', async () => {
    const f = fleet([row('bot-1', '/home/u/.orca/bots/x', 'working')], {
      'bot-1': [{ terminalId: 't1', state: 'working', stateStartedAt: ago(1) }, { terminalId: 't2', state: 'done', stateStartedAt: ago(30) }]
    })
    const counts = await createReader({ call: f.call as never })(null)
    assert.deepEqual(counts, { working: 1, waiting: 0, done: 0, capped: false })
  })

  test('a done agent in an inactive workspace is not read, so it is not counted (the known gap; see docs/architecture.md)', async () => {
    const f = fleet([row('ws-old', '/p/old', 'inactive')], { 'ws-old': [{ terminalId: 't1', state: 'done', stateStartedAt: ago(5) }] })
    const counts = await createReader({ call: f.call as never })(null)
    assert.deepEqual(counts, { working: 0, waiting: 0, done: 0, capped: false })
    assert.deepEqual(f.calls, ['workspace.list'], 'no agents.list call for an inactive workspace')
  })

  test('what is kept is the three fields of each agent row, and no name, path or title', async () => {
    const f = fleet(
      [{ id: 'ws-1', kind: 'folder', name: 'SECRET-NAME', hostId: null, path: '/x/.orca/bots/SECRET', branch: null, status: { state: 'working', terminalCount: 0 } }],
      { 'ws-1': [{ terminalId: 't1', title: 'SECRET-TITLE', agent: 'claude', state: 'blocked', stateStartedAt: ago(1), sessionId: 'SECRET-SESSION', task: { title: 'SECRET-TASK' } }] }
    )
    const read = createReader({ call: f.call as never, isLocal: (r: { hostId: string | null }) => r.hostId === null })
    assert.deepEqual(await read(null), { working: 0, waiting: 1, done: 0, capped: false })
    const kept = JSON.stringify(read.kept())
    assert.deepEqual(Object.keys(read.kept()[0].agents[0]).sort(), ['state', 'stateStartedAt', 'terminalId'])
    for (const secret of ['SECRET-NAME', 'SECRET-TITLE', 'SECRET-SESSION', 'SECRET-TASK', '/x/.orca']) assert.ok(!kept.includes(secret), secret)
  })
})

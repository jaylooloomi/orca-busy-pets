// The hover text: who waits for you and who is working, by workspace name and time in state. Each rule has a
// test. Synthetic data only; no title, task or session text is used anywhere here.
import { assert, describe, test } from 'orca/testing'
import { MAX_AGE_MS, NAME_MAX, createReader, rosterOf, shortName, tooltipText } from './busy-logic.js'

const NOW = Date.UTC(2026, 11, 28, 12, 0, 0)
const ago = (minutes: number) => NOW - minutes * 60_000
type Row = { workspaceId: string; name: string; group: 'working' | 'waiting'; startedAt: number }
const row = (workspaceId: string, name: string, group: 'working' | 'waiting', startedAt: number): Row => ({ workspaceId, name, group, startedAt })
const tip = (roster: Row[], locale = 'en') => tooltipText('ok', roster, locale, NOW)

describe('wording', () => {
  test('English: waiting first, then working, longest first in each part, ", " between and " | " between parts', () => {
    const roster = [
      row('a', 'offline-show', 'working', ago(0.5)),
      row('b', 'captain-full', 'working', ago(3)),
      row('c', '00-Orca', 'working', ago(12)),
      row('d', 'Taiwan mahjong', 'waiting', ago(5))
    ]
    assert.equal(tip(roster), 'Waiting for you: Taiwan mahjong 5 min | Working: 00-Orca 12 min, captain-full 3 min, offline-show under 1 min')
  })

  test('Traditional Chinese: the owner\u2019s wording, with 、 between entries and ｜ between parts', () => {
    const roster = [
      row('a', '台灣麻將', 'waiting', ago(5)),
      row('b', '00-Orca 專家', 'working', ago(12)),
      row('c', 'captain-full', 'working', ago(3)),
      row('d', 'offline-show', 'working', ago(0.5))
    ]
    assert.equal(tip(roster, 'zh-Hant'), '等你：台灣麻將 5 分｜工作中：00-Orca 專家 12 分、captain-full 3 分、offline-show 不到 1 分')
  })

  test('waiting part only when someone waits; nobody working or waiting says so', () => {
    assert.equal(tip([]), 'No agents working')
    assert.equal(tip([], 'zh-Hant'), '沒有 Agent 在工作')
    assert.equal(tip([row('a', 'x', 'waiting', ago(2))]), 'Waiting for you: x 2 min')
    assert.equal(tip([row('a', 'x', 'working', ago(2))]), 'Working: x 2 min')
  })

  test('loading and unreadable say so; unreadable tries again by itself', () => {
    assert.equal(tooltipText('loading', [], 'en', NOW), 'Loading…')
    assert.equal(tooltipText('error', [], 'en', NOW), 'Unable to read. It tries again by itself.')
    assert.equal(tooltipText('error', [], 'zh-Hant', NOW), '無法讀取，會自動再試。')
  })

  test('from 60 minutes: "1 h 5 min" in English, "1 小時 5 分" in Traditional Chinese; a whole hour has no minutes', () => {
    assert.equal(tip([row('a', 'x', 'working', ago(65))]), 'Working: x 1 h 5 min')
    assert.equal(tip([row('a', 'x', 'working', ago(65))], 'zh-Hant'), '工作中：x 1 小時 5 分')
    assert.equal(tip([row('a', 'x', 'working', ago(120))]), 'Working: x 2 h')
  })

  test('under one minute is "under 1 min" and "不到 1 分"', () => {
    assert.equal(tip([row('a', 'x', 'working', NOW - 59_000)]), 'Working: x under 1 min')
    assert.equal(tip([row('a', 'x', 'working', NOW - 59_000)], 'zh-Hant'), '工作中：x 不到 1 分')
  })
})

describe('entries', () => {
  test('several agents in one state in one workspace: one entry, the longest time, ×2', () => {
    const roster = [row('a', 'proj', 'working', ago(4)), row('a', 'proj', 'working', ago(12)), row('a', 'proj', 'working', ago(1))]
    assert.equal(tip(roster), 'Working: proj 12 min ×3')
  })

  test('one waiting and one working agent in the same workspace give one entry in each part (intended)', () => {
    const roster = [row('a', 'proj', 'waiting', ago(5)), row('a', 'proj', 'working', ago(3))]
    assert.equal(tip(roster), 'Waiting for you: proj 5 min | Working: proj 3 min')
  })

  test('the same name in two workspaces is two entries, each with its own time', () => {
    const roster = [row('a', 'same', 'working', ago(2)), row('b', 'same', 'working', ago(9))]
    assert.equal(tip(roster), 'Working: same 9 min, same 2 min')
  })

  test('a name over 40 characters is cut to 40 with "…"; an emoji or a grapheme cluster is never cut inside', () => {
    const long = 'a'.repeat(60)
    assert.equal(shortName(long), 'a'.repeat(NAME_MAX - 1) + '…')
    assert.equal(shortName(long).length, NAME_MAX)
    assert.equal(shortName('x'.repeat(NAME_MAX)), 'x'.repeat(NAME_MAX), 'exactly 40 is kept')
    // Family emoji are 8 UTF-16 units each, so the 60-unit cap (with "…") keeps 7 whole clusters, not 39.
    const family = '👨‍👩‍👧'
    const cut = shortName(family.repeat(45))
    assert.equal(cut, family.repeat(7) + '…')
    assert.equal(cut.length, 57)
    assert.equal(tip([row('a', 'z'.repeat(50), 'working', ago(1))]), `Working: ${'z'.repeat(39)}… 1 min`)
  })

  test('emoji names come through whole', () => {
    assert.equal(tip([row('a', '🐋 orca 🐟', 'working', ago(1))]), 'Working: 🐋 orca 🐟 1 min')
  })

  test('a missing, future or absurd start shows the name without a time', () => {
    const missing = row('a', 'a', 'working', Number.NaN)
    const future = row('b', 'b', 'working', NOW + 60_000)
    const absurd = row('c', 'c', 'working', NOW - MAX_AGE_MS - 1)
    const epoch = row('d', 'd', 'working', 1)
    assert.equal(tip([missing]), 'Working: a')
    assert.equal(tip([future]), 'Working: b')
    assert.equal(tip([absurd]), 'Working: c')
    assert.equal(tip([epoch]), 'Working: d')
    assert.equal(tip([row('e', 'e', 'working', NOW - MAX_AGE_MS)]), 'Working: e 720 h', 'exactly the limit still has a time')
  })
})

describe('limits', () => {
  test('60 agents with long and emoji names: at most 256 units, whole entries only, "and N more", waiting first', () => {
    const roster: Row[] = Array.from({ length: 60 }, (_, i) =>
      row(`w${i}`, i % 4 === 0 ? `👨‍👩‍👧 ${'長'.repeat(38)} ${i}` : `workspace-${'n'.repeat(30)}-${i}`, i % 3 === 0 ? 'waiting' : 'working', ago(i + 1))
    )
    const text = tip(roster)
    assert.ok(text.length <= 256, `${text.length} units`)
    const match = text.match(/, and (\d+) more$/)
    assert.ok(match, 'the last part says how many more')
    // Names have no commas or " | ", so the shown entries are what the separators leave.
    const body = text.slice(0, match!.index).replace('Waiting for you: ', '').replace(' | Working: ', ', ')
    assert.equal(body.split(', ').length + Number(match![1]), 60, 'shown entries and the rest are all 60')
    assert.ok(body.split(', ').every((entry) => /(min|h)$/.test(entry) || /under 1 min$/.test(entry)), 'every shown entry is whole, with its time')
    // Waiting entries come first: no "Working:" before "Waiting for you:" and the waiting entries are all before the working ones.
    assert.ok(text.startsWith('Waiting for you:'))
    if (text.includes('Working:')) assert.ok(text.indexOf('Waiting for you:') < text.indexOf('Working:'))
  })

  test('a text that fits is not cut and has no "more"', () => {
    const roster = [row('a', 'a', 'waiting', ago(1)), row('b', 'b', 'working', ago(2))]
    assert.equal(tip(roster), 'Waiting for you: a 1 min | Working: b 2 min')
  })

  test('the same agent shown twice is counted once', () => {
    const lists = [{ workspaceId: 'a', agents: [{ terminalId: 't1', state: 'working', stateStartedAt: ago(3) }, { terminalId: 't1', state: 'working', stateStartedAt: ago(3) }] }]
    assert.equal(tip(rosterOf(lists, new Map([['a', 'proj']]))), 'Working: proj 3 min')
  })
})

describe('what is read, and only that', () => {
  test('titles, tasks and sessions never appear; the names come from the same read as the counts', async () => {
    const workspaces = [
      { id: 'ws-1', kind: 'folder', name: 'Team room', hostId: null, path: '/x', branch: null },
      { id: 'ws-2', kind: 'worktree', name: 'feature-branch', hostId: null, path: '/y', branch: 'b' }
    ]
    const agents: Record<string, unknown[]> = {
      'ws-1': [{ terminalId: 't1', title: 'SECRET-TITLE', agent: 'claude', state: 'blocked', stateStartedAt: ago(7), sessionId: 'SECRET-SESSION', task: { title: 'SECRET-TASK' } }],
      'ws-2': [{ terminalId: 't2', title: 'SECRET-TITLE-2', agent: 'codex', state: 'working', stateStartedAt: ago(2), sessionId: null, task: null }]
    }
    const call = async (method: string, params?: { workspaceId?: string }) => {
      if (method === 'workspace.list') return { workspaces, truncated: false }
      if (method === 'agents.list') return { agents: agents[params!.workspaceId!] }
      throw new Error(method)
    }
    const read = createReader({ call: call as never, isLocal: (r: { hostId: string | null }) => r.hostId === null })
    const counts = await read(null)
    assert.deepEqual(counts, { working: 1, waiting: 1, capped: false })
    const text = tooltipText('ok', read.roster(), 'en', NOW)
    assert.equal(text, 'Waiting for you: Team room 7 min | Working: feature-branch 2 min')
    assert.ok(!text.includes('SECRET'), text)
    // A rename is seen with the next read, from the same list: no other call is made for it.
    workspaces[1].name = 'renamed'
    await read({ all: true, ids: [] })
    assert.equal(tooltipText('ok', read.roster(), 'en', NOW), 'Waiting for you: Team room 7 min | Working: renamed 2 min')
  })
})

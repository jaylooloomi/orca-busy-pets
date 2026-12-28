// Names as Orca shows them, the name cap in UTF-16 units, the unnamed placeholder, counts above 9999, and what
// the reader keeps from an agent row. Synthetic data only.
import { assert, describe, test } from 'orca/testing'
import { NAME_MAX, NAME_MAX_UNITS, cleanName, createReader, shortName, statusText, tooltipText } from './busy-logic.js'
import { LOCALES, TABLE } from './i18n.js'

const NOW = Date.UTC(2026, 11, 28, 12, 0, 0)
const FAMILY = '👨‍👩‍👧' // one grapheme cluster, 8 UTF-16 units
const tipOf = (name: string) => tooltipText('ok', [{ workspaceId: 'a', name, group: 'working', startedAt: NOW - 3 * 60_000 }], 'en', NOW)

describe('cleanName (Orca\u2019s safePluginDisplayText)', () => {
  test('line breaks and tabs become spaces, then runs of spaces are one space and the ends are trimmed', () => {
    assert.equal(cleanName('a\nb'), 'a b')
    assert.equal(cleanName('a\tb'), 'a b')
    assert.equal(cleanName('a\u2028b\u0085c'), 'a b c')
    assert.equal(cleanName('  a   \n  b  '), 'a b')
  })

  test('control, format, surrogate and separator characters are removed; ZWJ and ZWNJ stay', () => {
    assert.equal(cleanName('a\u202Ec'), 'ac', 'RLO (Cf) removed')
    assert.equal(cleanName('a\u0007b'), 'ab', 'BEL (Cc) removed')
    assert.equal(cleanName('a\u200Bb'), 'ab', 'zero-width space (Cf) removed')
    assert.equal(cleanName('a\u200Db'), 'a\u200Db', 'ZWJ kept')
    assert.equal(cleanName('a\u200Cb'), 'a\u200Cb', 'ZWNJ kept')
    assert.equal(cleanName(FAMILY), FAMILY, 'an emoji sequence comes through whole')
  })

  test('empty after cleaning: "" and the unnamed placeholder in the text, never a double space', () => {
    assert.equal(cleanName(''), '')
    assert.equal(cleanName('   \n\t '), '')
    assert.equal(cleanName('\u202E'), '')
    assert.equal(tipOf('   '), 'Working: unnamed workspace 3 min')
    assert.equal(tipOf('\u202E'), 'Working: unnamed workspace 3 min')
    assert.equal(tipOf(''), 'Working: unnamed workspace 3 min')
    assert.ok(!tipOf('a  \n  b').includes('  '), 'no double space')
  })

  test('the placeholder is short and present in every language', () => {
    for (const locale of LOCALES) {
      const text = TABLE[locale].unnamed
      assert.ok(text.length > 0 && text.length <= 40, `${locale}: ${text}`)
      if (locale !== 'en') assert.notEqual(text, TABLE.en.unnamed, `${locale} is not English`)
    }
  })
})

describe('name cap in UTF-16 units', () => {
  test('a name of 40 characters that fits both limits is kept whole', () => {
    assert.equal(shortName('x'.repeat(NAME_MAX)), 'x'.repeat(NAME_MAX))
  })

  test('forty family emoji (440 units) are cut to whole clusters within 60 units, with "…"', () => {
    const cut = shortName(FAMILY.repeat(40))
    assert.ok(cut.length <= NAME_MAX_UNITS, `${cut.length} units`)
    assert.equal(cut, FAMILY.repeat(7) + '…')
    assert.equal(cut.length, 57)
  })

  test('whole clusters while they fit: "é" (2 units) and 🐋 (2 units) keep 28 emoji under the 59-unit budget', () => {
    const cut = shortName('e\u0301' + '🐋'.repeat(50))
    assert.equal(cut, 'e\u0301' + '🐋'.repeat(28) + '…')
    assert.equal(cut.length, 59, '2 + 56 units plus "…"')
  })

  test('a single grapheme wider than the cap is cut by code points, never inside a surrogate pair', () => {
    // one grapheme of 62 units: 🐋 plus 60 combining marks
    const wide = '🐋' + '\u0301'.repeat(60)
    const cut = shortName(wide)
    assert.equal(cut.length, NAME_MAX_UNITS, 'the cut ends at the cap, "…" included')
    assert.ok(!/[\uD800-\uDBFF]$/.test(cut.slice(0, -1)), 'no lone high surrogate before the ellipsis')
    assert.equal(cut, '🐋' + '\u0301'.repeat(57) + '…', 'whole code points up to the cap')
  })

  test('two such names still show their entries: the text is never only "and N more"', () => {
    const roster = [0, 1].map((i) => ({ workspaceId: `w${i}`, name: FAMILY.repeat(40), group: 'working' as const, startedAt: NOW - 60_000 * (i + 1) }))
    const text = tooltipText('ok', roster, 'en', NOW)
    assert.ok(text.startsWith('Working: '), text)
    assert.ok(text.length <= 256)
    assert.ok(!/^and \d+ more$/.test(text.replace('Working: ', '')))
  })
})

describe('counts above 9999', () => {
  test('a count above 9999 shows as "9999+" in every language, and the text stays within 64 units', () => {
    for (const locale of LOCALES) {
      const text = statusText({ status: 'ok', working: 12345, waiting: 10000, capped: false, animation: 'sprint', updatedAt: 1 }, locale, 0, 'sauropod')
      assert.ok(text.includes('9999+'), `${locale}: ${text}`)
      assert.ok(!text.includes('12345') && !text.includes('10000'), locale)
      assert.ok(text.length <= 64, `${locale}: ${text.length}`)
    }
  })

  test('9999 itself shows as is, and a capped 9999 as "9999+"', () => {
    assert.ok(statusText({ status: 'ok', working: 9999, waiting: 0, capped: false, animation: 'sleep', updatedAt: 1 }, 'en', 0, 'orca').includes('9999 working'))
    assert.ok(statusText({ status: 'ok', working: 9999, waiting: 0, capped: true, animation: 'sleep', updatedAt: 1 }, 'en', 0, 'orca').includes('9999+ working'))
  })
})

describe('what the reader keeps', () => {
  test('only terminalId, state and stateStartedAt of each agent row are kept, and nothing of title, task or session', async () => {
    const agents = [
      { terminalId: 't1', title: 'SECRET-TITLE', agent: 'claude', state: 'blocked', stateStartedAt: NOW - 60_000, sessionId: 'SECRET-SESSION', task: { title: 'SECRET-TASK' } },
      { terminalId: null, title: 'SECRET-CHAT', agent: 'codex', state: 'working', stateStartedAt: NOW - 120_000, sessionId: 'SECRET-SESSION-2', task: null }
    ]
    const call = async (method: string) => {
      if (method === 'workspace.list') return { workspaces: [{ id: 'ws-1', kind: 'folder', name: 'Room', hostId: null, path: '/x', branch: null }], truncated: false }
      if (method === 'agents.list') return { agents }
      throw new Error(method)
    }
    const read = createReader({ call: call as never, isLocal: (r: { hostId: string | null }) => r.hostId === null })
    assert.deepEqual(await read(null), { working: 1, waiting: 1, capped: false })
    const kept = read.kept()
    assert.deepEqual(kept, [
      {
        workspaceId: 'ws-1',
        agents: [
          { terminalId: 't1', state: 'blocked', stateStartedAt: NOW - 60_000 },
          { terminalId: null, state: 'working', stateStartedAt: NOW - 120_000 }
        ]
      }
    ])
    assert.ok(!JSON.stringify(kept).includes('SECRET'), 'no title, task or session in what is kept')
    assert.equal(tooltipText('ok', read.roster(), 'en', NOW), 'Waiting for you: Room 1 min | Working: Room 2 min')
  })
})

// The languages: every table entry has every key, the tag mapping follows Orca's matching, plurals and the
// length limits hold in every language. Synthetic data only.
import { assert, describe, test } from 'orca/testing'
import { catTrack, makeState, statusText, tooltipText } from './busy-logic.js'
import { LOCALES, TABLE, localeFor, pluralForm } from './i18n.js'

const KEYS = Object.keys(TABLE.en).sort()

describe('localeFor, as Orca matches languages', () => {
  test('"und" (no language) is English and does not throw', () => {
    assert.equal(localeFor('und'), 'en')
  })

  test('a modifier after "@" is split off as Orca does; the modifier itself is not trimmed', () => {
    assert.equal(localeFor('zh@ hant'), 'zh', 'the space before "hant" is not a script, and the tag does not throw')
    assert.equal(localeFor('zh@hant'), 'zh-Hant')
    assert.equal(localeFor('de@collation=phonebook'), 'de')
  })

  test('the Portuguese "unreadable" text says the plugin tries again by itself', () => {
    assert.equal(TABLE.pt.tipUnreadable, 'Não foi possível ler. O plugin tenta de novo sozinho.')
  })
})

describe('the table', () => {
  test('one entry per Orca language, in Orca\u2019s order, and every entry has the same keys', () => {
    assert.deepEqual(LOCALES, ['en', 'zh', 'zh-Hant', 'ko', 'ja', 'es', 'fr', 'pt', 'ru', 'tr', 'de'])
    assert.deepEqual(Object.keys(TABLE).sort(), [...LOCALES].sort())
    for (const locale of LOCALES) assert.deepEqual(Object.keys(TABLE[locale]).sort(), KEYS, locale)
  })

  test('no language falls back to English by accident: every text other than the plain English ones differs from English', () => {
    // Words that must be each language's own. Templates (durOne, durHm) and separators are checked for placeholders below.
    // Units are not in it: "min" and "h" are the abbreviations in several of these languages too.
    const words = ['more', 'under', 'count', 'loading', 'unreadable', 'tipLoading', 'tipUnreadable', 'tipNone', 'waitLabel', 'workLabel']
    for (const locale of LOCALES) {
      if (locale === 'en') continue
      for (const key of words) {
        assert.notEqual(JSON.stringify(TABLE[locale][key]), JSON.stringify(TABLE.en[key]), `${locale}.${key} is English`)
      }
      assert.ok(TABLE[locale].durOne.includes('{n}') && TABLE[locale].durOne.includes('{u}'), `${locale}.durOne`)
      assert.ok(['{h}', '{hu}', '{m}', '{mu}'].every((p) => TABLE[locale].durHm.includes(p)), `${locale}.durHm`)
      assert.ok(TABLE[locale].more.includes('{n}'), `${locale}.more`)
    }
  })

  test('the count words are Orca\u2019s terms where Orca has them (de in Arbeit / wartend, ru в работе / ожидание, tr çalışıyor / bekliyor)', () => {
    assert.equal(TABLE.de.count, '{n} in Arbeit · {m} wartend')
    assert.equal(TABLE.ru.count, '{n} в работе · {m} в ожидании')
    assert.equal(TABLE.tr.count, '{n} çalışıyor · {m} bekliyor')
    assert.equal(TABLE['zh-Hant'].count, '{n} 個工作中・{m} 個等你')
  })
})

describe('computer language to Busy Pets language (Orca\u2019s matching)', () => {
  test('the mapping table', () => {
    const cases: [string | undefined, string][] = [
      ['zh', 'zh'],
      ['zh-CN', 'zh'],
      ['zh-Hans-TW', 'zh'],
      ['zh-Hant', 'zh-Hant'],
      ['zh-TW', 'zh-Hant'],
      ['zh-HK', 'zh-Hant'],
      ['zh-MO', 'zh-Hant'],
      ['zh-SG', 'zh'],
      ['pt-PT', 'pt'],
      ['pt-BR', 'pt'],
      ['de-AT', 'de'],
      ['es-419', 'es'],
      ['en-GB', 'en'],
      ['nl', 'en'],
      ['', 'en'],
      ['garbage!!', 'en'],
      ['C', 'en'],
      ['POSIX', 'en'],
      [undefined, 'en'],
      ['ja-JP', 'ja'],
      ['ko_KR.UTF-8', 'ko'],
      ['ru', 'ru'],
      ['tr-TR', 'tr'],
      ['fr-CA', 'fr'],
      ['zh-Latn', 'en']
    ]
    for (const [tag, want] of cases) assert.equal(localeFor(tag), want, `tag ${JSON.stringify(tag)}`)
  })

  test('Chinese without a script or region is Simplified, as in Orca; Hant or TW, HK or MO is Traditional', () => {
    assert.equal(localeFor('zh'), 'zh')
    assert.equal(localeFor('zh-Hans'), 'zh')
    assert.equal(localeFor('zh-Hant-HK'), 'zh-Hant')
  })
})

describe('plural forms', () => {
  test('Russian: one, few, many, other as Intl.PluralRules gives them, for 0, 1, 2, 5 and 21', () => {
    const minute = TABLE.ru.minute
    const forms = [0, 1, 2, 5, 21].map((n) => `${n} ${pluralForm(minute, n, 'ru')}`)
    assert.deepEqual(forms, ['0 минут', '1 минута', '2 минуты', '5 минут', '21 минута'])
    assert.equal(pluralForm(TABLE.ru.hour, 1, 'ru'), 'час')
    assert.equal(pluralForm(TABLE.ru.hour, 3, 'ru'), 'часа')
    assert.equal(pluralForm(TABLE.ru.hour, 11, 'ru'), 'часов')
  })

  test('English and the other languages have one unit form', () => {
    assert.equal(pluralForm(TABLE.en.minute, 1, 'en'), 'min')
    assert.equal(pluralForm(TABLE.en.minute, 5, 'en'), 'min')
    assert.equal(pluralForm(TABLE.zh.minute, 5, 'zh'), '分')
  })
})

describe('length limits in every language', () => {
  const big = { working: 9999, waiting: 9999 }
  for (const locale of LOCALES) {
    test(`${locale}: status bar text at 9999+ with every pet and position is at most 64 UTF-16 units, and the same width across pets of one kind`, () => {
      const pets = ['orca', 'fish', 'cat', 'deer', 'sheep']
      const lengthsByKind: Record<string, Set<number>> = { sea: new Set(), land: new Set() }
      for (const pet of pets) {
        for (let p = 0; p < 12; p++) {
          for (const capped of [true, false]) {
            const text = statusText(makeState({ ...big, capped }, 1), locale, p, pet)
            assert.ok(text.length <= 64, `${locale} ${pet} ${p} capped=${capped}: ${text.length}`)
          }
        }
      }
      // Equal width across pets within each language: the same text length for every pet of one kind.
      for (const pet of pets) {
        const kind = pet === 'orca' || pet === 'fish' ? 'sea' : 'land'
        lengthsByKind[kind].add(statusText(makeState({ working: 5, waiting: 0, capped: false }, 1), locale, 0, pet).length)
      }
      assert.equal(lengthsByKind.sea.size, 1, `${locale} sea`)
      assert.equal(lengthsByKind.land.size, 1, `${locale} land`)
      assert.ok(catTrack(0, 'cat').length === 25 && catTrack(0, 'orca').length === 13)
    })

    test(`${locale}: hover text is at most 256 UTF-16 units with 60 agents, long names and emoji names`, () => {
      const roster = Array.from({ length: 60 }, (_, i) => ({
        workspaceId: `w${i}`,
        name: i % 3 === 0 ? `🧑‍💻 ${'長'.repeat(60)} ${i}` : `workspace-with-a-long-name-${i}`,
        group: i % 2 === 0 ? ('waiting' as const) : ('working' as const),
        startedAt: Date.UTC(2026, 11, 28, 12, 0, 0) - (i + 1) * 60_000 * 7
      }))
      const text = tooltipText('ok', roster, locale, Date.UTC(2026, 11, 28, 12, 0, 0))
      assert.ok(text.length <= 256, `${locale}: ${text.length}`)
      assert.ok(text.length > 0)
    })
  }
})

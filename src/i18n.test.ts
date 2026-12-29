// The languages: every table entry has every key, the tag mapping follows Orca's matching, and the length
// limits hold in every language. Synthetic data only.
import { assert, describe, test } from 'orca/testing'
import { makeState } from './counts.js'
import { TIP_MAX, petTrack, statusText, trackCells, tooltipText } from './track.js'
import { ACTIONS, LOCALES, TABLE, localeFor } from './i18n.js'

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
    // Words that must be each language's own (the hover labels are Orca's words or the owner's, never English by accident).
    const words = ['count', 'loading', 'unreadable', 'tipLoading', 'tipUnreadable', 'tipWait', 'tipWork', 'tipDone']
    for (const locale of LOCALES) {
      if (locale === 'en') continue
      for (const key of words) {
        assert.notEqual(JSON.stringify(TABLE[locale][key]), JSON.stringify(TABLE.en[key]), `${locale}.${key} is English`)
      }
      for (const key of ['tipWait', 'tipWork', 'tipDone']) assert.ok(TABLE[locale][key].includes('{n}'), `${locale}.${key}`)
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

describe('length limits in every language', () => {
  const big = { working: 9999, waiting: 9999 }
  for (const locale of LOCALES) {
    test(`${locale}: status bar text at 9999+ with every pet and position is at most 64 UTF-16 units, and the same width for every pet`, () => {
      const pets = ['orca', 'sauropod']
      const lengths = new Set<number>()
      for (const pet of pets) {
        for (let p = 0; p < trackCells(5); p++) {
          for (const capped of [true, false]) {
            const text = statusText(makeState({ ...big, capped }, 1), locale, p, pet)
            assert.ok(text.length <= 64, `${locale} ${pet} ${p} capped=${capped}: ${text.length}`)
          }
        }
        lengths.add(statusText(makeState({ working: 5, waiting: 0, capped: false }, 1), locale, 0, pet).length)
      }
      // Equal width across pets: the same text length for every pet.
      assert.equal(lengths.size, 1, locale)
      assert.equal(petTrack(0, 'sauropod').length, petTrack(0, 'orca').length)
    })

    test(`${locale}: the hover text at 9999+ with every count capped is at most 256 units, and has all three counts in order`, () => {
      const state = { status: 'ok', working: 99999, waiting: 99999, done: 99999, capped: true, animation: 'sprint', updatedAt: 1 }
      const text = tooltipText(state, locale)
      assert.equal(ACTIONS[locale].length, 2)
      for (const action of ACTIONS[locale]) {
        assert.ok(action && [text, action].join(' · ').length <= TIP_MAX, locale)
      }
      assert.ok(text.length <= TIP_MAX, `${locale}: ${text.length}`)
      assert.equal(text.split('9999+').length - 1, 3, locale)
      assert.ok(text.indexOf(TABLE[locale].tipWait.split('{n}')[0]) < text.indexOf(TABLE[locale].tipWork.split('{n}')[0]), locale)
    })
  }
})

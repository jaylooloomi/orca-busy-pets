// The pet track and the status bar text: tiers, the track, the pet step, the bar text in every language. Synthetic data only.
import { assert, describe, test } from 'orca/testing'
import { effectiveState, makeState } from './counts.js'
import { PET_STEP_MS, TIMING } from './timing.js'
import { TRACK_WAVES, WAVE, petStarts, petsFor, petStepMs, petTrack, nextPetPosition, statusText, toneFor, trackCells } from './track.js'
import { DEFAULT_PET, PETS } from './pets.js'

/** The default pet's emoji: these rules are the same for every pet (pets.test.ts). */
const PET = PETS[DEFAULT_PET].emoji

describe('loading is not an error (review L2)', () => {
  test('before the first reading the status bar says loading, neutral, not unable to read', () => {
    const loading = { status: 'loading', working: 0, waiting: 0, done: 0, capped: false, animation: 'sleep', updatedAt: null }
    assert.equal(statusText(loading), 'Busy Pets: loading…')
    assert.equal(statusText(loading, 'zh-Hant'), '忙碌小寵物：讀取中…')
    assert.equal(toneFor(loading), 'neutral')
  })

  test('a stale reading is not loading: it is unable to read', () => {
    const now = 1_000_000
    const loading = { status: 'loading', working: 0, waiting: 0, done: 0, capped: false, animation: 'sleep', updatedAt: null }
    assert.equal(effectiveState(loading, now).status, 'loading')
  })
})

describe('status text locale', () => {
  test('Traditional Chinese text for zh-Hant', () => {
    const state = makeState({ working: 2, waiting: 0, done: 0, capped: false }, 1)
    assert.equal(statusText(state, 'zh-Hant'), '🐋∿∿∿∿∿∿∿∿∿∿∿ 2 個工作中・0 個等你')
    assert.equal(statusText(makeState(null, 1), 'zh-Hant'), '忙碌小寵物：無法讀取')
  })
})

describe('status bar pet: text', () => {
  const petsIn = (text: string) => [...text].filter((c) => c === PET).length
  const ok = (working: number, waiting: number, done: 0, capped = false) => makeState({ working, waiting, done: 0, capped }, 1)

  test('the track is twelve cells with one pet: one pet (U+1F40B by default, one code point, no variation selector) and "∿" in the rest', () => {
    assert.equal(PET.codePointAt(0), 0x1f40b)
    assert.equal([...PET].length, 1)
    assert.equal(trackCells(1), 12)
    for (let p = 0; p < trackCells(1); p++) {
      const track = petTrack(p)
      assert.equal([...track].length, 12, `cells at ${p}`)
      assert.equal(petsIn(track), 1)
      assert.equal([...track][p], PET)
      assert.equal(track.includes('\uFE0F'), false)
      assert.equal(track.includes(' '), false, 'a space would collapse in the status bar')
    }
  })

  test('the track has pets + waves cells for each pet count: 12, 14, 15, 16 and 20 cells, with that many pets', () => {
    assert.deepEqual(TRACK_WAVES, { 1: 11, 2: 12, 3: 12, 4: 12, 5: 15 })
    assert.deepEqual([1, 2, 3, 4, 5].map(trackCells), [12, 14, 15, 16, 20])
    for (const pets of [1, 2, 3, 4, 5]) {
      for (let p = 0; p < trackCells(pets); p++) {
        const track = petTrack(p, DEFAULT_PET, pets)
        assert.equal([...track].length, trackCells(pets), `${pets} pets at ${p}: cells`)
        assert.equal(petsIn(track), pets, `${pets} pets at ${p}: pets`)
        assert.equal(track.replaceAll(PET, '').length, trackCells(pets) - pets, `${pets} pets at ${p}: the rest is "∿"`)
        assert.ok(/^[∿🐋]+$/u.test(track), `${pets} pets at ${p}: only "∿" and the pet`)
        // Each pet is two UTF-16 units and each "∿" one: the same width as the cells and pets in the bar.
        assert.equal(track.length, trackCells(pets) + pets, `${pets} pets at ${p}: UTF-16 units`)
      }
    }
  })

  test('the wave is U+223F SINE WAVE, one UTF-16 unit, and Orca\'s display-text cleaning keeps it (a math symbol, not a control, format or separator)', () => {
    assert.equal(WAVE, '\u223F')
    assert.equal(WAVE.length, 1)
    assert.equal(WAVE.includes('~'), false)
    assert.ok(/\p{Sm}/u.test(WAVE), 'category Sm')
    // Orca's stripUnsafeDisplayCharacters (shared/text/display-text-safety.js) removes these categories only.
    const orcaUnsafe = /(?![\u200c\u200d])[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/gu
    assert.equal(WAVE.replace(orcaUnsafe, ''), WAVE)
    assert.equal(petTrack(0, DEFAULT_PET, 1), `${PET}${WAVE.repeat(11)}`)
  })

  test('the tiers by working count: 0 to 9 is one pet, 10 to 49 two, 50 to 100 three, 101 to 500 four, over 500 five', () => {
    const pairs: [number, number][] = [
      [0, 1], [1, 1], [9, 1], [10, 2], [11, 2], [49, 2], [50, 3], [51, 3], [99, 3], [100, 3],
      [101, 4], [499, 4], [500, 4], [501, 5], [9998, 5], [9999, 5], [10 ** 6, 5]
    ]
    for (const [working, pets] of pairs) assert.equal(petsFor(working), pets, `working ${working}`)
    // The same at the text: each boundary's bar shows its tier's pets, and waiting does not change them.
    for (const [working, pets] of pairs) {
      const text = statusText(makeState({ working, waiting: 7, done: 0, capped: false }, 1))
      assert.equal([...text].filter((c) => c === PET).length, pets, `text at working ${working}`)
    }
  })

  test('the pets are evenly spaced on the track, as the simulation has them: whole-cell gaps for every pet count', () => {
    assert.deepEqual(petStarts(1), [0])
    assert.deepEqual(petStarts(2), [0, 7])
    assert.deepEqual(petStarts(3), [0, 5, 10])
    assert.deepEqual(petStarts(4), [0, 4, 8, 12])
    assert.deepEqual(petStarts(5), [0, 4, 8, 12, 16])
    assert.deepEqual(petTrack(0, DEFAULT_PET, 2), `${PET}∿∿∿∿∿∿${PET}∿∿∿∿∿∿`)
    assert.deepEqual(petTrack(0, DEFAULT_PET, 5), `${PET}∿∿∿${PET}∿∿∿${PET}∿∿∿${PET}∿∿∿${PET}∿∿∿`)
    for (const pets of [2, 3, 4, 5]) {
      const len = trackCells(pets)
      const gap = len / pets
      for (let p = 0; p < len; p++) {
        const at = [...petTrack(p, DEFAULT_PET, pets)].flatMap((c, i) => (c === PET ? [i] : []))
        // Consecutive pets, round the ring (the last to the first): the same gap every time.
        const steps = at.map((cell, i) => (at[(i + 1) % at.length] - cell + len) % len)
        assert.deepEqual(steps, Array(pets).fill(gap), `${pets} pets at ${p}`)
      }
    }
  })

  test('the pets wrap round the whole track: a pet at cell 0 goes to the last cell, and every pet moves one cell a step', () => {
    for (const pets of [1, 2, 3, 4, 5]) {
      const len = trackCells(pets)
      const cellsOf = (p: number) => [...petTrack(p, DEFAULT_PET, pets)].flatMap((c, i) => (c === PET ? [i] : []))
      // The first step from 0 puts the pet at cell 0 into the last cell (wrapping), and the others move left too.
      const first = cellsOf(0)
      const next = cellsOf(nextPetPosition(0, DEFAULT_PET, pets))
      assert.deepEqual(next, first.map((c) => (c - 1 + len) % len).sort((a, b) => a - b), `${pets} pets: one cell left, wrapping`)
      assert.ok(next.includes(len - 1), `${pets} pets: a pet from cell 0 is in the last cell`)
      // A full lap: the position returns to 0 after exactly `len` steps, and the track is the same as at the start.
      let position = 0
      const seen = [0]
      for (let i = 0; i < len; i++) {
        position = nextPetPosition(position, DEFAULT_PET, pets)
        seen.push(position)
      }
      assert.equal(position, 0, `${pets} pets: back at 0 after ${len} steps`)
      assert.deepEqual(seen.slice(0, len), Array.from({ length: len }, (_, i) => (len - i) % len), `${pets} pets: lap order`)
      assert.equal(petTrack(position, DEFAULT_PET, pets), petTrack(0, DEFAULT_PET, pets))
    }
  })

  test('a tier change mid-lap keeps the place: the new track is drawn at the same position, then one cell on', () => {
    // Up: one pet (12 cells) at position 5 becomes three pets (15 cells) at the same position. The pets are at
    // 5, 10 and 0 on the new track, and the text of that very call shows them.
    assert.equal(petTrack(5, DEFAULT_PET, 1), `${'∿'.repeat(5)}${PET}${'∿'.repeat(6)}`)
    const threeAt5 = `${PET}${'∿'.repeat(4)}${PET}${'∿'.repeat(4)}${PET}${'∿'.repeat(4)}`
    assert.equal(petTrack(5, DEFAULT_PET, 3), threeAt5)
    assert.equal(statusText(ok(60, 0), 'en', 5), `${threeAt5} 60 working · 0 waiting`)
    // The next step, still three pets: the place is 4, so the pets are at 4, 9 and 14.
    assert.equal(nextPetPosition(5, DEFAULT_PET, 3), 4)
    assert.equal(petTrack(4, DEFAULT_PET, 3), `${'∿'.repeat(4)}${PET}${'∿'.repeat(4)}${PET}${'∿'.repeat(4)}${PET}`)
    // Down: five pets (20 cells) at position 7, then two pets (14 cells). The place is kept as 7, so the pets are
    // at 7 and 0 on the new track; the text of that call shows them, and the next step is 6.
    assert.equal(petTrack(7, DEFAULT_PET, 5).length, 25)
    assert.equal(petTrack(7, DEFAULT_PET, 2), `${PET}${'∿'.repeat(6)}${PET}${'∿'.repeat(6)}`)
    assert.equal(statusText(ok(5, 0), 'en', 7), `${'∿'.repeat(7)}${PET}${'∿'.repeat(4)} 5 working · 0 waiting`)
    assert.equal(nextPetPosition(7, DEFAULT_PET, 2), 6)
    // The place is a cell of whichever track is drawn: 19 is 5 on a track of 14 cells.
    assert.equal(petTrack(19, DEFAULT_PET, 2), petTrack(5, DEFAULT_PET, 2))
  })

  test('ok text in both languages, at the start and in the middle of the track', () => {
    assert.equal(statusText(ok(2, 0)), '🐋∿∿∿∿∿∿∿∿∿∿∿ 2 working · 0 waiting')
    assert.equal(statusText(ok(2, 0), 'zh-Hant'), '🐋∿∿∿∿∿∿∿∿∿∿∿ 2 個工作中・0 個等你')
    assert.equal(statusText(ok(0, 1), 'zh-Hant', 3), '∿∿∿🐋∿∿∿∿∿∿∿∿ 0 個工作中・1 個等你')
    assert.equal(statusText(ok(0, 1), 'en', 11), '∿∿∿∿∿∿∿∿∿∿∿🐋 0 working · 1 waiting')
  })

  test('every state in both languages is at most 64 characters, even with large capped counts', () => {
    const states = {
      loading: { status: 'loading', working: 0, waiting: 0, done: 0, capped: false, animation: 'sleep', updatedAt: null },
      error: makeState(null, 1),
      sleep: ok(0, 0),
      walk: ok(1, 0),
      trot: ok(3, 0),
      sprint: ok(6, 0),
      waiting: ok(0, 2),
      capped: ok(50, 50, true),
      // Counts above 9999 show as "9999+", so the largest working count is in the five-pet tier.
      huge: ok(10 ** 14 - 1, 10 ** 14 - 1, true)
    }
    for (const locale of ['en', 'zh-Hant']) {
      for (const [name, state] of Object.entries(states)) {
        for (let p = 0; p < trackCells(5); p++) {
          const text = statusText(state, locale, p)
          assert.ok([...text].length <= 64, `${locale} ${name} at ${p}: ${[...text].length} characters`)
          assert.ok(text.length <= 64, `${locale} ${name} at ${p}: ${text.length} UTF-16 units`)
        }
      }
    }
  })

  test('loading and unreadable texts are unchanged and have no pet', () => {
    const loading = { status: 'loading', working: 0, waiting: 0, done: 0, capped: false, animation: 'sleep', updatedAt: null }
    assert.equal(statusText(loading), 'Busy Pets: loading…')
    assert.equal(statusText(makeState(null, 1)), 'Busy Pets: unable to read')
    assert.equal(petsIn(statusText(loading, 'zh-Hant', 2)), 0)
    assert.equal(petsIn(statusText(makeState(null, 1), 'en', 2)), 0)
  })
})

describe('status bar pet: speed and stillness', () => {
  test('five speeds from 1000 to 250 ms (250 ms is the ceiling)', () => {
    assert.deepEqual(PET_STEP_MS, { walk: 1000, trot: 750, run: 500, dash: 350, sprint: 250 })
    const now = 1_000_000
    assert.equal(petStepMs(makeState({ working: 1, waiting: 0, done: 0, capped: false }, now), now), 1000)
    assert.equal(petStepMs(makeState({ working: 10, waiting: 0, done: 0, capped: false }, now), now), 500)
    assert.equal(petStepMs(makeState({ working: 20, waiting: 0, done: 0, capped: false }, now), now), 250)
    assert.equal(petStepMs(makeState({ working: 20, waiting: 9, done: 0, capped: false }, now), now), 250, 'waiting does not change the speed')
  })

  test('asleep: nobody working, with or without people waiting, is still', () => {
    const now = 1_000_000
    assert.equal(petStepMs(makeState({ working: 0, waiting: 0, done: 0, capped: false }, now), now), null)
    assert.equal(petStepMs(makeState({ working: 0, waiting: 2, done: 0, capped: false }, now), now), null)
  })

  test('loading, unreadable and stale readings are still', () => {
    const now = 1_000_000
    const loading = { status: 'loading', working: 0, waiting: 0, done: 0, capped: false, animation: 'sleep', updatedAt: null }
    assert.equal(petStepMs(loading, now), null)
    assert.equal(petStepMs(makeState(null, now), now), null)
    const busy = { working: 20, waiting: 0, done: 0, capped: false }
    assert.equal(petStepMs(makeState(busy, now - TIMING.staleAfterMs - 1), now), null, 'a stale reading stops the pet')
    assert.equal(petStepMs(makeState(busy, now - 1000), now), 250, 'a fresh reading moves it')
  })

  test('the pet moves right to left and wraps from the first cell to the last', () => {
    const seen = [0]
    for (let i = 0; i < 7; i++) seen.push(nextPetPosition(seen[seen.length - 1]))
    assert.deepEqual(seen, [0, 11, 10, 9, 8, 7, 6, 5])
  })
})

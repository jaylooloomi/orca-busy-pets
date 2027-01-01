// Checks the demo's track rules (site/index.html, #track-rules) against the plugin's own code (src/track.js,
// src/timing.js, src/counts.js and src/pets.js). Run from the repository root: node --test site/tests/track.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import * as track from '../../src/track.js'
import * as timing from '../../src/timing.js'
import * as counts from '../../src/counts.js'
import { PETS as PLUGIN_PETS, nextPet } from '../../src/pets.js'

const here = dirname(fileURLToPath(import.meta.url))
const html = readFileSync(join(here, '..', 'index.html'), 'utf8')
const m = html.match(/<script id="track-rules">([\s\S]*?)<\/script>/)
assert.ok(m, 'the page has a #track-rules script')
const demo = new Function(`${m[1]}\nreturn { PETS, PET_ORDER, nextPet, WAVE, petsFor, animationFor, stepMsFor, catTrack, nextPosition, petStarts, trackCells };`)()

const petIds = Object.keys(PLUGIN_PETS)

// The owner's tiers: 0-9 one pet, 10-49 two, 50-100 three, 101-500 four, over 500 five.
test("pet tiers match the owner's table for every count", () => {
  for (let n = 0; n <= 1000; n++) {
    const want = n > 500 ? 5 : n > 100 ? 4 : n >= 50 ? 3 : n >= 10 ? 2 : 1
    assert.equal(demo.petsFor(n), want, `working ${n}`)
  }
  assert.equal(demo.petsFor(9), 1)
  assert.equal(demo.petsFor(10), 2)
  assert.equal(demo.petsFor(49), 2)
  assert.equal(demo.petsFor(50), 3)
  assert.equal(demo.petsFor(100), 3)
  assert.equal(demo.petsFor(101), 4)
  assert.equal(demo.petsFor(500), 4)
  assert.equal(demo.petsFor(501), 5)
})

test('pet tiers match the plugin (src/track.js) for every count', () => {
  for (let n = 0; n <= 1000; n++) assert.equal(demo.petsFor(n), track.petsFor(n), `working ${n}`)
})

test('speed buckets match the plugin', () => {
  for (let n = 0; n <= 1000; n++) {
    const plugin = timing.PET_STEP_MS[counts.animationFor(n)] ?? null
    assert.equal(demo.stepMsFor(n), plugin, `working ${n}`)
  }
  assert.equal(demo.stepMsFor(0), null, 'still at 0')
  assert.equal(demo.stepMsFor(2), 1000)
  assert.equal(demo.stepMsFor(5), 750)
  assert.equal(demo.stepMsFor(10), 500)
  assert.equal(demo.stepMsFor(15), 350)
  assert.equal(demo.stepMsFor(19), 350)
  assert.equal(demo.stepMsFor(20), 250)
})

test('pet order, switching, pets and wave glyph match the plugin', () => {
  assert.equal(demo.WAVE, track.WAVE)
  assert.deepEqual(Object.keys(demo.PETS).sort(), [...petIds].sort())
  assert.deepEqual(demo.PET_ORDER, petIds)
  for (const id of petIds) {
    assert.equal(demo.PETS[id].emoji, PLUGIN_PETS[id].emoji)
    assert.equal(demo.PETS[id].barStep, PLUGIN_PETS[id].barStep)
    assert.equal(demo.nextPet(id), nextPet(id), id)
  }
})

test('track layout matches the plugin for 1 to 5 pets, every position, all pets', () => {
  for (const pets of [1, 2, 3, 4, 5]) {
    assert.equal(demo.trackCells(pets), track.trackCells(pets))
    assert.deepEqual(demo.petStarts(pets), track.petStarts(pets))
    const len = track.trackCells(pets)
    for (const pet of petIds) {
      for (let pos = -len; pos < 3 * len; pos++) {
        assert.equal(demo.catTrack(pos, pet, pets), track.petTrack(pos, pet, pets), `${pet} pets ${pets} pos ${pos}`)
      }
    }
  }
})

test('stepping moves the same way as the plugin, wrapping at the track length', () => {
  for (const pets of [1, 2, 3, 4, 5]) {
    for (const pet of petIds) {
      let a = 0
      let b = 0
      for (let i = 0; i < 100; i++) {
        a = demo.nextPosition(a, pet, pets)
        b = track.nextPetPosition(b, pet, pets)
        assert.equal(a, b)
      }
    }
  }
})

test('each pet appears once per pet slot and the track length is pets + waves', () => {
  for (const pets of [1, 2, 3, 4, 5]) {
    const t = demo.catTrack(0, 'orca', pets)
    const count = [...t].filter((c) => c === demo.PETS.orca.emoji).length
    assert.equal(count, pets)
    assert.equal([...t].length, demo.trackCells(pets))
  }
})

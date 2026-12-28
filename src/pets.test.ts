// The pet table, and the choice of pet in the worker: the status bar and every open panel follow it, no
// read is made for it, and the speeds are the same for every pet. Synthetic data only.
import { assert, describe, mockHost, mountWorker, test } from 'orca/testing'
import * as main from './worker'
import { ANIMATIONS, CAT_STEP_MS, TEXT, TIMING, TRACK_CELLS, catTrack, makeState, nextCatPosition, statusText } from './busy-logic.js'
import { DEFAULT_PET, PETS, isPet, petFor } from './pets.js'
import { createFleet, pane, type WorkspaceSpec } from './test-fixtures'

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const A: WorkspaceSpec = { raw: 'raw-a', identityKey: 'key-a' }
const WHALE = '\u{1F40B}'
type Bar = { id: string; text: string; tone?: string }

describe('pet table', () => {
  test('the default is the cat, and an unknown or missing id falls back to it', () => {
    assert.equal(DEFAULT_PET, 'cat')
    for (const id of ['dragon', '', null, undefined, 7, {}, 'constructor', '__proto__', 'Orca']) {
      assert.equal(isPet(id), false, String(id))
      assert.equal(petFor(id).id, 'cat', String(id))
    }
    assert.equal(petFor('orca').id, 'orca')
  })

  test('every pet has a name and a word for every animation in every language, a head position and a one-character emoji', () => {
    for (const [id, pet] of Object.entries(PETS)) {
      assert.equal(pet.id, id)
      assert.equal([...pet.emoji].length, 1, `${id}: emoji`)
      assert.ok(pet.barStep === 1 || pet.barStep === -1, `${id}: barStep`)
      assert.deepEqual(Object.keys(pet.headX).sort(), Object.keys(ANIMATIONS).sort())
      for (const locale of Object.keys(TEXT) as (keyof typeof TEXT)[]) {
        assert.ok(pet.name[locale], `${id}: name in ${locale}`)
        for (const anim of Object.keys(ANIMATIONS) as (keyof typeof ANIMATIONS)[]) assert.ok(pet.words[locale][anim], `${id}: ${anim} in ${locale}`)
      }
    }
  })

  test('the words of both pets are the approved ones', () => {
    assert.deepEqual(Object.values(PETS.cat.words.en), ['Sleeping', 'Walking', 'Trotting', 'Sprinting'])
    assert.deepEqual(Object.values(PETS.cat.words['zh-TW']), ['睡覺', '散步', '小跑', '衝刺'])
    assert.deepEqual(Object.values(PETS.orca.words.en), ['Sleeping', 'Swimming', 'Swimming fast', 'Dashing'])
    assert.deepEqual(Object.values(PETS.orca.words['zh-TW']), ['睡覺', '慢游', '快游', '衝刺'])
  })
})

describe('status bar text per pet', () => {
  const ok = (working: number, waiting: number, capped = false) => makeState({ working, waiting, capped }, 1)

  test('the orca is U+1F40B on the same track, in both languages; an unknown pet is the cat', () => {
    assert.equal(statusText(ok(2, 0), 'en', 0, 'orca'), '🐋····· 2 working · 0 waiting')
    assert.equal(statusText(ok(0, 1), 'zh-TW', 3, 'orca'), '···🐋·· 0 個工作中・1 個等你')
    assert.equal(statusText(ok(2, 0), 'en', 0, 'dragon'), '🐈····· 2 working · 0 waiting')
  })

  test('both face left on Windows, so both move right to left and wrap', () => {
    for (const id of Object.keys(PETS)) {
      const seen = [0]
      for (let i = 0; i < 7; i++) seen.push(nextCatPosition(seen[seen.length - 1], id))
      assert.deepEqual(seen, [0, 5, 4, 3, 2, 1, 0, 5], id)
    }
  })

  test('six cells and at most 64 characters for every pet, place and language', () => {
    for (const id of Object.keys(PETS)) {
      for (let p = 0; p < TRACK_CELLS; p++) {
        assert.equal([...catTrack(p, id)].length, TRACK_CELLS)
        for (const locale of ['en', 'zh-TW']) assert.ok(statusText(ok(10 ** 15, 10 ** 15, true), locale, p, id).length <= 64)
      }
    }
  })
})

/** A worker on a fake Orca with `working` and `blocked` agents. No timed re-read, so every call is the test's own. */
async function start(working: number, blocked = 0, system = 'en-US', bar?: (params: unknown) => unknown) {
  const saved = { ...TIMING }
  Object.assign(TIMING, { activeReconcileMs: 60_000, idleReconcileMs: 60_000 })
  const fleet = createFleet([A], { 'raw-a': 'active' })
  fleet.setAgents('raw-a', [
    ...Array.from({ length: working }, (_, i) => pane(`w${i}`, 'working')),
    ...Array.from({ length: blocked }, (_, i) => pane(`b${i}`, 'blocked'))
  ])
  const host = mockHost({ results: { ...fleet.results, ...(bar ? { 'statusBar.update': bar } : {}) } as never })
  const worker = await mountWorker(
    { default: (orca) => main.activateWith(orca, { systemLocale: () => system }), deactivate: main.deactivate },
    { host }
  )
  const bars = () => host.callsOf('statusBar.update') as Bar[]
  const posts = () => worker.posts.filter((p) => p.event === 'busy.changed').map((p) => p.payload as Record<string, unknown>)
  const close = async () => {
    try {
      await worker.deactivate()
    } finally {
      Object.assign(TIMING, saved)
    }
  }
  for (let i = 0; i < 200 && posts().at(-1)?.status !== 'ok'; i++) await wait(10)
  return { host, worker, bars, posts, close, reads: () => host.callsOf('workspace.list').length + host.callsOf('agents.list').length }
}

test('a new worker (restart) knows no choice: the cat in the status bar, pet null for the panel', async () => {
  const s = await start(0, 1)
  try {
    assert.equal(s.bars().at(-1)?.text, '🐈····· 0 working · 1 waiting')
    assert.equal(s.posts().at(-1)?.pet, null)
    assert.equal(((await s.worker.request('busy.state')) as { pet: unknown }).pet, null)
  } finally {
    await s.close()
  }
})

test('choosing the orca changes the status bar and tells every panel at once, with the same reading and no new read', async () => {
  const s = await start(0, 1)
  try {
    const before = s.posts().at(-1)
    const reads = s.reads()
    assert.deepEqual(await s.worker.request('busy.pet', { pet: 'orca' }), { pet: 'orca' })
    await wait(20)
    assert.equal(s.bars().at(-1)?.text, '🐋····· 0 working · 1 waiting')
    assert.equal(s.bars().at(-1)?.tone, 'warning', 'someone waits: the warning tone stays')
    assert.deepEqual(s.posts().at(-1), { ...before, pet: 'orca' })
    assert.equal(s.reads(), reads)
    // The same choice again changes nothing, so two open panels cannot answer each other for ever.
    const counts = [s.posts().length, s.bars().length]
    await s.worker.request('busy.pet', { pet: 'orca' })
    await wait(20)
    assert.deepEqual([s.posts().length, s.bars().length], counts)
    await s.worker.request('busy.pet', { pet: 'cat' })
    await wait(20)
    assert.equal(s.bars().at(-1)?.text, '🐈····· 0 working · 1 waiting')
  } finally {
    await s.close()
  }
})

test('the orca in Traditional Chinese, and after a language change', async () => {
  const s = await start(0, 1, 'zh-TW')
  try {
    await s.worker.request('busy.pet', { pet: 'orca' })
    await wait(20)
    assert.equal(s.bars().at(-1)?.text, '🐋····· 0 個工作中・1 個等你')
    await s.worker.request('busy.locale', { locale: 'en' })
    await wait(20)
    assert.equal(s.bars().at(-1)?.text, '🐋····· 0 working · 1 waiting')
  } finally {
    await s.close()
  }
})

test('an unknown pet id, or none, is the cat', async () => {
  const s = await start(0, 1)
  try {
    for (const input of [{ pet: 'dragon' }, {}, null, { pet: 3 }]) {
      await s.worker.request('busy.pet', { pet: 'orca' })
      assert.deepEqual(await s.worker.request('busy.pet', input), { pet: 'cat' })
      await wait(20)
      assert.equal(s.bars().at(-1)?.text, '🐈····· 0 working · 1 waiting')
    }
  } finally {
    await s.close()
  }
})

test('the orca swims at the speeds of the cat: 1000, 500 and 250 ms a step, one cell to the left each time', async () => {
  for (const [working, step] of [[1, CAT_STEP_MS.walk], [3, CAT_STEP_MS.trot], [6, CAT_STEP_MS.sprint]]) {
    const log: { t: number; text: string }[] = []
    const s = await start(working, 0, 'en-US', (params) => {
      log.push({ t: Date.now(), text: (params as Bar).text })
      return { ok: true }
    })
    try {
      await s.worker.request('busy.pet', { pet: 'orca' })
      log.length = 0
      await wait(step * 2 + 200)
      assert.ok(log.length >= 2, `${working} working: ${log.length} steps`)
      const cells = log.map((l) => [...l.text].indexOf(WHALE))
      for (let i = 1; i < log.length; i++) {
        const gap = log[i].t - log[i - 1].t
        assert.ok(gap >= step * 0.9 && gap <= step * 1.5, `${working} working: gap ${gap} ms, expected about ${step} ms`)
        assert.equal(cells[i], (cells[i - 1] + TRACK_CELLS - 1) % TRACK_CELLS)
      }
    } finally {
      await s.close()
    }
  }
})

test('a cat frame that lands after the orca was chosen does not bring the cat back', async () => {
  let release: (() => void) | null = null
  const landed: string[] = []
  const s = await start(6, 0, 'en-US', (params) => {
    const p = params as Bar
    const isFrame = p.tone === undefined
    if (!isFrame || release) {
      landed.push(p.text)
      return { ok: true }
    }
    return new Promise((resolve) => {
      release = () => {
        landed.push(p.text)
        resolve({ ok: true })
      }
    })
  })
  try {
    for (let i = 0; i < 100 && !release; i++) await wait(10)
    // The mock answers a request only once no host call is pending, so the frame lands before this settles.
    const chosen = s.worker.request('busy.pet', { pet: 'orca' })
    await wait(20)
    assert.ok(landed.at(-1)?.includes(WHALE), 'the orca is up while the cat frame is still in flight')
    release!()
    await chosen
    await wait(30)
    assert.ok(landed.some((text) => text.includes('🐈')), 'the late cat frame landed')
    assert.ok(landed.at(-1)?.includes(WHALE), landed.at(-1))
  } finally {
    // Never leave the frame unanswered: a failure above would then hang instead of being reported.
    release?.()
    await s.close()
  }
})

// Pressing the status bar item: it switches the pet at once, in every state, and changes nothing else.
// Also the pet table and the manifest that connects the press to the command. Synthetic data only.
import { readFileSync } from 'node:fs'
import { assert, describe, hostError, mockHost, mountWorker, test } from 'orca/testing'
import * as main from './worker'
import { CAT_STEP_MS, TIMING, TRACK_CELLS, catTrack, makeState, nextCatPosition, statusText } from './busy-logic.js'
import { LOCALES } from './i18n.js'
import { DEFAULT_PET, PETS, nextPet } from './pets.js'
import { createFleet, pane, type WorkspaceSpec } from './test-fixtures'

const manifest = JSON.parse(readFileSync(new URL('../orca-plugin.json', import.meta.url), 'utf8'))
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const PRESS = 'busy.switchPet'
const ORCA = '\u{1F40B}'
const FISH = '\u{1F41F}'
const BLOWFISH = '\u{1F421}'
const A: WorkspaceSpec = { raw: 'raw-a', identityKey: 'key-a' }
type Bar = { id: string; text: string; tone?: string; tooltip?: string }
type PetId = keyof typeof PETS
const PET_IDS = Object.keys(PETS) as PetId[]

describe('manifest', () => {
  test('no panel is left: a status bar item whose press runs the one command, and the worker behind it', () => {
    assert.equal(manifest.contributes.panels, undefined)
    assert.equal(manifest.main, 'src/worker.ts')
    assert.deepEqual(manifest.contributes.commands.map((c: { id: string }) => c.id), [PRESS])
    assert.deepEqual(manifest.contributes.statusBarItems.map((i: { id: string; command: string }) => [i.id, i.command]), [['busy', PRESS]])
  })

  test('no capability or event beyond reading workspaces and agents', () => {
    assert.deepEqual(manifest.capabilities, [{ kind: 'workspace:read' }, { kind: 'agent:read' }])
    assert.deepEqual(manifest.contributes.events.map((e: { on: string }) => e.on), ['agent.status.changed', 'workspace.created', 'workspace.removed'])
  })
})

describe('pet table', () => {
  test('the default is the orca, and a press goes round every pet in table order, then back to the orca', () => {
    assert.equal(DEFAULT_PET, 'orca')
    assert.deepEqual(PET_IDS, ['orca', 'fish', 'blowfish', 'turtle', 'cat', 'dog', 'rabbit', 'horse', 'pig', 'elephant', 'sauropod', 'dragon', 'tiger', 'sheep', 'deer'])
    assert.deepEqual(PET_IDS.map((id) => PETS[id].emoji), ['🐋', '🐟', '🐡', '🐢', '🐈', '🐕', '🐇', '🐎', '🐖', '🐘', '🦕', '🐉', '🐅', '🐑', '🦌'])
    const order = [DEFAULT_PET]
    for (let i = 0; i < PET_IDS.length; i++) order.push(nextPet(order[order.length - 1]))
    assert.deepEqual(order, [...PET_IDS, 'orca'])
  })

  test('every pet is different: one code point each, no variation selector, and none is listed twice', () => {
    const emojis = PET_IDS.map((id) => PETS[id].emoji)
    assert.equal(new Set(emojis).size, emojis.length)
    assert.ok(emojis.length >= 12)
    for (const emoji of emojis) {
      assert.equal([...emoji].length, 1, emoji)
      assert.ok(!emoji.includes('\uFE0F'), emoji)
    }
  })

  test('sea pets swim on "~" (eleven, the pet in one of twelve cells); land pets walk on "·" (26 dots, the pet among them, a no-break space at each end)', () => {
    assert.deepEqual(PET_IDS.filter((id) => PETS[id].track === 'sea'), ['orca', 'fish', 'blowfish', 'turtle'])
    assert.equal(PET_IDS.filter((id) => PETS[id].track === 'land').length, 11)
    for (const id of PET_IDS) {
      const emoji = PETS[id].emoji
      assert.equal([...emoji].length, 1, id)
      assert.equal(PETS[id].barStep, -1, id)
      const seen = [0]
      for (let i = 0; i < 7; i++) seen.push(nextCatPosition(seen[seen.length - 1], id))
      assert.deepEqual(seen, [0, 11, 10, 9, 8, 7, 6, 5], id)
      const befores: number[] = []
      for (let p = 0; p < TRACK_CELLS; p++) {
        const track = catTrack(p, id)
        assert.equal(track.indexOf(emoji) >= 0, true, `${id} at ${p}`)
        assert.equal(track.includes(' '), false, `${id} at ${p}: no ASCII space`)
        if (PETS[id].track === 'sea') {
          assert.equal(track, '~'.repeat(p) + emoji + '~'.repeat(TRACK_CELLS - 1 - p), `${id} at ${p}`)
          assert.equal(track.length, 13, `${id}: 11 "~" and the pet, in UTF-16 units`)
        } else {
          assert.equal(track[0], '\u00A0', `${id} at ${p}: a no-break space first`)
          assert.equal(track.at(-1), '\u00A0', `${id} at ${p}: a no-break space last`)
          const inner = track.slice(1, -1)
          const dotsBefore = inner.indexOf(emoji)
          assert.equal(inner.replace(emoji, '').split('').every((c) => c === '·'), true, `${id} at ${p}: only dots`)
          assert.equal(inner.length - emoji.length, 26, `${id} at ${p}: 26 dots`)
          assert.equal(dotsBefore, Math.round((p * 26) / 11), `${id} at ${p}: round(p * 26 / 11) dots before the pet`)
          assert.equal(track.length, 30, `${id}: 26 dots, the pet and two no-break spaces, in UTF-16 units`)
          befores.push(dotsBefore)
        }
        for (const locale of LOCALES) {
          // Largest counts (9999+, capped) in every language: at most 64 UTF-16 units with every pet and position.
          assert.ok(statusText(makeState({ working: 9999, waiting: 9999, capped: true }, 1), locale, p, id).length <= 64, `${locale} ${id} at ${p}`)
          assert.ok(statusText(makeState({ working: 9999, waiting: 9999, capped: false }, 1), locale, p, id).length <= 64, `${locale} ${id} at ${p}, uncapped`)
        }
      }
      if (befores.length) {
        assert.equal(befores.length, TRACK_CELLS)
        for (let i = 1; i < befores.length; i++) assert.ok(befores[i] > befores[i - 1], `${id}: dots before the pet go up in order`)
      }
    }
  })

})

/** A worker on a fake Orca. No timed re-read, so every call after the first reading is the test's own. */
async function start(o: { working?: number; blocked?: number; system?: string; results?: Record<string, unknown>; until?: string | null; timing?: Partial<typeof TIMING> } = {}) {
  const saved = { ...TIMING }
  Object.assign(TIMING, { activeReconcileMs: 60_000, idleReconcileMs: 60_000, ...o.timing })
  const fleet = createFleet([A], { 'raw-a': 'active' })
  fleet.setAgents('raw-a', [
    ...Array.from({ length: o.working ?? 0 }, (_, i) => pane(`w${i}`, 'working')),
    ...Array.from({ length: o.blocked ?? 0 }, (_, i) => pane(`b${i}`, 'blocked'))
  ])
  const host = mockHost({ results: { ...fleet.results, ...o.results } as never })
  const readings: main.BusyState[] = []
  const worker = await mountWorker(
    {
      default: (orca) => main.activateWith(orca, { systemLocale: () => o.system ?? 'en-US', onReading: (r) => void readings.push(r) }),
      deactivate: main.deactivate
    },
    { host }
  )
  const bars = () => host.callsOf('statusBar.update') as Bar[]
  const status = o.until === undefined ? 'ok' : o.until
  for (let i = 0; i < 200 && status !== null && readings.at(-1)?.status !== status; i++) await wait(10)
  await wait(10)
  return {
    host,
    worker,
    bars,
    readings,
    text: () => bars().at(-1)?.text,
    reads: () => host.callsOf('workspace.list').length + host.callsOf('agents.list').length,
    async press() {
      const result = await worker.command(PRESS)
      await wait(TIMING.statusGapMs + 30) // the writer keeps its gap after the previous call
      return result
    },
    async close() {
      try {
        await worker.deactivate()
      } finally {
        Object.assign(TIMING, saved)
      }
    }
  }
}

test('asleep: starts as the orca; a press shows the next pet at once, the one after it the pet after that, in both languages', async () => {
  for (const [system, counts] of [['en-US', '0 working · 1 waiting'], ['zh-TW', '0 個工作中・1 個等你']]) {
    const s = await start({ blocked: 1, system })
    try {
      assert.equal(s.text(), `${ORCA}~~~~~~~~~~~ ${counts}`)
      await s.press()
      assert.equal(s.text(), `${FISH}~~~~~~~~~~~ ${counts}`)
      await s.press()
      assert.equal(s.text(), `${BLOWFISH}~~~~~~~~~~~ ${counts}`)
    } finally {
      await s.close()
    }
  }
})

test('a press changes the pet only: same counts and tone, no reading published and no call to read', async () => {
  const s = await start({ blocked: 1 })
  try {
    const before = { bar: s.bars().at(-1)!, state: (await s.worker.request('busy.state')) as object, reads: s.reads(), readings: s.readings.length }
    assert.deepEqual({ ...before.state, updatedAt: 0 }, { status: 'ok', working: 0, waiting: 1, capped: false, animation: 'sleep', updatedAt: 0, pet: 'orca' })
    // Orca shows a command's text result as a message; a press should say nothing.
    assert.equal(await s.press(), undefined)
    // The tooltip was accepted with the first send, so the writer does not repeat it.
    assert.deepEqual(s.bars().at(-1), { id: 'busy', text: before.bar.text.replace(ORCA + '~'.repeat(11), FISH + '~'.repeat(11)), tone: 'warning', tooltip: 'Waiting for you: synthetic-raw-a' })
    assert.deepEqual(await s.worker.request('busy.state'), { ...before.state, pet: 'fish' })
    assert.equal(s.reads(), before.reads)
    assert.equal(s.readings.length, before.readings)
    // The hover text names who waits (the workspace's name; the fixture's start time is the epoch, so no time).
    assert.equal(before.bar.tooltip, 'Waiting for you: synthetic-raw-a', 'the hover text is the reading, not the manifest text')
    assert.equal(manifest.contributes.statusBarItems[0].tooltip, 'Busy Pets / 忙碌小寵物')
    assert.deepEqual(s.worker.refusals, [])
  } finally {
    await s.close()
  }
})

test('during a run: a press keeps the place on the track, and the new pet goes on from there at the same speed', async () => {
  for (const [working, step] of [[1, CAT_STEP_MS.walk], [3, CAT_STEP_MS.trot], [6, CAT_STEP_MS.sprint]]) {
    const log: { t: number; text: string }[] = []
    const s = await start({
      working,
      results: { 'statusBar.update': (p: unknown) => (log.push({ t: Date.now(), text: (p as Bar).text }), { ok: true }) }
    })
    try {
      await wait(step + step / 2) // one step made, half way to the next
      const at = [...log.at(-1)!.text].indexOf(ORCA)
      assert.equal(at, TRACK_CELLS - 1, `${working} working: one step to the left`)
      const from = log.length
      await s.worker.command(PRESS)
      await wait(step * 2 + TIMING.statusGapMs * 2)
      const after = log.slice(from)
      assert.ok(after.every((l) => l.text.includes(FISH) && !l.text.includes(ORCA)), `${working} working: only the cat after the press`)
      const cells = after.map((l) => [...l.text].indexOf(FISH))
      // At a sprint the press can share its send with the step that is due at the same moment.
      assert.ok(cells[0] === at || (step === TIMING.statusGapMs && cells[0] === at - 1), `${working} working: same place, got ${cells[0]}`)
      const steps = after.filter((_, i) => i > 0)
      assert.deepEqual(steps.slice(0, 2).map((l) => [...l.text].indexOf(FISH)), [cells[0] - 1, cells[0] - 2], `${working} working`)
      const gap = steps[1].t - steps[0].t
      assert.ok(gap >= step * 0.9 && gap <= step * 1.5, `${working} working: gap ${gap} ms, expected about ${step} ms`)
    } finally {
      await s.close()
    }
  }
})

test('loading: a press is kept, and the first reading shows the other pet', async () => {
  const fleet = createFleet([A], { 'raw-a': 'permission' })
  fleet.setAgents('raw-a', [pane('b', 'blocked')])
  const s = await start({
    until: null,
    results: { ...fleet.results, 'workspace.list': async (p: unknown) => (await wait(300), fleet.results['workspace.list'](p)) }
  })
  try {
    assert.equal(s.readings.length, 0, 'still loading')
    const pressed = s.press() // the mock answers once the slow read is done; the handler runs now
    await wait(50)
    assert.equal(s.readings.length, 0)
    assert.equal(s.text(), 'Busy Pets: loading…')
    await pressed
    for (let i = 0; i < 100 && s.readings.length === 0; i++) await wait(10)
    await wait(TIMING.statusGapMs + 30)
    assert.equal(s.text(), `${FISH}~~~~~~~~~~~ 0 working · 1 waiting`)
  } finally {
    await s.close()
  }
})

test('unreadable: a press is kept, the text stays "unable to read", and the next good reading shows the other pet', async () => {
  let broken = true
  const fleet = createFleet([A], { 'raw-a': 'permission' })
  fleet.setAgents('raw-a', [pane('b', 'blocked')])
  const agents = (p: unknown) => {
    if (broken) throw hostError('unavailable', 'synthetic failure')
    return fleet.results['agents.list'](p)
  }
  const s = await start({ until: 'error', results: { ...fleet.results, 'agents.list': agents } })
  try {
    await s.press()
    assert.equal(s.text(), 'Busy Pets: unable to read')
    assert.equal(s.bars().at(-1)?.tone, 'danger')
    broken = false
    await s.worker.emit('agent.status.changed', fleet.eventFor('raw-a', 'blocked') as never)
    for (let i = 0; i < 250 && s.readings.at(-1)?.status !== 'ok'; i++) await wait(10)
    await wait(TIMING.statusGapMs + 30)
    assert.equal(s.text(), `${FISH}~~~~~~~~~~~ 0 working · 1 waiting`)
  } finally {
    await s.close()
  }
})

test('a restarted worker is the orca again: the choice is not stored', async () => {
  const first = await start({ blocked: 1 })
  await first.press()
  assert.ok(first.text()?.startsWith(FISH))
  await first.close()
  const second = await start({ blocked: 1 })
  try {
    assert.ok(second.text()?.startsWith(ORCA))
  } finally {
    await second.close()
  }
})

/** A status bar whose first call answers with `first()`, and every later one at once. */
function firstCall(first: (land: () => { ok: true }) => unknown) {
  const calls: { t: number; text: string }[] = []
  const landed: string[] = []
  const fn = (params: unknown) => {
    const { text } = params as Bar
    calls.push({ t: Date.now(), text })
    const land = () => (landed.push(text), { ok: true as const })
    return calls.length === 1 ? first(land) : land()
  }
  return { calls, landed, results: { 'statusBar.update': fn } }
}

test('during a live call: a press waits for the answer, then one call shows the other pet', async () => {
  for (const working of [0, 6]) {
    let release = () => {}
    const bar = firstCall((land) => new Promise((resolve) => (release = () => resolve(land()))))
    const s = await start({ working, blocked: 1, results: bar.results })
    try {
      const pressed = s.worker.command(PRESS) // the mock answers a command only once no host call is pending
      await wait(TIMING.statusGapMs * 2)
      assert.equal(bar.calls.length, 1, `${working} working: no second call while one is live`)
      release()
      await wait(30)
      assert.equal(bar.calls.length, 2, `${working} working: sent as soon as the live call ends, the gap being over`)
      assert.ok(bar.landed[0].includes(ORCA) && bar.landed[1].includes(FISH), bar.landed.join(' | '))
      await pressed
    } finally {
      release()
      await s.close()
    }
  }
})

test('during a pause: a press does not shorten it, and the first call after it shows the other pet', async () => {
  for (const [error, pause] of [
    [hostError('unavailable', 'synthetic failure'), 1000],
    [hostError('rate_limited', 'slow down', 1500), 1500]
  ] as const) {
    const bar = firstCall(() => Promise.reject(error))
    const s = await start({ blocked: 1, results: bar.results })
    try {
      await wait(100)
      await s.worker.command(PRESS)
      await wait(pause - 300)
      assert.equal(bar.calls.length, 1, `pause ${pause}: nothing is sent before it ends`)
      await wait(400)
      assert.equal(bar.calls.length, 2, `pause ${pause}: one call after it`)
      assert.ok(bar.calls[1].t - bar.calls[0].t >= pause - 5, `pause ${pause}: ${bar.calls[1].t - bar.calls[0].t} ms`)
      assert.ok(bar.landed[0].startsWith(FISH), bar.landed[0])
    } finally {
      await s.close()
    }
  }
})

test('many quick presses: calls keep the 250 ms gap and end on the right pet', async () => {
  const bar = firstCall((land) => land())
  const s = await start({ blocked: 1, results: bar.results })
  try {
    const PRESSES = 23
    for (let i = 0; i < PRESSES; i++) {
      await s.worker.command(PRESS)
      await wait(60)
    }
    await wait(300)
    assert.ok(bar.calls.length >= 2, `calls: ${bar.calls.length}`)
    for (let i = 1; i < bar.calls.length; i++) assert.ok(bar.calls[i].t - bar.calls[i - 1].t >= 249, `gap ${bar.calls[i].t - bar.calls[i - 1].t} ms`)
    assert.ok(bar.landed.at(-1)!.includes(PETS[PET_IDS[PRESSES % PET_IDS.length]].emoji), 'a long series of fast presses ends on the right pet')
  } finally {
    await s.close()
  }
})

test('a timed-out call with the old pet that lands after a press does not bring it back', async () => {
  let release = () => {}
  const bar = firstCall((land) => new Promise((resolve) => (release = () => resolve(land()))))
  const s = await start({ blocked: 1, results: bar.results, timing: { hostCallTimeoutMs: 100, statusPauseMinMs: 100, statusBackoffBaseMs: 100 } })
  try {
    await wait(350) // the first call is given up, and the retry has shown the orca
    assert.equal(bar.landed.length, 1)
    const pressed = s.worker.command(PRESS)
    await wait(300)
    assert.ok(bar.landed.at(-1)!.startsWith(FISH), bar.landed.at(-1))
    release()
    await pressed
    await wait(300)
    assert.ok(bar.landed.at(-2)!.startsWith(ORCA), 'the late call put the orca back')
    assert.ok(bar.landed.at(-1)!.startsWith(FISH), 'and one more call put the cat back')
    assert.equal(bar.calls.length, 4)
  } finally {
    release()
    await s.close()
  }
})

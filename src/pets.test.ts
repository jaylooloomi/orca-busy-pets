// Pressing the status bar item: it switches the pet at once, in every state, and changes nothing else.
// Also the pet table and the manifest that connects the press to the command. Synthetic data only.
import { readFileSync } from 'node:fs'
import { assert, describe, hostError, mockHost, mountWorker, test } from 'orca/testing'
import * as main from './worker'
import { CAT_STEP_MS, TIMING, TRACK_CELLS, catTrack, makeState, nextCatPosition, statusText } from './busy-logic.js'
import { DEFAULT_PET, PETS, nextPet } from './pets.js'
import { createFleet, pane, type WorkspaceSpec } from './test-fixtures'

const manifest = JSON.parse(readFileSync(new URL('../orca-plugin.json', import.meta.url), 'utf8'))
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const PRESS = 'busy.switchPet'
const ORCA = '\u{1F40B}'
const CAT = '\u{1F408}'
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
  test('the default is the orca, and a press goes round every pet', () => {
    assert.equal(DEFAULT_PET, 'orca')
    assert.equal(PETS.orca.emoji, ORCA)
    assert.equal(PETS.cat.emoji, CAT)
    assert.equal(nextPet('orca'), 'cat')
    assert.equal(nextPet('cat'), 'orca')
  })

  test('every pet: one character, six cells, right to left, at most 64 characters in both languages', () => {
    for (const id of PET_IDS) {
      assert.equal([...PETS[id].emoji].length, 1, id)
      const seen = [0]
      for (let i = 0; i < 7; i++) seen.push(nextCatPosition(seen[seen.length - 1], id))
      assert.deepEqual(seen, [0, 5, 4, 3, 2, 1, 0, 5], id)
      for (let p = 0; p < TRACK_CELLS; p++) {
        assert.equal([...catTrack(p, id)].indexOf(PETS[id].emoji), p)
        for (const locale of ['en', 'zh-TW']) {
          assert.ok(statusText(makeState({ working: 10 ** 15, waiting: 10 ** 15, capped: true }, 1), locale, p, id).length <= 64)
        }
      }
    }
  })
})

/** A worker on a fake Orca. No timed re-read, so every call after the first reading is the test's own. */
async function start(o: { working?: number; blocked?: number; system?: string; results?: Record<string, unknown>; until?: string | null } = {}) {
  const saved = { ...TIMING }
  Object.assign(TIMING, { activeReconcileMs: 60_000, idleReconcileMs: 60_000 })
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
      await wait(10)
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

test('asleep: starts as the orca; a press shows the cat at once, the next one the orca, in both languages', async () => {
  for (const [system, counts] of [['en-US', '0 working · 1 waiting'], ['zh-TW', '0 個工作中・1 個等你']]) {
    const s = await start({ blocked: 1, system })
    try {
      assert.equal(s.text(), `${ORCA}····· ${counts}`)
      await s.press()
      assert.equal(s.text(), `${CAT}····· ${counts}`)
      await s.press()
      assert.equal(s.text(), `${ORCA}····· ${counts}`)
    } finally {
      await s.close()
    }
  }
})

test('a press changes the pet only: same counts, tone and tooltip, no reading published and no call to read', async () => {
  const s = await start({ blocked: 1 })
  try {
    const before = { bar: s.bars().at(-1)!, state: (await s.worker.request('busy.state')) as object, reads: s.reads(), readings: s.readings.length }
    assert.deepEqual({ ...before.state, updatedAt: 0 }, { status: 'ok', working: 0, waiting: 1, capped: false, animation: 'sleep', updatedAt: 0, pet: 'orca' })
    // Orca shows a command's text result as a message; a press should say nothing.
    assert.equal(await s.press(), undefined)
    assert.deepEqual(s.bars().at(-1), { ...before.bar, text: before.bar.text.replace(ORCA, CAT) })
    assert.equal(before.bar.tone, 'warning')
    assert.deepEqual(await s.worker.request('busy.state'), { ...before.state, pet: 'cat' })
    assert.equal(s.reads(), before.reads)
    assert.equal(s.readings.length, before.readings)
    assert.equal(before.bar.tooltip, manifest.contributes.statusBarItems[0].tooltip, 'the tooltip is the same before and after the first reading')
    assert.ok(before.bar.tooltip!.includes('Press to switch pet') && before.bar.tooltip!.includes('按一下換動物'))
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
      await s.press()
      assert.equal([...log.at(-1)!.text].indexOf(CAT), at, `${working} working: same place`)
      const from = log.length
      await wait(step * 2)
      const cells = log.slice(from).map((l) => [...l.text].indexOf(CAT))
      assert.deepEqual(cells.slice(0, 2), [at - 1, at - 2], `${working} working`)
      const gap = log[from + 1].t - log[from].t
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
    await wait(20)
    assert.equal(s.text(), `${CAT}····· 0 working · 1 waiting`)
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
    await wait(20)
    assert.equal(s.text(), `${CAT}····· 0 working · 1 waiting`)
  } finally {
    await s.close()
  }
})

test('a restarted worker is the orca again: the choice is not stored', async () => {
  const first = await start({ blocked: 1 })
  await first.press()
  assert.ok(first.text()?.startsWith(CAT))
  await first.close()
  const second = await start({ blocked: 1 })
  try {
    assert.ok(second.text()?.startsWith(ORCA))
  } finally {
    await second.close()
  }
})

test('a frame of the old pet that lands after a press does not bring it back', async () => {
  let release: (() => void) | null = null
  const landed: string[] = []
  const s = await start({
    working: 6,
    results: {
      'statusBar.update': (params: unknown) => {
        const p = params as Bar
        const land = () => (landed.push(p.text), { ok: true })
        if (p.tone !== undefined || release) return land()
        return new Promise((resolve) => (release = () => resolve(land())))
      }
    }
  })
  try {
    for (let i = 0; i < 100 && !release; i++) await wait(10)
    // The mock answers a command only once no host call is pending, so the frame lands before this settles.
    const pressed = s.press()
    await wait(20)
    assert.ok(landed.at(-1)?.includes(CAT), 'the cat is up while the orca frame is still in flight')
    release!()
    await pressed
    assert.ok(landed.some((text) => text.startsWith('·') && text.includes(ORCA)), 'the late orca frame landed')
    assert.ok(landed.at(-1)?.includes(CAT), landed.at(-1))
  } finally {
    // Never leave the frame unanswered: a failure above would then hang instead of being reported.
    release?.()
    await s.close()
  }
})

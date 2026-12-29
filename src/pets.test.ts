// The switch command switches the pet at once, in every state, and changes nothing else.
// Also the pet table and the manifest that connects the press to the command. Synthetic data only.
import { readFileSync } from 'node:fs'
import { assert, describe, hostError, mockHost, mountWorker, test } from 'orca/testing'
import * as main from './worker'
import { PET_STEP_MS, TIMING } from './timing.js'
import { makeState } from './counts.js'
import { petTrack, nextPetPosition, petStarts, petsFor, statusText, trackCells } from './track.js'
import { LOCALES } from './i18n.js'
import { DEFAULT_PET, PETS, nextPet } from './pets.js'
import { chat, createFleet, pane, type WorkspaceSpec } from './test-fixtures'

const manifest = JSON.parse(readFileSync(new URL('../orca-plugin.json', import.meta.url), 'utf8'))
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const PRESS = 'busy.switchPet'
const ORCA = '\u{1F40B}'
const SAUROPOD = '\u{1F995}'
const A: WorkspaceSpec = { raw: 'raw-a', identityKey: 'key-a' }
type Bar = { id: string; text: string; tone?: string; tooltip?: string }
type PetId = keyof typeof PETS
const PET_IDS = Object.keys(PETS) as PetId[]

describe('manifest', () => {
  test('no panel is left: a status bar item whose press runs the focus command, and the worker behind it', () => {
    assert.equal(manifest.contributes.panels, undefined)
    assert.equal(manifest.main, 'src/worker.ts')
    assert.deepEqual(manifest.contributes.commands.map((c: { id: string }) => c.id), [PRESS, 'busy.press'])
    assert.deepEqual(manifest.contributes.statusBarItems.map((i: { id: string; command: string }) => [i.id, i.command]), [['busy', 'busy.press']])
  })

  test('only the four required permissions and three read events', () => {
    assert.deepEqual(manifest.capabilities, [{ kind: 'workspace:read' }, { kind: 'agent:read' }, { kind: 'settings:own' }, { kind: 'workspace:write' }])
    assert.deepEqual(manifest.contributes.events.map((e: { on: string }) => e.on), ['agent.status.changed', 'workspace.created', 'workspace.removed'])
  })
})

describe('pet table', () => {
  test('the default is the orca, and a press goes to the sauropod and back to the orca', () => {
    assert.equal(DEFAULT_PET, 'orca')
    assert.deepEqual(PET_IDS, ['orca', 'sauropod'])
    assert.deepEqual(PET_IDS.map((id) => PETS[id].emoji), ['🐋', '🦕'])
    const order = [DEFAULT_PET]
    for (let i = 0; i < PET_IDS.length; i++) order.push(nextPet(order[order.length - 1]))
    assert.deepEqual(order, [...PET_IDS, 'orca'])
  })

  test('every pet is different: one code point each, no variation selector, and none is listed twice', () => {
    const emojis = PET_IDS.map((id) => PETS[id].emoji)
    assert.equal(new Set(emojis).size, emojis.length)
    for (const emoji of emojis) {
      assert.equal([...emoji].length, 1, emoji)
      assert.ok(!emoji.includes('\uFE0F'), emoji)
    }
  })

  test('every pet swims on the "∿" track: the pet in one cell, "∿" in the others, and it moves one cell a step to the left, wrapping', () => {
    for (const id of PET_IDS) {
      const emoji = PETS[id].emoji
      assert.equal(PETS[id].barStep, -1, id)
      const seen = [0]
      for (let i = 0; i < 7; i++) seen.push(nextPetPosition(seen[seen.length - 1], id))
      assert.deepEqual(seen, [0, 11, 10, 9, 8, 7, 6, 5], id)
      for (let p = 0; p < trackCells(1); p++) {
        assert.equal(petTrack(p, id), '∿'.repeat(p) + emoji + '∿'.repeat(trackCells(1) - 1 - p), `${id} at ${p}`)
        assert.equal(petTrack(p, id).length, 13, `${id}: 11 "∿" and the pet, in UTF-16 units`)
      }
      for (const pets of [1, 2, 3, 4, 5]) {
        for (let p = 0; p < trackCells(pets); p++) {
          assert.equal([...petTrack(p, id, pets)].filter((c) => c === emoji).length, pets, `${id}: ${pets} pets at ${p}`)
          for (const locale of LOCALES) {
            // Largest counts (9999+, capped) in every language: at most 64 UTF-16 units with every pet, tier and position.
            assert.ok(statusText(makeState({ working: 9999, waiting: 9999, done: 0, capped: true }, 1), locale, p, id).length <= 64, `${locale} ${id} at ${p}`)
            assert.ok(statusText(makeState({ working: 9999, waiting: 9999, done: 0, capped: false }, 1), locale, p, id).length <= 64, `${locale} ${id} at ${p}, uncapped`)
          }
        }
      }
    }
  })

  test('both pets have the same track at every tier: the same cells, only the emoji differs, and the same width', () => {
    for (const pets of [1, 2, 3, 4, 5]) {
      for (let p = 0; p < trackCells(pets); p++) {
        const orca = petTrack(p, 'orca', pets)
        const sauropod = petTrack(p, 'sauropod', pets)
        assert.equal(orca.replaceAll(ORCA, '∿'), sauropod.replaceAll(SAUROPOD, '∿'), `${pets} pets at ${p}`)
        assert.equal(orca.length, sauropod.length, `${pets} pets at ${p}: UTF-16 width`)
      }
    }
  })
})

/** A worker on a fake Orca. No timed re-read, so every call after the first reading is the test's own. */
async function start(o: { host?: ReturnType<typeof mockHost>; working?: number; blocked?: number; system?: string; results?: Record<string, unknown>; until?: string | null; timing?: Partial<typeof TIMING> } = {}) {
  const saved = { ...TIMING }
  Object.assign(TIMING, { activeReconcileMs: 60_000, idleReconcileMs: 60_000, ...o.timing })
  const fleet = createFleet([A], { 'raw-a': 'active' })
  fleet.setAgents('raw-a', [
    ...Array.from({ length: o.working ?? 0 }, (_, i) => pane(`w${i}`, 'working')),
    ...Array.from({ length: o.blocked ?? 0 }, (_, i) => pane(`b${i}`, 'blocked'))
  ])
  const host = o.host ?? mockHost({ results: { ...fleet.results, ...o.results } as never })
  const readings: main.BusyState[] = []
  let settings: import('orca/worker').OrcaWorkerApi['settings']
  const worker = await mountWorker(
    {
      default: (orca) => { settings = orca.settings; main.activateWith(orca, { systemLocale: () => o.system ?? 'en-US', onReading: (r) => void readings.push(r) }) },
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
    settings: settings!,
    fleet,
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

test('asleep: starts as the orca; a press shows the sauropod at once, the next press the orca again, in both languages', async () => {
  for (const [system, counts] of [['en-US', '0 working · 1 waiting'], ['zh-TW', '0 個工作中・1 個等你']]) {
    const s = await start({ blocked: 1, system })
    try {
      assert.equal(s.text(), `${ORCA}∿∿∿∿∿∿∿∿∿∿∿ ${counts}`)
      await s.press()
      assert.equal(s.text(), `${SAUROPOD}∿∿∿∿∿∿∿∿∿∿∿ ${counts}`)
      await s.press()
      assert.equal(s.text(), `${ORCA}∿∿∿∿∿∿∿∿∿∿∿ ${counts}`)
    } finally {
      await s.close()
    }
  }
})

test('a press changes the pet only: same counts and tone, no reading published and no call to read', async () => {
  const s = await start({ blocked: 1 })
  try {
    const before = { bar: s.bars().at(-1)!, state: (await s.worker.request('busy.state')) as object, reads: s.reads(), readings: s.readings.length }
    assert.deepEqual({ ...before.state, updatedAt: 0 }, { status: 'ok', working: 0, waiting: 1, done: 0, capped: false, doneCapped: false, animation: 'sleep', updatedAt: 0, pet: 'orca' })
    // Orca shows a command's text result as a message; a press should say nothing.
    assert.equal(await s.press(), undefined)
    // The tooltip was accepted with the first send, so the writer does not repeat it.
    assert.deepEqual(s.bars().at(-1), { id: 'busy', text: before.bar.text.replace(ORCA + '∿'.repeat(11), SAUROPOD + '∿'.repeat(11)), tone: 'warning', tooltip: 'Waiting on you 1 · Working 0 · Just done 0 · Press to go to the next waiting agent' })
    assert.deepEqual(await s.worker.request('busy.state'), { ...before.state, pet: 'sauropod' })
    assert.equal(s.reads(), before.reads)
    assert.equal(s.readings.length, before.readings)
    // The hover text names who waits (the workspace's name; the fixture's start time is the epoch, so no time).
    assert.equal(before.bar.tooltip, 'Waiting on you 1 · Working 0 · Just done 0 · Press to go to the next waiting agent', 'the hover text is the reading, not the manifest text')
    assert.equal(manifest.contributes.statusBarItems[0].tooltip, 'Busy Pets / 忙碌小寵物')
    assert.deepEqual(s.worker.refusals, [])
  } finally {
    await s.close()
  }
})

test('during a run: a press keeps the place on the track, and the new pet goes on from there at the same speed', async () => {
  for (const [working, step] of [[1, PET_STEP_MS.walk], [5, PET_STEP_MS.trot], [20, PET_STEP_MS.sprint]]) {
    const log: { t: number; text: string }[] = []
    const s = await start({
      working,
      results: { 'statusBar.update': (p: unknown) => (log.push({ t: Date.now(), text: (p as Bar).text }), { ok: true }) }
    })
    try {
      await wait(step + step / 2) // one step made, half way to the next
      const at = [...log.at(-1)!.text].lastIndexOf(ORCA)
      assert.equal(at, trackCells(petsFor(working)) - 1, `${working} working: one step to the left`)
      const from = log.length
      await s.worker.command(PRESS)
      await wait(step * 2 + TIMING.statusGapMs * 2)
      const after = log.slice(from)
      assert.ok(after.every((l) => l.text.includes(SAUROPOD) && !l.text.includes(ORCA)), `${working} working: only the sauropod after the press`)
      const cells = after.map((l) => [...l.text].lastIndexOf(SAUROPOD))
      // At a sprint the press can share its send with the step that is due at the same moment.
      assert.ok(cells[0] === at || (step === TIMING.statusGapMs && cells[0] === at - 1), `${working} working: same place, got ${cells[0]}`)
      const steps = after.filter((_, i) => i > 0)
      assert.deepEqual(steps.slice(0, 2).map((l) => [...l.text].lastIndexOf(SAUROPOD)), [cells[0] - 1, cells[0] - 2], `${working} working`)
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
    assert.equal(s.text(), `${SAUROPOD}∿∿∿∿∿∿∿∿∿∿∿ 0 working · 1 waiting`)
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
    assert.equal(s.text(), `${SAUROPOD}∿∿∿∿∿∿∿∿∿∿∿ 0 working · 1 waiting`)
  } finally {
    await s.close()
  }
})

test('independent settings stores start with the default pet', async () => {
  const first = await start({ blocked: 1 })
  await first.press()
  assert.ok(first.text()?.startsWith(SAUROPOD))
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
      assert.ok(bar.landed[0].includes(ORCA) && bar.landed[1].includes(SAUROPOD), bar.landed.join(' | '))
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
      assert.ok(bar.landed[0].startsWith(SAUROPOD), bar.landed[0])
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
    assert.ok(bar.landed.at(-1)!.startsWith(SAUROPOD), bar.landed.at(-1))
    release()
    await pressed
    await wait(300)
    assert.ok(bar.landed.at(-2)!.startsWith(ORCA), 'the late call put the orca back')
    assert.ok(bar.landed.at(-1)!.startsWith(SAUROPOD), 'and one more call put the sauropod back')
    assert.equal(bar.calls.length, 4)
  } finally {
    release()
    await s.close()
  }
})

test('chat-only waiting announces a jump and opens the listed workspace ID', async () => {
  const s = await start({ results: {
    'agents.list': { agents: [chat('waiting')] },
    'workspace.open': { opened: true }
  } })
  try {
    assert.ok(s.bars().at(-1)?.tooltip?.includes('Press to go to the next waiting agent'))
    await s.worker.command('busy.press')
    assert.deepEqual(s.host.callsOf('workspace.open'), [{ workspaceId: s.fleet.listedId(A.raw) }])
    assert.deepEqual(s.host.callsOf('terminal.focus'), [])
    assert.equal(s.host.data().settings.pet, undefined)
  } finally { await s.close() }
})

test('mixed rotation groups two chats by oldest wait and keeps a terminal in that workspace separate', async () => {
  const B = { raw: 'raw-b', identityKey: 'key-b' }
  const fleet = createFleet([A, B], { [A.raw]: 'permission', [B.raw]: 'permission' })
  fleet.setAgents(A.raw, [
    { ...chat('waiting'), stateStartedAt: 40 },
    { ...pane('pane-a', 'blocked'), stateStartedAt: 30 },
    { ...chat('blocked'), stateStartedAt: 10 }
  ])
  fleet.setAgents(B.raw, [{ ...chat('waiting'), stateStartedAt: 20 }])
  const calls: string[] = []
  const s = await start({ results: {
    ...fleet.results,
    'workspace.open': ({ workspaceId }: { workspaceId: string }) => {
      calls.push(workspaceId)
      return { opened: true }
    },
    'terminal.focus': ({ terminalId }: { terminalId: string }) => {
      calls.push(terminalId)
      return { focused: true }
    }
  } })
  try {
    assert.equal(s.readings.at(-1)?.waiting, 4)
    for (let i = 0; i < 4; i++) await s.worker.command('busy.press')
    assert.deepEqual(calls, [fleet.listedId(A.raw), fleet.listedId(B.raw), 'pane-a', fleet.listedId(A.raw)])
  } finally { await s.close() }
})

test('both rejected and unfocused terminals fall back to their workspace and advance rotation', async () => {
  const s = await start({ blocked: 2, results: {
    'terminal.focus': ({ terminalId }: { terminalId: string }) => {
      if (terminalId === 'b0') throw new Error('gone')
      return { focused: false }
    },
    'workspace.open': { opened: true }
  } })
  try {
    await s.worker.command('busy.press')
    await s.worker.command('busy.press')
    assert.deepEqual(s.host.callsOf('terminal.focus'), [{ terminalId: 'b0' }, { terminalId: 'b1' }])
    assert.deepEqual(s.host.callsOf('workspace.open'), Array(2).fill({ workspaceId: s.fleet.listedId(A.raw) }))
    assert.equal(s.host.data().settings.pet, undefined)
  } finally { await s.close() }
})

test('skip unavailable stops, then switch pets only when all workspaces and panes fail', async () => {
  let available = true
  const s = await start({ results: {
    'agents.list': { agents: [chat('waiting'), pane('gone', 'blocked'), pane('last', 'waiting')] },
    'workspace.open': () => { throw new Error('unavailable') },
    'terminal.focus': ({ terminalId }: { terminalId: string }) => ({ focused: available && terminalId === 'last' })
  } })
  try {
    await s.worker.command('busy.press')
    assert.equal(s.host.callsOf('workspace.open').length, 2)
    assert.equal(s.host.data().settings.pet, undefined)
    available = false
    await s.worker.command('busy.press')
    assert.equal(s.host.callsOf('workspace.open').length, 5)
    assert.equal(s.host.data().settings.pet, 'sauropod')
    await s.worker.command('busy.switchPet')
    assert.equal(s.host.data().settings.pet, 'orca')
    assert.equal(s.host.callsOf('terminal.focus').length, 4)
  } finally { await s.close() }
})

test('idle press persists across workers and every setting applies live', async () => {
  const fleet = createFleet([A], { 'raw-a': 'active' })
  fleet.setAgents('raw-a', Array.from({ length: 20 }, (_, i) => pane(String(i), 'working')))
  const host = mockHost({ results: fleet.results })
  const first = await start({ host })
  try { await first.worker.command('busy.press') } finally { await first.close() }
  const s = await start({ host })
  try {
    assert.ok(s.text()?.includes(SAUROPOD))
    await s.settings.set('pause', true)
    await wait(550)
    const count = s.bars().length
    await wait(550)
    assert.equal(s.bars().length, count)
    await s.settings.set('pet', 'orca')
    await wait(300)
    assert.ok(s.text()?.includes(ORCA))
    await s.settings.set('language', 'zh-Hant')
    await wait(300)
    assert.ok(s.text()?.includes('工作中'))
    await s.settings.set('showPet', false)
    await wait(300)
    assert.equal(s.text(), '20 個工作中・0 個等你')
    fleet.setAgents('raw-a', [pane('one', 'working')])
    await s.worker.emit('agent.status.changed', fleet.eventFor('raw-a', 'working') as never)
    await wait(500)
    assert.equal(s.text(), '1 個工作中・0 個等你')
    await s.settings.set('showPet', true)
    await s.settings.set('pause', false)
    await s.settings.set('language', 'auto')
    await wait(350)
    assert.ok(s.text()?.includes('1 working'))
    const still = s.text()
    await wait(1000)
    assert.notEqual(s.text(), still)
  } finally { await s.close() }
})

test('failed settings reads leave counts running', async () => {
  const s = await start({ working: 1, results: { 'settings.get': () => { throw new Error('offline') } } })
  try { assert.ok(s.text()?.includes('1 working')) } finally { await s.close() }
})

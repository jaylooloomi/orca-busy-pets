// Busy Pets' worker. Orca runs it as a trusted worker (it reads agent state, so it needs
// approval). It only reads each local agent's `state`; titles, tasks, sessions and terminal text
// are never kept, shown or logged. It sends no network requests and controls no agent.
import type { OrcaWorkerApi } from 'orca/worker'
import {
  TIMING,
  TIMEOUT_MESSAGE,
  nextReconcileMs,
  withTimeout,
  writerPauseFor
} from './timing.js'
import { effectiveState, makeState } from './counts.js'
import { createCoalescer, createReader, isLocalRow } from './reader.js'
import { nextPetPosition, petStepMs, petsFor, statusText, toneFor, tooltipText } from './track.js'
import { localeFor } from './i18n.js'
import { DEFAULT_PET, nextPet } from './pets.js'

const STATUS_BAR_ID = 'busy'
const SWITCH_PET_COMMAND = 'busy.switchPet'

/** One statusBar.update call the writer made, and what it showed (see shownOf). */
type WriterCall = { shown: string; timedOut: boolean; done: boolean }

// Counts and a status only. `busy.state` answers this and the pet.
export type BusyState = {
  status: 'loading' | 'ok' | 'error'
  working: number
  waiting: number
  done: number
  capped: boolean
  /** The just-finished count is a minimum: the first sweep has not read every inactive workspace yet. */
  doneCapped: boolean
  animation: 'sleep' | 'walk' | 'trot' | 'sprint'
  updatedAt: number | null
}

type Scope = { all?: boolean; ids?: string[] }

/**
 * The workspace id an event names, in the form `workspace.list` uses (review F1). Orca sends
 * `workspaceListId` when it has one (an identity key for a git worktree, plugin-agent-status-event.ts);
 * `workspaceId` is the raw id and differs from it. Null when the event names no workspace.
 */
function eventWorkspaceId(payload: unknown): string | null {
  const event = payload as { workspaceId?: string | null; workspaceListId?: string } | null
  if (typeof event?.workspaceListId === 'string') return event.workspaceListId
  return typeof event?.workspaceId === 'string' ? event.workspaceId : null
}

export type WorkerDeps = {
  /** The computer's language tag. Injected by tests; Orca uses the system locale. */
  systemLocale?: () => string
  /** Told of every published reading. For tests; Orca passes nothing. */
  onReading?: (state: BusyState) => void
}

/**
 * The computer's language, read from the worker's own runtime (Node). OrcaWorkerApi has no locale
 * field, so this is the only way the worker can start in the user's language. Empty when it cannot
 * be read; never throws.
 */
export function readSystemLocale(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().locale || ''
  } catch {
    return ''
  }
}

/** The locale to start with: the system's when it reads, English when it throws or is empty. */
function startLocale(read: () => string): string {
  try {
    return localeFor(read())
  } catch {
    return 'en'
  }
}

export default function activate(orca: OrcaWorkerApi): void {
  activateWith(orca, {})
}

export function activateWith(orca: OrcaWorkerApi, deps: WorkerDeps): void {
  let state: BusyState = { status: 'loading', working: 0, waiting: 0, done: 0, capped: false, doneCapped: false, animation: 'sleep', updatedAt: null }
  // The computer's language. Orca tells a worker nothing about its own language setting.
  const locale = startLocale(deps.systemLocale ?? readSystemLocale)
  // Kept in memory only: a new worker starts with the default pet again.
  let pet: string = DEFAULT_PET
  let stopped = false
  // Every gap, pause and due time below is on performance.now(), which a change of the computer's clock does
  // not move. Only a reading's `updatedAt`, and its age, are on Date.now().
  let debounce: ReturnType<typeof setTimeout> | null = null
  let firstUnreadAt: number | null = null
  let reconcileTimer: ReturnType<typeof setTimeout> | null = null
  let reconcileDueAt = 0
  let watchdog: ReturnType<typeof setInterval> | null = null
  // Event ids (or "everything") collected during one burst, read once when the burst settles.
  let burst: { all: boolean; ids: Set<string> } = { all: false, ids: new Set() }
  // When the last read started. A new event read waits for the minimum gap after it (review item 2).
  let lastReadAt = -Infinity
  // The status bar: ONE writer. Every statusBar.update carries the complete newest state, read at the moment
  // it is sent: id, text (with the pet's position), tone, and the hover text (every call carries all of them).
  // At most one call is live at a time, and calls are at least TIMING.statusGapMs apart. A count, error or
  // pet change marks the state dirty and asks for a send. A pet step sends on its tick, or is skipped
  // when a call is live or the writer is pausing (the position then stays). Within the gap it waits for its end.
  // A failed or timed-out call stays dirty and waits a pause (busy-logic.js writerPauseFor). A call given up
  // on is no longer live; if Orca accepts it late, it marks the state dirty only when what that call showed
  // (the text apart from the pet's position, the tone and the hover text) differs from the newest state, so
  // late answers do not chain.
  let petPos = 0
  let dirty = false
  let live = false
  let lastStart = -Infinity
  let pauseUntil = 0
  let backoffMs = TIMING.statusBackoffBaseMs
  // The hover text the last call sent. A new reading whose hover text differs asks for a send. Every call carries
  // the hover text of the newest state, so Orca never keeps an older one.
  let sentTip = ''
  let writerTimer: ReturnType<typeof setTimeout> | null = null
  let writerDueAt = 0
  let stepTimer: ReturnType<typeof setTimeout> | null = null
  let stepMs: number | null = null

  const reader = createReader({
    call: (method, params) => orca.host.call(method as never, params as never) as Promise<any>,
    isLocal: isLocalRow,
    // A sweep read settled: the just-finished count may have moved. No host call is made for it.
    onSweep: () => refreshDone()
  })
  const coalescer = createCoalescer(
    (request) => {
      lastReadAt = performance.now()
      return reader(request)
    },
    (counts) => {
      if (!stopped) publish(makeState(counts, Date.now(), reader.sweepPending() > 0))
    }
  )

  /**
   * Recounts the just-finished agents from the rows already kept (no host call): the 24-hour window moves with the
   * clock, and a sweep read may have added rows. Publishes only when that count or its minimum flag moved.
   */
  function refreshDone(): void {
    if (stopped || state.status !== 'ok') return
    const counts = reader.recount(Date.now())
    if (counts === null) return
    const doneIncomplete = reader.sweepPending() > 0
    if (counts.done === state.done && (doneIncomplete || false) === state.doneCapped) return
    publish(makeState(counts, state.updatedAt ?? Date.now(), doneIncomplete))
  }

  function publish(next: BusyState): void {
    // Only a change the bar shows asks for a send: a reading that leaves the bar's text, tone and hover text as
    // they are sends nothing. The hover text is compared with the one Orca shows, so a minute passing also counts.
    const barBefore = barLine(state)
    state = next
    deps.onReading?.(next)
    if (barLine(next) !== barBefore || hoverNow() !== sentTip) statusChanged()
    syncPet()
    // Whatever this reading says about the speed, the next full read follows it. A reading that
    // needs faster reads (agents appeared, or the read failed) shortens a longer wait already pending
    // (review F2).
    armReconcile(nextReconcileMs(state, reader.backoffLeftMs()))
  }

  /** What the bar shows apart from the pet's position: its text at position 0, and its tone. */
  const barLine = (s: BusyState): string => `${statusText(s, locale, 0, pet)}\u0000${toneFor(s)}`

  /** The hover text for the newest reading, at this moment. */
  const hoverNow = (): string => tooltipText(state, locale)

  /** What a call shows, for the late-answer check: the bar line (text at position 0, tone) and the hover text. */
  const shownOf = (s: BusyState, tip: string): string => `${barLine(s)}\u0000${tip}`

  /** The newest state changed: a count, error or pet change. Marks dirty and asks for a send. */
  function statusChanged(): void {
    dirty = true
    if (!stopped) requestSend()
  }

  /** Asks for a send now, or at the end of the gap, or leaves it to the live call or the pause. */
  function requestSend(): void {
    if (live || performance.now() < pauseUntil) return
    armWriter(Math.max(performance.now(), lastStart + TIMING.statusGapMs))
  }

  /** One writer timer. A new due time replaces the pending one only when it is earlier. */
  function armWriter(at: number): void {
    if (writerTimer !== null && writerDueAt <= at) return
    if (writerTimer !== null) clearTimeout(writerTimer)
    writerDueAt = at
    writerTimer = setTimeout(writerFire, Math.max(0, at - performance.now()))
  }

  function writerFire(): void {
    writerTimer = null
    if (stopped || !dirty || live) return // a settle asks again when a call ends
    const now = performance.now()
    if (now < pauseUntil) return armWriter(pauseUntil)
    if (now < lastStart + TIMING.statusGapMs) return armWriter(lastStart + TIMING.statusGapMs)
    sendNow()
  }

  /** Sends the newest state. The caller has checked that no call is live and the gap and pause have passed. */
  function sendNow(): void {
    if (stopped || live) return
    dirty = false
    live = true
    lastStart = performance.now()
    // Every call carries the whole newest state, the hover text included. It adds no call of its own.
    const tip = hoverNow()
    const call: WriterCall = { shown: shownOf(state, tip), timedOut: false, done: false }
    sentTip = tip
    const params = {
      id: STATUS_BAR_ID,
      text: statusText(state, locale, petPos, pet),
      tone: toneFor(state),
      tooltip: tip
    }
    let raw: Promise<unknown>
    try {
      raw = Promise.resolve(orca.host.call('statusBar.update', params as never))
    } catch (error) {
      raw = Promise.reject(error)
    }
    raw.then(
      () => answered(call, null),
      (error) => answered(call, error ?? new Error('status bar call failed'))
    )
    withTimeout(raw, TIMING.hostCallTimeoutMs).catch((error) => {
      // Given up on. The call may still answer; it no longer holds the live slot.
      if (call.done || error?.message !== TIMEOUT_MESSAGE || stopped) return
      call.timedOut = true
      failed(error)
    })
  }

  function answered(call: WriterCall, error: unknown): void {
    call.done = true
    if (stopped) return
    if (call.timedOut) {
      // Given up on, and now answered: Orca applied what it carried. One send if that differs from the newest
      // state. That send is a new call, so the check does not repeat unless the state changes again.
      if (error === null && call.shown !== shownOf(state, hoverNow())) {
        dirty = true
        requestSend()
      }
      return
    }
    live = false
    if (error === null) {
      backoffMs = TIMING.statusBackoffBaseMs
      if (dirty) requestSend()
      return
    }
    failed(error)
  }

  function failed(error: unknown): void {
    live = false
    dirty = true
    const { pauseMs, backoffMs: next } = writerPauseFor(error, backoffMs)
    backoffMs = next
    pauseUntil = performance.now() + pauseMs
    armWriter(pauseUntil)
  }

  // The pet moves only while petStepMs says so: a timer exists only then.
  function syncPet(): void {
    const step = stopped ? null : petStepMs(state, Date.now())
    if (step === null) return stopPet()
    if (stepTimer !== null && stepMs === step) return
    armStep(step)
  }

  function armStep(ms: number): void {
    setStepTimer(ms, ms)
  }

  /** The step timer fires after `delay`; `ms` is the pet's step, which syncPet compares. */
  function setStepTimer(delay: number, ms: number): void {
    if (stepTimer !== null) clearTimeout(stepTimer)
    stepMs = ms
    stepTimer = setTimeout(onStep, delay)
  }

  function stopPet(): void {
    if (stepTimer !== null) clearTimeout(stepTimer)
    stepTimer = null
    stepMs = null
  }

  function onStep(): void {
    stepTimer = null
    stepMs = null
    if (stopped) return
    const now = performance.now()
    const step = petStepMs(state, Date.now())
    // Still (loading, unreadable, stale, asleep or nobody working): no step and no timer.
    if (step === null) return
    // A live call or a pause skips this step: the position stays and nothing queues.
    if (live || now < pauseUntil) return armStep(step)
    // Within the gap after the last call the step waits for the gap to end (it is not skipped).
    const gapLeft = lastStart + TIMING.statusGapMs - now
    if (gapLeft > 0) return setStepTimer(gapLeft, step)
    petPos = nextPetPosition(petPos, pet, petsFor(state.working))
    sendNow()
    armStep(step)
  }

  // Bursts of events collapse into one read. The read happens debounce after the last event,
  // or maxWait after the first unread event, whichever comes first. It never starts sooner than
  // minReadGapMs after the previous read, so steady events cause about one read per gap.
  function schedule(scope: Scope): void {
    if (stopped) return
    if (scope.all) burst.all = true
    for (const id of scope.ids ?? []) burst.ids.add(id)
    const now = performance.now()
    if (firstUnreadAt === null) firstUnreadAt = now
    if (debounce) clearTimeout(debounce)
    const wait = Math.max(0, Math.min(TIMING.debounceMs, firstUnreadAt + TIMING.maxWaitMs - now))
    debounce = setTimeout(fire, wait)
  }

  function fire(): void {
    debounce = null
    if (stopped) return
    const gapLeft = lastReadAt + TIMING.minReadGapMs - performance.now()
    if (gapLeft > 0) {
      // Keep the burst (and the first-unread time) until the gap has passed.
      debounce = setTimeout(fire, gapLeft)
      return
    }
    firstUnreadAt = null
    const take = burst
    burst = { all: false, ids: new Set() }
    void coalescer.request({ all: take.all, ids: [...take.ids] })
  }

  // A full re-read on a timer, so a missed event (or a pane closed without one) is corrected.
  // One timer at a time. A new delay replaces the pending one only when it is earlier.
  function armReconcile(delay: number): void {
    if (stopped) return
    const dueAt = performance.now() + delay
    if (reconcileTimer !== null && reconcileDueAt <= dueAt) return
    if (reconcileTimer !== null) clearTimeout(reconcileTimer)
    reconcileDueAt = dueAt
    reconcileTimer = setTimeout(() => {
      reconcileTimer = null
      void coalescer.request({ all: true }).then(() => armReconcile(nextReconcileMs(state, reader.backoffLeftMs())))
    }, delay)
  }

  // No panel asks this: `orca plugin dev request . busy.state` does, to check the counts from the command line.
  orca.panels.handle('busy.state', async () => ({ ...state, pet }))

  const subscriptions = [
    // Pressing the status bar item. The writer sends the new text; nothing is read, and the pet keeps its place.
    orca.commands.register(SWITCH_PET_COMMAND, () => {
      pet = nextPet(pet)
      statusChanged()
    }),
    orca.events.on('agent.status.changed', (payload) => {
      const id = eventWorkspaceId(payload)
      // Only that workspace's agents need reading again; without an id, read everything.
      schedule(id !== null ? { ids: [id] } : { all: true })
    }),
    orca.events.on('workspace.created', () => schedule({ all: true })),
    orca.events.on('workspace.removed', () => schedule({ all: true }))
  ]

  // Orca's status bar keeps the text it was given. This watchdog turns a reading older than
  // staleAfterMs into "unable to read" even when no read has happened since (review F4). It cannot
  // help when the worker itself has stopped: then nothing runs and the bar keeps its last text.
  watchdog = setInterval(() => {
    if (!stopped && state.status === 'ok' && effectiveState(state, Date.now()).status !== 'ok') {
      publish(makeState(null, Date.now()))
    }
    refreshDone()
  }, TIMING.watchdogMs)

  teardown = () => {
    stopped = true
    reader.close()
    stopPet()
    if (writerTimer !== null) clearTimeout(writerTimer)
    writerTimer = null
    dirty = false
    if (debounce) clearTimeout(debounce)
    if (reconcileTimer) clearTimeout(reconcileTimer)
    if (watchdog) clearInterval(watchdog)
    reconcileTimer = null
    for (const sub of subscriptions) sub.dispose()
  }

  void coalescer.request({ all: true }).then(() => armReconcile(nextReconcileMs(state, reader.backoffLeftMs())))
}

let teardown: (() => void) | null = null

export function deactivate(): void {
  teardown?.()
  teardown = null
}

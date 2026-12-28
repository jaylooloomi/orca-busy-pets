// Busy Pets' worker. Orca runs it as a trusted worker (it reads agent state, so it needs
// approval). It only reads each local agent's `state`; titles, tasks, sessions and terminal text
// are never kept, shown or logged. It sends no network requests and controls no agent.
// This file connects the parts and owns the events, the command and the reconcile timer: the reader (host reads,
// reader.js), the status bar writer (status-bar-writer.ts), the pet's animation (pet-animation.ts). The counts and
// the bar text are in counts.js and track.js.
import type { OrcaWorkerApi } from 'orca/worker'
import { TIMING, nextReconcileMs } from './timing.js'
import { createCoalescer, createReader, isLocalRow } from './reader.js'
import { effectiveState, makeState } from './counts.js'
import { statusText, toneFor, tooltipText } from './track.js'
import { localeFor } from './i18n.js'
import { DEFAULT_PET, nextPet } from './pets.js'
import { createStatusBarWriter } from './status-bar-writer'
import { createPetAnimation } from './pet-animation'

const SWITCH_PET_COMMAND = 'busy.switchPet'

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
  // The status bar's one writer, and the pet's animation, which moves the pet and sends its steps through the writer.
  // The writer reads what the bar shows, and the pet's cell, through `view`.
  const writer = createStatusBarWriter({
    updateBar: (params) => orca.host.call('statusBar.update', params as never),
    view: {
      text: (position) => statusText(state, locale, position, pet),
      tone: () => toneFor(state),
      tooltip: () => tooltipText(state, locale),
      position: () => animation.position()
    }
  })
  const animation = createPetAnimation({
    reading: () => state,
    pet: () => pet,
    writer
  })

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
    // The writer sends only for a change the bar shows (its text, tone or hover text), so a reading that leaves them
    // as they are sends nothing. The text is compared at position 0; the hover text with the one Orca shows.
    const barBefore = writer.barLine()
    state = next
    deps.onReading?.(next)
    writer.readingChanged(barBefore)
    animation.sync()
    // Whatever this reading says about the speed, the next full read follows it. A reading that
    // needs faster reads (agents appeared, or the read failed) shortens a longer wait already pending
    // (review F2).
    armReconcile(nextReconcileMs(state, reader.backoffLeftMs()))
  }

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
      writer.changed()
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
    animation.stop()
    writer.stop()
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

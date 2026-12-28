// Busy Pets' worker. Orca runs it as a trusted worker (it reads agent state, so it needs
// approval). It only reads each local agent's `state`; titles, tasks, sessions and terminal text
// are never kept, shown or logged. It sends no network requests and controls no agent.
import type { OrcaWorkerApi } from 'orca/worker'
import {
  TIMING,
  TIMEOUT_MESSAGE,
  catStepMs,
  createCoalescer,
  createReader,
  framePauseFor,
  fullPauseFor,
  isLocalRow,
  makeState,
  nextCatPosition,
  nextReconcileMs,
  pickLocale,
  statusText,
  toneFor,
  withTimeout
} from './busy-logic.js'

const STATUS_BAR_ID = 'busy'

/** One statusBar.update the worker made: a full update (counts) or a cat frame (id and text only). */
type BarCall = { kind: 'frame' | 'full'; seq: number; timedOut: boolean; done: boolean }
type BarParams = { id: string; text: string; tone?: string; tooltip?: string }

// Public state: counts and a status only. The panel gets this through `busy.state` and `busy.changed`.
export type BusyState = {
  status: 'loading' | 'ok' | 'error'
  working: number
  waiting: number
  capped: boolean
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
    return pickLocale(read())
  } catch {
    return 'en'
  }
}

export default function activate(orca: OrcaWorkerApi): void {
  activateWith(orca, {})
}

export function activateWith(orca: OrcaWorkerApi, deps: WorkerDeps): void {
  let state: BusyState = { status: 'loading', working: 0, waiting: 0, capped: false, animation: 'sleep', updatedAt: null }
  // Starts from the computer's language, so the first status bar text is not English by default.
  // The panel's reported locale wins from then on (busy.locale), in either direction.
  let locale = startLocale(deps.systemLocale ?? readSystemLocale)
  let stopped = false
  let debounce: ReturnType<typeof setTimeout> | null = null
  let firstUnreadAt: number | null = null
  let reconcileTimer: ReturnType<typeof setTimeout> | null = null
  let reconcileDueAt = 0
  let watchdog: ReturnType<typeof setInterval> | null = null
  // Event ids (or "everything") collected during one burst, read once when the burst settles.
  let burst: { all: boolean; ids: Set<string> } = { all: false, ids: new Set() }
  // When the last read started. A new event read waits for the minimum gap after it (review item 2).
  let lastReadAt = 0
  // The status bar (busy-logic.js catStepMs). Two kinds of call go to statusBar.update: full updates
  // (counts, tone, tooltip) and cat frames (id and text). Ordering rules:
  //  - a full update is never held back by a frame: it goes out at once unless another full is in flight;
  //  - a full update in flight is never overlapped: a newer state waits and is sent when it settles;
  //  - a frame starts only when no full update is in flight or owed, and only one frame is live;
  //  - a call that settles after a newer full update was made (late, or a frame that landed after it) causes
  //    a corrective full update, with the current state; a rejected or timed-out full is retried.
  let catPos = 0
  let fullSeq = 0
  let liveFull: BarCall | null = null
  let liveFrame: BarCall | null = null
  // The newest state has not been accepted yet (a full update failed, or a newer one is waiting).
  let owed = false
  let fullRetryTimer: ReturnType<typeof setTimeout> | null = null
  let fullBackoffMs = TIMING.fullBackoffBaseMs
  const abandoned = { frame: 0, full: 0 }
  let frameTimer: ReturnType<typeof setTimeout> | null = null
  // The step the pending frame timer was armed for; null when it was armed for a pause.
  let frameStep: number | null = null
  let framePauseUntil = 0
  let frameBackoffMs = TIMING.frameBackoffBaseMs

  const reader = createReader({
    call: (method, params) => orca.host.call(method as never, params as never) as Promise<any>,
    isLocal: isLocalRow
  })
  const coalescer = createCoalescer(
    (request) => {
      lastReadAt = Date.now()
      return reader(request)
    },
    (counts) => {
      if (!stopped) publish(makeState(counts, Date.now()))
    }
  )

  function publish(next: BusyState): void {
    state = next
    orca.panels.post('busy.changed', next)
    pushStatusBar()
    syncCat()
    // Whatever this reading says about the speed, the next full read follows it. A reading that
    // needs faster reads (agents appeared, or the read failed) shortens a longer wait already pending
    // (review F2).
    armReconcile(nextReconcileMs(state, reader.backoffLeftMs()))
  }

  // Every status bar text goes through here. The newest state is read when the call is made.
  function pushStatusBar(): void {
    sendFull()
  }

  function fullParams(): BarParams {
    return {
      id: STATUS_BAR_ID,
      text: statusText(state, locale, catPos),
      tone: toneFor(state),
      tooltip: 'Busy Pets: how busy your agents are on this computer / 這台電腦上 Agent 的忙碌程度'
    }
  }

  function sendFull(): void {
    if (stopped) return
    clearFullRetry()
    if (liveFull !== null) {
      owed = true // sent again, with the newest state, when the one in flight settles
      return
    }
    if (abandoned.full >= TIMING.fullAbandonMax) {
      owed = true
      armFullRetry(TIMING.fullBackoffMaxMs) // a hung host: poll slowly until an abandoned call answers
      return
    }
    owed = false
    fullSeq += 1
    liveFull = callBar('full', fullParams(), fullSeq)
  }

  function clearFullRetry(): void {
    if (fullRetryTimer !== null) clearTimeout(fullRetryTimer)
    fullRetryTimer = null
  }

  function armFullRetry(delay: number): void {
    clearFullRetry()
    fullRetryTimer = setTimeout(() => {
      fullRetryTimer = null
      sendFull()
    }, delay)
  }

  /** Sends one statusBar.update. Answers, failures and timeouts are handled in `settle`. */
  function callBar(kind: 'frame' | 'full', params: BarParams, seq: number): BarCall {
    const call: BarCall = { kind, seq, timedOut: false, done: false }
    let raw: Promise<unknown>
    try {
      raw = Promise.resolve(orca.host.call('statusBar.update', params as never))
    } catch (error) {
      raw = Promise.reject(error)
    }
    raw.then(
      () => settle(call, null),
      (error) => settle(call, error ?? new Error('status bar call failed'))
    )
    withTimeout(raw, TIMING.hostCallTimeoutMs).catch((error) => {
      // Gave up on it. The call may still answer; until then it counts as abandoned.
      if (call.done || error?.message !== TIMEOUT_MESSAGE || stopped) return
      call.timedOut = true
      abandoned[kind] += 1
      if (kind === 'frame' && liveFrame === call) liveFrame = null
      if (kind === 'full' && liveFull === call) liveFull = null
      failed(call, error)
    })
    return call
  }

  function settle(call: BarCall, error: unknown): void {
    call.done = true
    if (stopped) return
    const stale = call.seq !== fullSeq
    if (call.timedOut) {
      // A late answer for a call already given up on.
      abandoned[call.kind] -= 1
      if (call.kind === 'frame') {
        if (abandoned.frame < TIMING.frameAbandonMax) syncCat()
        if (stale) sendFull()
      } else if (stale || owed) {
        sendFull()
      }
      return
    }
    if (liveFrame === call) liveFrame = null
    if (liveFull === call) liveFull = null
    if (error === null) {
      if (call.kind === 'frame') {
        frameBackoffMs = TIMING.frameBackoffBaseMs
        if (stale) sendFull()
      } else {
        fullBackoffMs = TIMING.fullBackoffBaseMs
        if (stale || owed) sendFull()
        else syncCat() // accepted: the cat may move again
      }
      return
    }
    failed(call, error)
    if (call.kind === 'frame' && stale) sendFull()
  }

  function failed(call: BarCall, error: unknown): void {
    if (call.kind === 'frame') {
      // Rate limited or failed: pause (retryAfterMs when given), then carry on later.
      const { pauseMs, backoffMs } = framePauseFor(error, frameBackoffMs)
      framePauseUntil = Date.now() + pauseMs
      frameBackoffMs = backoffMs
      return
    }
    owed = true
    // A newer full update in flight decides the bar; otherwise retry this newest state after a pause.
    if (liveFull === null) {
      const { pauseMs, backoffMs } = fullPauseFor(error, fullBackoffMs)
      fullBackoffMs = backoffMs
      armFullRetry(pauseMs)
    }
  }

  // The cat moves only while catStepMs says so: a timer exists only then. A timer already armed for the
  // same step is kept, so a count change does not restart the stride. The position is never reset.
  function syncCat(): void {
    const step = stopped ? null : catStepMs(state, Date.now())
    if (step === null) return stopFrames()
    if (frameTimer !== null && frameStep === step) return
    armFrame(step, step)
  }

  function armFrame(delay: number, forStep: number | null): void {
    if (frameTimer !== null) clearTimeout(frameTimer)
    frameStep = forStep
    frameTimer = setTimeout(onFrame, delay)
  }

  function stopFrames(): void {
    if (frameTimer !== null) clearTimeout(frameTimer)
    frameTimer = null
    frameStep = null
  }

  function onFrame(): void {
    frameTimer = null
    frameStep = null
    if (stopped) return
    const now = Date.now()
    const step = catStepMs(state, now)
    // Still (loading, unreadable, stale, asleep or nobody working): no frame and no timer.
    if (step === null) return
    if (now < framePauseUntil) return armFrame(framePauseUntil - now, null)
    // One frame in flight: skip this one.
    if (liveFrame !== null) return armFrame(step, step)
    // A hung host: no more frames until an abandoned one answers (settle restarts the cat).
    if (abandoned.frame >= TIMING.frameAbandonMax) return
    // A full update in flight or owed comes first; the cat restarts (syncCat) when it is accepted.
    if (liveFull !== null || owed) return
    sendFrame()
    armFrame(step, step)
  }

  function sendFrame(): void {
    catPos = nextCatPosition(catPos)
    liveFrame = callBar('frame', { id: STATUS_BAR_ID, text: statusText(state, locale, catPos) }, fullSeq)
  }

  // Bursts of events collapse into one read. The read happens debounce after the last event,
  // or maxWait after the first unread event, whichever comes first. It never starts sooner than
  // minReadGapMs after the previous read, so steady events cause about one read per gap.
  function schedule(scope: Scope): void {
    if (stopped) return
    if (scope.all) burst.all = true
    for (const id of scope.ids ?? []) burst.ids.add(id)
    const now = Date.now()
    if (firstUnreadAt === null) firstUnreadAt = now
    if (debounce) clearTimeout(debounce)
    const wait = Math.max(0, Math.min(TIMING.debounceMs, firstUnreadAt + TIMING.maxWaitMs - now))
    debounce = setTimeout(fire, wait)
  }

  function fire(): void {
    debounce = null
    if (stopped) return
    const gapLeft = lastReadAt + TIMING.minReadGapMs - Date.now()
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
    const dueAt = Date.now() + delay
    if (reconcileTimer !== null && reconcileDueAt <= dueAt) return
    if (reconcileTimer !== null) clearTimeout(reconcileTimer)
    reconcileDueAt = dueAt
    reconcileTimer = setTimeout(() => {
      reconcileTimer = null
      void coalescer.request({ all: true }).then(() => armReconcile(nextReconcileMs(state, reader.backoffLeftMs())))
    }, delay)
  }

  orca.panels.handle('busy.state', async () => state)
  orca.panels.handle('busy.locale', async (input) => {
    const next = pickLocale((input as { locale?: string } | null)?.locale)
    if (next !== locale) {
      locale = next
      pushStatusBar()
    }
    return { locale }
  })

  const subscriptions = [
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
    if (!stopped && state.status === 'ok' && Date.now() - (state.updatedAt ?? 0) > TIMING.staleAfterMs) {
      publish(makeState(null, Date.now()))
    }
  }, TIMING.watchdogMs)

  teardown = () => {
    stopped = true
    stopFrames()
    clearFullRetry()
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

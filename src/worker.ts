// Busy Pets' worker. Orca runs it as a trusted worker (it reads agent state, so it needs
// approval). It only reads each local agent's `state`; titles, tasks, sessions and terminal text
// are never kept, shown or logged. It sends no network requests and controls no agent.
import type { OrcaWorkerApi } from 'orca/worker'
import {
  TIMING,
  catStepMs,
  createCoalescer,
  createReader,
  framePauseFor,
  isLocalRow,
  makeState,
  nextCatPosition,
  nextReconcileMs,
  pickLocale,
  statusText,
  toneFor
} from './busy-logic.js'
import { petFor } from './pets.js'

const STATUS_BAR_ID = 'busy'

// Public state: counts and a status only. The panel gets this through `busy.state` and `busy.changed`.
// `pet` is added to both (PanelState).
export type BusyState = {
  status: 'loading' | 'ok' | 'error'
  working: number
  waiting: number
  capped: boolean
  animation: 'sleep' | 'walk' | 'trot' | 'sprint'
  updatedAt: number | null
}

/** What the panel gets. `pet` is null until a panel has told this worker which pet was chosen. */
export type PanelState = BusyState & { pet: string | null }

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
  // The chosen pet, told by the panel (busy.pet). Kept in memory only: a new worker starts at null, shows
  // the cat, and an open panel that remembers a choice answers null by sending it again.
  let pet: string | null = null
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
  // The status bar cat (busy-logic.js catStepMs). Its frames send only id and text, one at a time.
  // barSeq counts full status bar updates, so a frame that answers after one can be replaced.
  let catPos = 0
  let barSeq = 0
  let frameTimer: ReturnType<typeof setTimeout> | null = null
  // The step the pending frame timer was armed for; null when it was armed for a pause.
  let frameStep: number | null = null
  let frameInFlight = false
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

  const panelState = (): PanelState => ({ ...state, pet })

  function publish(next: BusyState): void {
    state = next
    orca.panels.post('busy.changed', panelState())
    pushStatusBar()
    syncCat()
    // Whatever this reading says about the speed, the next full read follows it. A reading that
    // needs faster reads (agents appeared, or the read failed) shortens a longer wait already pending
    // (review F2).
    armReconcile(nextReconcileMs(state, reader.backoffLeftMs()))
  }

  function pushStatusBar(): void {
    barSeq += 1
    void orca.host
      .call('statusBar.update', {
        id: STATUS_BAR_ID,
        text: statusText(state, locale, catPos, petFor(pet).id),
        tone: toneFor(state),
        tooltip: 'Busy Pets: how busy your agents are on this computer / 這台電腦上 Agent 的忙碌程度'
      })
      .catch(() => {
        // The status bar is optional; the panel still updates.
      })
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
    // The last frame has not answered yet: skip this one, never two in flight.
    if (frameInFlight) return armFrame(step, step)
    sendFrame()
    armFrame(step, step)
  }

  function sendFrame(): void {
    const petId = petFor(pet).id
    catPos = nextCatPosition(catPos, petId)
    const text = statusText(state, locale, catPos, petId)
    const seq = barSeq
    frameInFlight = true
    void orca.host
      .call('statusBar.update', { id: STATUS_BAR_ID, text })
      .then(
        () => {
          frameBackoffMs = TIMING.frameBackoffBaseMs
        },
        (error) => {
          // Rate limited or failed: pause (retryAfterMs when given), then carry on later.
          const { pauseMs, backoffMs } = framePauseFor(error, frameBackoffMs)
          framePauseUntil = Date.now() + pauseMs
          frameBackoffMs = backoffMs
        }
      )
      .finally(() => {
        frameInFlight = false
        // A full update went out while this frame was in flight: the frame may have landed after it,
        // so the bar gets the current text again. Newer counts and errors always win.
        if (!stopped && barSeq !== seq) pushStatusBar()
      })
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

  orca.panels.handle('busy.state', async () => panelState())
  // The person chose a pet in a panel: the status bar and every other open panel follow. No read is made.
  orca.panels.handle('busy.pet', async (input) => {
    const next = petFor((input as { pet?: unknown } | null)?.pet).id
    if (next !== pet) {
      pet = next
      orca.panels.post('busy.changed', panelState())
      pushStatusBar()
    }
    return { pet }
  })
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

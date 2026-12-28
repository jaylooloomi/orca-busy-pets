// Busy Pets' worker. Orca runs it as a trusted worker (it reads agent state, so it needs
// approval). It only reads each local agent's `state`; titles, tasks, sessions and terminal text
// are never kept, shown or logged. It sends no network requests and controls no agent.
import type { OrcaWorkerApi } from 'orca/worker'
import {
  TIMING,
  createCoalescer,
  createReader,
  makeState,
  nextReconcileMs,
  pickLocale,
  statusText,
  toneFor
} from './busy-logic.js'

const STATUS_BAR_ID = 'busy'

// Public state: counts and a status only. The panel gets this through `busy.state` and `busy.changed`.
export type BusyState = {
  status: 'loading' | 'ok' | 'error'
  working: number
  waiting: number
  capped: boolean
  animation: 'sleep' | 'walk' | 'trot' | 'sprint'
  updatedAt: number | null
}

/** A workspace counts as local when its host is `local`, or when it records no host (plan section 4). */
function isLocal(row: { hostId: string | null }): boolean {
  return row.hostId === null || row.hostId === 'local'
}

type Scope = { all?: boolean; ids?: string[] }

export default function activate(orca: OrcaWorkerApi): void {
  let state: BusyState = { status: 'loading', working: 0, waiting: 0, capped: false, animation: 'sleep', updatedAt: null }
  // The panel reports its locale once; the status bar text follows it. The worker cannot read
  // Orca's locale itself (OrcaWorkerApi has no locale field).
  let locale = 'en'
  let stopped = false
  let debounce: ReturnType<typeof setTimeout> | null = null
  let firstUnreadAt: number | null = null
  let reconcileTimer: ReturnType<typeof setTimeout> | null = null
  // Event ids (or "everything") collected during one burst, read once when the burst settles.
  let burst: { all: boolean; ids: Set<string> } = { all: false, ids: new Set() }

  const reader = createReader({
    call: (method, params) => orca.host.call(method as never, params as never) as Promise<any>,
    isLocal
  })
  const coalescer = createCoalescer(
    (dirty) => reader(dirty),
    (counts) => {
      if (!stopped) publish(makeState(counts, Date.now()))
    }
  )

  function publish(next: BusyState): void {
    state = next
    orca.panels.post('busy.changed', next)
    pushStatusBar()
  }

  function pushStatusBar(): void {
    void orca.host
      .call('statusBar.update', {
        id: STATUS_BAR_ID,
        text: statusText(state, locale),
        tone: toneFor(state),
        tooltip: 'Busy Pets: how busy your agents are on this computer / 這台電腦上 Agent 的忙碌程度'
      })
      .catch(() => {
        // The status bar is optional; the panel still updates.
      })
  }

  // Bursts of events collapse into one read. The read happens debounce after the last event,
  // or maxWait after the first unread event, whichever comes first.
  function schedule(scope: Scope): void {
    if (stopped) return
    if (scope.all) burst.all = true
    for (const id of scope.ids ?? []) burst.ids.add(id)
    const now = Date.now()
    if (firstUnreadAt === null) firstUnreadAt = now
    if (debounce) clearTimeout(debounce)
    const wait = Math.max(0, Math.min(TIMING.debounceMs, firstUnreadAt + TIMING.maxWaitMs - now))
    debounce = setTimeout(() => {
      debounce = null
      firstUnreadAt = null
      const take = burst
      burst = { all: false, ids: new Set() }
      void coalescer.request({ all: take.all, ids: [...take.ids] })
    }, wait)
  }

  // A full re-read on a timer, so a missed event (or a pane closed without one) is corrected.
  // The delay is short while agents are counted and long while nothing is (see nextReconcileMs).
  function scheduleReconcile(delay: number): void {
    if (stopped) return
    reconcileTimer = setTimeout(() => {
      reconcileTimer = null
      void coalescer.request({ all: true }).then(() => scheduleReconcile(nextReconcileMs(state)))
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
      const id = (payload as { workspaceId?: string | null } | null)?.workspaceId
      // Only that workspace's agents need reading again; without an id, read everything.
      schedule(typeof id === 'string' ? { ids: [id] } : { all: true })
    }),
    orca.events.on('workspace.created', () => schedule({ all: true })),
    orca.events.on('workspace.removed', () => schedule({ all: true }))
  ]

  teardown = () => {
    stopped = true
    if (debounce) clearTimeout(debounce)
    if (reconcileTimer) clearTimeout(reconcileTimer)
    for (const sub of subscriptions) sub.dispose()
  }

  void coalescer.request({ all: true }).then(() => scheduleReconcile(nextReconcileMs(state)))
}

let teardown: (() => void) | null = null

export function deactivate(): void {
  teardown?.()
  teardown = null
}

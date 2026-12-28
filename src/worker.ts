// Busy Pets' worker. Orca runs it as a trusted worker (it reads agent state, so it needs
// approval). It only reads each local agent's `state`; titles, tasks, sessions and terminal text
// are never kept, shown or logged. It sends no network requests and controls no agent.
import type { OrcaWorkerApi } from 'orca/worker'
import { makeState, pickLocale, readCounts, statusText } from './busy-logic.js'

const STATUS_BAR_ID = 'busy'
/** Reconcile even without events, so a missed event is corrected within this many ms. */
const RECONCILE_MS = 5000
/** Events arrive in bursts; wait this long after the last one before reading... */
const DEBOUNCE_MS = 200
/** ...but never longer than this after the first unread event, so a steady stream still updates. */
const MAX_WAIT_MS = 1000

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

export default function activate(orca: OrcaWorkerApi): void {
  let state: BusyState = { status: 'loading', working: 0, waiting: 0, capped: false, animation: 'sleep', updatedAt: null }
  // The panel reports its locale once; the status bar text follows it. The worker cannot read
  // Orca's locale itself (OrcaWorkerApi has no locale field).
  let locale = 'en'
  let running: Promise<void> | null = null
  let again = false
  let timer: ReturnType<typeof setTimeout> | null = null
  let firstUnreadAt: number | null = null
  let reconcile: ReturnType<typeof setInterval> | null = null
  let stopped = false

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
        tone: state.status === 'ok' ? (state.waiting > 0 ? 'warning' : 'neutral') : 'danger',
        tooltip: 'Busy Pets: how busy your agents are on this computer / 這台電腦上 Agent 的忙碌程度'
      })
      .catch(() => {
        // The status bar is optional; the panel still updates.
      })
  }

  async function refresh(): Promise<void> {
    if (running) {
      again = true
      return running
    }
    running = (async () => {
      do {
        again = false
        const counts = await readCounts(
          (method, params) => orca.host.call(method as never, params as never) as Promise<any>,
          isLocal
        )
        if (stopped) return
        publish(makeState(counts, Date.now()))
      } while (again && !stopped)
    })().finally(() => {
      running = null
    })
    return running
  }

  // Bursts of events collapse into one read. The read happens DEBOUNCE_MS after the last event,
  // or MAX_WAIT_MS after the first unread event, whichever comes first.
  function schedule(): void {
    if (stopped) return
    const now = Date.now()
    if (firstUnreadAt === null) firstUnreadAt = now
    if (timer) clearTimeout(timer)
    const wait = Math.max(0, Math.min(DEBOUNCE_MS, firstUnreadAt + MAX_WAIT_MS - now))
    timer = setTimeout(() => {
      timer = null
      firstUnreadAt = null
      void refresh()
    }, wait)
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
    orca.events.on('agent.status.changed', schedule),
    orca.events.on('workspace.created', schedule),
    orca.events.on('workspace.removed', schedule)
  ]

  reconcile = setInterval(() => void refresh(), RECONCILE_MS)
  void refresh()

  teardown = () => {
    stopped = true
    if (timer) clearTimeout(timer)
    if (reconcile) clearInterval(reconcile)
    for (const sub of subscriptions) sub.dispose()
  }
}

let teardown: (() => void) | null = null

export function deactivate(): void {
  teardown?.()
  teardown = null
}

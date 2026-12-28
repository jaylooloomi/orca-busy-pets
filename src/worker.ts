// Busy Pets' worker. Orca runs it as a trusted worker (it reads agent state, so it needs
// approval). It only reads each local agent's `state`; titles, tasks, sessions and terminal text
// are never kept, shown or logged. It sends no network requests and controls no agent.
import type { OrcaWorkerApi } from 'orca/worker'
import { countAgents, makeState, statusText } from './busy-logic.js'

const STATUS_BAR_ID = 'busy'
/** Reconcile even without events, so a missed event is corrected within this many ms. */
const RECONCILE_MS = 5000
/** Events arrive in bursts; wait this long after the last one before reading. */
const DEBOUNCE_MS = 200

type LocalWorkspace = { id: string }
type Listed = { workspaces: { id: string; hostId: string | null }[]; truncated: boolean }
type AgentList = { agents: { terminalId: string | null; state: string }[] }

// Public state: counts and a status only. The panel gets this through `busy.state` and `busy.changed`.
export type BusyState = {
  status: 'loading' | 'ok' | 'error'
  working: number
  waiting: number
  animation: 'sleep' | 'walk' | 'trot' | 'sprint'
  updatedAt: number | null
}

/** A workspace counts as local when its host is `local`, or when it records no host (plan section 4). */
function isLocal(row: { hostId: string | null }): boolean {
  return row.hostId === null || row.hostId === 'local'
}

export default function activate(orca: OrcaWorkerApi): void {
  let state: BusyState = { status: 'loading', working: 0, waiting: 0, animation: 'sleep', updatedAt: null }
  let running: Promise<void> | null = null
  let again = false
  let timer: ReturnType<typeof setTimeout> | null = null
  let reconcile: ReturnType<typeof setInterval> | null = null
  let stopped = false

  // One read of every local workspace. Any failed read makes the whole reading "error" (never 0).
  async function readCounts(): Promise<{ working: number; waiting: number } | null> {
    const listed = (await orca.host.call('workspace.list')) as Listed
    // A truncated list could hide agents, so the total would be wrong; report it as unreadable.
    if (listed.truncated) return null
    const local: LocalWorkspace[] = listed.workspaces.filter(isLocal)
    const answers = await Promise.allSettled(
      local.map((ws) => orca.host.call('agents.list', { workspaceId: ws.id }) as Promise<AgentList>)
    )
    const lists: { workspaceId: string; agents: AgentList['agents'] }[] = []
    for (let i = 0; i < answers.length; i++) {
      const answer = answers[i]
      if (answer.status !== 'fulfilled') return null
      lists.push({ workspaceId: local[i].id, agents: answer.value.agents })
    }
    return countAgents(lists)
  }

  function publish(next: BusyState): void {
    state = next
    orca.panels.post('busy.changed', next)
    void orca.host
      .call('statusBar.update', {
        id: STATUS_BAR_ID,
        text: statusText(next),
        tone: next.status === 'ok' ? (next.waiting > 0 ? 'warning' : 'neutral') : 'danger',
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
        let counts: { working: number; waiting: number } | null
        try {
          counts = await readCounts()
        } catch {
          counts = null
        }
        if (stopped) return
        publish(makeState(counts, Date.now()))
      } while (again && !stopped)
    })().finally(() => {
      running = null
    })
    return running
  }

  // Bursts of events collapse into one read, shortly after the last one.
  function schedule(): void {
    if (stopped) return
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => {
      timer = null
      void refresh()
    }, DEBOUNCE_MS)
  }

  orca.panels.handle('busy.state', async () => state)

  const subscriptions = [
    orca.events.on('agent.status.changed', schedule),
    orca.events.on('workspace.created', schedule),
    orca.events.on('workspace.removed', schedule)
  ]

  reconcile = setInterval(() => void refresh(), RECONCILE_MS)
  void refresh()

  // Store the teardown so deactivate() can reach it.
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

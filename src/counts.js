// Counting rules and the published state for Busy Pets: which agents count as working, waiting or just finished,
// the state the worker publishes, and the staleness rule for it. Pure: no Orca API here. Only agent `state`,
// `stateStartedAt` and `terminalId` are read (reader.js keeps those three).
import { TIMING } from './timing.js'

/** `agents.list` returns at most this many rows per workspace and does not say when it cut
 *  (stablyai/orca plugin-workspace-projection.ts, PLUGIN_AGENT_LIST_LIMIT = 50). */
export const AGENT_LIST_CAP = 50

/** Speed buckets from plan section 3. */
export function animationFor(working) {
  if (!(working > 0)) return 'sleep'
  if (working < 5) return 'walk'
  if (working < 10) return 'trot'
  if (working < 15) return 'run'
  if (working < 20) return 'dash'
  return 'sprint'
}

//** A "just finished" agent: done, its state began no more than this long ago, and not in the future. */
export const DONE_WINDOW_MS = 24 * 60 * 60 * 1000

/**
 * Whether a workspace path is inside a bot's home, `.orca/bots/` (Orca's bot home, bot-home.ts). An agent there
 * that is done only means a chat turn ended, so it is never counted as just finished. Either kind of slash, any case.
 */
export function isBotPath(path) {
  return typeof path === 'string' && /(^|\/)\.orca\/bots\//i.test(path.replace(/\\/g, '/'))
}

/** Whether a row is done and its state began within DONE_WINDOW_MS before `now`, and not after it. */
export function isRecentDone(agent, now) {
  const started = agent.stateStartedAt
  return (
    agent.state === 'done' &&
    typeof started === 'number' &&
    Number.isFinite(started) &&
    started <= now &&
    now - started <= DONE_WINDOW_MS
  )
}

/**
 * Adds up the agent lists of several workspaces.
 * @param {{ workspaceId: string, agents: { terminalId: string | null, state: string, stateStartedAt?: number }[], inBot?: boolean }[]} lists
 *   one entry per local workspace, as `agents.list({ workspaceId })` answered it. `inBot` is true when the
 *   workspace's path is inside a bot's home (isBotPath).
 * @param {number} now ms since the epoch; the "just finished" window is measured from it.
 * @param {{ workspaceId: string, agents: { terminalId: string | null, state: string, stateStartedAt?: number }[] }[]} [swept]
 *   the kept rows of inactive workspaces (the sweep). They add only to `done`, after the counted lists, with the same de-duplication.
 * @returns {{ working: number, waiting: number, done: number, capped: boolean }}
 *   `working` counts state "working"; `waiting` counts "blocked" and "waiting" (both need a person); `done` counts
 *   the agents isRecentDone and not in a bot's home. Other states and unknown states are not counted. An agent that
 *   shows up twice is counted once.
 *   `capped` is true when a workspace returned the full cap, so the real total may be higher.
 *   Done rows fill that cap too: agents.list cannot filter by state, so a full list of done rows
 *   could hide a live one. Workspaces Orca reports as "inactive" are never read, so they never cap.
 */
export function countAgents(lists, now = Date.now(), swept = []) {
  const seen = new Set()
  let working = 0
  let waiting = 0
  let done = 0
  let capped = false
  for (const list of lists) {
    if (list.agents.length >= AGENT_LIST_CAP) capped = true
    list.agents.forEach((agent, index) => {
      // A terminal id names one agent. Without one, the workspace and row position do.
      const key = agent.terminalId ?? `${list.workspaceId}#${index}`
      if (seen.has(key)) return
      seen.add(key)
      if (agent.state === 'working') working += 1
      else if (agent.state === 'blocked' || agent.state === 'waiting') waiting += 1
      else if (list.inBot !== true && isRecentDone(agent, now)) done += 1
    })
  }
  // Inactive workspaces (the sweep) add only to done. A row already counted above is not counted twice.
  for (const list of swept) {
    list.agents.forEach((agent, index) => {
      const key = agent.terminalId ?? `${list.workspaceId}#${index}`
      if (seen.has(key) || !isRecentDone(agent, now)) return
      seen.add(key)
      done += 1
    })
  }
  return { working, waiting, done, capped }
}

/**
 * The state the worker publishes. A read failure yields status "error" and no counts, so the
 * status bar can say "unable to read" and never show 0.
 * @param {{ working: number, waiting: number, done: number, capped: boolean } | null} counts null when unreadable
 * @param {number} updatedAt ms since the epoch
 */
export function makeState(counts, updatedAt, doneIncomplete = false) {
  if (!counts) {
    return { status: 'error', working: 0, waiting: 0, done: 0, capped: false, doneCapped: false, animation: 'sleep', updatedAt }
  }
  return {
    status: 'ok',
    working: counts.working,
    waiting: counts.waiting,
    done: counts.done,
    capped: counts.capped === true,
    // The just-finished count is a minimum until the first sweep has read every inactive workspace.
    doneCapped: doneIncomplete === true,
    animation: animationFor(counts.working),
    updatedAt
  }
}

/**
 * A reading older than TIMING.staleAfterMs is shown as unreadable: the worker may have stopped
 * reading (review M2). So is one further than that in the future: the computer's clock was set back since, and
 * the next read replaces it. "loading" is not an error and stays loading.
 */
export function effectiveState(state, now) {
  if (state.status === 'ok' && Math.abs(now - state.updatedAt) > TIMING.staleAfterMs) {
    return { ...state, status: 'error' }
  }
  return state
}

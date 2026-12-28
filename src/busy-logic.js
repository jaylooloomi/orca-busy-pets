// Pure counting, reading and speed rules for Busy Pets. No Orca API here, so the worker, the panel
// and the tests all share one implementation. Only agent `state` is read; no title, task, session
// or terminal text is ever kept (plan section 4).

/** `agents.list` returns at most this many rows per workspace and does not say when it cut
 *  (stablyai/orca plugin-workspace-projection.ts, PLUGIN_AGENT_LIST_LIMIT = 50). */
export const AGENT_LIST_CAP = 50

/**
 * Timing and limits. Plain numbers in one object so tests can shorten them and restore them.
 * - activeReconcileMs: full re-read while something is counted (or the last read failed).
 * - idleReconcileMs: full re-read while nothing is counted. Events still trigger reads at once.
 * - debounceMs / maxWaitMs: an event burst is read once, DEBOUNCE after its last event, or
 *   MAX_WAIT after its first unread event (plan: updates within 2 s).
 * - hostCallTimeoutMs: no host call may hold the numbers forever (review M2).
 * - staleAfterMs: a published reading older than this is shown as "unable to read".
 * - watchdogMs: how often the worker checks that its reading is not older than staleAfterMs (review F4).
 * - backoffBaseMs / backoffMaxMs: after a timed-out call, no new host call for this long; doubles on
 *   each further timeout up to backoffMaxMs, and resets on the next answer (review F5).
 * - maxInFlight: host calls issued and not yet answered, abandoned timeouts included (review F5).
 */
export const TIMING = {
  activeReconcileMs: 5000,
  idleReconcileMs: 30000,
  debounceMs: 200,
  maxWaitMs: 1000,
  hostCallTimeoutMs: 4000,
  staleAfterMs: 60000,
  watchdogMs: 5000,
  backoffBaseMs: 2000,
  backoffMaxMs: 30000,
  maxInFlight: 8
}

/** The message of the error `withTimeout` rejects with. */
export const TIMEOUT_MESSAGE = 'host call timed out'

/** Concurrent `agents.list` calls in one read. */
export const READ_CONCURRENCY = 4

/** Speed buckets from plan section 3. */
export function animationFor(working) {
  if (!(working > 0)) return 'sleep'
  if (working <= 2) return 'walk'
  if (working <= 5) return 'trot'
  return 'sprint'
}

/**
 * Adds up the agent lists of several workspaces.
 * @param {{ workspaceId: string, agents: { terminalId: string | null, state: string }[] }[]} lists
 *   one entry per local workspace, as `agents.list({ workspaceId })` answered it.
 * @returns {{ working: number, waiting: number, capped: boolean }}
 *   `working` counts state "working"; `waiting` counts "blocked" and "waiting" (both need a person).
 *   "done" and unknown states are not counted. An agent that shows up twice is counted once.
 *   `capped` is true when a workspace returned the full cap, so the real total may be higher.
 *   Done rows fill that cap too: agents.list cannot filter by state, so a full list of done rows
 *   could hide a live one. Workspaces Orca reports as "inactive" are never read, so they never cap.
 */
export function countAgents(lists) {
  const seen = new Set()
  let working = 0
  let waiting = 0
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
    })
  }
  return { working, waiting, capped }
}

/**
 * The state the worker publishes. A read failure yields status "error" and no counts, so the
 * panel can say "unable to read" and never show 0.
 * @param {{ working: number, waiting: number, capped: boolean } | null} counts null when unreadable
 * @param {number} updatedAt ms since the epoch
 */
export function makeState(counts, updatedAt) {
  if (!counts) {
    return { status: 'error', working: 0, waiting: 0, capped: false, animation: 'sleep', updatedAt }
  }
  return {
    status: 'ok',
    working: counts.working,
    waiting: counts.waiting,
    capped: counts.capped === true,
    animation: animationFor(counts.working),
    updatedAt
  }
}

/**
 * A reading older than TIMING.staleAfterMs is shown as unreadable: the worker may have stopped
 * reading (review M2). "loading" is not an error and stays loading.
 */
export function effectiveState(state, now) {
  if (state.status === 'ok' && now - state.updatedAt > TIMING.staleAfterMs) {
    return { ...state, status: 'error' }
  }
  return state
}

/** Rejects if `promise` does not settle within `ms`. The timer is always cleared. */
export function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(TIMEOUT_MESSAGE)), ms)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error) => {
        clearTimeout(timer)
        reject(error)
      }
    )
  })
}

/** Runs `fn` over `items` with at most `limit` in flight. Stops starting new items after a failure. */
async function mapLimit(items, limit, fn) {
  const out = new Array(items.length)
  let next = 0
  let failed = false
  const lanes = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (!failed && next < items.length) {
      const i = next++
      try {
        out[i] = await fn(items[i])
      } catch (error) {
        failed = true
        throw error
      }
    }
  })
  await Promise.all(lanes)
  return out
}

const UNREADABLE = Symbol('unreadable')
// The read made no host call: the host is still busy with calls it has not answered, or it is backing off.
const BLOCKED = Symbol('blocked')

/**
 * Makes the reader. One read is:
 *   1. one `workspace.list({ includeStatus: true })`: every local workspace with Orca's status for it
 *      (`status.state`, from `worktree.ps`);
 *   2. `agents.list` for the candidate workspaces, at most READ_CONCURRENCY at once. A candidate is a
 *      workspace whose status is not "inactive", or any workspace an event marked (review F3). On a full
 *      read (`dirty` null) that is every candidate; after an event, only the marked ones and any that
 *      have no cached answer yet. Other workspaces keep their last answer from the cache.
 * An event id must be the one `workspace.list` uses (review F1). An id that no listed workspace has
 * cannot be placed, so the read covers every candidate instead.
 * Host calls are bounded (review F5): no more than TIMING.maxInFlight unanswered at once, and after a
 * timed-out call no new call until the backoff ends. Such a read gives null, with no retry.
 * A workspace removed between the two lists makes `agents.list` fail; the read is then repeated
 * once with a fresh `workspace.list`. A truncated list is unreadable. Still failing gives null
 * (unreadable), never a partial total.
 * @param {{
 *   call: (method: string, params?: unknown) => Promise<any>,
 *   isLocal: (workspace: { hostId: string | null }) => boolean,
 *   attempts?: number
 * }} options
 * @returns {((dirty: Set<string> | null) => Promise<{ working: number, waiting: number, capped: boolean } | null>) & { backoffLeftMs: () => number }}
 *   `dirty` null means every candidate is read again. Never rejects. `backoffLeftMs` says how long
 *   until the host may be called again (0 when it may).
 */
export function createReader({ call, isLocal, attempts = 2 }) {
  const cache = new Map()
  // Calls issued and not yet answered, abandoned timeouts included: a timed-out call is not cancelled,
  // so it keeps its slot until Orca answers it.
  let inFlight = 0
  let backoffUntil = 0
  let backoffMs = TIMING.backoffBaseMs

  function issue(method, params) {
    if (Date.now() < backoffUntil || inFlight >= TIMING.maxInFlight) throw BLOCKED
    inFlight += 1
    let pending
    try {
      pending = Promise.resolve(call(method, params))
    } catch (error) {
      pending = Promise.reject(error)
    }
    const settle = () => {
      inFlight -= 1
    }
    pending.then(settle, settle)
    return withTimeout(pending, TIMING.hostCallTimeoutMs).then(
      (value) => {
        backoffMs = TIMING.backoffBaseMs
        return value
      },
      (error) => {
        if (error?.message === TIMEOUT_MESSAGE) {
          backoffUntil = Date.now() + backoffMs
          backoffMs = Math.min(backoffMs * 2, TIMING.backoffMaxMs)
        }
        throw error
      }
    )
  }

  async function once(dirty) {
    const listed = await issue('workspace.list', { includeStatus: true })
    // A truncated list could hide agents, so the total would be wrong: unreadable, no retry.
    if (listed.truncated) throw UNREADABLE
    const hasStatus = 'statusTruncated' in listed
    const listedIds = new Set(listed.workspaces.map((ws) => ws.id))
    // An event id that no listed workspace has cannot be placed: read every candidate instead (F1).
    const scope = dirty !== null && [...dirty].every((id) => listedIds.has(id)) ? dirty : null
    const local = listed.workspaces.filter(isLocal)
    const candidates = local.filter((ws) => {
      // The event marked this workspace: read it whatever its status says (F3). Orca's status can
      // lag the agents by about a second, so a status of "inactive" does not prove nothing runs.
      if (scope !== null && scope.has(ws.id)) return true
      // No status at all (host before 1.7): every local workspace must be read.
      if (!hasStatus) return true
      // Orca's own status for the row (worktree.ps). "inactive" means no working, waiting or active
      // agent by Orca's rules (plugin-host-workspace-list.ts: state = row.status). Chat agents have no
      // terminal, so a live-terminal count is not a usable gate; every other state is read.
      if (ws.status) return ws.status.state !== 'inactive'
      // No status for this row: read it only when the status list was cut short.
      return listed.statusTruncated === true
    })
    const ids = new Set(candidates.map((ws) => ws.id))
    for (const id of [...cache.keys()]) if (!ids.has(id)) cache.delete(id)
    const toRead = candidates.filter((ws) => scope === null || scope.has(ws.id) || !cache.has(ws.id))
    const answers = await mapLimit(toRead, READ_CONCURRENCY, (ws) => issue('agents.list', { workspaceId: ws.id }))
    toRead.forEach((ws, i) => cache.set(ws.id, answers[i].agents))
    return countAgents(candidates.map((ws) => ({ workspaceId: ws.id, agents: cache.get(ws.id) })))
  }

  async function read(dirty = null) {
    for (let attempt = 1; attempt <= attempts; attempt++) {
      try {
        return await once(dirty)
      } catch (error) {
        // Unreadable, or no call may be made now: retrying would not change the answer.
        if (error === UNREADABLE || error === BLOCKED) break
        // Any other failure: retry with a fresh workspace list (a timeout starts a backoff, so the
        // retry is blocked and the read ends here).
      }
    }
    // Forget what was cached: the next read starts from Orca's answers again.
    cache.clear()
    return null
  }

  read.backoffLeftMs = () => Math.max(0, backoffUntil - Date.now())
  return read
}

/**
 * Runs reads one at a time and coalesces requests. A request that arrives during a read is not
 * lost: one more read runs after the current one, and it covers everything requested meanwhile.
 * @param {(dirty: Set<string> | null) => Promise<any>} read
 * @param {(counts: any) => void} publish
 * @returns {{ request: (scope: { all?: boolean, ids?: string[] }) => Promise<void> }}
 */
export function createCoalescer(read, publish) {
  let running = null
  let again = false
  let pending = { all: false, ids: new Set() }

  function request(scope) {
    if (scope.all) pending.all = true
    for (const id of scope.ids ?? []) pending.ids.add(id)
    if (running) {
      again = true
      return running
    }
    running = (async () => {
      do {
        again = false
        const take = pending
        pending = { all: false, ids: new Set() }
        const counts = await read(take.all ? null : take.ids)
        publish(counts)
      } while (again)
    })().finally(() => {
      running = null
    })
    return running
  }

  return { request }
}

/** Frame timing and travel per animation. `row` is the sprite sheet row (plan section 5). */
export const ANIMATIONS = {
  sleep: { row: 0, frames: 2, frameMs: 900, pxPerSec: 0 },
  walk: { row: 1, frames: 4, frameMs: 220, pxPerSec: 22 },
  trot: { row: 2, frames: 4, frameMs: 140, pxPerSec: 46 },
  sprint: { row: 3, frames: 4, frameMs: 80, pxPerSec: 96 }
}

/** The "!" mark sits in sheet row 4, frame 0. */
export const BANG_ROW = 4

/**
 * Keeps the frame index when the speed changes, so the switch does not skip or repeat a frame.
 * The index is only wrapped into the new animation's frame count.
 */
export function frameAfterSwitch(frame, nextAnimation) {
  return ((frame % ANIMATIONS[nextAnimation].frames) + ANIMATIONS[nextAnimation].frames) % ANIMATIONS[nextAnimation].frames
}

/** Visible text for the panel, per locale. `n` is shown with "+" when the count is a minimum. */
export const TEXT = {
  en: {
    title: 'Busy Pets',
    working: (n, capped) => `${n}${capped ? '+' : ''} working`,
    waiting: (n, capped) => `${n}${capped ? '+' : ''} waiting for you`,
    error: 'unable to read',
    loading: 'Loading…',
    sleep: 'Sleeping',
    walk: 'Walking',
    trot: 'Trotting',
    sprint: 'Sprinting',
    note: 'Shows how busy your agents are, not how far along they are.'
  },
  'zh-TW': {
    title: '忙碌小寵物',
    working: (n, capped) => `${n}${capped ? '+' : ''} 個工作中`,
    waiting: (n, capped) => `${n}${capped ? '+' : ''} 個等你`,
    error: '無法讀取',
    loading: '讀取中…',
    sleep: '睡覺',
    walk: '散步',
    trot: '小跑',
    sprint: '衝刺',
    note: '表示 Agent 有多忙，不是完成進度。'
  }
}

/** en for everything except Traditional Chinese (zh-TW, zh-Hant*, or plain zh). */
export function pickLocale(tag) {
  const t = String(tag ?? '').toLowerCase()
  return t.startsWith('zh') ? 'zh-TW' : 'en'
}

/**
 * Status bar label: the same numbers as the panel, in the locale the panel reported.
 * "loading" says loading, not unreadable (review L2).
 */
export function statusText(state, locale = 'en') {
  const zh = locale === 'zh-TW'
  if (state.status === 'loading') return zh ? '忙碌小寵物：讀取中…' : 'Busy Pets: loading…'
  if (state.status !== 'ok') return zh ? '忙碌小寵物：無法讀取' : 'Busy Pets: unable to read'
  const plus = state.capped ? '+' : ''
  if (zh) return `忙碌小寵物：${state.working}${plus} 個工作中・${state.waiting}${plus} 個等你`
  return `Busy Pets: ${state.working}${plus} working · ${state.waiting}${plus} waiting`
}

/** Status bar tone for a state. */
export function toneFor(state) {
  if (state.status === 'loading') return 'neutral'
  if (state.status !== 'ok') return 'danger'
  return state.waiting > 0 ? 'warning' : 'neutral'
}

/**
 * Next full re-read delay: fast while anything is counted or the last read failed, slow when idle.
 * `floorMs` (the reader's backoff left) is never undercut, so a backoff is not retried early.
 */
export function nextReconcileMs(state, floorMs = 0) {
  const active = state.status !== 'ok' || state.working + state.waiting > 0 || state.capped
  return Math.max(active ? TIMING.activeReconcileMs : TIMING.idleReconcileMs, floorMs)
}

// Pure counting, reading and speed rules for Busy Pets. No Orca API here, so the worker, the tools
// and the tests all share one implementation. Only agent `state` is read; no title, task, session
// or terminal text is kept: of each agent row only terminalId, state and stateStartedAt are (keepAgent), and
// only for workspaces still counted or swept (see the reader). The pets themselves are in pets.js.

import { DEFAULT_PET, PETS } from './pets.js'
import { TABLE } from './i18n.js'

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
 * - maxInFlight: host calls issued and not yet answered (review F5). A call unanswered for abandonAfterMs
 *   stops counting (review L3).
 * - hostCallTimeoutMaxMs: the timeout of a call doubles per stall up to this (review L3).
 * - minReadGapMs: a read starts at least this long after the previous one, so steady events 300 ms apart
 *   cause about one read a second, not one per event (review item 2). The 2 s update rule still holds:
 *   the gap is at most 1 s and a read takes well under 1 s.
 */
export const TIMING = {
  activeReconcileMs: 5000,
  idleReconcileMs: 30000,
  debounceMs: 200,
  maxWaitMs: 1000,
  minReadGapMs: 1000,
  hostCallTimeoutMs: 4000,
  hostCallTimeoutMaxMs: 16000,
  staleAfterMs: 60000,
  watchdogMs: 5000,
  backoffBaseMs: 2000,
  backoffMaxMs: 30000,
  maxInFlight: 8,
  abandonAfterMs: 30000,
  // The status bar writer (worker.ts): one call at a time, at least statusGapMs between calls. A failed or
  // timed-out call waits a pause of max(retryAfterMs or the backoff, statusPauseMinMs); the backoff starts at
  // statusBackoffBaseMs, doubles on each failure up to statusBackoffMaxMs, and is reset by a success.
  // retryAfterMs is capped at statusRetryAfterMaxMs.
  statusGapMs: 250,
  statusPauseMinMs: 1000,
  statusBackoffBaseMs: 1000,
  statusBackoffMaxMs: 30000,
  statusRetryAfterMaxMs: 60000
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
 * Whether a workspace row counts as local (plan section 4). `local`, and no host (null), both count.
 * Null is local in Orca's own code: a folder without `executionHostId` is local there
 * (`workspace.executionHostId ?? LOCAL_EXECUTION_HOST_ID`, bot-workspace-place.ts:92), and `workspace.list`
 * passes that on as null. The rare remote folder whose host Orca does not record also reads as null;
 * that is a known limit (README "Limits"). Any other host (`ssh:`, `runtime:`) is not counted.
 * @param {{ hostId: string | null, kind?: string }} row
 */
export function isLocalRow(row) {
  return row.hostId === null || row.hostId === 'local'
}

/** The fields of an agent row the plugin keeps. Nothing else from the row (title, task, session) is kept. */
function keepAgent(agent) {
  return { terminalId: agent.terminalId ?? null, state: agent.state, stateStartedAt: agent.stateStartedAt }
}

/** A read request: `all` reads every candidate; `ids` are workspaces an event named (review F3, L2). */
function asRequest(request) {
  if (request === null || request === undefined) return { all: true, ids: new Set() }
  if (request instanceof Set) return { all: false, ids: request }
  return { all: request.all === true, ids: new Set(request.ids ?? []) }
}

/** Sweep reads (inactive workspaces, see createReader): at most this many in flight at once. */
export const SWEEP_CONCURRENCY = 2
/** A sweep read starts only while at most this many calls are unanswered, so a full read keeps its slots. */
const SWEEP_SLOT_LIMIT = TIMING.maxInFlight - READ_CONCURRENCY - 2
/** How often a waiting sweep looks again when nothing else wakes it (no host call is made by looking). */
const SWEEP_POLL_MS = 250

/** The fields of a workspace row that say whether it changed since the last sweep read. */
function snapOf(ws) {
  return { state: ws.status?.state ?? null, lastActivityAt: ws.status?.lastActivityAt ?? null }
}

/** A swept workspace: its kept rows (null until one read answers) and whether it needs a read. */
function sweepEntry(ws, rows, needsRead) {
  return { snap: snapOf(ws), rows, needsRead, failures: 0, retryAt: 0, inFlight: false }
}

/**
 * Makes the reader. One read is:
 *   1. one `workspace.list({ includeStatus: true })`: every local workspace with Orca's status for it
 *      (`status.state`, from `worktree.ps`);
 *   2. `agents.list` for the counted workspaces, at most READ_CONCURRENCY at once. A counted workspace is
 *      one whose status is not "inactive", or one an event named (review F3), which is read whatever its
 *      status says. A full read (`all`) counts those; an event read also keeps every workspace it counted
 *      before, while Orca's status may still lag (review L1). Only the named ones, and any not yet
 *      cached, are asked again.
 * An event id must be the one `workspace.list` uses (review F1). An id that no listed workspace has
 * cannot be placed, so the read covers every candidate instead. An event id is read even on a full read
 * (review L2).
 * Host calls are bounded (review F5, L3): at most TIMING.maxInFlight calls unanswered at once. A call
 * that is still unanswered after TIMING.abandonAfterMs stops counting, so a host that recovers is read
 * again. After a timeout, no new call until the backoff ends. Calls that time out together are one stall:
 * the backoff starts once (review M1). Each stall doubles the next calls' timeout, up to
 * TIMING.hostCallTimeoutMaxMs, so a host slower than the base timeout is still read (review L3).
 * A workspace removed between the two lists makes `agents.list` fail; the read is then repeated once
 * with a fresh `workspace.list`. A truncated list is unreadable. Still failing gives null (unreadable),
 * never a partial total.
 *
 * The sweep (just finished only). A local workspace the count does not read (Orca says "inactive") and that
 * is not a bot's home is read once with `agents.list`, after a read has run. Its rows add only to the
 * just-finished count (countAgents), never to working or waiting. The sweep never starts while a read is
 * running, keeps at most SWEEP_CONCURRENCY calls in flight, and only while at most SWEEP_SLOT_LIMIT calls
 * are unanswered, so a read's calls always find slots. Such a workspace is read again only when
 * workspace.list shows a change of its status.state or lastActivityAt, when an event names it (the event
 * read then counts it as before), or when it went from counted to inactive: its last rows are kept and it
 * is read once more. A workspace no longer listed is dropped. A failed sweep read is retried after the
 * backoff step for that workspace (TIMING.backoffBaseMs, doubling to backoffMaxMs); it does not start the
 * backoff that holds the reads back. There is no periodic re-read of swept workspaces.
 *
 * @param {{
 *   call: (method: string, params?: unknown) => Promise<any>,
 *   isLocal?: (workspace: { hostId: string | null, kind?: string }) => boolean,
 *   attempts?: number,
 *   onSweep?: () => void
 * }} options
 * @returns {((request: null | Set<string> | { all?: boolean, ids?: string[] }) => Promise<{ working: number, waiting: number, done: number, capped: boolean } | null>) & {
 *   backoffLeftMs: () => number,
 *   recount: (now?: number) => ({ working: number, waiting: number, done: number, capped: boolean } | null),
 *   sweepPending: () => number,
 *   sweepStats: () => { total: number, read: number, pending: number, workingOrWaiting: number }
 * }}
 *   `null` (or `{ all: true }`) is a full read; a Set is an event read of those ids. Never rejects.
 *   `backoffLeftMs` says how long until the host may be called again (0 when it may). `recount` gives the counts
 *   again from the kept rows with no host call (the 24-hour window moves with the clock). `sweepPending` is the
 *   number of inactive workspaces not read yet. `onSweep` runs after each sweep read settles.
 */
export function createReader({ call, isLocal = isLocalRow, attempts = 2, onSweep = () => {} }) {
  const cache = new Map()
  // Inactive local workspaces that are not bot homes (see the sweep above).
  const swept = new Map()
  // The lists of the last answered read, for recount.
  let last = null
  // Calls not yet answered, with the time they were issued. A timed-out call is not cancelled, so it
  // keeps its slot until Orca answers it or TIMING.abandonAfterMs has passed (review L3).
  const pendingCalls = new Set()
  let backoffUntil = 0
  let backoffMs = TIMING.backoffBaseMs
  // Stalls in a row, per method. Each doubles the timeout of that method's next calls (review L3). Kept
  // per method so a fast workspace.list does not reset the stalls of a slow agents.list.
  const stalls = { 'workspace.list': 0, 'agents.list': 0 }
  let readsRunning = 0
  let sweepInFlight = 0
  let pumpTimer = null
  let pumpDueAt = 0
  let closed = false

  function slotsTaken() {
    const now = performance.now()
    for (const record of pendingCalls) {
      if (now - record.at >= TIMING.abandonAfterMs) pendingCalls.delete(record)
    }
    return pendingCalls.size
  }

  function backoffLeft() {
    return Math.max(0, backoffUntil - performance.now())
  }

  function issue(method, params, sweep = false) {
    if (performance.now() < backoffUntil || slotsTaken() >= TIMING.maxInFlight) throw BLOCKED
    const record = { at: performance.now() }
    pendingCalls.add(record)
    let pending
    try {
      pending = Promise.resolve(call(method, params))
    } catch (error) {
      pending = Promise.reject(error)
    }
    const settle = () => {
      pendingCalls.delete(record)
    }
    pending.then(settle, settle)
    const timeoutMs = Math.min(TIMING.hostCallTimeoutMs * 2 ** (stalls[method] ?? 0), TIMING.hostCallTimeoutMaxMs)
    return withTimeout(pending, timeoutMs).then(
      (value) => {
        // A sweep answer says nothing about the host for the reads, so it leaves the backoff and stalls alone.
        if (!sweep) {
          backoffMs = TIMING.backoffBaseMs
          stalls[method] = 0
        }
        return value
      },
      (error) => {
        // Calls that time out together are one stall (review M1): only a timeout outside a backoff starts one.
        // A sweep timeout is retried per workspace instead, so it never holds the reads back.
        if (!sweep && error?.message === TIMEOUT_MESSAGE && performance.now() >= backoffUntil) {
          backoffUntil = performance.now() + backoffMs
          backoffMs = Math.min(backoffMs * 2, TIMING.backoffMaxMs)
          stalls[method] = (stalls[method] ?? 0) + 1
        }
        throw error
      }
    )
  }

  /** The kept rows of the swept workspaces that have been read, as countAgents takes them (never bot homes). */
  function sweptLists() {
    const out = []
    for (const [workspaceId, entry] of swept) {
      if (entry.rows !== null) out.push({ workspaceId, agents: entry.rows, inBot: false })
    }
    return out
  }

  /** The sweep's next step, on a timer: one pass over the swept workspaces that need a read. */
  function armPump(delay) {
    if (closed) return
    const dueAt = performance.now() + delay
    if (pumpTimer !== null && pumpDueAt <= dueAt) return
    if (pumpTimer !== null) clearTimeout(pumpTimer)
    pumpDueAt = dueAt
    pumpTimer = setTimeout(pump, delay)
  }

  function pump() {
    pumpTimer = null
    // A read in progress has the host's slots: the sweep waits, and the read that ends arms the pump again.
    if (closed || readsRunning > 0) return
    const now = performance.now()
    let nextRetryAt = Infinity
    for (const [workspaceId, entry] of swept) {
      if (!entry.needsRead || entry.inFlight) continue
      if (entry.retryAt > now) {
        nextRetryAt = Math.min(nextRetryAt, entry.retryAt)
        continue
      }
      if (sweepInFlight >= SWEEP_CONCURRENCY || slotsTaken() > SWEEP_SLOT_LIMIT) break
      let pending
      try {
        pending = issue('agents.list', { workspaceId }, true)
      } catch {
        break // blocked by the backoff or the slots: the next pass tries again
      }
      entry.inFlight = true
      sweepInFlight += 1
      pending
        .then(
          (answer) => {
            entry.rows = answer.agents.map(keepAgent)
            entry.needsRead = false
            entry.failures = 0
          },
          () => {
            entry.failures += 1
            entry.retryAt = performance.now() + Math.min(TIMING.backoffBaseMs * 2 ** (entry.failures - 1), TIMING.backoffMaxMs)
          }
        )
        .finally(() => {
          entry.inFlight = false
          sweepInFlight -= 1
          onSweep()
          armPump(0)
        })
    }
    if ([...swept.values()].some((entry) => entry.needsRead && !entry.inFlight)) {
      const retry = nextRetryAt === Infinity ? 0 : Math.max(0, nextRetryAt - now)
      armPump(Math.max(retry, backoffLeft(), SWEEP_POLL_MS))
    }
  }

  async function once(request) {
    const listed = await issue('workspace.list', { includeStatus: true })
    // A truncated list could hide agents, so the total would be wrong: unreadable, no retry.
    if (listed.truncated) throw UNREADABLE
    const hasStatus = 'statusTruncated' in listed
    const listedIds = new Set(listed.workspaces.map((ws) => ws.id))
    // An event id that no listed workspace has cannot be placed: read every candidate instead (F1).
    const unplaced = [...request.ids].some((id) => !listedIds.has(id))
    const full = request.all || unplaced
    // Event ids that are listed. Forced even on a full read (L2).
    const marked = new Set([...request.ids].filter((id) => listedIds.has(id)))
    const local = listed.workspaces.filter(isLocal)
    const listedById = new Map(listed.workspaces.map((ws) => [ws.id, ws]))
    const byStatus = (ws) => {
      // No status at all (host before 1.7): every local workspace must be read.
      if (!hasStatus) return true
      // Orca's own status for the row (worktree.ps). "inactive" means no working, waiting or active
      // agent by Orca's rules (plugin-host-workspace-list.ts: state = row.status). Chat agents have no
      // terminal, so a live-terminal count is not a usable gate; every other state is read.
      if (ws.status) return ws.status.state !== 'inactive'
      // No status for this row: read it only when the status list was cut short.
      return listed.statusTruncated === true
    }
    // On an event read, a workspace counted before stays counted until a full read (L1).
    const counted = local.filter((ws) => marked.has(ws.id) || byStatus(ws) || (!full && cache.has(ws.id)))
    const countedIds = new Set(counted.map((ws) => ws.id))
    const localIds = new Set(local.map((ws) => ws.id))
    for (const id of [...cache.keys()]) {
      if (full ? !countedIds.has(id) : !localIds.has(id)) {
        const rows = cache.get(id)
        cache.delete(id)
        // Active until now, inactive since: keep the last rows and read the workspace once more (the sweep).
        const ws = listedById.get(id)
        if (ws && !countedIds.has(id) && !isBotPath(ws.path)) swept.set(id, sweepEntry(ws, rows, true))
      }
    }
    // The sweep follows the listing: gone, counted or a bot home leaves it; a change of status or activity asks again.
    for (const [id, entry] of [...swept]) {
      const ws = listedById.get(id)
      if (!ws || !localIds.has(id) || countedIds.has(id) || isBotPath(ws.path)) {
        swept.delete(id)
        continue
      }
      const now = snapOf(ws)
      if (now.state !== entry.snap.state || now.lastActivityAt !== entry.snap.lastActivityAt) {
        entry.snap = now
        entry.needsRead = true
      }
    }
    for (const ws of local) {
      if (countedIds.has(ws.id) || swept.has(ws.id) || isBotPath(ws.path)) continue
      swept.set(ws.id, sweepEntry(ws, null, true))
    }
    const toRead = counted.filter((ws) => full || marked.has(ws.id) || !cache.has(ws.id))
    const answers = await mapLimit(toRead, READ_CONCURRENCY, (ws) => issue('agents.list', { workspaceId: ws.id }))
    // Only the three fields the plugin uses are kept: never title, task or session id.
    toRead.forEach((ws, i) => cache.set(ws.id, answers[i].agents.map(keepAgent)))
    const lists = counted.map((ws) => ({ workspaceId: ws.id, agents: cache.get(ws.id), inBot: isBotPath(ws.path) }))
    last = { lists }
    return countAgents(lists, Date.now(), sweptLists())
  }

  async function read(request = null) {
    const req = asRequest(request)
    readsRunning += 1
    try {
      for (let attempt = 1; attempt <= attempts; attempt++) {
        try {
          return await once(req)
        } catch (error) {
          // Unreadable, or no call may be made now: retrying would not change the answer.
          if (error === UNREADABLE || error === BLOCKED) break
          // Any other failure: retry with a fresh workspace list (a timeout starts a backoff, so the
          // retry is blocked and the read ends here).
        }
      }
      // Forget what was cached: the next read starts from Orca's answers again.
      cache.clear()
      last = null
      return null
    } finally {
      readsRunning -= 1
      armPump(0)
    }
  }

  read.backoffLeftMs = backoffLeft
  // Stops the sweep for good: its timer is cleared and no further sweep call is made (the worker calls it on deactivate).
  read.close = () => {
    closed = true
    if (pumpTimer !== null) clearTimeout(pumpTimer)
    pumpTimer = null
  }
  // What is kept between reads, for the tests: each workspace's agent rows with the kept fields only.
  read.kept = () => [...cache].map(([workspaceId, agents]) => ({ workspaceId, agents }))
  // The counts again from the rows already kept, with no host call. Null when the last read failed.
  read.recount = (now = Date.now()) => (last === null ? null : countAgents(last.lists, now, sweptLists()))
  // Inactive workspaces not read yet. Until it is 0, the just-finished count is a minimum.
  read.sweepPending = () => [...swept.values()].filter((entry) => entry.rows === null).length
  // For the owner: how the swept workspaces stand. workingOrWaiting counts agents the sweep saw in those
  // workspaces, which are not counted (they add only to just finished).
  read.sweepStats = () => {
    let read = 0
    let workingOrWaiting = 0
    for (const entry of swept.values()) {
      if (entry.rows === null) continue
      read += 1
      for (const agent of entry.rows) if (agent.state === 'working' || agent.state === 'blocked' || agent.state === 'waiting') workingOrWaiting += 1
    }
    return { total: swept.size, read, pending: swept.size - read, workingOrWaiting }
  }
  return read
}

/**
 * Runs reads one at a time and coalesces requests. A request that arrives during a read is not
 * lost: one more read runs after the current one, and it covers everything requested meanwhile.
 * The read gets `{ all, ids }`: an "all" request is kept apart from the ids it names (review L2).
 * @param {(request: { all: boolean, ids: string[] }) => Promise<any>} read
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
        const counts = await read({ all: take.all, ids: [...take.ids] })
        publish(counts)
      } while (again)
    })().finally(() => {
      running = null
    })
    return running
  }

  return { request }
}

/**
 * How many pets swim on the track for a working count. Waiting does not count. Zero working is one pet, still.
 * The tiers are the owner's: 0 to 9, 10 to 49, 50 to 100, 101 to 500, and above 500 (5).
 * @param {number} working
 * @returns {1 | 2 | 3 | 4 | 5}
 */
export function petsFor(working) {
  return working > 500 ? 5 : working > 100 ? 4 : working >= 50 ? 3 : working >= 10 ? 2 : 1
}

/**
 * The sea-wave cell: U+223F SINE WAVE, not "~". It is a math symbol (category Sm), so Orca's display-text cleaning
 * keeps it; Geist has no such glyph, so it is drawn from a fallback font (Cambria on Windows; see README). One
 * UTF-16 unit, as "~" is.
 */
export const WAVE = '\u223F'

/** Sea-wave cells (WAVE) on the track for each pet count. The track is pets + waves cells long. */
export const TRACK_WAVES = { 1: 11, 2: 12, 3: 12, 4: 12, 5: 15 }

/** Cells on the track for `pets` pets: 12 with one pet, as it always was. */
export function trackCells(pets) {
  return pets + TRACK_WAVES[pets]
}

/**
 * The cell of each pet at position 0, evenly spaced (as the simulation's track() does, with gap = cells / pets).
 * Every tier's gap is a whole number of cells.
 */
export function petStarts(pets) {
  const gap = trackCells(pets) / pets
  return Array.from({ length: pets }, (_, i) => Math.round(i * gap))
}

/**
 * Milliseconds per cat step while the cat moves; null when it stays still. Walk, trot and sprint step at
 * 1000, 500 and 250 ms: 250 ms is the ceiling, 4 status bar updates a second. Sleep has no step.
 */
export const CAT_STEP_MS = { walk: 1000, trot: 500, sprint: 250 }

/**
 * Whether the cat moves for this state at `now`. It is still when the reading is loading, unreadable,
 * stale (a reading older than TIMING.staleAfterMs), asleep, or when no one is working (waiting alone
 * does not move it).
 */
export function catStepMs(state, now) {
  if (effectiveState(state, now).status !== 'ok') return null
  if (!(state.working > 0)) return null
  return CAT_STEP_MS[state.animation] ?? null
}

/**
 * The next position, the way the pets face (`barStep`), wrapping round the whole track of `pets` pets. Every pet
 * moves one cell per step, right to left. A position from another track length is taken modulo this one, so a
 * change of pet count keeps the place on the lap.
 */
export function nextCatPosition(position, petId = DEFAULT_PET, pets = 1) {
  const len = trackCells(pets)
  return (((position + PETS[petId].barStep) % len) + len) % len
}

/**
 * The track at `position` with `pets` pets: each pet in its start cell shifted by `position`, wrapping, and WAVE
 * in every other cell. With one pet the pet is in cell `position`, as it always was. No spaces, so the text is
 * the same width for every position and every pet (each emoji is as wide as 🐋, see pets.js); a pet takes two
 * UTF-16 units, so the track is trackCells(pets) + pets units.
 */
export function catTrack(position, petId = DEFAULT_PET, pets = 1) {
  const len = trackCells(pets)
  const p = ((position % len) + len) % len
  const at = new Set(petStarts(pets).map((start) => (start + p) % len))
  let track = ''
  for (let i = 0; i < len; i++) track += at.has(i) ? PETS[petId].emoji : WAVE
  return track
}

/** Fills `{key}` placeholders of a locale template. */
function fill(template, values) {
  return template.replace(/\{(\w+)\}/g, (_, key) => String(values[key]))
}

/**
 * A count as the bar and the hover text show it: "+" when the total is a minimum (capped), and "9999+" above
 * 9999, so the text stays within the status bar's 64 units.
 */
function countShown(value, capped) {
  return value > 9999 ? '9999+' : `${value}${capped ? '+' : ''}`
}

/**
 * Status bar label. Loading and unreadable texts are plain, in the locale's words. An ok reading shows the
 * pets' track (at `position`, with petsFor(working) pets, so a tier change is in the same text as its count) and
 * the counts. The plugin name is in the loading and unreadable texts only;
 * the hover text (tooltipText) says what is going on. "loading" says loading, not unreadable (review L2).
 */
export function statusText(state, locale = 'en', position = 0, petId = DEFAULT_PET) {
  const T = TABLE[locale] ?? TABLE.en
  if (state.status === 'loading') return T.loading
  if (state.status !== 'ok') return T.unreadable
  const counts = fill(T.count, { n: countShown(state.working, state.capped), m: countShown(state.waiting, state.capped) })
  return `${catTrack(position, petId, petsFor(state.working))} ${counts}`
}

/** The most UTF-16 units the hover text may have (Orca's limit). */
export const TIP_MAX = 256

/**
 * The hover text. An ok reading gives three counts, always all three, zeros included, in this order: waiting for
 * you (blocked or waiting), working, and just finished (done within DONE_WINDOW_MS, not in a bot's home). The
 * numbers are the bar's (countShown). No names and no times. Loading and unreadable give their own texts.
 * @param {{ status: string, working: number, waiting: number, done: number, capped: boolean }} state
 */
export function tooltipText(state, locale = 'en') {
  const T = TABLE[locale] ?? TABLE.en
  if (state.status === 'loading') return T.tipLoading
  if (state.status !== 'ok') return T.tipUnreadable
  return [
    fill(T.tipWait, { n: countShown(state.waiting, state.capped) }),
    fill(T.tipWork, { n: countShown(state.working, state.capped) }),
    fill(T.tipDone, { n: countShown(state.done, state.capped || state.doneCapped === true) })
  ].join(T.tipSep)
}

/** The retryAfterMs a rate-limited host call gives, or null when it gives none. */
export function retryAfterMsOf(error) {
  const ms = error?.retryAfterMs
  return typeof ms === 'number' && Number.isFinite(ms) && ms > 0 ? ms : null
}

/**
 * The pause after a failed or timed-out status bar call, and the backoff for the next one (see TIMING.status*).
 * `retryAfterMs` is used when the host gives it (capped), never shorter than statusPauseMinMs.
 */
export function writerPauseFor(error, backoffMs) {
  const retry = retryAfterMsOf(error)
  const wait = retry !== null ? Math.min(retry, TIMING.statusRetryAfterMaxMs) : backoffMs
  return {
    pauseMs: Math.max(wait, TIMING.statusPauseMinMs),
    backoffMs: Math.min(backoffMs * 2, TIMING.statusBackoffMaxMs)
  }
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

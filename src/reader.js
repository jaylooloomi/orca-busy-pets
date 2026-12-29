// Host reads for Busy Pets: one read is one workspace.list and the agents.list calls it needs, plus the sweep of
// inactive workspaces, the host call bounds (timeout, backoff, slots) and the coalescer that runs one read at a time.
// The only code that asks the host for workspaces or agents. Of each agent row it keeps terminalId, state and
// stateStartedAt, and nothing else (keepAgent).
import { TIMING, TIMEOUT_MESSAGE, withTimeout } from './timing.js'
import { countAgents, isBotPath } from './counts.js'

/** Concurrent `agents.list` calls in one read. */
export const READ_CONCURRENCY = 4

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
 * that is a known limit (docs/architecture.md, Limits of Orca's plugin API). Any other host (`ssh:`, `runtime:`) is not counted.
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
 *   waitingTargets: () => { key: string, terminalId: string | null, workspaceId: string }[],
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
  // Use the same counted lists and terminal deduplication as countAgents. Chats
  // share a workspace stop, ordered by the oldest waiting chat in that workspace.
  read.waitingTargets = () => {
    const terminals = new Set()
    const targets = new Map()
    for (const { workspaceId, agents } of last?.lists ?? []) {
      for (const { terminalId, state, stateStartedAt } of agents) {
        if (terminalId && terminals.has(terminalId)) continue
        if (terminalId) terminals.add(terminalId)
        if (state !== 'blocked' && state !== 'waiting') continue
        const key = terminalId ? `terminal:${terminalId}` : `workspace:${workspaceId}`
        const since = stateStartedAt ?? Infinity
        if (!targets.has(key) || since < targets.get(key).since) {
          targets.set(key, { key, workspaceId, terminalId, since })
        }
      }
    }
    return [...targets.values()].sort((a, b) => a.since - b.since)
  }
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

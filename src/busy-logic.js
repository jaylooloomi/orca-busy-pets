// Pure counting, reading and speed rules for Busy Pets. No Orca API here, so the worker, the tools
// and the tests all share one implementation. Only agent `state` is read; no title, task, session
// or terminal text is kept: of each agent row only terminalId, state and stateStartedAt are (keepAgent), and
// only for workspaces still counted (see the reader). The pets themselves are in pets.js.

import { DEFAULT_PET, PETS } from './pets.js'
import { TABLE, pluralForm } from './i18n.js'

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
 * The agents `countAgents` counts, one row each, with what the hover text names: the workspace name and when
 * the agent's state began (`stateStartedAt`). Same rules and same de-duplication as countAgents, so the hover
 * text and the counts come from the same rows. `names` maps a workspace id to its name.
 * @returns {{ workspaceId: string, name: string, group: 'working' | 'waiting', startedAt: number }[]}
 */
export function rosterOf(lists, names) {
  const seen = new Set()
  const roster = []
  for (const list of lists) {
    list.agents.forEach((agent, index) => {
      const key = agent.terminalId ?? `${list.workspaceId}#${index}`
      if (seen.has(key)) return
      seen.add(key)
      const group = agent.state === 'working' ? 'working' : agent.state === 'blocked' || agent.state === 'waiting' ? 'waiting' : null
      if (group === null) return
      roster.push({ workspaceId: list.workspaceId, name: names.get(list.workspaceId) ?? '', group, startedAt: agent.stateStartedAt })
    })
  }
  return roster
}

/**
 * The state the worker publishes. A read failure yields status "error" and no counts, so the
 * status bar can say "unable to read" and never show 0.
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
 * @param {{
 *   call: (method: string, params?: unknown) => Promise<any>,
 *   isLocal?: (workspace: { hostId: string | null, kind?: string }) => boolean,
 *   attempts?: number
 * }} options
 * @returns {((request: null | Set<string> | { all?: boolean, ids?: string[] }) => Promise<{ working: number, waiting: number, capped: boolean } | null>) & { backoffLeftMs: () => number }}
 *   `null` (or `{ all: true }`) is a full read; a Set is an event read of those ids. Never rejects.
 *   `backoffLeftMs` says how long until the host may be called again (0 when it may).
 */
export function createReader({ call, isLocal = isLocalRow, attempts = 2 }) {
  const cache = new Map()
  let lastRoster = []
  // Calls not yet answered, with the time they were issued. A timed-out call is not cancelled, so it
  // keeps its slot until Orca answers it or TIMING.abandonAfterMs has passed (review L3).
  const pendingCalls = new Set()
  let backoffUntil = 0
  let backoffMs = TIMING.backoffBaseMs
  // Stalls in a row, per method. Each doubles the timeout of that method's next calls (review L3). Kept
  // per method so a fast workspace.list does not reset the stalls of a slow agents.list.
  const stalls = { 'workspace.list': 0, 'agents.list': 0 }

  function slotsTaken() {
    const now = performance.now()
    for (const record of pendingCalls) {
      if (now - record.at >= TIMING.abandonAfterMs) pendingCalls.delete(record)
    }
    return pendingCalls.size
  }

  function issue(method, params) {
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
        backoffMs = TIMING.backoffBaseMs
        stalls[method] = 0
        return value
      },
      (error) => {
        // Calls that time out together are one stall (review M1): only a timeout outside a backoff starts one.
        if (error?.message === TIMEOUT_MESSAGE && performance.now() >= backoffUntil) {
          backoffUntil = performance.now() + backoffMs
          backoffMs = Math.min(backoffMs * 2, TIMING.backoffMaxMs)
          stalls[method] = (stalls[method] ?? 0) + 1
        }
        throw error
      }
    )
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
      if (full ? !countedIds.has(id) : !localIds.has(id)) cache.delete(id)
    }
    const toRead = counted.filter((ws) => full || marked.has(ws.id) || !cache.has(ws.id))
    const answers = await mapLimit(toRead, READ_CONCURRENCY, (ws) => issue('agents.list', { workspaceId: ws.id }))
    // Only the three fields the plugin uses are kept: never title, task or session id.
    toRead.forEach((ws, i) => cache.set(ws.id, answers[i].agents.map(keepAgent)))
    const lists = counted.map((ws) => ({ workspaceId: ws.id, agents: cache.get(ws.id) }))
    lastRoster = rosterOf(lists, new Map(counted.map((ws) => [ws.id, ws.name])))
    return countAgents(lists)
  }

  async function read(request = null) {
    const req = asRequest(request)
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
    lastRoster = []
    return null
  }

  read.backoffLeftMs = () => Math.max(0, backoffUntil - performance.now())
  // What is kept between reads, for the tests: each workspace's agent rows with the kept fields only.
  read.kept = () => [...cache].map(([workspaceId, agents]) => ({ workspaceId, agents }))
  // The roster of the last read that answered (empty after a failed one). Reads run one at a time, so a caller
  // that asks right after `read` resolves gets that read's roster.
  read.roster = () => lastRoster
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
 * The status bar pet: a track of TRACK_CELLS positions, the pet at one of them. The names below say "cat"
 * because it was first; every pet uses them, with the same steps.
 */
export const TRACK_CELLS = 12

/** The land track: this many no-break spaces, with the pet inserted among them. Widths in pets.js. */
export const LAND_CELLS = 23

const NBSP = '\u00A0'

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

/** The next cell, the way the pet faces (`barStep`), wrapping at the ends. Both pets move right to left. */
export function nextCatPosition(position, petId = DEFAULT_PET) {
  return (((position + PETS[petId].barStep) % TRACK_CELLS) + TRACK_CELLS) % TRACK_CELLS
}

/**
 * The track at `position`, for the pet's kind (pets.js). Both are TRACK_CELLS positions, and the pet moves by
 * one position per step, so both kinds move over the same distance.
 * - sea: the pet in cell `position`, "~" in the other eleven cells. No spaces.
 * - land: LAND_CELLS no-break spaces (U+00A0), with the pet inserted after round(position * 23 / 11) of
 *   them, so its place on the track follows the sea pet's. No dots, no spaces of another kind. Orca keeps
 *   no-break spaces: they are Unicode Zs, not stripped by stripUnsafeDisplayCharacters or trimmed.
 */
export function catTrack(position, petId = DEFAULT_PET) {
  const p = ((position % TRACK_CELLS) + TRACK_CELLS) % TRACK_CELLS
  const pet = PETS[petId]
  if (pet.track === 'land') {
    const before = Math.round((p * LAND_CELLS) / (TRACK_CELLS - 1))
    return NBSP.repeat(before) + pet.emoji + NBSP.repeat(LAND_CELLS - before)
  }
  return '~'.repeat(p) + pet.emoji + '~'.repeat(TRACK_CELLS - 1 - p)
}

/** Fills `{key}` placeholders of a locale template. */
function fill(template, values) {
  return template.replace(/\{(\w+)\}/g, (_, key) => String(values[key]))
}

/**
 * Status bar label. Loading and unreadable texts are plain, in the locale's words. An ok reading shows the
 * pet's track (at `position`) and the counts. The plugin name is in the loading and unreadable texts only;
 * the hover text (tooltipText) says what is going on. "loading" says loading, not unreadable (review L2).
 */
export function statusText(state, locale = 'en', position = 0, petId = DEFAULT_PET) {
  const T = TABLE[locale] ?? TABLE.en
  if (state.status === 'loading') return T.loading
  if (state.status !== 'ok') return T.unreadable
  const plus = state.capped ? '+' : ''
  // A count above 9999 shows as "9999+", so the text stays within the status bar's 64 units.
  const shown = (value) => (value > 9999 ? '9999+' : `${value}${plus}`)
  const counts = fill(T.count, { n: shown(state.working), m: shown(state.waiting) })
  return `${catTrack(position, petId)} ${counts}`
}

/** The most UTF-16 units the hover text may have (Orca's limit). Whole entries only. */
export const TIP_MAX = 256
/** A name longer than this many characters is cut, with "…" as its last character. */
export const NAME_MAX = 40
/** A start time older than this is absurd: the name is shown without a time. */
export const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000

const graphemes = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null

/** The same cut in UTF-16 units (the text's own measure), "…" included. At least one entry always fits in TIP_MAX. */
export const NAME_MAX_UNITS = 60
/** Orca's clean-up of plugin display text (safePluginDisplayText, shared/plugins/manifest/plugin-display-text.js). */
const LINE_BREAKS = /[\t\n\v\f\r\u0085\u2028\u2029]+/g
const UNSAFE_DISPLAY = /(?![\u200c\u200d])[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/gu

/**
 * A workspace name as Orca shows it: line breaks become spaces, control, format, surrogate and line/paragraph
 * separator characters are removed (ZWJ and ZWNJ stay), runs of spaces become one, and the ends are trimmed.
 * "" when nothing is left: the caller shows the unnamed placeholder.
 */
export function cleanName(name) {
  return String(name ?? '').replace(LINE_BREAKS, ' ').replace(UNSAFE_DISPLAY, '').replace(/\s+/g, ' ').trim()
}

/**
 * The name, or the name cut to NAME_MAX characters and NAME_MAX_UNITS units, with "…" when cut. Whole grapheme
 * clusters while they fit; if the first one alone is too long, whole code points (never half a surrogate pair).
 */
export function shortName(name) {
  const parts = graphemes ? [...graphemes.segment(name)].map((s) => s.segment) : [...name]
  if (parts.length <= NAME_MAX && name.length <= NAME_MAX_UNITS) return name
  let out = ''
  let count = 0
  for (const part of parts) {
    if (count + 1 > NAME_MAX - 1 || out.length + part.length > NAME_MAX_UNITS - 1) break
    out += part
    count += 1
  }
  if (out === '') {
    for (const codePoint of name) {
      if (out.length + codePoint.length > NAME_MAX_UNITS - 1) break
      out += codePoint
    }
  }
  return out + '…'
}

/** A state start the hover text may show: a finite time, not in the future and not older than MAX_AGE_MS. */
function plausibleStart(startedAt, now) {
  return typeof startedAt === 'number' && Number.isFinite(startedAt) && startedAt <= now && now - startedAt <= MAX_AGE_MS
}

/** How long ago, in the locale's words: "under 1 min", "5 min", "1 h 5 min". Plural forms via Intl.PluralRules. */
function durationText(ms, T, locale) {
  if (ms < 60_000) return T.under
  const minutes = Math.floor(ms / 60_000)
  if (minutes < 60) return fill(T.durOne, { n: minutes, u: pluralForm(T.minute, minutes, locale) })
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  if (rest === 0) return fill(T.durOne, { n: hours, u: pluralForm(T.hour, hours, locale) })
  return fill(T.durHm, {
    h: hours,
    hu: pluralForm(T.hour, hours, locale),
    m: rest,
    mu: pluralForm(T.minute, rest, locale)
  })
}

/**
 * The hover text: who waits for you, then who is working, by workspace name and how long each has been in
 * its state. `roster` is the agents of the newest reading (rosterOf). Agents of one state in one workspace are
 * one entry, with the longest time and "×N". Waiting comes first and each part is longest first. When the
 * text would be longer than TIP_MAX, the last entries are left out and "and N more" says how many.
 * No agent in either state: "No agents working". `status` other than ok gives the loading or unreadable text.
 */
export function tooltipText(status, roster, locale = 'en', now = Date.now()) {
  const T = TABLE[locale] ?? TABLE.en
  if (status === 'loading') return T.tipLoading
  if (status !== 'ok') return T.tipUnreadable
  const groups = new Map()
  for (const agent of roster) {
    const key = `${agent.group}\u0000${agent.workspaceId}`
    let group = groups.get(key)
    if (!group) groups.set(key, (group = { group: agent.group, name: agent.name, count: 0, since: null }))
    group.count += 1
    if (plausibleStart(agent.startedAt, now) && (group.since === null || agent.startedAt < group.since)) group.since = agent.startedAt
  }
  // Longest first; an entry with no usable time goes last.
  const elapsed = (g) => (g.since === null ? -Infinity : now - g.since)
  const longestFirst = (x, y) => (elapsed(x) === elapsed(y) ? 0 : elapsed(x) < elapsed(y) ? 1 : -1)
  const all = [...groups.values()]
  const waiting = all.filter((g) => g.group === 'waiting').sort(longestFirst)
  const working = all.filter((g) => g.group === 'working').sort(longestFirst)
  const entries = [...waiting, ...working].map((g) => {
    const cleaned = cleanName(g.name)
    const name = shortName(cleaned === '' ? T.unnamed : cleaned)
    const text = g.since === null ? name : `${name} ${durationText(now - g.since, T, locale)}`
    return { part: g.group, text: g.count > 1 ? `${text} ×${g.count}` : text }
  })
  if (entries.length === 0) return T.tipNone
  const render = (k) => {
    const shown = entries.slice(0, k)
    const parts = []
    const waits = shown.filter((e) => e.part === 'waiting').map((e) => e.text)
    const works = shown.filter((e) => e.part === 'working').map((e) => e.text)
    if (waits.length) parts.push(T.waitLabel + waits.join(T.entrySep))
    if (works.length) parts.push(T.workLabel + works.join(T.entrySep))
    const text = parts.join(T.partSep)
    return k < entries.length ? text + T.entrySep + fill(T.more, { n: entries.length - k }) : text
  }
  for (let k = entries.length; k >= 1; k--) {
    const text = render(k)
    if (text.length <= TIP_MAX) return text
  }
  return fill(T.more, { n: entries.length })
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

// Pure counting and speed rules for Busy Pets. No Orca API here, so the worker, the panel and
// the tests all share one implementation. Only agent `state` is read; no title, task, session or
// terminal text is ever kept (plan section 4).

/** `agents.list` returns at most this many rows per workspace and does not say when it cut
 *  (stablyai/orca plugin-workspace-projection.ts, PLUGIN_AGENT_LIST_LIMIT = 50). */
export const AGENT_LIST_CAP = 50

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
 * Reads every local workspace once through `call(method, params)`.
 * A workspace removed between the two lists makes `agents.list` fail; the whole read is then
 * repeated once, with a fresh `workspace.list`. Still failing, or a truncated workspace list,
 * gives null (unreadable), never a partial total.
 * @param {(method: string, params?: unknown) => Promise<any>} call
 * @param {(workspace: { hostId: string | null }) => boolean} isLocal
 * @param {number} [attempts=2]
 * @returns {Promise<{ working: number, waiting: number, capped: boolean } | null>}
 */
export async function readCounts(call, isLocal, attempts = 2) {
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const listed = await call('workspace.list')
      // A truncated list could hide agents, so the total would be wrong: unreadable, no retry.
      if (listed.truncated) return null
      const local = listed.workspaces.filter(isLocal)
      const answers = await Promise.all(
        local.map((ws) => call('agents.list', { workspaceId: ws.id }))
      )
      const lists = local.map((ws, i) => ({ workspaceId: ws.id, agents: answers[i].agents }))
      return countAgents(lists)
    } catch {
      // Retry: the workspace list is fetched again on the next attempt.
    }
  }
  return null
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

/** Status bar label: the same numbers as the panel, in the locale the panel reported. */
export function statusText(state, locale = 'en') {
  if (state.status !== 'ok') {
    return locale === 'zh-TW' ? '忙碌小寵物：無法讀取' : 'Busy Pets: unable to read'
  }
  const plus = state.capped ? '+' : ''
  if (locale === 'zh-TW') {
    return `忙碌小寵物：${state.working}${plus} 個工作中・${state.waiting}${plus} 個等你`
  }
  return `Busy Pets: ${state.working}${plus} working · ${state.waiting}${plus} waiting`
}

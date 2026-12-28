// Pure counting and speed rules for Busy Pets. No Orca API here, so the worker, the panel and
// the tests all share one implementation. Only agent `state` is read; no title, task, session or
// terminal text is ever kept (plan section 4).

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
 * @returns {{ working: number, waiting: number }}
 *   `working` counts state "working"; `waiting` counts "blocked" and "waiting" (both need a person).
 *   "done" and unknown states are not counted. An agent that shows up twice is counted once.
 */
export function countAgents(lists) {
  const seen = new Set()
  let working = 0
  let waiting = 0
  for (const list of lists) {
    list.agents.forEach((agent, index) => {
      // A terminal id names one agent. Without one, the workspace and row position do.
      const key = agent.terminalId ?? `${list.workspaceId}#${index}`
      if (seen.has(key)) return
      seen.add(key)
      if (agent.state === 'working') working += 1
      else if (agent.state === 'blocked' || agent.state === 'waiting') waiting += 1
    })
  }
  return { working, waiting }
}

/**
 * The state the worker publishes. A read failure yields status "error" and no counts, so the
 * panel can say "unable to read" and never show 0.
 * @param {{ working: number, waiting: number } | null} counts null when any read failed
 * @param {number} updatedAt ms since the epoch
 */
export function makeState(counts, updatedAt) {
  if (!counts) {
    return { status: 'error', working: 0, waiting: 0, animation: 'sleep', updatedAt }
  }
  return {
    status: 'ok',
    working: counts.working,
    waiting: counts.waiting,
    animation: animationFor(counts.working),
    updatedAt
  }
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

/** Visible text for the panel and the status bar, per locale. */
export const TEXT = {
  en: {
    title: 'Busy Pets',
    working: (n) => `${n} working`,
    waiting: (n) => `${n} waiting for you`,
    error: 'unable to read',
    loading: 'Loading…',
    sleep: 'Sleeping',
    walk: 'Walking',
    trot: 'Trotting',
    sprint: 'Sprinting',
    note: 'Shows how busy your agents are, not how far along they are.'
  },
  'zh-TW': {
    title: '忙碌小貓',
    working: (n) => `${n} 個工作中`,
    waiting: (n) => `${n} 個等你`,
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

/** Status bar label: the same numbers as the panel, text only. */
export function statusText(state) {
  if (state.status !== 'ok') return 'Busy Pets: unable to read'
  return `Busy Pets: ${state.working} working · ${state.waiting} waiting`
}

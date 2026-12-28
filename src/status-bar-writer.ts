// The status bar writer for Busy Pets: the one place that calls `statusBar.update`. Every call carries the complete
// newest state (the text with the pet's position, the tone and the hover text). At most one call is live at a time,
// calls are at least TIMING.statusGapMs apart, and a failed or timed-out call waits a pause (writerPauseFor).
// It reads what the bar shows through `view`, and the host through `updateBar`; it knows nothing else of the worker.
import { TIMING, TIMEOUT_MESSAGE, withTimeout, writerPauseFor } from './timing.js'

const STATUS_BAR_ID = 'busy'

/** One statusBar.update call the writer made, and what it showed (see shownOf). */
type WriterCall = { shown: string; timedOut: boolean; done: boolean }

/** What the bar shows for the newest reading, read at the moment a call is made. */
export type BarView = {
  /** The bar's text for the newest reading, with the pet at `position`. */
  text: (position: number) => string
  /** The bar's tone for the newest reading. */
  tone: () => string
  /** The hover text for the newest reading. */
  tooltip: () => string
  /** The pet's cell on the track now. */
  position: () => number
}

export type StatusBarParams = { id: string; text: string; tone: string; tooltip: string }

export type StatusBarWriter = {
  /** The newest state changed (a count, an error or a pet switch): mark dirty and ask for a send. */
  changed: () => void
  /** A reading was published. Asks for a send only when the bar line or the hover text moved from `barBefore`. */
  readingChanged: (barBefore: string) => void
  /** The bar's text at position 0 and its tone, as the newest reading gives them. */
  barLine: () => string
  /** Whether a pet step must be skipped now: a call is live, or the writer is pausing. */
  skipsStep: (now: number) => boolean
  /** The ms left in the gap after the last call (at most 0 when a step may send). */
  gapLeftMs: (now: number) => number
  /** Sends the newest state now. The caller has checked that the gap and pause have passed. */
  send: () => void
  /** Stops for good: the writer timer is cleared and no further call is made. */
  stop: () => void
}

/**
 * Makes the writer. `updateBar` is the host call (statusBar.update); `view` says what the bar shows.
 * The writer never gives up for good: a host that never answers gets about 2 calls a minute.
 */
export function createStatusBarWriter(deps: {
  updateBar: (params: StatusBarParams) => unknown
  view: BarView
}): StatusBarWriter {
  const { view } = deps
  // The status bar: ONE writer. A count, error or pet change marks the state dirty and asks for a send. A pet
  // step sends on its tick, or is skipped when a call is live or the writer is pausing (the position then stays).
  // Within the gap it waits for its end. A failed or timed-out call stays dirty and waits a pause (writerPauseFor).
  // A call given up on is no longer live; if Orca accepts it late, it marks the state dirty only when what that
  // call showed (the text apart from the pet's position, the tone and the hover text) differs from the newest
  // state, so late answers do not chain.
  let stopped = false
  let dirty = false
  let live = false
  let lastStart = -Infinity
  let pauseUntil = 0
  let backoffMs = TIMING.statusBackoffBaseMs
  // The hover text the last call sent. A new reading whose hover text differs asks for a send. Every call carries
  // the hover text of the newest state, so Orca never keeps an older one.
  let sentTip = ''
  let writerTimer: ReturnType<typeof setTimeout> | null = null
  let writerDueAt = 0

  /** What the bar shows apart from the pet's position: its text at position 0, and its tone. */
  const barLine = (): string => `${view.text(0)}\u0000${view.tone()}`

  /** What a call shows, for the late-answer check: the bar line (text at position 0, tone) and the hover text. */
  const shownOf = (tip: string): string => `${barLine()}\u0000${tip}`

  /** The newest state changed: a count, error or pet change. Marks dirty and asks for a send. */
  function statusChanged(): void {
    dirty = true
    if (!stopped) requestSend()
  }

  /** Asks for a send now, or at the end of the gap, or leaves it to the live call or the pause. */
  function requestSend(): void {
    if (live || performance.now() < pauseUntil) return
    armWriter(Math.max(performance.now(), lastStart + TIMING.statusGapMs))
  }

  /** One writer timer. A new due time replaces the pending one only when it is earlier. */
  function armWriter(at: number): void {
    if (writerTimer !== null && writerDueAt <= at) return
    if (writerTimer !== null) clearTimeout(writerTimer)
    writerDueAt = at
    writerTimer = setTimeout(writerFire, Math.max(0, at - performance.now()))
  }

  function writerFire(): void {
    writerTimer = null
    if (stopped || !dirty || live) return // a settle asks again when a call ends
    const now = performance.now()
    if (now < pauseUntil) return armWriter(pauseUntil)
    if (now < lastStart + TIMING.statusGapMs) return armWriter(lastStart + TIMING.statusGapMs)
    sendNow()
  }

  /** Sends the newest state. The caller has checked that no call is live and the gap and pause have passed. */
  function sendNow(): void {
    if (stopped || live) return
    dirty = false
    live = true
    lastStart = performance.now()
    // Every call carries the whole newest state, the hover text included. It adds no call of its own.
    const tip = view.tooltip()
    const call: WriterCall = { shown: shownOf(tip), timedOut: false, done: false }
    sentTip = tip
    const params = {
      id: STATUS_BAR_ID,
      text: view.text(view.position()),
      tone: view.tone(),
      tooltip: tip
    }
    let raw: Promise<unknown>
    try {
      raw = Promise.resolve(deps.updateBar(params))
    } catch (error) {
      raw = Promise.reject(error)
    }
    raw.then(
      () => answered(call, null),
      (error) => answered(call, error ?? new Error('status bar call failed'))
    )
    withTimeout(raw, TIMING.hostCallTimeoutMs).catch((error) => {
      // Given up on. The call may still answer; it no longer holds the live slot.
      if (call.done || error?.message !== TIMEOUT_MESSAGE || stopped) return
      call.timedOut = true
      failed(error)
    })
  }

  function answered(call: WriterCall, error: unknown): void {
    call.done = true
    if (stopped) return
    if (call.timedOut) {
      // Given up on, and now answered: Orca applied what it carried. One send if that differs from the newest
      // state. That send is a new call, so the check does not repeat unless the state changes again.
      if (error === null && call.shown !== shownOf(view.tooltip())) {
        dirty = true
        requestSend()
      }
      return
    }
    live = false
    if (error === null) {
      backoffMs = TIMING.statusBackoffBaseMs
      if (dirty) requestSend()
      return
    }
    failed(error)
  }

  function failed(error: unknown): void {
    live = false
    dirty = true
    const { pauseMs, backoffMs: next } = writerPauseFor(error, backoffMs)
    backoffMs = next
    pauseUntil = performance.now() + pauseMs
    armWriter(pauseUntil)
  }

  return {
    changed: () => statusChanged(),
    readingChanged(barBefore: string): void {
      // Only a change the bar shows asks for a send: a reading that leaves the bar's text, tone and hover text as
      // they are sends nothing. The hover text is compared with the one Orca shows, so a minute passing also counts.
      if (barLine() !== barBefore || view.tooltip() !== sentTip) statusChanged()
    },
    barLine,
    skipsStep: (now: number): boolean => live || now < pauseUntil,
    gapLeftMs: (now: number): number => lastStart + TIMING.statusGapMs - now,
    send: () => sendNow(),
    stop() {
      stopped = true
      if (writerTimer !== null) clearTimeout(writerTimer)
      writerTimer = null
      dirty = false
    }
  }
}

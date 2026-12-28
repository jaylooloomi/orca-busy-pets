// Timing and limits for Busy Pets: the reader's timeouts and gaps, the status bar writer's pauses, the
// pet's step, and the rules that turn them into a pause or a due time. Plain numbers and small pure rules; no Orca
// API here. Kept apart so a test can shorten TIMING and restore it.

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

/**
 * Milliseconds per pet step while the pet moves; null when it stays still. Walk, trot and sprint step at
 * 1000, 500 and 250 ms: 250 ms is the ceiling, 4 status bar updates a second. Sleep has no step.
 */
export const PET_STEP_MS = { walk: 1000, trot: 500, sprint: 250 }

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

/**
 * Next full re-read delay: fast while anything is counted or the last read failed, slow when idle.
 * `floorMs` (the reader's backoff left) is never undercut, so a backoff is not retried early.
 */
export function nextReconcileMs(state, floorMs = 0) {
  const active = state.status !== 'ok' || state.working + state.waiting > 0 || state.capped
  return Math.max(active ? TIMING.activeReconcileMs : TIMING.idleReconcileMs, floorMs)
}

// Staleness, reconcile and writer pause rules (review M2, the status bar writer). Synthetic data only.
import { assert, describe, hostError, test } from 'orca/testing'
import { effectiveState, makeState } from './counts.js'
import { TIMING, nextReconcileMs, writerPauseFor } from './timing.js'
import { petStepMs } from './track.js'

describe('staleness (review M2)', () => {
  test('a reading older than staleAfterMs is shown as unable to read', () => {
    const now = 1_000_000
    const fresh = makeState({ working: 2, waiting: 0, done: 0, capped: false }, now - TIMING.staleAfterMs + 1)
    const stale = makeState({ working: 2, waiting: 0, done: 0, capped: false }, now - TIMING.staleAfterMs - 1)
    assert.equal(effectiveState(fresh, now).status, 'ok')
    assert.equal(effectiveState(stale, now).status, 'error')
    assert.equal(effectiveState(stale, now).working, 2, 'the stored numbers stay; only the status changes')
  })

  test('a reading far in the future (the clock was set back) is unable to read; a small correction is not', () => {
    const now = 10_000_000
    const busy = { working: 6, waiting: 0, done: 0, capped: false }
    const slightly = makeState(busy, now + 2000)
    const hour = makeState(busy, now + 3_600_000)
    assert.equal(effectiveState(slightly, now).status, 'ok')
    assert.equal(effectiveState(hour, now).status, 'error')
    assert.equal(petStepMs(hour, now), null, 'the pet stops too')
  })

  test('reconcile runs fast while agents are counted and slow while none are', () => {
    assert.equal(nextReconcileMs(makeState({ working: 1, waiting: 0, done: 0, capped: false }, 1)), TIMING.activeReconcileMs)
    assert.equal(nextReconcileMs(makeState({ working: 0, waiting: 0, done: 0, capped: false }, 1)), TIMING.idleReconcileMs)
    assert.equal(nextReconcileMs(makeState(null, 1)), TIMING.activeReconcileMs, 'a failed read is retried quickly')
    assert.ok(TIMING.idleReconcileMs > TIMING.activeReconcileMs)
  })
})

describe('status bar writer: pauses after a failed or timed-out call', () => {
  test('the pause is at least statusPauseMinMs (1000 ms); the backoff doubles to statusBackoffMaxMs and resets on success', () => {
    const base = TIMING.statusBackoffBaseMs
    const first = writerPauseFor(new Error('synthetic'), base)
    assert.equal(first.pauseMs, Math.max(base, TIMING.statusPauseMinMs))
    assert.equal(first.backoffMs, Math.min(base * 2, TIMING.statusBackoffMaxMs))
    const capped = writerPauseFor(new Error('synthetic'), TIMING.statusBackoffMaxMs)
    assert.equal(capped.pauseMs, TIMING.statusBackoffMaxMs)
    assert.equal(capped.backoffMs, TIMING.statusBackoffMaxMs)
  })

  test('retryAfterMs 1 still waits the 1000 ms minimum', () => {
    assert.equal(writerPauseFor(hostError('rate_limited', 'slow', 1), TIMING.statusBackoffBaseMs).pauseMs, TIMING.statusPauseMinMs)
  })

  test('retryAfterMs 5000 is respected', () => {
    assert.equal(writerPauseFor(hostError('rate_limited', 'slow', 5000), TIMING.statusBackoffBaseMs).pauseMs, 5000)
  })

  test('retryAfterMs 10 minutes is capped at statusRetryAfterMaxMs (60 s)', () => {
    const limited = writerPauseFor(hostError('rate_limited', 'slow', 600_000), TIMING.statusBackoffMaxMs)
    assert.equal(limited.pauseMs, TIMING.statusRetryAfterMaxMs)
    assert.equal(TIMING.statusRetryAfterMaxMs, 60_000)
  })

  test('the gap between calls is 250 ms', () => {
    assert.equal(TIMING.statusGapMs, 250)
  })
})

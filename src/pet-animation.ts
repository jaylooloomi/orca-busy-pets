// The pet's animation for Busy Pets: its position on the track and the step timer that moves it while the reading
// says it moves (petStepMs: not while loading, unreadable, stale, asleep or with nobody working). A step sends
// through the status bar writer. It is skipped while a call is live or the writer is pausing, and within the gap
// after a call it waits for the gap to end. This module makes no host call of its own.
import { nextPetPosition, petsFor, petStepMs } from './track.js'

/** The reading the animation looks at: its status, its working count and speed bucket, and when it was taken. */
export type PetReading = {
  status: string
  working: number
  animation: string
  updatedAt: number | null
}

export type PetAnimationDeps = {
  /** The newest reading. */
  reading: () => PetReading
  /** The pet the worker shows now (its emoji and direction come from pets.js). */
  pet: () => string
  /** The status bar writer: whether a step must be skipped, how long the gap has to run, and the send. */
  writer: { skipsStep: (now: number) => boolean; gapLeftMs: (now: number) => number; send: () => void }
}

export type PetAnimation = {
  /** The pet's cell on the track. The status bar writer reads it when it sends. */
  position: () => number
  /** Re-reads the reading and arms, moves or stops the step timer. Call it after every published reading. */
  sync: () => void
  /** Stops the step timer for good. */
  stop: () => void
}

/** Makes the animation. The pet starts at cell 0 and moves one cell per step, to the left. */
export function createPetAnimation(deps: PetAnimationDeps): PetAnimation {
  // The pet's cell. Kept here: only steps change it.
  let petPos = 0
  let stopped = false
  // The pet moves only while petStepMs says so: a timer exists only then.
  let stepTimer: ReturnType<typeof setTimeout> | null = null
  let stepMs: number | null = null

  function sync(): void {
    const step = stopped ? null : petStepMs(deps.reading(), Date.now())
    if (step === null) return stopPet()
    if (stepTimer !== null && stepMs === step) return
    armStep(step)
  }

  function armStep(ms: number): void {
    setStepTimer(ms, ms)
  }

  /** The step timer fires after `delay`; `ms` is the pet's step, which sync compares. */
  function setStepTimer(delay: number, ms: number): void {
    if (stepTimer !== null) clearTimeout(stepTimer)
    stepMs = ms
    stepTimer = setTimeout(onStep, delay)
  }

  function stopPet(): void {
    if (stepTimer !== null) clearTimeout(stepTimer)
    stepTimer = null
    stepMs = null
  }

  function onStep(): void {
    stepTimer = null
    stepMs = null
    if (stopped) return
    const now = performance.now()
    const step = petStepMs(deps.reading(), Date.now())
    // Still (loading, unreadable, stale, asleep or nobody working): no step and no timer.
    if (step === null) return
    // A live call or a pause skips this step: the position stays and nothing queues.
    if (deps.writer.skipsStep(now)) return armStep(step)
    // Within the gap after the last call the step waits for the gap to end (it is not skipped).
    const gapLeft = deps.writer.gapLeftMs(now)
    if (gapLeft > 0) return setStepTimer(gapLeft, step)
    petPos = nextPetPosition(petPos, deps.pet(), petsFor(deps.reading().working))
    deps.writer.send()
    armStep(step)
  }

  return {
    position: () => petPos,
    sync,
    stop() {
      stopped = true
      stopPet()
    }
  }
}

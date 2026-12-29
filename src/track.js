// The pet's track and the status bar text for Busy Pets: the pet tiers, the "∿" track and the pets' places on it,
// the pet's step and position, the bar text and its tone, and the hover text, in every language. Pure: no Orca API here.
import { DEFAULT_PET, PETS } from './pets.js'
import { TABLE } from './i18n.js'
import { effectiveState } from './counts.js'
import { PET_STEP_MS } from './timing.js'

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
 * keeps it; Geist has no such glyph, so it is drawn from a fallback font (Cambria on Windows; see docs/verification.md, Pet widths). One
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
 * Whether the pet moves for this state at `now`. It is still when the reading is loading, unreadable,
 * stale (a reading older than TIMING.staleAfterMs), asleep, or when no one is working (waiting alone
 * does not move it).
 */
export function petStepMs(state, now) {
  if (effectiveState(state, now).status !== 'ok') return null
  if (!(state.working > 0)) return null
  return PET_STEP_MS[state.animation] ?? null
}

/**
 * The next position, the way the pets face (`barStep`), wrapping round the whole track of `pets` pets. Every pet
 * moves one cell per step, right to left. A position from another track length is taken modulo this one, so a
 * change of pet count keeps the place on the lap.
 */
export function nextPetPosition(position, petId = DEFAULT_PET, pets = 1) {
  const len = trackCells(pets)
  return (((position + PETS[petId].barStep) % len) + len) % len
}

/**
 * The track at `position` with `pets` pets: each pet in its start cell shifted by `position`, wrapping, and WAVE
 * in every other cell. With one pet the pet is in cell `position`, as it always was. No spaces, so the text is
 * the same width for every position and every pet (each emoji is as wide as 🐋, see pets.js); a pet takes two
 * UTF-16 units, so the track is trackCells(pets) + pets units.
 */
export function petTrack(position, petId = DEFAULT_PET, pets = 1) {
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
export function statusText(state, locale = 'en', position = 0, petId = DEFAULT_PET, showPet = true) {
  const T = TABLE[locale] ?? TABLE.en
  if (state.status === 'loading') return T.loading
  if (state.status !== 'ok') return T.unreadable
  const counts = fill(T.count, { n: countShown(state.working, state.capped), m: countShown(state.waiting, state.capped) })
  if (!showPet) return counts
  return `${petTrack(position, petId, petsFor(state.working))} ${counts}`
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

/** Status bar tone for a state. */
export function toneFor(state) {
  if (state.status === 'loading') return 'neutral'
  if (state.status !== 'ok') return 'danger'
  return state.waiting > 0 ? 'warning' : 'neutral'
}

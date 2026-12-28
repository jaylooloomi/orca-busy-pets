// Every pet in one table. To add one, add an entry: pressing the status bar item goes through them in this
// order. Speeds are not here on purpose: every pet uses CAT_STEP_MS in busy-logic.js.

/**
 * - emoji: the pet in the status bar, one code point without a variation selector.
 * - barStep: which way it moves along the track: -1 left, 1 right. It must match the way the emoji faces
 *   on Windows (Segoe UI Emoji), or the pet moves backwards.
 */
export const PETS = {
  orca: { emoji: '\u{1F40B}', barStep: -1 },
  cat: { emoji: '\u{1F408}', barStep: -1 }
}

/** The pet a new worker starts with. The choice is kept in memory only. */
export const DEFAULT_PET = 'orca'

/** The pet after this one, back to the first after the last. */
export function nextPet(id) {
  const ids = Object.keys(PETS)
  return ids[(ids.indexOf(id) + 1) % ids.length]
}

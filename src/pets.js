// Every pet in one table. To add one, add an entry: pressing the status bar item goes through them in this
// order. Speeds are not here on purpose: every pet uses CAT_STEP_MS in busy-logic.js. Every pet has the same
// track ("~" in every other cell, see catTrack in busy-logic.js), so the item is the same width for each pet.

/**
 * - emoji: the pet in the status bar, one code point without a variation selector.
 * - barStep: which way it moves along the track: -1 left, 1 right. It must match the way the emoji faces
 *   on Windows (Segoe UI Emoji), or the pet moves backwards. Every pet here faces left.
 *
 * Each emoji is exactly as wide as 🐋 in Edge at 11 px with the status bar font stack (see README). 🐬, 🐧 and
 * 🦖 were narrower, so they are not in the table.
 */
export const PETS = {
  orca: { emoji: '\u{1F40B}', barStep: -1 },
  fish: { emoji: '\u{1F41F}', barStep: -1 },
  blowfish: { emoji: '\u{1F421}', barStep: -1 },
  turtle: { emoji: '\u{1F422}', barStep: -1 },
  cat: { emoji: '\u{1F408}', barStep: -1 },
  dog: { emoji: '\u{1F415}', barStep: -1 },
  rabbit: { emoji: '\u{1F407}', barStep: -1 },
  horse: { emoji: '\u{1F40E}', barStep: -1 },
  pig: { emoji: '\u{1F416}', barStep: -1 },
  elephant: { emoji: '\u{1F418}', barStep: -1 },
  sauropod: { emoji: '\u{1F995}', barStep: -1 },
  dragon: { emoji: '\u{1F409}', barStep: -1 },
  tiger: { emoji: '\u{1F405}', barStep: -1 },
  sheep: { emoji: '\u{1F411}', barStep: -1 },
  deer: { emoji: '\u{1F98C}', barStep: -1 }
}

/** The pet a new worker starts with. The choice is kept in memory only. */
export const DEFAULT_PET = 'orca'

/** The pet after this one, back to the first after the last. */
export function nextPet(id) {
  const ids = Object.keys(PETS)
  return ids[(ids.indexOf(id) + 1) % ids.length]
}

// Every pet in one table. To add one, add an entry: pressing the status bar item goes through them in this
// order. Speeds are not here on purpose: every pet uses PET_STEP_MS in timing.js. Every pet swims on the
// "∿" track (petTrack in track.js), and every pet has the same width, so the item is the same width for each.

/**
 * - emoji: the pet in the status bar, one code point without a variation selector.
 * - barStep: which way it moves along the track: -1 left, 1 right. It must match the way the emoji faces
 *   on Windows (Segoe UI Emoji), or the pet moves backwards. Both pets here face left.
 *
 * Each emoji must be as wide as 🐋 in Edge at 11 px with the status bar font (see docs/verification.md, Pet widths). 🐬, 🐧 and
 * 🦖 were narrower, so they are not in the table.
 */
export const PETS = {
  orca: { emoji: '\u{1F40B}', barStep: -1 },
  sauropod: { emoji: '\u{1F995}', barStep: -1 }
}

/** The pet a new worker starts with. The choice is kept in memory only. */
export const DEFAULT_PET = 'orca'

/** The pet after this one, back to the first after the last. */
export function nextPet(id) {
  const ids = Object.keys(PETS)
  return ids[(ids.indexOf(id) + 1) % ids.length]
}

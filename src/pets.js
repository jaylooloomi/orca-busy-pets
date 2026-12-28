// Every pet in one table. To add one, add an entry: pressing the status bar item goes through them in this
// order. Speeds are not here on purpose: every pet uses CAT_STEP_MS in busy-logic.js. Each pet walks on the
// track of its kind ("sea" or "land", see catTrack in busy-logic.js), and every pet of one kind has the same
// width, so the item is the same width for each pet.

/**
 * - emoji: the pet in the status bar, one code point without a variation selector.
 * - barStep: which way it moves along the track: -1 left, 1 right. It must match the way the emoji faces
 *   on Windows (Segoe UI Emoji), or the pet moves backwards. Every pet here faces left.
 * - track: "sea" swims on "~" waves, "land" walks on "·" dots. Counts (Edge, 11 px, Geist):
 *   "~" is 5.7531 px, "·" is 2.2111 px, no-break space is 2.7500 px. Sea track: 11 "~" = 63.28 px.
 *   Land track: 26 "·" + 2 no-break spaces = 62.99 px. The two differ by 0.3 px; the counts differ
 *   because the dot is much narrower than the tilde.
 *
 * Each emoji is exactly as wide as 🐋 in Edge at 11 px with the status bar font (see README). 🐬, 🐧 and
 * 🦖 were narrower, so they are not in the table.
 */
export const PETS = {
  orca: { emoji: '\u{1F40B}', barStep: -1, track: 'sea' },
  fish: { emoji: '\u{1F41F}', barStep: -1, track: 'sea' },
  blowfish: { emoji: '\u{1F421}', barStep: -1, track: 'sea' },
  turtle: { emoji: '\u{1F422}', barStep: -1, track: 'sea' },
  cat: { emoji: '\u{1F408}', barStep: -1, track: 'land' },
  dog: { emoji: '\u{1F415}', barStep: -1, track: 'land' },
  rabbit: { emoji: '\u{1F407}', barStep: -1, track: 'land' },
  horse: { emoji: '\u{1F40E}', barStep: -1, track: 'land' },
  pig: { emoji: '\u{1F416}', barStep: -1, track: 'land' },
  elephant: { emoji: '\u{1F418}', barStep: -1, track: 'land' },
  sauropod: { emoji: '\u{1F995}', barStep: -1, track: 'land' },
  dragon: { emoji: '\u{1F409}', barStep: -1, track: 'land' },
  tiger: { emoji: '\u{1F405}', barStep: -1, track: 'land' },
  sheep: { emoji: '\u{1F411}', barStep: -1, track: 'land' },
  deer: { emoji: '\u{1F98C}', barStep: -1, track: 'land' }
}

/** The pet a new worker starts with. The choice is kept in memory only. */
export const DEFAULT_PET = 'orca'

/** The pet after this one, back to the first after the last. */
export function nextPet(id) {
  const ids = Object.keys(PETS)
  return ids[(ids.indexOf(id) + 1) % ids.length]
}

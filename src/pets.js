// Every pet in one table, shared by the worker, the panel and the tests. To add a pet, add an entry
// (and its sheet, in the format described in docs/assets.md); the choice, the panel, the status bar and
// the tests read it from here. Speeds are not here on purpose: every pet uses ANIMATIONS and
// CAT_STEP_MS in busy-logic.js.

/**
 * - sheet: the sprite sheet, relative to panel/index.html. 48 px cells, facing right, one row per
 *   animation and the "!" in row 4 (ANIMATIONS, BANG_ROW).
 * - headX: where the head's centre sits in its cell (native px, facing right), per animation.
 * - stage: the runway's look, `.runway[data-stage="..."]` in panel/index.html.
 * - emoji: the pet in the status bar, one code point without a variation selector.
 * - barStep: which way the emoji moves along the status bar track: -1 left, 1 right. It must match the
 *   way the emoji faces on Windows (Segoe UI Emoji), or the pet moves backwards.
 * - name, words: visible text per locale. `words` names each animation.
 */
export const PETS = {
  cat: {
    id: 'cat',
    sheet: '../assets/cat-sheet.png',
    headX: { sleep: 36, walk: 33, trot: 33, sprint: 38.4 },
    stage: 'track',
    emoji: '\u{1F408}',
    barStep: -1,
    name: { en: 'Cat', 'zh-TW': '小貓' },
    words: {
      en: { sleep: 'Sleeping', walk: 'Walking', trot: 'Trotting', sprint: 'Sprinting' },
      'zh-TW': { sleep: '睡覺', walk: '散步', trot: '小跑', sprint: '衝刺' }
    }
  },
  orca: {
    id: 'orca',
    sheet: '../assets/orca-sheet.png',
    headX: { sleep: 37, walk: 37, trot: 37, sprint: 38 },
    stage: 'sea',
    emoji: '\u{1F40B}',
    barStep: -1,
    name: { en: 'Little orca', 'zh-TW': '小虎鯨' },
    words: {
      en: { sleep: 'Sleeping', walk: 'Swimming', trot: 'Swimming fast', sprint: 'Dashing' },
      'zh-TW': { sleep: '睡覺', walk: '慢游', trot: '快游', sprint: '衝刺' }
    }
  }
}

export const DEFAULT_PET = 'cat'

/** True for an id in the table (own keys only, so "constructor" is not a pet). */
export function isPet(id) {
  return typeof id === 'string' && Object.hasOwn(PETS, id)
}

/** The pet with this id; the default pet (the cat) for anything unknown or missing. */
export function petFor(id) {
  return PETS[isPet(id) ? id : DEFAULT_PET]
}

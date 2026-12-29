// The words Busy Pets shows, in the eleven languages Orca speaks (SUPPORTED_UI_LOCALES in stablyai/orca
// src/shared/i18n/ui-locale.ts; the list is also in the app bundle as shared/i18n/ui-language.js). The language is the computer's, matched the way Orca matches it (localeFor below).
// Every entry has the same keys. Words that Orca's own catalogs use are used where they fit (see TABLE).
// The translations are not checked by native speakers.
//
// Placeholders: {n} is a count, already shown as the bar shows it ("+" when capped, "9999+" above 9999).
// There are no plural forms and no names or times in the texts.

/** The Orca language tags Busy Pets has text for, in Orca's order. */
export const ACTIONS = {
  en: ['Press to switch pets', 'Press for next waiting agent, or switch pets if unavailable'],
  zh: ['点击切换宠物', '点击跳到下一个等待中的智能体，无法跳转时切换宠物'],
  'zh-Hant': ['按一下換動物', '按一下前往下一個等待中的代理，無法前往時換動物'],
  ko: ['눌러서 펫 변경', '누르면 다음 대기 중인 에이전트로 이동하거나 불가능하면 펫 변경'],
  ja: ['押してペットを変更', '押すと次の待機中のエージェントへ移動。移動できない場合はペットを変更'],
  es: ['Pulsa para cambiar de mascota', 'Pulsa para ir al siguiente agente en espera o cambiar de mascota si no se puede'],
  fr: ['Cliquer pour changer de compagnon', 'Cliquer pour voir le prochain agent en attente ou, à défaut, changer de compagnon'],
  pt: ['Clique para trocar de mascote', 'Clique para ir ao próximo agente em espera ou, se indisponível, trocar de mascote'],
  ru: ['Нажмите для смены питомца', 'Нажмите для перехода к следующему ожидающему агенту или смены питомца, если переход невозможен'],
  tr: ['Hayvanı değiştirmek için basın', 'Sıradaki bekleyen ajana geçmek veya mümkün değilse hayvanı değiştirmek için basın'],
  de: ['Drücken zum Tierwechsel', 'Drücken für den nächsten wartenden Agenten, sonst Tier wechseln']
}

export const LOCALES = ['en', 'zh', 'zh-Hant', 'ko', 'ja', 'es', 'fr', 'pt', 'ru', 'tr', 'de']

/** A unit with one form for every number (no plural change). */
const same = (word) => ({ one: word, few: word, many: word, other: word })

/**
 * - loading, unreadable: the status bar text while there is no reading yet, and when the reading fails.
 * - count: the bar's counts. {n} and {m} already carry "+" when the count is a minimum, or "9999+".
 * - tipLoading, tipUnreadable: the hover text while there is no reading, and when the reading fails.
 * - tipWait, tipWork, tipDone: the three hover counts, in this order: waiting for you, working, just finished.
 *   Each has {n}, the number as the bar shows it. tipSep is between them.
 *
 * Words are Orca's where its catalogs have them (sidebar.cardSlot.needsYouLabel, AgentStateDot.working and
 * dashboardPopout.bucket.done, in the app's renderer catalogs). Orca has no word for "just finished", so each
 * language's "just done" is ours. The Chinese lines follow the wording the owner gave (等我回覆, 進行中, 剛完成).
 * The translations are not checked by native speakers.
 */
export const TABLE = {
  en: {
    loading: 'Busy Pets: loading…',
    unreadable: 'Busy Pets: unable to read',
    count: '{n} working · {m} waiting',
    tipLoading: 'Loading…',
    tipUnreadable: 'Unable to read. It tries again by itself.',
    tipWait: 'Waiting on you {n}',
    tipWork: 'Working {n}',
    tipDone: 'Just done {n}',
    tipSep: ' · '
  },
  zh: {
    loading: '忙碌小宠物：读取中…',
    unreadable: '忙碌小宠物：无法读取',
    count: '{n} 个工作中・{m} 个等你',
    tipLoading: '读取中…',
    tipUnreadable: '无法读取，会自动再试。',
    tipWait: '等我回复 {n}',
    tipWork: '进行中 {n}',
    tipDone: '刚完成 {n}',
    tipSep: '・'
  },
  'zh-Hant': {
    loading: '忙碌小寵物：讀取中…',
    unreadable: '忙碌小寵物：無法讀取',
    count: '{n} 個工作中・{m} 個等你',
    tipLoading: '讀取中…',
    tipUnreadable: '無法讀取，會自動再試。',
    tipWait: '等我回覆 {n}',
    tipWork: '進行中 {n}',
    tipDone: '剛完成 {n}',
    tipSep: '・'
  },
  ko: {
    loading: '바쁜 펫: 읽는 중…',
    unreadable: '바쁜 펫: 읽을 수 없음',
    count: '{n} 작업 중 · {m} 대기 중',
    tipLoading: '읽는 중…',
    tipUnreadable: '읽을 수 없음. 자동으로 다시 시도합니다.',
    tipWait: '사용자 대기 중 {n}',
    tipWork: '작업 중 {n}',
    tipDone: '방금 완료 {n}',
    tipSep: ' · '
  },
  ja: {
    loading: '忙しいペット：読み込み中…',
    unreadable: '忙しいペット：読み取れません',
    count: '{n} 件作業中・{m} 件入力待ち',
    tipLoading: '読み込み中…',
    tipUnreadable: '読み取れません。自動で再試行します。',
    tipWait: '対応待ち {n}',
    tipWork: '作業中 {n}',
    tipDone: '最近完了 {n}',
    tipSep: '・'
  },
  es: {
    loading: 'Mascota ocupada: cargando…',
    unreadable: 'Mascota ocupada: no se puede leer',
    count: '{n} en curso · {m} esperando',
    tipLoading: 'Cargando…',
    tipUnreadable: 'No se puede leer. Lo vuelve a intentar solo.',
    tipWait: 'Esperándote {n}',
    tipWork: 'Trabajando {n}',
    tipDone: 'Recién completado {n}',
    tipSep: ' · '
  },
  fr: {
    loading: 'Mascotte occupée : chargement…',
    unreadable: 'Mascotte occupée : lecture impossible',
    count: '{n} en cours · {m} en attente',
    tipLoading: 'Chargement…',
    tipUnreadable: 'Lecture impossible. Nouvel essai automatique.',
    tipWait: 'Vous attend {n}',
    tipWork: 'En cours {n}',
    tipDone: 'Terminé récemment {n}',
    tipSep: ' · '
  },
  pt: {
    loading: 'Mascote ocupada: carregando…',
    unreadable: 'Mascote ocupada: não foi possível ler',
    count: '{n} em curso · {m} aguardando',
    tipLoading: 'Carregando…',
    tipUnreadable: 'Não foi possível ler. O plugin tenta de novo sozinho.',
    tipWait: 'Aguardando você {n}',
    tipWork: 'Trabalhando {n}',
    tipDone: 'Concluído recentemente {n}',
    tipSep: ' · '
  },
  ru: {
    loading: 'Занятый питомец: загрузка…',
    unreadable: 'Занятый питомец: не удалось прочитать',
    count: '{n} в работе · {m} в ожидании',
    tipLoading: 'Загрузка…',
    tipUnreadable: 'Не удалось прочитать. Повторит попытку само.',
    tipWait: 'Ждёт вас {n}',
    tipWork: 'Работает {n}',
    tipDone: 'Недавно готово {n}',
    tipSep: ' · '
  },
  tr: {
    loading: 'Meşgul evcil hayvan: yükleniyor…',
    unreadable: 'Meşgul evcil hayvan: okunamıyor',
    count: '{n} çalışıyor · {m} bekliyor',
    tipLoading: 'Yükleniyor…',
    tipUnreadable: 'Okunamadı. Kendiliğinden yeniden deneyecek.',
    tipWait: 'Sizi bekliyor {n}',
    tipWork: 'Çalışıyor {n}',
    tipDone: 'Yeni tamamlandı {n}',
    tipSep: ' · '
  },
  de: {
    loading: 'Beschäftigtes Haustier: lädt…',
    unreadable: 'Beschäftigtes Haustier: nicht lesbar',
    count: '{n} in Arbeit · {m} wartend',
    tipLoading: 'Lädt…',
    tipUnreadable: 'Nicht lesbar. Es wird automatisch erneut versucht.',
    tipWait: 'Wartet auf dich {n}',
    tipWork: 'In Arbeit {n}',
    tipDone: 'Gerade erledigt {n}',
    tipSep: ' · '
  }
}

/**
 * Orca's own rule, matchUiLocaleParts in ui-locale.ts (in the app bundle it is minified inside the renderer's I18nProvider):
 * a script or region picks the Chinese variant.
 */
function languageOf(parts) {
  const language = (parts.language ?? '').toLowerCase()
  if (language === 'zh') {
    if (parts.script) {
      const script = parts.script.toLowerCase()
      return script === 'hans' ? 'zh' : script === 'hant' ? 'zh-Hant' : null
    }
    return ['TW', 'HK', 'MO'].includes(parts.region?.toUpperCase() ?? '') ? 'zh-Hant' : 'zh'
  }
  return LOCALES.find((locale) => locale === language) ?? null
}

/** The first tag Orca can parse (a locale with an optional "@script"), or null. Like Orca's normalizeLocaleTag. */
function parseTag(value) {
  if (!value || String(value).length > 128) return null
  const [main, ext] = String(value).trim().split('@')
  const tag = main.replace(/\.[A-Za-z0-9-]+$/, '').replace(/_/g, '-')
  if (/^(c|posix)$/i.test(tag)) return null
  try {
    const script = { hans: 'Hans', hant: 'Hant', latin: 'Latn', cyrillic: 'Cyrl' }[ext?.toLowerCase()]
    return new Intl.Locale(new Intl.Locale(tag), script ? { script } : undefined).baseName
  } catch {
    return null
  }
}

/**
 * The language to show, for a computer language tag: one of LOCALES. An empty, invalid or unsupported tag is
 * English. "zh" without a script or region is Simplified, as in Orca; TW, HK and MO make it Traditional.
 */
export function localeFor(tag) {
  const parsed = parseTag(tag)
  if (parsed === null) return 'en'
  const parts = new Intl.Locale(parsed)
  return languageOf({ language: parts.language, script: parts.script, region: parts.region }) ?? 'en'
}

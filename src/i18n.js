// The words Busy Pets shows, in the eleven languages Orca speaks (SUPPORTED_UI_LOCALES in stablyai/orca
// src/shared/i18n/ui-locale.ts; the list is also in the app bundle as shared/i18n/ui-language.js). The language is the computer's, matched the way Orca matches it (localeFor below).
// Every entry has the same keys. Words that Orca's own catalogs use (agent, working, waiting) are used where
// they fit; the Chinese lines follow the wording the owner gave. The translations are not checked by native
// speakers.
//
// Placeholders: {n} a number, {m} a number, {h} hours, {m} minutes, {u} a unit, {hu} an hour unit, {mu} a
// minute unit. Units with several forms (Russian) are picked with Intl.PluralRules. The sentence parts are
// joined only as "label, then its list", so no language depends on English or Chinese word order.

/** The Orca language tags Busy Pets has text for, in Orca's order. */
export const LOCALES = ['en', 'zh', 'zh-Hant', 'ko', 'ja', 'es', 'fr', 'pt', 'ru', 'tr', 'de']

/** A unit with one form for every number (no plural change). */
const same = (word) => ({ one: word, few: word, many: word, other: word })

/**
 * - loading, unreadable: the status bar text while there is no reading yet, and when the reading fails.
 * - count: the counts. {n} and {m} already carry "+" when the count is a minimum.
 * - tipLoading, tipUnreadable, tipNone: the hover text when there is no reading, when it fails, or when no
 *   agent is working or waiting.
 * - waitLabel, workLabel: the label in front of each part of the hover text; the list follows it.
 * - partSep: between the waiting part and the working part. entrySep: between entries, and before "more".
 * - more: "and {n} more", for the entries that do not fit in 256 units. The entries are whole.
 * - under: a time under one minute. minute, hour: the units, with their plural forms.
 * - durOne: one unit with its number, {n} and {u}. durHm: an hour with minutes, {h} {hu} {m} {mu}.
 */
export const TABLE = {
  en: {
    loading: 'Busy Pets: loading…',
    unreadable: 'Busy Pets: unable to read',
    count: '{n} working · {m} waiting',
    tipLoading: 'Loading…',
    tipUnreadable: 'Unable to read. It tries again by itself.',
    tipNone: 'No agents working',
    unnamed: 'unnamed workspace',
    waitLabel: 'Waiting for you: ',
    workLabel: 'Working: ',
    partSep: ' | ',
    entrySep: ', ',
    more: 'and {n} more',
    under: 'under 1 min',
    minute: same('min'),
    hour: same('h'),
    durOne: '{n} {u}',
    durHm: '{h} {hu} {m} {mu}'
  },
  zh: {
    loading: '忙碌小宠物：读取中…',
    unreadable: '忙碌小宠物：无法读取',
    count: '{n} 个工作中・{m} 个等你',
    tipLoading: '读取中…',
    tipUnreadable: '无法读取，会自动再试。',
    tipNone: '没有 Agent 在工作',
    unnamed: '未命名工作区',
    waitLabel: '等你：',
    workLabel: '工作中：',
    partSep: '｜',
    entrySep: '、',
    more: '等 {n} 个',
    under: '不到 1 分',
    minute: same('分'),
    hour: same('小时'),
    durOne: '{n} {u}',
    durHm: '{h} {hu} {m} {mu}'
  },
  'zh-Hant': {
    loading: '忙碌小寵物：讀取中…',
    unreadable: '忙碌小寵物：無法讀取',
    count: '{n} 個工作中・{m} 個等你',
    tipLoading: '讀取中…',
    tipUnreadable: '無法讀取，會自動再試。',
    tipNone: '沒有 Agent 在工作',
    unnamed: '未命名工作區',
    waitLabel: '等你：',
    workLabel: '工作中：',
    partSep: '｜',
    entrySep: '、',
    more: '等 {n} 個',
    under: '不到 1 分',
    minute: same('分'),
    hour: same('小時'),
    durOne: '{n} {u}',
    durHm: '{h} {hu} {m} {mu}'
  },
  ko: {
    loading: '바쁜 펫: 읽는 중…',
    unreadable: '바쁜 펫: 읽을 수 없음',
    count: '{n} 작업 중 · {m} 대기 중',
    tipLoading: '읽는 중…',
    tipUnreadable: '읽을 수 없음. 자동으로 다시 시도합니다.',
    tipNone: '작업 중인 에이전트 없음',
    unnamed: '이름 없는 작업 공간',
    waitLabel: '입력 대기: ',
    workLabel: '작업 중: ',
    partSep: ' | ',
    entrySep: ', ',
    more: '외 {n}개',
    under: '1분 미만',
    minute: same('분'),
    hour: same('시간'),
    durOne: '{n}{u}',
    durHm: '{h}{hu} {m}{mu}'
  },
  ja: {
    loading: '忙しいペット：読み込み中…',
    unreadable: '忙しいペット：読み取れません',
    count: '{n} 件作業中・{m} 件入力待ち',
    tipLoading: '読み込み中…',
    tipUnreadable: '読み取れません。自動で再試行します。',
    tipNone: '作業中のエージェントはありません',
    unnamed: '名前のないワークスペース',
    waitLabel: '入力待ち：',
    workLabel: '作業中：',
    partSep: ' | ',
    entrySep: '、',
    more: 'ほか {n} 件',
    under: '1分未満',
    minute: same('分'),
    hour: same('時間'),
    durOne: '{n}{u}',
    durHm: '{h}{hu}{m}{mu}'
  },
  es: {
    loading: 'Mascota ocupada: cargando…',
    unreadable: 'Mascota ocupada: no se puede leer',
    count: '{n} en curso · {m} esperando',
    tipLoading: 'Cargando…',
    tipUnreadable: 'No se puede leer. Lo vuelve a intentar solo.',
    tipNone: 'Ningún agente está trabajando',
    unnamed: 'espacio sin nombre',
    waitLabel: 'Esperando por ti: ',
    workLabel: 'Trabajando: ',
    partSep: ' | ',
    entrySep: ', ',
    more: 'y {n} más',
    under: 'menos de 1 min',
    minute: same('min'),
    hour: same('h'),
    durOne: '{n} {u}',
    durHm: '{h} {hu} {m} {mu}'
  },
  fr: {
    loading: 'Mascotte occupée : chargement…',
    unreadable: 'Mascotte occupée : lecture impossible',
    count: '{n} en cours · {m} en attente',
    tipLoading: 'Chargement…',
    tipUnreadable: 'Lecture impossible. Nouvel essai automatique.',
    tipNone: 'Aucun agent en cours',
    unnamed: 'espace sans nom',
    waitLabel: 'En attente de vous : ',
    workLabel: 'En cours : ',
    partSep: ' | ',
    entrySep: ', ',
    more: 'et {n} de plus',
    under: 'moins de 1 min',
    minute: same('min'),
    hour: same('h'),
    durOne: '{n} {u}',
    durHm: '{h} {hu} {m} {mu}'
  },
  pt: {
    loading: 'Mascote ocupada: carregando…',
    unreadable: 'Mascote ocupada: não foi possível ler',
    count: '{n} em curso · {m} aguardando',
    tipLoading: 'Carregando…',
    tipUnreadable: 'Não foi possível ler. O plugin tenta de novo sozinho.',
    tipNone: 'Nenhum agente em execução',
    unnamed: 'espaço sem nome',
    waitLabel: 'Aguardando você: ',
    workLabel: 'Em execução: ',
    partSep: ' | ',
    entrySep: ', ',
    more: 'e mais {n}',
    under: 'menos de 1 min',
    minute: same('min'),
    hour: same('h'),
    durOne: '{n} {u}',
    durHm: '{h} {hu} {m} {mu}'
  },
  ru: {
    loading: 'Занятый питомец: загрузка…',
    unreadable: 'Занятый питомец: не удалось прочитать',
    count: '{n} в работе · {m} в ожидании',
    tipLoading: 'Загрузка…',
    tipUnreadable: 'Не удалось прочитать. Повторит попытку само.',
    tipNone: 'Агенты не работают',
    unnamed: 'безымянное рабочее пространство',
    waitLabel: 'Ждут вас: ',
    workLabel: 'В работе: ',
    partSep: ' | ',
    entrySep: ', ',
    more: 'и ещё {n}',
    under: 'меньше минуты',
    minute: { one: 'минута', few: 'минуты', many: 'минут', other: 'минуты' },
    hour: { one: 'час', few: 'часа', many: 'часов', other: 'часа' },
    durOne: '{n} {u}',
    durHm: '{h} {hu} {m} {mu}'
  },
  tr: {
    loading: 'Meşgul evcil hayvan: yükleniyor…',
    unreadable: 'Meşgul evcil hayvan: okunamıyor',
    count: '{n} çalışıyor · {m} bekliyor',
    tipLoading: 'Yükleniyor…',
    tipUnreadable: 'Okunamadı. Kendiliğinden yeniden deneyecek.',
    tipNone: 'Çalışan ajan yok',
    unnamed: 'adsız çalışma alanı',
    waitLabel: 'Sizi bekliyor: ',
    workLabel: 'Çalışıyor: ',
    partSep: ' | ',
    entrySep: ', ',
    more: 've {n} daha',
    under: '1 dakikadan az',
    minute: same('dk'),
    hour: same('sa'),
    durOne: '{n} {u}',
    durHm: '{h} {hu} {m} {mu}'
  },
  de: {
    loading: 'Beschäftigtes Haustier: lädt…',
    unreadable: 'Beschäftigtes Haustier: nicht lesbar',
    count: '{n} in Arbeit · {m} wartend',
    tipLoading: 'Lädt…',
    tipUnreadable: 'Nicht lesbar. Es wird automatisch erneut versucht.',
    tipNone: 'Kein Agent in Arbeit',
    unnamed: 'unbenannter Arbeitsbereich',
    waitLabel: 'Wartet auf dich: ',
    workLabel: 'In Arbeit: ',
    partSep: ' | ',
    entrySep: ', ',
    more: 'und {n} mehr',
    under: 'unter 1 Min.',
    minute: same('Min.'),
    hour: same('Std.'),
    durOne: '{n} {u}',
    durHm: '{h} {hu} {m} {mu}'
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

/** The form of a unit for the number `n` in the locale (Russian has one, few, many and other). */
export function pluralForm(forms, n, locale) {
  const category = new Intl.PluralRules(locale).select(n)
  return forms[category] ?? forms.other
}

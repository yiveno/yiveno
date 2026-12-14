/**
 * 对话气泡回复语言唯一决策点。
 * 危机跟输入（不定 → bilingual）；非危机剥噪声后判 zh/en，不定则继承会话 → UI → en。
 * 不做显式指令解析；preference 仅预留轴。
 */

import type { UiLocaleId } from '@/core/i18n/ui-locale'

/** 可钉进活跃查找会话的语言。 */
export type StickyReplyLanguage = 'en' | 'zh'

/** 危机不定时的双语卡；其余路径最终收成 en|zh。 */
export type ReplyLanguage = StickyReplyLanguage | 'bilingual'

/** 预留：用户回复语言偏好（本批无设置项 UI）。 */
export type ReplyLanguagePreference = 'follow_clue' | 'en' | 'zh_CN' | null

export type ResolveReplyLanguageInput = {
  clue: string
  /** 危机路径：跟输入；判不定 → bilingual（不继承会话）。 */
  isCrisis?: boolean
  /** 活跃查找会话已钉语言；topic switch / reset / 关 Panel 由调用方清零。 */
  sessionLanguage?: StickyReplyLanguage | null
  /** 当前 UI 生效 locale。 */
  uiLocale?: UiLocaleId
  /** 预留偏好轴；非 null 时参与 ambiguous 回落（en/zh_CN 优先于 uiLocale）。 */
  preference?: ReplyLanguagePreference
}

export type ResolveReplyLanguageResult = {
  language: ReplyLanguage
  /** 可写入会话的钉死语言；bilingual 为 null。 */
  stickyLanguage: StickyReplyLanguage | null
  /** 单语 catalog；bilingual 时为 null（调用方双渲染）。 */
  catalogLocale: UiLocaleId | null
  /** 遥测 / 测试用判定信号。 */
  signal:
    | 'crisis_input'
    | 'crisis_bilingual'
    | 'han'
    | 'zh_function'
    | 'en_function'
    | 'l0_en_closed'
    | 'kana_hangul_ambiguous'
    | 'session'
    | 'preference'
    | 'ui_locale'
    | 'default_en'
}

const HAN_CHAR = /[\u3400-\u9fff\uf900-\ufaff]/u
const KANA_OR_HANGUL = /[\u3040-\u30ff\u31f0-\u31ff\uac00-\ud7af]/u

/** 中文虚词 / 功能字（剥噪声后命中 → zh）。 */
const ZH_FUNCTION_CHARS = new Set([
  '的',
  '了',
  '吗',
  '呢',
  '吧',
  '啊',
  '是',
  '我',
  '你',
  '他',
  '她',
  '在',
  '有',
  '和',
  '就',
  '都',
  '也',
  '还',
  '很',
  '不',
  '没',
  '这',
  '那',
  '哪',
  '谁',
  '什',
  '么',
  '怎',
  '样',
  '请',
  '帮',
  '找',
  '想',
  '要',
  '能',
  '会',
  '给',
  '把',
  '被',
  '让',
  '对',
  '跟',
  '与',
  '及',
  '或',
  '但',
  '如果',
  '因为',
  '所以',
  '一下',
  '一个',
  '什么',
  '怎么',
  '哪个',
  '哪里',
  '多少',
  '为什'
])

/** 英文功能词（剥噪声后整词命中 → en）。 */
const EN_FUNCTION_WORDS = new Set([
  'the',
  'a',
  'an',
  'is',
  'are',
  'was',
  'were',
  'be',
  'been',
  'am',
  'to',
  'of',
  'in',
  'on',
  'for',
  'with',
  'my',
  'i',
  'you',
  'we',
  'they',
  'he',
  'she',
  'it',
  'me',
  'what',
  'how',
  'where',
  'when',
  'why',
  'who',
  'which',
  'that',
  'this',
  'these',
  'those',
  'do',
  'does',
  'did',
  'can',
  'could',
  'would',
  'should',
  'about',
  'from',
  'at',
  'as',
  'if',
  'or',
  'and',
  'but',
  'not',
  'no',
  'yes',
  'please',
  'find',
  'looking',
  'look',
  'saved',
  'save',
  'want',
  'need',
  'help',
  'tell',
  'show',
  'get'
])

/**
 * L0 英文闭集词面（寒暄 / 身份 / 操作常见整句 token）。
 * 命中 → en（如 hi / hello / settings）。
 */
const L0_EN_CLOSED_WORDS = new Set([
  'hi',
  'hello',
  'hey',
  'thanks',
  'thank',
  'ty',
  'bye',
  'goodbye',
  'good',
  'morning',
  'evening',
  'night',
  'who',
  'what',
  'are',
  'you',
  'can',
  'do',
  'model',
  'llm',
  'introduce',
  'yourself',
  'settings',
  'vault',
  'export',
  'backup',
  'upgrade',
  'pro',
  'delete',
  'clear',
  'wipe',
  'everything'
])

/** 剥 URL。 */
const URL_RE = /https?:\/\/[^\s]+/gi
/** 剥裸域名（含常见 TLD；保守，避免误伤普通词）。 */
const DOMAIN_RE =
  /\b(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:com|org|net|io|dev|app|ai|co|edu|gov|cn|uk|info|me|tv|cc|xyz)\b/gi
/** 剥成对引号内原文（含中文标题引用）。 */
const QUOTED_SPAN_RE = /「[^」]*」|『[^』]*』|"[^"]*"|'[^']*'|“[^”]*”|‘[^’]*’/g
/** 剥行内代码 / 反引号块。 */
const CODE_SPAN_RE = /`[^`]*`/g
/** 剥残留符号噪声（保留字母数字与 CJK）。 */
const SYMBOL_NOISE_RE = /[^\p{L}\p{N}\s]+/gu

/**
 * 剥 URL / 域名 / 引号原文 / 代码符号，供语言判定。
 * 引用原文逐字不动（只在判定副本上剥，不改用户 clue）。
 */
export function stripNoiseForReplyLanguage(text: string): string {
  return text
    .replace(URL_RE, ' ')
    .replace(DOMAIN_RE, ' ')
    .replace(QUOTED_SPAN_RE, ' ')
    .replace(CODE_SPAN_RE, ' ')
    .replace(SYMBOL_NOISE_RE, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * 从回复正文剥引号原文，供语言门禁（避免引用中文标题误杀英文回复）。
 */
export function stripQuotedSpansForLanguageGate(text: string): string {
  return text.replace(QUOTED_SPAN_RE, ' ').replace(/\s+/g, ' ').trim()
}

function catalogForSticky(lang: StickyReplyLanguage): UiLocaleId {
  return lang === 'zh' ? 'zh_CN' : 'en'
}

function stickyFromPreference(preference: ReplyLanguagePreference): StickyReplyLanguage | null {
  if (preference === 'en') {
    return 'en'
  }
  if (preference === 'zh_CN') {
    return 'zh'
  }
  return null
}

function stickyFromUiLocale(uiLocale: UiLocaleId | undefined): StickyReplyLanguage | null {
  if (uiLocale === 'zh_CN') {
    return 'zh'
  }
  if (uiLocale === 'en') {
    return 'en'
  }
  return null
}

function hasZhFunction(text: string): boolean {
  for (const ch of text) {
    if (ZH_FUNCTION_CHARS.has(ch)) {
      return true
    }
  }
  // 常见双字虚词
  for (const word of ZH_FUNCTION_CHARS) {
    if (word.length >= 2 && text.includes(word)) {
      return true
    }
  }
  return false
}

function countHan(text: string): number {
  return (text.match(/[\u3400-\u9fff\uf900-\ufaff]/gu) ?? []).length
}

function latinTokens(text: string): string[] {
  return (text.toLowerCase().match(/[a-z][a-z']*/g) ?? []).filter(Boolean)
}

function detectFromStripped(stripped: string): {
  language: StickyReplyLanguage | 'ambiguous'
  signal: ResolveReplyLanguageResult['signal']
} {
  if (!stripped) {
    return { language: 'ambiguous', signal: 'default_en' }
  }
  if (KANA_OR_HANGUL.test(stripped)) {
    return { language: 'ambiguous', signal: 'kana_hangul_ambiguous' }
  }
  if (hasZhFunction(stripped) || countHan(stripped) >= 2) {
    return {
      language: 'zh',
      signal: hasZhFunction(stripped) ? 'zh_function' : 'han'
    }
  }
  const tokens = latinTokens(stripped)
  if (tokens.some(t => EN_FUNCTION_WORDS.has(t))) {
    return { language: 'en', signal: 'en_function' }
  }
  if (tokens.some(t => L0_EN_CLOSED_WORDS.has(t))) {
    return { language: 'en', signal: 'l0_en_closed' }
  }
  // 单汉字且无虚词：不定（避免单字专名误钉）
  if (HAN_CHAR.test(stripped) && countHan(stripped) === 1 && tokens.length === 0) {
    return { language: 'ambiguous', signal: 'default_en' }
  }
  if (HAN_CHAR.test(stripped)) {
    return { language: 'zh', signal: 'han' }
  }
  return { language: 'ambiguous', signal: 'default_en' }
}

function resolveAmbiguousFallback(
  input: ResolveReplyLanguageInput
): Pick<ResolveReplyLanguageResult, 'language' | 'stickyLanguage' | 'catalogLocale' | 'signal'> {
  if (input.sessionLanguage === 'en' || input.sessionLanguage === 'zh') {
    return {
      language: input.sessionLanguage,
      stickyLanguage: input.sessionLanguage,
      catalogLocale: catalogForSticky(input.sessionLanguage),
      signal: 'session'
    }
  }
  const fromPref = stickyFromPreference(input.preference ?? null)
  if (fromPref) {
    return {
      language: fromPref,
      stickyLanguage: fromPref,
      catalogLocale: catalogForSticky(fromPref),
      signal: 'preference'
    }
  }
  const fromUi = stickyFromUiLocale(input.uiLocale)
  if (fromUi) {
    return {
      language: fromUi,
      stickyLanguage: fromUi,
      catalogLocale: catalogForSticky(fromUi),
      signal: 'ui_locale'
    }
  }
  return {
    language: 'en',
    stickyLanguage: 'en',
    catalogLocale: 'en',
    signal: 'default_en'
  }
}

/**
 * 回复语言唯一决策。
 * @returns language + 可钉会话 sticky + catalogLocale
 */
export function resolveReplyLanguage(input: ResolveReplyLanguageInput): ResolveReplyLanguageResult {
  const stripped = stripNoiseForReplyLanguage(input.clue)
  const detected = detectFromStripped(stripped)

  if (input.isCrisis) {
    if (detected.language === 'zh' || detected.language === 'en') {
      return {
        language: detected.language,
        stickyLanguage: detected.language,
        catalogLocale: catalogForSticky(detected.language),
        signal: 'crisis_input'
      }
    }
    return {
      language: 'bilingual',
      stickyLanguage: null,
      catalogLocale: null,
      signal: 'crisis_bilingual'
    }
  }

  if (detected.language === 'zh' || detected.language === 'en') {
    return {
      language: detected.language,
      stickyLanguage: detected.language,
      catalogLocale: catalogForSticky(detected.language),
      signal: detected.signal
    }
  }

  return resolveAmbiguousFallback(input)
}

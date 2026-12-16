/**
 * Recall 本地直达离线探针 · 资格门（非生产代码）。
 *
 * 禁止被 extension/src 生产路径 import。词表是探针假设的一部分：跑数后不得补词掩盖误直达。
 */

/** 页面上下文模式；非 none 即跳过预检。 */
export type ProbePageContextMode = 'none' | 'page' | 'selection'

/** 资格门上下文标志（调用方显式传入；不从 clue 推断 accumulated / dismiss）。 */
export interface ProbeEligibilityContext {
  /** 本轮已有累积线索（多轮细化） */
  hasAccumulated: boolean
  /** 本轮已 dismiss 条数 */
  dismissedCount: number
  /** 含偏好算子（如「更喜欢 / prefer」槽位已激活） */
  hasPreferenceOperator: boolean
  /** 页面上下文模式 */
  pageContextMode: ProbePageContextMode
}

/** 默认上下文：首轮、无 dismiss、无偏好算子、无页上下文。 */
export const DEFAULT_PROBE_CONTEXT: ProbeEligibilityContext = {
  hasAccumulated: false,
  dismissedCount: 0,
  hasPreferenceOperator: false,
  pageContextMode: 'none'
}

/**
 * 否定标记（完整闭集 · 探针假设）。
 * 英文按词边界匹配；中文按子串。
 */
export const NEGATION_MARKERS = [
  '不是',
  '不要',
  '排除',
  '并非',
  '别要',
  '不含',
  'not',
  'no',
  'without',
  'except',
  'exclude',
  'excluding'
] as const

/**
 * 时间标记（完整闭集 · 探针假设）。
 * 多词英文按规范化空白后的子串匹配。
 */
export const TIME_MARKERS = [
  '昨天',
  '前天',
  '今天',
  '上周',
  '上週',
  '去年',
  '最近',
  '本周',
  '本月',
  '上个月',
  'yesterday',
  'today',
  'last week',
  'last month',
  'last year',
  'recently',
  'this week',
  'this month'
] as const

/**
 * 疑问 / 指令形态标记（完整闭集 · 探针假设）。
 * 另：线索以 ? / ？ 结尾亦判不合格。
 */
export const QUESTION_COMMAND_MARKERS = [
  '为什么',
  '怎么',
  '怎样',
  '帮我',
  '请帮',
  '请',
  '能否',
  '可以吗',
  'why',
  'how',
  'please',
  'what',
  'could you',
  'can you'
] as const

/**
 * 类型词（完整闭集 · 探针假设）。
 * v1 一律跳过预检，不验类型门。
 */
export const TYPE_WORD_MARKERS = [
  '歌曲',
  '歌',
  '视频',
  '文章',
  '书签',
  '摘录',
  '播客',
  'song',
  'songs',
  'video',
  'videos',
  'article',
  'articles',
  'bookmark',
  'bookmarks',
  'excerpt',
  'podcast'
] as const

/**
 * 代选 / 情绪选词标记（完整闭集 · 探针假设）。
 */
export const PREFERENCE_MOOD_MARKERS = [
  '想听',
  '心情',
  '适合',
  '推荐',
  '感觉',
  '氛围',
  'recommend',
  'recommended',
  'mood',
  'feeling',
  'vibe',
  'suggest',
  'suggestion'
] as const

export type ProbeIneligibilityReason =
  | 'has_accumulated'
  | 'dismissed'
  | 'preference_operator'
  | 'page_context'
  | 'negation'
  | 'time'
  | 'question_command'
  | 'type_word'
  | 'preference_mood'

export interface ProbeEligibilityResult {
  eligible: boolean
  reasons: ProbeIneligibilityReason[]
}

/** 空白折叠 + Unicode 小写，供多词英文标记匹配。 */
function normalizeForMarkerScan(raw: string): string {
  return raw.normalize('NFKC').toLocaleLowerCase('en-US').replace(/\s+/g, ' ').trim()
}

/**
 * 是否命中标记。
 * - 纯 ASCII 字母词：词边界（避免 no⊂note、not⊂note）
 * - 含空格的英文短语 / 非纯拉丁：规范化后子串
 */
export function clueHasMarker(clue: string, markers: readonly string[]): boolean {
  const normalized = normalizeForMarkerScan(clue)
  if (!normalized) {
    return false
  }
  for (const marker of markers) {
    const m = normalizeForMarkerScan(marker)
    if (!m) {
      continue
    }
    if (/^[a-z]+$/i.test(m)) {
      const re = new RegExp(`(?:^|[^a-z0-9])${m}(?:[^a-z0-9]|$)`, 'i')
      if (re.test(normalized)) {
        return true
      }
    } else if (normalized.includes(m)) {
      return true
    }
  }
  return false
}

/** 线索是否以问号结尾。 */
export function clueEndsWithQuestionMark(clue: string): boolean {
  return /[?？]\s*$/u.test(clue.trim())
}

/**
 * 资格门：任一条件成立 → 不合格、跳过预检（落回 Recall 全链路）。
 * 本函数为探针专用，非生产预检实现。
 */
export function evaluateLocalDirectEligibility(
  clue: string,
  context: ProbeEligibilityContext = DEFAULT_PROBE_CONTEXT
): ProbeEligibilityResult {
  const reasons: ProbeIneligibilityReason[] = []

  if (context.hasAccumulated) {
    reasons.push('has_accumulated')
  }
  if (context.dismissedCount > 0) {
    reasons.push('dismissed')
  }
  if (context.hasPreferenceOperator) {
    reasons.push('preference_operator')
  }
  if (context.pageContextMode !== 'none') {
    reasons.push('page_context')
  }
  if (clueHasMarker(clue, NEGATION_MARKERS)) {
    reasons.push('negation')
  }
  if (clueHasMarker(clue, TIME_MARKERS)) {
    reasons.push('time')
  }
  if (clueEndsWithQuestionMark(clue) || clueHasMarker(clue, QUESTION_COMMAND_MARKERS)) {
    reasons.push('question_command')
  }
  if (clueHasMarker(clue, TYPE_WORD_MARKERS)) {
    reasons.push('type_word')
  }
  if (clueHasMarker(clue, PREFERENCE_MOOD_MARKERS)) {
    reasons.push('preference_mood')
  }

  return {
    eligible: reasons.length === 0,
    reasons
  }
}

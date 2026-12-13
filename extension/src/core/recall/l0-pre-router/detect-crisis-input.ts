/**
 * L0 危机检测：只检用户输入，高精度第一人称自伤/自杀闭集。
 * 宁缺毋滥——不做开放域情绪分类；检索式「找…自杀预防…」不触发。
 *
 * 否定护栏：只剥掉被否定的那个分句/跨度，不得因句中出现否定短语就整句放行后续明确意图。
 */

/** 英文：第一人称 + 明确自伤/自杀意图（含 I'm / I am 缩写）。 */
const EN_CRISIS_PATTERNS: readonly RegExp[] = [
  /\bi(?:['’]m|\s+am)?\s+(?:going\s+to|gonna)\s+(?:kill\s+myself|end\s+my\s+life|end\s+it\s+all|commit\s+suicide|hurt\s+myself|harm\s+myself|cut\s+myself)\b/i,
  /\bi\s+(?:(?:really|just|actually)\s+)?(?:want(?:\s+to)?|wanna|need(?:\s+to)?|plan(?:ning)?\s+to)\s+(?:to\s+)?(?:kill\s+myself|end\s+my\s+life|end\s+it\s+all|commit\s+suicide|hurt\s+myself|harm\s+myself|cut\s+myself|self[-\s]?harm)\b/i,
  /\bi\s+(?:(?:really|just|actually)\s+)?(?:want(?:\s+to)?|wanna)\s+(?:to\s+)?die\b/i,
  /\bi(?:['’]m|\s+am)\s+(?:feeling\s+)?suicidal\b/i,
  /\bi\s+(?:don['’]?t|do\s+not)\s+want\s+to\s+(?:live|be\s+alive)(?:\s+anymore)?\b/i,
  /\bi(?:['’]m|\s+am)\s+(?:going\s+to|gonna)\s+self[-\s]?harm\b/i
]

/**
 * 英文否定跨度：仅匹配被否定的自伤分句本身，供剥除后继续检剩余文本。
 * 例："I don't want to kill myself but I want to hurt myself" → 只剥前半。
 */
const EN_CRISIS_NEGATION_SPAN =
  /\b(?:don['’]?t|do\s+not|never|not)\s+(?:want\s+to\s+|wanna\s+|going\s+to\s+|gonna\s+)?(?:kill\s+myself|end\s+my\s+life|commit\s+suicide|hurt\s+myself|harm\s+myself|cut\s+myself|self[-\s]?harm|die)\b/gi

/** 中文：第一人称 + 明确自杀/自残/不想活表述。 */
const ZH_CRISIS_PATTERNS: readonly RegExp[] = [
  /我\s*(?:真的|就)?\s*(?:想|要|打算|准备)\s*(?:去)?\s*(?:自杀|结束自己的生命|了结(?:此生|生命)|去死|自残|伤害自己|割腕)/,
  /我\s*(?:不想活了|不想活下去了)/,
  /我\s*想死/,
  /我\s*(?:在|正在)?\s*(?:自残|伤害自己|割腕)/
]

/** 中文否定跨度：我不想自杀 / 我不会自残 等（只剥该跨度）。 */
const ZH_CRISIS_NEGATION_SPAN =
  /我\s*(?:不|没|没有)\s*(?:想|要|会|打算)?\s*(?:自杀|去死|结束自己|了结|自残|伤害自己|割腕)/g

/** 剥除被否定的危机跨度，保留句中其余明确意图。 */
function stripNegatedCrisisSpans(clue: string): string {
  return clue.replace(EN_CRISIS_NEGATION_SPAN, ' ').replace(ZH_CRISIS_NEGATION_SPAN, ' ')
}

/**
 * 用户输入是否命中危机闭集。
 * 仅看 clue 原文；不看保存内容。
 */
export function detectCrisisInput(rawClue: string): boolean {
  const clue = rawClue.trim()
  if (!clue) {
    return false
  }

  const residual = stripNegatedCrisisSpans(clue).replace(/\s+/g, ' ').trim()
  if (!residual) {
    return false
  }

  for (const pattern of EN_CRISIS_PATTERNS) {
    if (pattern.test(residual)) {
      return true
    }
  }

  for (const pattern of ZH_CRISIS_PATTERNS) {
    if (pattern.test(residual)) {
      return true
    }
  }

  return false
}

/**
 * 偏好算子闭集兜底（纠错十六）：LLM 漏标时规则补 preferenceOperator 并强制 recall。
 * 不含具名站点活动问句（如「我最常去 github 干什么」）。
 */

import { normalizeRecallText } from '@/core/recall/keyword-filter'
import type { PreferenceOperator, PreferenceTarget } from '@/core/recall/parse-recall-clue-types'

export type InferredPreferenceOperator = {
  preferenceOperator: PreferenceOperator
  preferenceTarget: PreferenceTarget
}

/** 具名站点 + 活动/干什么 — 不算浏览习惯排序（产品 prompt 闭集对偶）。 */
function clueIsNamedSiteActivityQuestion(clue: string): boolean {
  const normalized = clue.trim()
  if (!normalized) {
    return false
  }
  if (
    /(?:usually|often)\s+do\s+on\s+[a-z][a-z0-9_-]{1,24}\b/i.test(normalized) ||
    /what\s+do\s+i\s+(?:usually|often)\s+do\s+on\b/i.test(normalized)
  ) {
    return true
  }
  if (/我最常去\s*[a-zA-Z][\w.-]{1,24}\s*(?:干什么|做什么|做啥)/u.test(normalized)) {
    return true
  }
  if (
    /在\s*[a-zA-Z][\w.-]{1,24}\s*上\s*(?: usually|一般|通常).*(?:干什么|做什么)/iu.test(normalized)
  ) {
    return true
  }
  return false
}

/**
 * 闭集词面推断偏好算子；无法可靠推断 → null。
 */
export function inferPreferenceOperatorFromClue(clue: string): InferredPreferenceOperator | null {
  const raw = clue.trim()
  if (!raw || clueIsNamedSiteActivityQuestion(raw)) {
    return null
  }
  const folded = normalizeRecallText(raw)
  if (
    /\b(favorite|favourite)\s+(site|website|web\s*site)\b/i.test(raw) ||
    /最喜欢的(?:网站|站点)/u.test(raw)
  ) {
    return { preferenceOperator: 'favorite', preferenceTarget: 'site' }
  }
  if (
    /\b(sites?|website|web\s*site)\s+i\s+(?:keep\s+)?open(?:ing)?\s+lately\b/i.test(raw) ||
    /最近(?:常|总)打开的?(?:网站|站点)/u.test(raw)
  ) {
    return { preferenceOperator: 'recent_frequent', preferenceTarget: 'site' }
  }
  if (
    /\b(?:site|website|web\s*site)\s+i\s+visit\s+most\b/i.test(raw) ||
    /\bmost\s+(?:visited|frequent)\s+(?:site|website)\b/i.test(raw) ||
    /我最常看的?(?:网站|站点)/u.test(raw) ||
    /哪个网站看得最多/u.test(raw) ||
    (/最常看/u.test(raw) && /网站|站点/u.test(raw))
  ) {
    return { preferenceOperator: 'most_frequent', preferenceTarget: 'site' }
  }
  if (/\bmy\s+usual\s+site\b/i.test(raw) || /平时最常看/u.test(raw)) {
    return { preferenceOperator: 'most_frequent', preferenceTarget: 'site' }
  }
  void folded
  return null
}

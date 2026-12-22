/**
 * content_term 近重复合并（展示 / 排除入口）。
 *
 * 不变量：同一轮理解行 content_term 之间不得并存「前缀近重复」
 * （一者为另一者前缀且仅多 1 个 CJK 字，如 逻辑 ⊂ 逻辑学 → 只留长者）。
 *
 * - **不做**英文词形合并（agent/agents）：拉丁屈折已由佐证层覆盖；±1 字母易误伤 car/cart。
 * - **不做**长后缀合并（逻辑学 ⊂ 逻辑学导论，δ=2）：视为不同指称，负例不合并。
 * - **不**改 Filter / 佐证检索词集（本模块只供展示与排除入口调用）。
 */

import { normalizeRecallText } from '@/core/recall/keyword-filter'

const CJK_CHAR_RE = /[\u3400-\u9fff]/

/** CJK 前缀近重复：较长者比短者至多多出的字数。 */
export const CONTENT_TERM_NEAR_DUP_MAX_CJK_SUFFIX = 1

/** 两词是否为 CJK 前缀近重复（含全等）。 */
export function isContentTermNearDuplicate(left: string, right: string): boolean {
  const a = normalizeRecallText(left)
  const b = normalizeRecallText(right)
  if (!a || !b) {
    return false
  }
  if (a === b) {
    return true
  }
  // 仅 CJK 复合词；拉丁词形变化不做展示合并
  if (!CJK_CHAR_RE.test(a) || !CJK_CHAR_RE.test(b)) {
    return false
  }
  const [shorter, longer] = a.length <= b.length ? [a, b] : [b, a]
  if (!longer.startsWith(shorter)) {
    return false
  }
  return longer.length - shorter.length <= CONTENT_TERM_NEAR_DUP_MAX_CJK_SUFFIX
}

/**
 * 合并近重复：保留更完整者；全等去重；稳定保序（按首现位置）。
 * @returns merged=展示用；dropped=被短者吞掉的词（探针/单测）
 */
export function mergeNearDuplicateContentTerms(terms: readonly string[]): {
  merged: string[]
  dropped: string[]
} {
  const exact: string[] = []
  const exactSeen = new Set<string>()
  for (const term of terms) {
    const normalized = normalizeRecallText(term)
    if (!normalized || exactSeen.has(normalized)) {
      continue
    }
    exactSeen.add(normalized)
    exact.push(normalized)
  }

  // 长者优先入选，短近重复被吞
  const byLengthDesc = [...exact].sort((left, right) => right.length - left.length)
  const winners = new Set<string>()
  const dropped: string[] = []
  for (const term of byLengthDesc) {
    const dominated = [...winners].some(winner => isContentTermNearDuplicate(winner, term))
    if (dominated) {
      dropped.push(term)
      continue
    }
    winners.add(term)
  }

  const merged = exact.filter(term => winners.has(term))
  return { merged, dropped }
}

/**
 * 从正词侧拿掉与已排除词近重复的短/长形态，防排除长词后短词 chip 复活。
 */
export function dropContentTermsNearDuplicateOfExcluded(
  contentTerms: readonly string[],
  excludeContentTerms: readonly string[]
): string[] {
  const excludes = excludeContentTerms
    .map(term => normalizeRecallText(term))
    .filter((term): term is string => Boolean(term))
  if (excludes.length === 0) {
    return contentTerms.map(term => normalizeRecallText(term)).filter(Boolean)
  }
  const out: string[] = []
  const seen = new Set<string>()
  for (const term of contentTerms) {
    const normalized = normalizeRecallText(term)
    if (!normalized || seen.has(normalized)) {
      continue
    }
    if (excludes.some(excluded => isContentTermNearDuplicate(normalized, excluded))) {
      continue
    }
    seen.add(normalized)
    out.push(normalized)
  }
  return out
}

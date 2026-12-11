/**
 * 偏好正文自动提炼：从解析候选中挑出默认可写入的芯片字面。
 * 敏感 / 推断 / 已抑制默认不进；已存在不重复；不删旧芯片（本函数只产出待写入列表）。
 */

import type { PreferenceImportCandidate } from '@/core/preferences/parse-preference-import'
import { normalizePortraitValue } from '@/core/portrait/portrait-facts'

/**
 * 选出应自动写入的芯片原文（保持候选出现序；同归一化值只留首条）。
 */
export function selectAutoExtractChipTexts(
  candidates: readonly PreferenceImportCandidate[],
  existingNormalizedValues: ReadonlySet<string>
): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const cand of candidates) {
    if (!cand.chipEligible) {
      continue
    }
    // 敏感、推断、抑制：默认不进清单（与预览时代「默认不勾」同口径）
    if (cand.sensitive || cand.inferred || cand.suppressed === true) {
      continue
    }
    const normalized = normalizePortraitValue(cand.text)
    if (!normalized || existingNormalizedValues.has(normalized) || seen.has(normalized)) {
      continue
    }
    seen.add(normalized)
    out.push(cand.text)
  }
  return out
}

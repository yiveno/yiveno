/**
 * 偏好正文自动提炼：从解析候选中挑出默认可写入的芯片字面。
 * 敏感 / 推断 / 已抑制默认不进；已存在不重复；不删旧芯片（本函数只产出待写入列表）。
 * 亲写否定句（否定前缀+主题）不得提炼为正向芯片。
 */

import type { PreferenceImportCandidate } from '@/core/preferences/parse-preference-import'
import { normalizePortraitValue } from '@/core/portrait/portrait-facts'
import { portraitThemeMergeKey } from '@/core/portrait/portrait-theme-normalize'
import {
  extractPortraitDenialEvidence,
  parsePreferenceDenialPhrase
} from '@/core/portrait/portrait-user-write-contradiction'

/**
 * 选出应自动写入的芯片原文（保持候选出现序；同归一化值只留首条）。
 * @param preferenceText 可选亲写全文：用于识别否定主题，跳过同主题正向候选
 */
export function selectAutoExtractChipTexts(
  candidates: readonly PreferenceImportCandidate[],
  existingNormalizedValues: ReadonlySet<string>,
  preferenceText?: string
): string[] {
  const deniedKeys = new Set(
    extractPortraitDenialEvidence(preferenceText ?? '').map(d =>
      portraitThemeMergeKey(d.themeSurface)
    )
  )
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
    // 否定句本身不得进正向芯片
    if (parsePreferenceDenialPhrase(cand.text) != null) {
      continue
    }
    const mergeKey = portraitThemeMergeKey(cand.text)
    // 亲写已否定的主题：不提炼对立正向
    if (mergeKey && deniedKeys.has(mergeKey)) {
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

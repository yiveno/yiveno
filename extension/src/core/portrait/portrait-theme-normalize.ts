/**
 * 画像主题确定性规范化与闭集同义归并键。
 * 仅服务写入裁决归并；**不**进 Recall 检索主路径（非内容别名灰名单）。
 */

import { normalizePortraitValue } from '@/core/portrait/portrait-facts'

/**
 * 闭集同义表：展示形态变体 → 归并键。
 * 仅写画像归并；禁止扩成开放同义词典或 Recall 扩词。
 */
const PORTRAIT_MERGE_SYNONYMS: Readonly<Record<string, string>> = {
  'node.js': 'nodejs',
  nodejs: 'nodejs',
  'react.js': 'react',
  reactjs: 'react',
  'vue.js': 'vue',
  vuejs: 'vue'
}

/** 空白折叠 + 小写 trim（在 normalizePortraitValue 之上再压连续空白）。 */
export function canonicalizePortraitThemeSurface(raw: string): string {
  return normalizePortraitValue(raw).replace(/\s+/g, ' ')
}

/**
 * 确定性归并键：表面规范化 → 同义表。
 * 同键视为同一主题，归并不新建。
 */
export function portraitThemeMergeKey(raw: string): string {
  const surface = canonicalizePortraitThemeSurface(raw)
  if (!surface) {
    return ''
  }
  return PORTRAIT_MERGE_SYNONYMS[surface] ?? surface
}

/**
 * 两主题是否确定性同键（大小写/空白/同义表）。
 */
export function portraitThemesDeterministicallySame(a: string, b: string): boolean {
  const ka = portraitThemeMergeKey(a)
  const kb = portraitThemeMergeKey(b)
  return ka.length > 0 && ka === kb
}

/**
 * 编辑距离（Levenshtein）；用于「候选相近」门，触发可选 LLM 归并前。
 */
export function portraitThemeEditDistance(a: string, b: string): number {
  const left = canonicalizePortraitThemeSurface(a)
  const right = canonicalizePortraitThemeSurface(b)
  if (left === right) {
    return 0
  }
  const m = left.length
  const n = right.length
  if (m === 0) {
    return n
  }
  if (n === 0) {
    return m
  }
  const prev = new Array<number>(n + 1)
  const curr = new Array<number>(n + 1)
  for (let j = 0; j <= n; j += 1) {
    prev[j] = j
  }
  for (let i = 1; i <= m; i += 1) {
    curr[0] = i
    const ca = left.charCodeAt(i - 1)
    for (let j = 1; j <= n; j += 1) {
      const cost = ca === right.charCodeAt(j - 1) ? 0 : 1
      curr[j] = Math.min((prev[j] ?? 0) + 1, (curr[j - 1] ?? 0) + 1, (prev[j - 1] ?? 0) + cost)
    }
    for (let j = 0; j <= n; j += 1) {
      prev[j] = curr[j] ?? 0
    }
  }
  return prev[n] ?? 0
}

/**
 * 确定性未命中时：是否够近（供未来语义归并注入门；生产未接线）。
 * - 较短边 ≥4
 * - 编辑距离 ≤2，或一方包含另一方
 */
export function arePortraitThemesCloseForSemanticMerge(a: string, b: string): boolean {
  const left = canonicalizePortraitThemeSurface(a)
  const right = canonicalizePortraitThemeSurface(b)
  if (!left || !right || left === right) {
    return false
  }
  const shorter = Math.min(left.length, right.length)
  if (shorter < 4) {
    return false
  }
  if (left.includes(right) || right.includes(left)) {
    return true
  }
  return portraitThemeEditDistance(left, right) <= 2
}

/**
 * 亲写偏好并集合并：空行拼接 + 去完全包含；超限由调用方抛错（禁止 slice）。
 */

import { USER_PREFERENCE_TEXT_MAX } from '@/core/preferences/user-preference'

/**
 * 合并多段偏好原文。
 * - 去空；若 A 全文被 B 包含则丢 A（及对称）
 * - 余下按输入序空行拼接
 * - 结果超 USER_PREFERENCE_TEXT_MAX → 抛错，不截断
 */
export function mergePreferenceTextParts(parts: readonly string[]): string {
  const trimmed = parts.map(p => p.trim()).filter(Boolean)
  if (trimmed.length === 0) {
    return ''
  }
  const kept: string[] = []
  for (const part of trimmed) {
    // 含完全相同段：k.includes(part) 对相等亦成立，须去重
    const containedInKept = kept.some(k => k.includes(part))
    if (containedInKept) {
      continue
    }
    // 新段更长且包含已保留段 → 替换被包含者
    for (let i = kept.length - 1; i >= 0; i -= 1) {
      const prev = kept[i]!
      if (part.includes(prev) && part !== prev) {
        kept.splice(i, 1)
      }
    }
    kept.push(part)
  }
  const merged = kept.join('\n\n')
  if (merged.length > USER_PREFERENCE_TEXT_MAX) {
    throw new Error('PREFERENCE_TEXT_TOO_LONG')
  }
  return merged
}

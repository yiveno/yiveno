/**
 * 归并时证据来源合并：按 type+ref 去重；同键保留较新 observedAt。
 * 展示层仍走 format-portrait-sources（A4：同类合并计数不堆日期）。
 */

import type { PortraitFactSource } from '@/core/portrait/portrait-facts'

const SOURCE_CAP = 64

/** type\\0ref 键。 */
export function portraitEvidenceSourceKey(source: PortraitFactSource): string {
  return `${source.type}\0${source.ref}`
}

/**
 * 合并来源列表：type+ref 去重；冲突取较新 observedAt（平局保留先出现者的 score）。
 */
export function mergePortraitEvidenceSources(
  existing: readonly PortraitFactSource[],
  incoming: readonly PortraitFactSource[]
): PortraitFactSource[] {
  const map = new Map<string, PortraitFactSource>()
  for (const source of [...existing, ...incoming]) {
    const key = portraitEvidenceSourceKey(source)
    const prev = map.get(key)
    if (!prev || source.observedAt > prev.observedAt) {
      map.set(key, source)
    }
  }
  return [...map.values()].slice(0, SOURCE_CAP)
}

/**
 * 按来源类型计数（去重后的条数；与 A4 展示 group.count 同源语义）。
 */
export function countPortraitEvidenceBySourceType(
  sources: readonly PortraitFactSource[]
): ReadonlyMap<PortraitFactSource['type'], number> {
  const map = new Map<PortraitFactSource['type'], number>()
  for (const source of sources) {
    map.set(source.type, (map.get(source.type) ?? 0) + 1)
  }
  return map
}

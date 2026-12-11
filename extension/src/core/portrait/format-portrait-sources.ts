/**
 * 了解清单来源展示：同类来源合并计数，不重复堆叠日期。
 */

import type { PortraitFactSource } from '@/core/portrait/portrait-facts'
import type { ConditionSource } from '@/core/recall/condition-credibility'

export type PortraitSourceDisplayGroup = {
  /** 来源类型 */
  type: ConditionSource
  /** 合并后条数 */
  count: number
  /** 该类型最近一次观察日 ISO（仅 count=1 时用于展示日期） */
  latestObservedAt: string
}

/** 按 type 合并；同 type 取最新 observedAt。 */
export function groupPortraitSourcesForDisplay(
  sources: readonly PortraitFactSource[]
): PortraitSourceDisplayGroup[] {
  const map = new Map<ConditionSource, PortraitSourceDisplayGroup>()
  for (const source of sources) {
    const prev = map.get(source.type)
    if (!prev) {
      map.set(source.type, {
        type: source.type,
        count: 1,
        latestObservedAt: source.observedAt
      })
      continue
    }
    map.set(source.type, {
      type: source.type,
      count: prev.count + 1,
      latestObservedAt:
        source.observedAt > prev.latestObservedAt ? source.observedAt : prev.latestObservedAt
    })
  }
  return [...map.values()]
}

/**
 * 用间隔点拼接副文案；空段丢弃，避免「已失效 · 」尾随分隔点。
 */
export function joinMiddleDotSegments(parts: readonly string[]): string {
  return parts
    .map(part => part.trim())
    .filter(part => part.length > 0)
    .join(' · ')
}

/**
 * 拼来源行文案。
 * - 单条：`Type · date`
 * - 多条同类型：`Type ×N`（不堆日期）
 */
export function formatPortraitSourceLine(
  sources: readonly PortraitFactSource[],
  labels: {
    typeLabel: (type: ConditionSource) => string
    formatDate: (iso: string) => string
    countLabel: (typeLabel: string, count: number) => string
  }
): string {
  const groups = groupPortraitSourcesForDisplay(sources)
  return groups
    .map(group => {
      const typeLabel = labels.typeLabel(group.type)
      if (group.count <= 1) {
        return `${typeLabel} · ${labels.formatDate(group.latestObservedAt)}`
      }
      return labels.countLabel(typeLabel, group.count)
    })
    .join(' · ')
}

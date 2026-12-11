/**
 * 了解清单分区：默认展示已确认；未确认推断折叠计数。
 */

import type { PortraitFactRecord } from '@/core/portrait/portrait-facts'

/** 亲写 / 导入源视为用户已确认（即便分数未到佐证档）。 */
const CONFIRMED_SOURCE_TYPES = new Set(['manual', 'imported'])

/**
 * 是否已确认展示行：亲写/导入源，或已佐证/已核实/有争议态。
 * invalid 不进清单。
 */
export function isConfirmedUnderstandingFact(fact: PortraitFactRecord): boolean {
  if (fact.state === 'invalid') {
    return false
  }
  if (fact.sources.some(s => CONFIRMED_SOURCE_TYPES.has(s.type))) {
    return true
  }
  return fact.state === 'corroborated' || fact.state === 'verified' || fact.state === 'contested'
}

/** 分区结果。 */
export type PortraitUnderstandingPartition = {
  confirmed: PortraitFactRecord[]
  unconfirmedInferred: PortraitFactRecord[]
}

/** 将了解清单分成已确认默认展示 / 未确认推断折叠。 */
export function partitionPortraitUnderstandingFacts(
  facts: readonly PortraitFactRecord[]
): PortraitUnderstandingPartition {
  const confirmed: PortraitFactRecord[] = []
  const unconfirmedInferred: PortraitFactRecord[] = []
  for (const fact of facts) {
    if (fact.state === 'invalid') {
      continue
    }
    if (isConfirmedUnderstandingFact(fact)) {
      confirmed.push(fact)
    } else {
      // 未确认推断折叠行（典型 = 纯 inference 初始 0.4）
      unconfirmedInferred.push(fact)
    }
  }
  return { confirmed, unconfirmedInferred }
}

/**
 * 了解清单分区：默认可信档（已确认/已佐证/有争议）；未确认折叠计数。
 */

import type { PortraitFactRecord } from '@/core/portrait/portrait-facts'
import { resolvePortraitTrustTier } from '@/core/portrait/portrait-trust-tier'

/**
 * 是否默认展示行：已确认 / 已佐证 / 有争议。
 * invalid 不进清单。
 */
export function isConfirmedUnderstandingFact(fact: PortraitFactRecord): boolean {
  const tier = resolvePortraitTrustTier(fact)
  return tier === 'confirmed' || tier === 'corroborated' || tier === 'contested'
}

/** 分区结果。 */
export type PortraitUnderstandingPartition = {
  /** 默认展示：已确认 / 已佐证 / 有争议 */
  confirmed: PortraitFactRecord[]
  /** 未确认折叠行 */
  unconfirmedInferred: PortraitFactRecord[]
}

/** 将了解清单分成默认可信档 / 未确认折叠。 */
export function partitionPortraitUnderstandingFacts(
  facts: readonly PortraitFactRecord[]
): PortraitUnderstandingPartition {
  const confirmed: PortraitFactRecord[] = []
  const unconfirmedInferred: PortraitFactRecord[] = []
  for (const fact of facts) {
    const tier = resolvePortraitTrustTier(fact)
    if (tier == null) {
      continue
    }
    if (tier === 'unconfirmed') {
      unconfirmedInferred.push(fact)
    } else {
      confirmed.push(fact)
    }
  }
  return { confirmed, unconfirmedInferred }
}

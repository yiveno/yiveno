/**
 * 了解清单分区：默认可信档（已确认/已佐证/有争议）；未确认折叠计数；
 * 已失效（validTo / invalid）默认不展示，单独可查。
 */

import type { PortraitFactRecord } from '@/core/portrait/portrait-facts'
import { isPortraitFactTemporallyActive } from '@/core/portrait/portrait-temporal'
import { resolvePortraitTrustTier } from '@/core/portrait/portrait-trust-tier'

/**
 * 是否默认展示行：已确认 / 已佐证 / 有争议。
 * invalid / 已失效不进默认清单。
 */
export function isConfirmedUnderstandingFact(
  fact: PortraitFactRecord,
  nowMs: number = Date.now()
): boolean {
  if (!isPortraitFactTemporallyActive(fact, nowMs)) {
    return false
  }
  const tier = resolvePortraitTrustTier(fact)
  return tier === 'confirmed' || tier === 'corroborated' || tier === 'contested'
}

/** 分区结果。 */
export type PortraitUnderstandingPartition = {
  /** 默认展示：已确认 / 已佐证 / 有争议 */
  confirmed: PortraitFactRecord[]
  /** 未确认折叠行（含衰减沉底） */
  unconfirmedInferred: PortraitFactRecord[]
  /**
   * 已失效可查（validTo 到期或 state=invalid）。
   * 默认清单不展示；展开后可查，历史不抹除。
   */
  expired: PortraitFactRecord[]
}

/** 将了解清单分成默认可信档 / 未确认折叠 / 已失效可查。 */
export function partitionPortraitUnderstandingFacts(
  facts: readonly PortraitFactRecord[],
  nowMs: number = Date.now()
): PortraitUnderstandingPartition {
  const confirmed: PortraitFactRecord[] = []
  const unconfirmedInferred: PortraitFactRecord[] = []
  const expired: PortraitFactRecord[] = []
  for (const fact of facts) {
    if (!isPortraitFactTemporallyActive(fact, nowMs)) {
      expired.push(fact)
      continue
    }
    const tier = resolvePortraitTrustTier(fact)
    if (tier == null) {
      // 理论不应出现（active 且无档）；保守进可查
      expired.push(fact)
      continue
    }
    if (tier === 'unconfirmed') {
      unconfirmedInferred.push(fact)
    } else {
      confirmed.push(fact)
    }
  }
  return { confirmed, unconfirmedInferred, expired }
}

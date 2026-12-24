/**
 * DEV：bridge 佐证聚合样本 → 共享白名单双 sink。
 * 只报计数；词集 / clue / 标题不得进样本。
 */

import type { BridgeCorroborationAggregateCounts } from '@/core/recall/bridge-corroboration-obs'
import { handleProbeSampleIngest } from '@/infrastructure/debug/metric-probe/ingest'
import { isMetricProbeInternalScope } from '@/infrastructure/debug/metric-probe/reentrancy'
import type { ProbeRawSample } from '@/infrastructure/debug/metric-probe/types'

export const BRIDGE_CORROBORATION_PROBE_ID = 'bridge-corroboration' as const

/** 从聚合计数构造白名单样本（无词集）。 */
export function buildBridgeCorroborationProbeSample(
  counts: BridgeCorroborationAggregateCounts
): ProbeRawSample {
  return {
    probeId: BRIDGE_CORROBORATION_PROBE_ID,
    value: counts.sameLanguageBridgeCount,
    recordedAt: Date.now(),
    bridgeTermCount: counts.bridgeTermCount,
    sameLanguageBridgeCount: counts.sameLanguageBridgeCount,
    contentHitZeroCount: counts.contentHitZeroCount,
    contentHitPositiveCount: counts.contentHitPositiveCount,
    bridgeHitZeroCount: counts.bridgeHitZeroCount,
    bridgeHitOneCount: counts.bridgeHitOneCount,
    bridgeHitTwoPlusCount: counts.bridgeHitTwoPlusCount,
    corroboratedDeliveryCount: counts.corroboratedDeliveryCount,
    pureSemanticDeliveryCount: counts.pureSemanticDeliveryCount,
    strongCount: counts.strongCount,
    candidateCount: counts.candidateCount
  }
}

/**
 * 上报一条 bridge 佐证聚合样本（DEV only；生产调用方应已门控）。
 */
export async function emitBridgeCorroborationProbeSample(
  counts: BridgeCorroborationAggregateCounts
): Promise<void> {
  if (!import.meta.env.DEV) {
    return
  }
  if (isMetricProbeInternalScope()) {
    return
  }
  await handleProbeSampleIngest(buildBridgeCorroborationProbeSample(counts))
}

/**
 * 探针注册表：新探针只登记，不改通信层。
 */

import { clsProbeSourcesKey } from '@/dev/cls-probe/cls-probe-aggregate'
import type { ProbeCategory, ProbeRawSample, ProbeSeverity } from '@/dev/metric-probe/types'

/** 单探针登记项 */
export type ProbeRegistryEntry = {
  id: string
  category: ProbeCategory
  severity: ProbeSeverity
  /** 样本允许字段（另含 probeId；未声明字段丢弃） */
  allowedSampleFields: readonly string[]
  /** 频率阶梯（升序；首档=首报阈；更高档=escalate） */
  frequencyLadder: readonly number[]
  /** 同键聚合窗（ms） */
  windowMs: number
  /** 每分钟新键首报上限 */
  newKeyBurstCapPerMinute: number
  /** 累计跨阈（仅 scoreable；cls 用） */
  cumulativeThreshold?: number
  /** 是否计入累计（cls：hadRecentInput===false） */
  isScoreable?: (sample: ProbeRawSample) => boolean
  /** 聚合键构成 */
  buildAggregateKey: (sample: ProbeRawSample) => string
}

const SYNTHETIC_KEY_PREFIX = 'synthetic:'

/** synthetic 独立键前缀 */
export function withSyntheticKeyPrefix(key: string, synthetic: boolean | undefined): string {
  if (!synthetic) {
    return key
  }
  return key.startsWith(SYNTHETIC_KEY_PREFIX) ? key : `${SYNTHETIC_KEY_PREFIX}${key}`
}

function buildClsAggregateKey(sample: ProbeRawSample): string {
  const page = sample.page ?? ''
  const doc = sample.documentId ?? ''
  const sources = clsProbeSourcesKey(sample.sources ?? [])
  const base = `cls-probe|${page}|${doc}|${sources}`
  return withSyntheticKeyPrefix(base, sample.synthetic)
}

/** 闭集注册表 */
export const PROBE_REGISTRY: Readonly<Record<string, ProbeRegistryEntry>> = {
  'cls-probe': {
    id: 'cls-probe',
    category: 'geometry',
    severity: 'P1',
    allowedSampleFields: [
      'probeId',
      'value',
      'page',
      'documentId',
      'sources',
      'hadRecentInput',
      'startTime',
      'recordedAt',
      'synthetic'
    ],
    // 对齐 CLS_PROBE_WARN_SINGLE / ESCALATE
    frequencyLadder: [0.01, 0.05],
    windowMs: 60_000,
    newKeyBurstCapPerMinute: 5,
    cumulativeThreshold: 0.05,
    isScoreable: sample => sample.hadRecentInput === false,
    buildAggregateKey: buildClsAggregateKey
  }
}

export function getProbeRegistryEntry(probeId: string): ProbeRegistryEntry | undefined {
  return PROBE_REGISTRY[probeId]
}

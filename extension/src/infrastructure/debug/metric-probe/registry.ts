/**
 * 探针注册表：新探针只登记，不改通信层。
 */

import { clsProbeSourcesKey } from '@/infrastructure/debug/cls-probe/cls-probe-aggregate'
import type {
  ProbeCategory,
  ProbeRawSample,
  ProbeSeverity
} from '@/infrastructure/debug/metric-probe/types'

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

/** 聚合键 = level+scope+模板 id，或 level+scope+errorName+stackTopFrame */
function buildErrorFingerprintAggregateKey(sample: ProbeRawSample): string {
  const level = sample.level ?? 'error'
  const scope = sample.scope ?? ''
  let base: string
  if (sample.templateId) {
    const slotParts = [
      sample.httpStatus != null ? `http:${sample.httpStatus}` : '',
      sample.errorCode ? `code:${sample.errorCode}` : '',
      sample.storageOp ? `op:${sample.storageOp}` : '',
      sample.reasonKind ? `rk:${sample.reasonKind}` : ''
    ].filter(Boolean)
    base = `${level}|${scope}|tpl:${sample.templateId}|${slotParts.join('|')}`
  } else {
    base = `${level}|${scope}|${sample.errorName ?? 'Unknown'}|${sample.stackTopFrame ?? ''}`
  }
  return withSyntheticKeyPrefix(base, sample.synthetic)
}

const ERROR_FINGERPRINT_SAMPLE_FIELDS = [
  'probeId',
  'value',
  'page',
  'recordedAt',
  'synthetic',
  'level',
  'scope',
  'templateId',
  'errorName',
  'stackTopFrame',
  'httpStatus',
  'errorCode',
  'storageOp',
  'host',
  'severity',
  'reasonKind'
] as const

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
  },
  'error-fingerprint': {
    id: 'error-fingerprint',
    category: 'error',
    severity: 'P1',
    allowedSampleFields: ERROR_FINGERPRINT_SAMPLE_FIELDS,
    // value>0 即首报；无更高阶梯
    frequencyLadder: [0],
    windowMs: 60_000,
    newKeyBurstCapPerMinute: 20,
    buildAggregateKey: buildErrorFingerprintAggregateKey
  },
  'warn-fingerprint': {
    id: 'warn-fingerprint',
    category: 'error',
    // 低于 error-fingerprint 一档
    severity: 'P2',
    allowedSampleFields: ERROR_FINGERPRINT_SAMPLE_FIELDS,
    frequencyLadder: [0],
    windowMs: 60_000,
    newKeyBurstCapPerMinute: 20,
    buildAggregateKey: buildErrorFingerprintAggregateKey
  },
  'link-failure-rate': {
    id: 'link-failure-rate',
    category: 'link',
    severity: 'P1',
    allowedSampleFields: [
      'probeId',
      'value',
      'recordedAt',
      'synthetic',
      'linkName',
      'cause',
      'sampleCount',
      'failureCount',
      'consecutiveFailures',
      'httpStatus',
      'upstreamStatus',
      'errorCode'
    ],
    // value=失败比率 >0 即首报
    frequencyLadder: [0],
    windowMs: 60_000,
    newKeyBurstCapPerMinute: 10,
    buildAggregateKey: sample =>
      withSyntheticKeyPrefix(
        `link-failure-rate|${sample.linkName ?? ''}|${sample.cause ?? ''}`,
        sample.synthetic
      )
  },
  'sync-backlog': {
    id: 'sync-backlog',
    category: 'link',
    severity: 'P2',
    allowedSampleFields: [
      'probeId',
      'value',
      'recordedAt',
      'synthetic',
      'linkName',
      'backlogAgeMinutes',
      'backlogCount'
    ],
    frequencyLadder: [0],
    windowMs: 60_000,
    newKeyBurstCapPerMinute: 5,
    buildAggregateKey: sample =>
      withSyntheticKeyPrefix(`sync-backlog|${sample.linkName ?? 'sync'}`, sample.synthetic)
  },
  'bridge-corroboration': {
    id: 'bridge-corroboration',
    category: 'data',
    severity: 'P2',
    allowedSampleFields: [
      'probeId',
      'value',
      'recordedAt',
      'synthetic',
      'bridgeTermCount',
      'sameLanguageBridgeCount',
      'contentHitZeroCount',
      'contentHitPositiveCount',
      'bridgeHitZeroCount',
      'bridgeHitOneCount',
      'bridgeHitTwoPlusCount',
      'corroboratedDeliveryCount',
      'pureSemanticDeliveryCount',
      'strongCount',
      'candidateCount'
    ],
    frequencyLadder: [0],
    windowMs: 60_000,
    newKeyBurstCapPerMinute: 30,
    buildAggregateKey: sample =>
      withSyntheticKeyPrefix(
        `bridge-corroboration|sl:${sample.sameLanguageBridgeCount ?? 0}|bt:${sample.bridgeTermCount ?? 0}`,
        sample.synthetic
      )
  },
  'selection-gesture': {
    id: 'selection-gesture',
    category: 'data',
    severity: 'P2',
    allowedSampleFields: [
      'probeId',
      'value',
      'recordedAt',
      'synthetic',
      'selectionSource',
      'selectionLengthBucket',
      'selectionMenuOutcome'
    ],
    frequencyLadder: [0],
    windowMs: 60_000,
    newKeyBurstCapPerMinute: 60,
    buildAggregateKey: sample =>
      withSyntheticKeyPrefix(
        `selection-gesture|${sample.selectionSource ?? ''}|${sample.selectionLengthBucket ?? ''}|${sample.selectionMenuOutcome ?? ''}`,
        sample.synthetic
      )
  }
}

export function getProbeRegistryEntry(probeId: string): ProbeRegistryEntry | undefined {
  return PROBE_REGISTRY[probeId]
}

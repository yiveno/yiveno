/**
 * 将 logger / 全局错误 / 存储失败 收成白名单样本（无 message 原文）。
 */

import type { RejectionReasonKind } from '@/infrastructure/debug/error-fingerprint/classify-rejection-reason'
import { matchErrorTemplate } from '@/infrastructure/debug/error-fingerprint/templates'
import {
  extractHostFromUnknown,
  extractSanitizedStackTopFrame,
  resolveErrorName
} from '@/infrastructure/debug/error-fingerprint/sanitize-stack'
import type { ProbeRawSample, ProbeSeverity } from '@/infrastructure/debug/metric-probe/types'

export type BuildErrorFingerprintInput = {
  level: 'warn' | 'error'
  scope: string
  message: string
  data?: unknown
  /** 直接指定存储操作（绕过 message 模板） */
  storageOp?: 'storage_set' | 'idb_tx' | 'idb_request' | 'idb_open'
  page?: string
  errorOverride?: unknown
  /** unhandledrejection 原因形态（闭集；不上报原文） */
  reasonKind?: RejectionReasonKind
}

function pickErrorFromData(data: unknown): unknown {
  if (data instanceof Error) {
    return data
  }
  if (data && typeof data === 'object') {
    const nested = (data as { error?: unknown }).error
    if (nested !== undefined) {
      return nested
    }
  }
  return data
}

type StorageOp = NonNullable<ProbeRawSample['storageOp']>

function isStorageOp(value: unknown): value is StorageOp {
  return (
    value === 'storage_set' || value === 'idb_tx' || value === 'idb_request' || value === 'idb_open'
  )
}

const REASON_KINDS = new Set<string>(['error', 'dom_exception', 'string', 'object', 'other'])

function isReasonKind(value: unknown): value is RejectionReasonKind {
  return typeof value === 'string' && REASON_KINDS.has(value)
}

function slotsToSampleFields(slots: Partial<Record<string, string | number>>): {
  httpStatus?: number
  errorCode?: string
  storageOp?: StorageOp
  reasonKind?: RejectionReasonKind
} {
  const out: {
    httpStatus?: number
    errorCode?: string
    storageOp?: StorageOp
    reasonKind?: RejectionReasonKind
  } = {}
  if (typeof slots.httpStatus === 'number' && Number.isFinite(slots.httpStatus)) {
    out.httpStatus = slots.httpStatus
  }
  if (typeof slots.errorCode === 'string' && slots.errorCode) {
    out.errorCode = slots.errorCode.slice(0, 64)
  }
  if (isStorageOp(slots.storageOp)) {
    out.storageOp = slots.storageOp
  }
  if (isReasonKind(slots.reasonKind)) {
    out.reasonKind = slots.reasonKind
  }
  return out
}

/**
 * 构造 error/warn-fingerprint 原始样本。
 * 未知错误：仅 level+scope+errorName+stackTopFrame。
 */
export function buildErrorFingerprintSample(input: BuildErrorFingerprintInput): ProbeRawSample {
  const errorObj = input.errorOverride ?? pickErrorFromData(input.data)
  const errorName = resolveErrorName(errorObj)
  const stackTopFrame = extractSanitizedStackTopFrame(errorObj)
  const host = extractHostFromUnknown(input.data)

  const reasonKind =
    input.reasonKind ??
    (input.data &&
    typeof input.data === 'object' &&
    isReasonKind((input.data as { reasonKind?: unknown }).reasonKind)
      ? ((input.data as { reasonKind: RejectionReasonKind }).reasonKind as RejectionReasonKind)
      : undefined)

  const hit = matchErrorTemplate({
    level: input.level,
    scope: input.scope,
    message: input.message,
    data: input.data,
    host,
    errorName,
    ...(input.storageOp ? { storageOp: input.storageOp } : {}),
    ...(reasonKind ? { reasonKind } : {})
  })

  const probeId = input.level === 'warn' ? 'warn-fingerprint' : 'error-fingerprint'
  const severity: ProbeSeverity | undefined = hit?.severity

  const sample: ProbeRawSample = {
    probeId,
    value: 1,
    level: input.level,
    scope: input.scope,
    errorName,
    ...(stackTopFrame ? { stackTopFrame } : {}),
    ...(input.page ? { page: input.page } : {}),
    ...(host ? { host } : {}),
    ...(severity ? { severity } : {}),
    ...(reasonKind ? { reasonKind } : {}),
    recordedAt: Date.now()
  }

  if (hit) {
    sample.templateId = hit.templateId
    Object.assign(sample, slotsToSampleFields(hit.slots))
  } else if (input.storageOp) {
    sample.storageOp = input.storageOp
  }

  return sample
}

/**
 * 白名单裁剪：未登记字段丢弃并计数，不得透传。
 */

import { getProbeRegistryEntry } from '@/dev/metric-probe/registry'
import type { ProbeRawSample } from '@/dev/metric-probe/types'

export type WhitelistResult =
  | { ok: true; sample: ProbeRawSample; droppedFieldCount: number }
  | { ok: false; reason: 'unknown_probe' | 'invalid_sample'; droppedFieldCount: number }

/**
 * 按注册表裁剪样本。
 * probeId 缺失或不在注册表 → 整样本丢弃。
 */
export function whitelistProbeSample(raw: unknown): WhitelistResult {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, reason: 'invalid_sample', droppedFieldCount: 0 }
  }
  const bag = raw as Record<string, unknown>
  const probeId = bag.probeId
  if (typeof probeId !== 'string' || probeId.length === 0) {
    return { ok: false, reason: 'invalid_sample', droppedFieldCount: 0 }
  }
  const entry = getProbeRegistryEntry(probeId)
  if (!entry) {
    return { ok: false, reason: 'unknown_probe', droppedFieldCount: 0 }
  }

  const allowed = new Set(entry.allowedSampleFields)
  let droppedFieldCount = 0
  for (const key of Object.keys(bag)) {
    if (!allowed.has(key)) {
      droppedFieldCount += 1
    }
  }

  const value = bag.value
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return { ok: false, reason: 'invalid_sample', droppedFieldCount }
  }

  const sample: ProbeRawSample = { probeId, value }

  if (typeof bag.page === 'string') {
    sample.page = bag.page
  }
  if (typeof bag.documentId === 'string') {
    sample.documentId = bag.documentId
  }
  if (Array.isArray(bag.sources)) {
    sample.sources = bag.sources.filter((s): s is string => typeof s === 'string')
  }
  if (typeof bag.hadRecentInput === 'boolean') {
    sample.hadRecentInput = bag.hadRecentInput
  }
  if (typeof bag.startTime === 'number' && Number.isFinite(bag.startTime)) {
    sample.startTime = bag.startTime
  }
  if (typeof bag.recordedAt === 'number' && Number.isFinite(bag.recordedAt)) {
    sample.recordedAt = bag.recordedAt
  }
  if (bag.synthetic === true) {
    sample.synthetic = true
  }

  return { ok: true, sample, droppedFieldCount }
}

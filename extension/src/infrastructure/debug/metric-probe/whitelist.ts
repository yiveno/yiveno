/**
 * 白名单裁剪：未登记字段丢弃并计数，不得透传。
 */

import { sanitizeStackFrame } from '@/infrastructure/debug/error-fingerprint/sanitize-stack'
import { getProbeRegistryEntry } from '@/infrastructure/debug/metric-probe/registry'
import type { ProbeRawSample, ProbeSeverity } from '@/infrastructure/debug/metric-probe/types'

export type WhitelistResult =
  | { ok: true; sample: ProbeRawSample; droppedFieldCount: number }
  | { ok: false; reason: 'unknown_probe' | 'invalid_sample'; droppedFieldCount: number }

const SEVERITIES = new Set<string>(['P0', 'P1', 'P2'])
const STORAGE_OPS = new Set<string>(['storage_set', 'idb_tx', 'idb_request', 'idb_open'])
const REASON_KINDS = new Set<string>(['error', 'dom_exception', 'string', 'object', 'other'])
const SELECTION_SOURCES = new Set<string>([
  'drag',
  'dblclick-drag',
  'dblclick-suppressed',
  'keyboard'
])
const SELECTION_LENGTH_BUCKETS = new Set<string>(['1-4', '5-12', '13-40', '41+'])
const SELECTION_MENU_OUTCOMES = new Set<string>(['shown', 'action', 'none'])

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

  // error/warn-fingerprint 字段（仅当注册表允许时写入）
  if (allowed.has('level') && (bag.level === 'error' || bag.level === 'warn')) {
    sample.level = bag.level
  }
  if (allowed.has('scope') && typeof bag.scope === 'string' && bag.scope.trim()) {
    sample.scope = bag.scope.trim().slice(0, 64)
  }
  if (allowed.has('templateId') && typeof bag.templateId === 'string' && bag.templateId.trim()) {
    sample.templateId = bag.templateId.trim().slice(0, 96)
  }
  if (allowed.has('errorName') && typeof bag.errorName === 'string' && bag.errorName.trim()) {
    sample.errorName = bag.errorName.trim().slice(0, 80)
  }
  if (
    allowed.has('stackTopFrame') &&
    typeof bag.stackTopFrame === 'string' &&
    bag.stackTopFrame.trim()
  ) {
    // content 等宿主可能送未脱敏帧；统一在 SW 白名单侧再剥一次
    sample.stackTopFrame = sanitizeStackFrame(bag.stackTopFrame.trim())
  }
  if (
    allowed.has('httpStatus') &&
    typeof bag.httpStatus === 'number' &&
    Number.isFinite(bag.httpStatus)
  ) {
    sample.httpStatus = bag.httpStatus
  }
  if (
    allowed.has('upstreamStatus') &&
    typeof bag.upstreamStatus === 'number' &&
    Number.isFinite(bag.upstreamStatus)
  ) {
    // 仅状态码整数；无内容字段
    sample.upstreamStatus = bag.upstreamStatus
  }
  if (allowed.has('errorCode') && typeof bag.errorCode === 'string' && bag.errorCode.trim()) {
    sample.errorCode = bag.errorCode.trim().slice(0, 64)
  }
  if (
    allowed.has('storageOp') &&
    typeof bag.storageOp === 'string' &&
    STORAGE_OPS.has(bag.storageOp)
  ) {
    const op = bag.storageOp
    if (op === 'storage_set' || op === 'idb_tx' || op === 'idb_request' || op === 'idb_open') {
      sample.storageOp = op
    }
  }
  if (allowed.has('host') && typeof bag.host === 'string' && bag.host.trim()) {
    sample.host = bag.host.trim().slice(0, 64)
  }
  if (allowed.has('severity') && typeof bag.severity === 'string' && SEVERITIES.has(bag.severity)) {
    sample.severity = bag.severity as ProbeSeverity
  }
  if (
    allowed.has('reasonKind') &&
    typeof bag.reasonKind === 'string' &&
    REASON_KINDS.has(bag.reasonKind)
  ) {
    const kind = bag.reasonKind
    if (
      kind === 'error' ||
      kind === 'dom_exception' ||
      kind === 'string' ||
      kind === 'object' ||
      kind === 'other'
    ) {
      sample.reasonKind = kind
    }
  }

  // link-failure-rate / sync-backlog
  if (allowed.has('linkName') && typeof bag.linkName === 'string' && bag.linkName.trim()) {
    sample.linkName = bag.linkName.trim().slice(0, 64)
  }
  if (allowed.has('cause') && typeof bag.cause === 'string' && bag.cause.trim()) {
    sample.cause = bag.cause.trim().slice(0, 64)
  }
  if (
    allowed.has('sampleCount') &&
    typeof bag.sampleCount === 'number' &&
    Number.isFinite(bag.sampleCount)
  ) {
    sample.sampleCount = bag.sampleCount
  }
  if (
    allowed.has('failureCount') &&
    typeof bag.failureCount === 'number' &&
    Number.isFinite(bag.failureCount)
  ) {
    sample.failureCount = bag.failureCount
  }
  if (
    allowed.has('consecutiveFailures') &&
    typeof bag.consecutiveFailures === 'number' &&
    Number.isFinite(bag.consecutiveFailures)
  ) {
    sample.consecutiveFailures = bag.consecutiveFailures
  }
  if (
    allowed.has('backlogAgeMinutes') &&
    typeof bag.backlogAgeMinutes === 'number' &&
    Number.isFinite(bag.backlogAgeMinutes)
  ) {
    sample.backlogAgeMinutes = bag.backlogAgeMinutes
  }
  if (
    allowed.has('backlogCount') &&
    typeof bag.backlogCount === 'number' &&
    Number.isFinite(bag.backlogCount)
  ) {
    sample.backlogCount = bag.backlogCount
  }

  // bridge-corroboration：只拷贝有限计数，拒绝词集原文
  const bridgeCountFields = [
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
  ] as const
  for (const field of bridgeCountFields) {
    if (
      allowed.has(field) &&
      typeof bag[field] === 'number' &&
      Number.isFinite(bag[field] as number)
    ) {
      sample[field] = bag[field] as number
    }
  }

  // selection-gesture：闭集枚举；枚举外丢弃该字段，样本其余照常
  if (
    allowed.has('selectionSource') &&
    typeof bag.selectionSource === 'string' &&
    SELECTION_SOURCES.has(bag.selectionSource)
  ) {
    const source = bag.selectionSource
    if (
      source === 'drag' ||
      source === 'dblclick-drag' ||
      source === 'dblclick-suppressed' ||
      source === 'keyboard'
    ) {
      sample.selectionSource = source
    }
  }
  if (
    allowed.has('selectionLengthBucket') &&
    typeof bag.selectionLengthBucket === 'string' &&
    SELECTION_LENGTH_BUCKETS.has(bag.selectionLengthBucket)
  ) {
    const bucket = bag.selectionLengthBucket
    if (bucket === '1-4' || bucket === '5-12' || bucket === '13-40' || bucket === '41+') {
      sample.selectionLengthBucket = bucket
    }
  }
  if (
    allowed.has('selectionMenuOutcome') &&
    typeof bag.selectionMenuOutcome === 'string' &&
    SELECTION_MENU_OUTCOMES.has(bag.selectionMenuOutcome)
  ) {
    const outcome = bag.selectionMenuOutcome
    if (outcome === 'shown' || outcome === 'action' || outcome === 'none') {
      sample.selectionMenuOutcome = outcome
    }
  }

  return { ok: true, sample, droppedFieldCount }
}

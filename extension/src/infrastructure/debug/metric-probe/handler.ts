/**
 * DEV 探针通信消息处理（令牌 / 样本 / synthetic / 重置基线 / flush 状态）。
 */

import {
  handleProbeGetFlushStatus,
  handleProbeResetBaseline,
  handleProbeSampleIngest,
  handleProbeSyntheticTrigger
} from '@/infrastructure/debug/metric-probe/ingest'
import {
  formatFlushStatusLine,
  readFlushStatus
} from '@/infrastructure/debug/metric-probe/flush-status'
import {
  clearProbeWriteToken,
  hasProbeWriteToken,
  setProbeWriteToken
} from '@/infrastructure/debug/metric-probe/write-token'
import type {
  DevProbeClearWriteTokenResponse,
  DevProbeGetFlushStatusResponse,
  DevProbeHasWriteTokenResponse,
  DevProbeResetBaselineResponse,
  DevProbeSampleResponse,
  DevProbeSetWriteTokenResponse,
  DevProbeTriggerSyntheticResponse
} from '@/core/messaging/debug-messages'

export async function handleDevProbeSample(payload: unknown): Promise<DevProbeSampleResponse> {
  if (!import.meta.env.DEV) {
    return { ok: false, errorCode: 'DEV_ONLY' }
  }
  const result = await handleProbeSampleIngest(payload)
  if (!result.ok) {
    const code = result.errorCode
    if (
      code === 'UNKNOWN_PROBE' ||
      code === 'INVALID_SAMPLE' ||
      code === 'PROBE_INTERNAL_SUPPRESSED'
    ) {
      return { ok: false, errorCode: code }
    }
    return { ok: false, errorCode: 'INVALID_SAMPLE', error: code }
  }
  return {
    ok: true,
    eventCount: result.eventCount,
    droppedUnknownFields: result.droppedUnknownFields
  }
}

export async function handleDevProbeSetWriteToken(
  payload: unknown
): Promise<DevProbeSetWriteTokenResponse> {
  if (!import.meta.env.DEV) {
    return { ok: false, errorCode: 'DEV_ONLY' }
  }
  const token =
    payload &&
    typeof payload === 'object' &&
    typeof (payload as { token?: unknown }).token === 'string'
      ? (payload as { token: string }).token
      : ''
  if (token.trim().length === 0) {
    return { ok: false, errorCode: 'INVALID_TOKEN' }
  }
  await setProbeWriteToken(token)
  // 回读确认落盘（与「保存成功」回执一致）
  const configured = await hasProbeWriteToken()
  if (!configured) {
    return { ok: false, errorCode: 'TOKEN_PERSIST_FAILED' }
  }
  return { ok: true, configured: true }
}

export async function handleDevProbeClearWriteToken(): Promise<DevProbeClearWriteTokenResponse> {
  if (!import.meta.env.DEV) {
    return { ok: false, errorCode: 'DEV_ONLY' }
  }
  await clearProbeWriteToken()
  return { ok: true }
}

export async function handleDevProbeHasWriteToken(): Promise<DevProbeHasWriteTokenResponse> {
  if (!import.meta.env.DEV) {
    return { ok: false, errorCode: 'DEV_ONLY' }
  }
  const configured = await hasProbeWriteToken()
  const status = await readFlushStatus()
  return {
    ok: true,
    configured,
    statusLine: formatFlushStatusLine(status),
    queuePending: status.queuePending
  }
}

export async function handleDevProbeTriggerSynthetic(): Promise<DevProbeTriggerSyntheticResponse> {
  if (!import.meta.env.DEV) {
    return { ok: false, errorCode: 'DEV_ONLY' }
  }
  const result = await handleProbeSyntheticTrigger()
  if (!result.ok) {
    if (result.errorCode === 'NO_WRITE_TOKEN') {
      return {
        ok: false,
        errorCode: 'NO_WRITE_TOKEN',
        ...(result.statusLine != null ? { statusLine: result.statusLine } : {})
      }
    }
    return { ok: false, errorCode: 'SYNTHETIC_FAILED', error: result.errorCode }
  }
  return {
    ok: true,
    eventCount: result.eventCount,
    triggeredAt: result.triggeredAt,
    triggerId: result.triggerId,
    flushedImmediately: result.flushedImmediately,
    sent: result.flush?.sent ?? 0,
    queuePending: result.status.queuePending,
    statusLine: result.statusLine,
    flushFailed: result.flush?.failed === true,
    failureKind: result.flush?.failureKind ?? null
  }
}

export async function handleDevProbeGetFlushStatus(): Promise<DevProbeGetFlushStatusResponse> {
  if (!import.meta.env.DEV) {
    return { ok: false, errorCode: 'DEV_ONLY' }
  }
  const result = await handleProbeGetFlushStatus()
  return {
    ok: true,
    tokenConfigured: result.tokenConfigured,
    statusLine: result.statusLine,
    queuePending: result.status.queuePending,
    lastFlushOk: result.status.lastFlushOk,
    lastSent: result.status.lastSent,
    lastFailureKind: result.status.lastFailureKind,
    lastSuccessAt: result.status.lastSuccessAt,
    lastHttpStatus: result.status.lastHttpStatus
  }
}

export async function handleDevProbeResetBaseline(): Promise<DevProbeResetBaselineResponse> {
  if (!import.meta.env.DEV) {
    return { ok: false, errorCode: 'DEV_ONLY' }
  }
  const result = await handleProbeResetBaseline()
  return { ok: true, buildId: result.buildId }
}

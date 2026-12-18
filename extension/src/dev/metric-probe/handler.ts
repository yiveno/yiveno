/**
 * DEV 探针通信消息处理（令牌 / 样本 / synthetic / 重置基线）。
 */

import {
  handleProbeResetBaseline,
  handleProbeSampleIngest,
  handleProbeSyntheticTrigger
} from '@/dev/metric-probe/ingest'
import {
  clearProbeWriteToken,
  hasProbeWriteToken,
  setProbeWriteToken
} from '@/dev/metric-probe/write-token'
import type {
  DevProbeClearWriteTokenResponse,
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
  return { ok: true }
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
  return { ok: true, configured }
}

export async function handleDevProbeTriggerSynthetic(): Promise<DevProbeTriggerSyntheticResponse> {
  if (!import.meta.env.DEV) {
    return { ok: false, errorCode: 'DEV_ONLY' }
  }
  const result = await handleProbeSyntheticTrigger()
  if (!result.ok) {
    return { ok: false, errorCode: 'SYNTHETIC_FAILED', error: result.errorCode }
  }
  return { ok: true, eventCount: result.eventCount }
}

export async function handleDevProbeResetBaseline(): Promise<DevProbeResetBaselineResponse> {
  if (!import.meta.env.DEV) {
    return { ok: false, errorCode: 'DEV_ONLY' }
  }
  const result = await handleProbeResetBaseline()
  return { ok: true, buildId: result.buildId }
}

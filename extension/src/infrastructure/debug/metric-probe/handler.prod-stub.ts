/**
 * production 替身：所有探针通信消息拒答。
 */

import type {
  DevProbeClearWriteTokenResponse,
  DevProbeGetFlushStatusResponse,
  DevProbeHasWriteTokenResponse,
  DevProbeResetBaselineResponse,
  DevProbeSampleResponse,
  DevProbeSetWriteTokenResponse,
  DevProbeTriggerSyntheticResponse
} from '@/core/messaging/debug-messages'

const DENY = { ok: false as const, errorCode: 'DEV_ONLY' as const }

export async function handleDevProbeSample(_payload: unknown): Promise<DevProbeSampleResponse> {
  return DENY
}

export async function handleDevProbeSetWriteToken(
  _payload: unknown
): Promise<DevProbeSetWriteTokenResponse> {
  return DENY
}

export async function handleDevProbeClearWriteToken(): Promise<DevProbeClearWriteTokenResponse> {
  return DENY
}

export async function handleDevProbeHasWriteToken(): Promise<DevProbeHasWriteTokenResponse> {
  return DENY
}

export async function handleDevProbeTriggerSynthetic(): Promise<DevProbeTriggerSyntheticResponse> {
  return DENY
}

export async function handleDevProbeGetFlushStatus(): Promise<DevProbeGetFlushStatusResponse> {
  return DENY
}

export async function handleDevProbeResetBaseline(): Promise<DevProbeResetBaselineResponse> {
  return DENY
}

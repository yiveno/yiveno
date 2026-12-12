/**
 * Worker API（embed / clue / enrichment）用 Bearer。
 * 批 D：仅 device token 或安装级试用令牌（无 legacy Supabase access）。
 */

import { getDeviceSession } from '@/infrastructure/identity/device-session-service'
import { getTrialTokenSession } from '@/infrastructure/identity/trial-token-session-service'

/** 返回可用于 Worker Bearer 的 token；无凭证时 null。 */
export async function getWorkerApiAccessToken(): Promise<string | null> {
  const device = await getDeviceSession()
  if (device?.deviceToken) {
    return device.deviceToken
  }

  const trial = await getTrialTokenSession()
  if (trial?.trialToken) {
    return trial.trialToken
  }

  return null
}

/**
 * Worker API（embed / clue / enrichment）用 Bearer。
 * 优先 device token；其次 legacy Supabase access；再其次安装级试用令牌。
 */

import { refreshAuthSession } from '@/infrastructure/auth/extension-oauth'
import { getAuthSession, setAuthSession } from '@/infrastructure/identity/auth-session-service'
import { getDeviceSession } from '@/infrastructure/identity/device-session-service'
import { getTrialTokenSession } from '@/infrastructure/identity/trial-token-session-service'

const ACCESS_TOKEN_REFRESH_SKEW_SEC = 60

/** 返回可用于 Worker Bearer 的 token；无凭证时 null。 */
export async function getWorkerApiAccessToken(): Promise<string | null> {
  const device = await getDeviceSession()
  if (device?.deviceToken) {
    return device.deviceToken
  }

  const session = await getAuthSession()
  if (session) {
    const nowSec = Math.floor(Date.now() / 1000)
    const stillValid =
      session.expiresAt != null && session.expiresAt > nowSec + ACCESS_TOKEN_REFRESH_SKEW_SEC
    if (stillValid) {
      return session.accessToken
    }

    const refreshed = await refreshAuthSession(session.refreshToken, {
      ...(session.email ? { email: session.email } : {}),
      ...(session.avatarUrl ? { avatarUrl: session.avatarUrl } : {}),
      ...(session.displayName ? { displayName: session.displayName } : {})
    })
    if (refreshed) {
      await setAuthSession(refreshed)
      return refreshed.accessToken
    }

    // refresh 失败仍尝试旧 token（由 Worker 返回 401）
    return session.accessToken
  }

  // 无账号：安装级试用令牌（仅放行 hosted/embed/quota）
  const trial = await getTrialTokenSession()
  if (trial?.trialToken) {
    return trial.trialToken
  }

  return null
}

/**
 * 批 D：启动时清掉本机残留 `yiveno:auth_session`（旧 Supabase 会话）。
 * 正式 device token / 试用令牌不受影响。
 */

import { LEGACY_AUTH_SESSION_STORAGE_KEY } from '@/core/identity/legacy-auth-session'
import { removeChromeStorageLocal } from '@/infrastructure/storage/chrome-storage-local'
import { clearAuthValidationTimestamp } from '@/infrastructure/auth/auth-validation-timestamp'
import { flowOk, flowStart } from '@/infrastructure/logging/flow-log'

/**
 * 无条件移除 legacy auth_session 键与校验时间戳。
 * @returns 是否曾存在该键（尽力；storage 无 get 时按已清处理）
 */
export async function clearLegacyAuthSessionIfNeeded(): Promise<{ cleared: boolean }> {
  const startedAt = flowStart('Auth', 'clearLegacyAuthSession')
  await removeChromeStorageLocal(LEGACY_AUTH_SESSION_STORAGE_KEY)
  await clearAuthValidationTimestamp()
  flowOk('Auth', 'clearLegacyAuthSession', startedAt, { cleared: true })
  return { cleared: true }
}

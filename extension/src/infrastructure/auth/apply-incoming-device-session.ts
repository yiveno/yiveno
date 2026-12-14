/**
 * 写入新 device 会话。
 * 官网 handoff 写入 device 会话；binding 仅在换账号时写入。
 * 调用方负责：旧 token 撤销、迁移门闸触发。
 */

import { markAuthValidatedNow } from '@/infrastructure/auth/auth-validation-timestamp'
import { clearLegacyAuthSessionIfNeeded } from '@/infrastructure/auth/clear-legacy-auth-session'
import { setDeviceSession } from '@/infrastructure/identity/device-session-service'
import {
  getAccountBinding,
  setAccountBinding
} from '@/infrastructure/identity/local-profile-service'
import { recordResidualProvenance } from '@/infrastructure/identity/residual-provenance-service'
import { resetSyncPrefsToDefault } from '@/infrastructure/identity/sync-prefs-service'
import type { DeviceSession } from '@/core/identity/device-session'

/**
 * ① setDeviceSession → ② 清 legacy auth_session 键 → ③（可选）setAccountBinding → ④ markAuthValidatedNow
 */
export async function applyIncomingDeviceSession(input: {
  deviceSession: DeviceSession
  /** 换账号时写入 AccountBinding；同账号覆盖 token 时省略 */
  bindAccountId?: string
}): Promise<void> {
  if (input.bindAccountId) {
    const prevBinding = await getAccountBinding()
    if (prevBinding && prevBinding.accountId !== input.bindAccountId) {
      await recordResidualProvenance(prevBinding.accountId, 'account')
    }
  }

  await setDeviceSession(input.deviceSession)
  await clearLegacyAuthSessionIfNeeded()
  if (input.bindAccountId) {
    await setAccountBinding({
      accountId: input.bindAccountId,
      boundAt: new Date().toISOString()
    })
    // 传入 bindAccountId 即重置水位（含首次绑定 / 换号）；同账号省略本参时保留
    await resetSyncPrefsToDefault()
  }
  await markAuthValidatedNow()
}

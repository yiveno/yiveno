/**
 * 写入新 device 会话。
 * 官网 handoff 写入 device 会话；binding 仅在换账号时写入。
 * 调用方负责：旧 token 撤销、迁移门闸触发。
 */

import { bumpSessionEpoch } from '@/core/identity/session-epoch'
import type { DeviceSession } from '@/core/identity/device-session'
import { clearAllAccountScopedCaches } from '@/infrastructure/auth/account-scoped-cache-registry'
import { markAuthValidatedNow } from '@/infrastructure/auth/auth-validation-timestamp'
import { clearLegacyAuthSessionIfNeeded } from '@/infrastructure/auth/clear-legacy-auth-session'
import { setDeviceSession } from '@/infrastructure/identity/device-session-service'
import {
  getAccountBinding,
  setAccountBinding
} from '@/infrastructure/identity/local-profile-service'
import { recordResidualProvenance } from '@/infrastructure/identity/residual-provenance-service'

/**
 * 首次绑定 / 换号：① bump epoch → ② 账号级缓存注册表清理 → ③ setDeviceSession
 * → ④ 清 legacy → ⑤ setAccountBinding → ⑥ markAuthValidatedNow
 * 同账号 token 覆盖：不 bump、不清注册表，只写 device + markValidated。
 */
export async function applyIncomingDeviceSession(input: {
  deviceSession: DeviceSession
  /** 换账号时写入 AccountBinding；同账号覆盖 token 时省略 */
  bindAccountId?: string
}): Promise<void> {
  if (input.bindAccountId) {
    const prevBinding = await getAccountBinding()
    const isSwitch = Boolean(prevBinding) && prevBinding!.accountId !== input.bindAccountId
    // 递增必须在新会话写入 / 清理之前，使旧在途写回失效
    bumpSessionEpoch(isSwitch ? 'account_switch' : 'account_bind')
    await clearAllAccountScopedCaches(isSwitch ? 'account_switch' : 'account_bind')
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
  }
  await markAuthValidatedNow()
}

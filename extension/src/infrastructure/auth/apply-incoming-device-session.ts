/**
 * 写入新 device 会话。
 * 官网 handoff 写入 device 会话；binding 仅在换账号时写入。
 * 调用方负责：旧 token 撤销、迁移门闸触发、账号级缓存清理回调。
 */

import { bumpSessionEpoch } from '@/core/identity/session-epoch'
import {
  DEVICE_SESSION_STORAGE_KEY,
  DeviceSessionSchema,
  type DeviceSession
} from '@/core/identity/device-session'
import { ACCOUNT_BINDING_STORAGE_KEY, AccountBindingSchema } from '@/core/identity/local-profile'
import { markAuthValidatedNow } from '@/infrastructure/auth/auth-validation-timestamp'
import { clearLegacyAuthSessionIfNeeded } from '@/infrastructure/auth/clear-legacy-auth-session'
import { setDeviceSession } from '@/infrastructure/identity/device-session-service'
import { getAccountBinding } from '@/infrastructure/identity/local-profile-service'
import { recordResidualProvenance } from '@/infrastructure/identity/residual-provenance-service'
import { writeChromeStorageLocalEntries } from '@/infrastructure/storage/chrome-storage-local'
import { reconcilePendingVaultPurgeAfterOwnerWrite } from '@/infrastructure/identity/reconcile-pending-vault-purge-on-owner-write'
import { ensureMemoryCloudSyncAlarm } from '@/infrastructure/sync/memory-cloud-sync-alarm'

/** 换号 / 首次绑定后清账号级缓存（由 application 注入，禁 infra 静态依赖 application）。 */
export type ClearAccountScopedCachesFn = (
  reason: 'account_switch' | 'account_bind'
) => Promise<unknown>

/**
 * 首次绑定 / 换号：
 * ① bump epoch（旧在途作废）
 * ② 同批写入 device_session + account_binding
 * ③ 清 legacy auth
 * ④ 账号级缓存注册表清理（不含刚写入的会话两键；auth validation 在清后重写）
 * ⑤ markAuthValidatedNow
 * ⑥ 再 bump 一次：作废清理窗口内页面抢读启动的订阅读 / GET_AUTH_STATE
 *
 * 同账号 token 覆盖：不 bump、不清注册表，只写 device + markValidated。
 */
export async function applyIncomingDeviceSession(input: {
  deviceSession: DeviceSession
  /** 换账号时写入 AccountBinding；同账号覆盖 token 时省略 */
  bindAccountId?: string
  /** 换号/绑定后清账号级缓存；缺省则跳过（调用方应传入） */
  clearAccountScopedCaches?: ClearAccountScopedCachesFn
}): Promise<void> {
  if (input.bindAccountId) {
    const prevBinding = await getAccountBinding()
    const isSwitch = Boolean(prevBinding) && prevBinding!.accountId !== input.bindAccountId
    const reason = isSwitch ? 'account_switch' : 'account_bind'
    // 递增必须在新会话写入 / 清理之前，使旧在途写回失效
    bumpSessionEpoch(reason)

    if (prevBinding && prevBinding.accountId !== input.bindAccountId) {
      await recordResidualProvenance(prevBinding.accountId, 'account')
    }

    const device = DeviceSessionSchema.parse(input.deviceSession)
    const binding = AccountBindingSchema.parse({
      accountId: input.bindAccountId,
      boundAt: new Date().toISOString()
    })
    // 同批落盘：避免「有 device 无 binding」窗口被页面订阅读写成全新 Free
    await writeChromeStorageLocalEntries({
      [DEVICE_SESSION_STORAGE_KEY]: device,
      [ACCOUNT_BINDING_STORAGE_KEY]: binding
    })
    reconcilePendingVaultPurgeAfterOwnerWrite(input.bindAccountId)
    await clearLegacyAuthSessionIfNeeded()
    // 注册表不含 device_session / account_binding；authValidationTimestamp 清旧后由 mark 重写
    if (input.clearAccountScopedCaches) {
      await input.clearAccountScopedCaches(reason)
    }
    // 换号 / 首次绑定：关掉旧账号同步闹钟，避免残留周期推送
    await ensureMemoryCloudSyncAlarm(false)
    await markAuthValidatedNow()
    // 脏读防护：清理完成后仍可能有页面抢读启动；再 bump 使过渡期读必然失效
    bumpSessionEpoch(`${reason}_post_clear`)
    return
  }

  // 同账号 token 覆盖：不 bump、不关闹钟
  await setDeviceSession(input.deviceSession)
  await clearLegacyAuthSessionIfNeeded()
  await markAuthValidatedNow()
}

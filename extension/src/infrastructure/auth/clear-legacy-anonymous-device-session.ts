/**
 * C2：启动时清掉本机残留匿名 device 会话，并把摘录桶 remap 回 localProfile。
 * 判据：probe Worker → 403 `anonymous_not_allowed`（遗留签发标记）；正式账号 / 试用令牌不受影响。
 */

import { remapAccountVaultToLocalProfile } from '@/application/identity/clear-account-vault-on-sign-out'
import {
  LEGACY_ANON_EXCHANGE_401_BACKOFF_STORAGE_KEY,
  LEGACY_ANONYMOUS_CAPTCHA_STATE_STORAGE_KEY,
  LEGACY_PENDING_ANON_SESSION_STORAGE_KEY
} from '@/core/identity/turnstile-captcha-state'
import { revokeOwnDeviceToken } from '@/infrastructure/auth/device-register-api-client'
import { probeDeviceSessionAlive } from '@/infrastructure/auth/device-session-revalidate'
import {
  clearDeviceSession,
  getDeviceSession
} from '@/infrastructure/identity/device-session-service'
import {
  clearAccountBinding,
  getAccountBinding,
  getOrCreateLocalProfile
} from '@/infrastructure/identity/local-profile-service'
import { clearSubscriptionSnapshot } from '@/infrastructure/identity/subscription-service'
import { resetSyncPrefsToDefault } from '@/infrastructure/identity/sync-prefs-service'
import { ensureMemoryCloudSyncAlarm } from '@/infrastructure/sync/memory-cloud-sync-alarm'
import { removeChromeStorageLocal } from '@/infrastructure/storage/chrome-storage-local'
import { clearAuthValidationTimestamp } from '@/infrastructure/auth/auth-validation-timestamp'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'
import { logger } from '@/infrastructure/logging/logger'

export type ClearLegacyAnonymousDeviceSessionResult = {
  /** 是否发现并清理了匿名 device */
  cleared: boolean
  /** 是否执行了桶 remap */
  remapped: boolean
}

/** 清旧匿名 pending / captcha / backoff 键（无会话时也可跑）。 */
export async function clearLegacyAnonymousStorageKeys(): Promise<void> {
  await Promise.all([
    removeChromeStorageLocal(LEGACY_PENDING_ANON_SESSION_STORAGE_KEY),
    removeChromeStorageLocal(LEGACY_ANONYMOUS_CAPTCHA_STATE_STORAGE_KEY),
    removeChromeStorageLocal(LEGACY_ANON_EXCHANGE_401_BACKOFF_STORAGE_KEY)
  ])
}

/**
 * 若本机 device token 被 Worker 以 `anonymous_not_allowed` 拒绝 →
 * best-effort 撤 token → remap 桶回 localProfile → 清会话与 binding。
 */
export async function clearLegacyAnonymousDeviceSessionIfNeeded(): Promise<ClearLegacyAnonymousDeviceSessionResult> {
  const startedAt = flowStart('Auth', 'clearLegacyAnonymousDeviceSession')
  try {
    await clearLegacyAnonymousStorageKeys()

    const device = await getDeviceSession()
    if (!device) {
      flowOk('Auth', 'clearLegacyAnonymousDeviceSession', startedAt, {
        cleared: false,
        reason: 'no_device'
      })
      return { cleared: false, remapped: false }
    }

    const probe = await probeDeviceSessionAlive(device.deviceToken)
    if (probe.kind !== 'invalid' || probe.reason !== 'anonymous_not_allowed') {
      flowOk('Auth', 'clearLegacyAnonymousDeviceSession', startedAt, {
        cleared: false,
        reason: probe.kind === 'invalid' ? 'invalid_other' : probe.kind
      })
      return { cleared: false, remapped: false }
    }

    const binding = await getAccountBinding()
    const anonUserId = device.userId

    // best-effort 撤服务端 device token；失败不挡本机清理
    void revokeOwnDeviceToken(device.deviceToken).catch(error => {
      logger.warn('Auth', '清匿名会话时 revoke-self 失败（继续本机清理）', error)
    })

    let remapped = false
    if (binding?.accountId && binding.accountId === anonUserId) {
      try {
        await remapAccountVaultToLocalProfile(binding.accountId)
        remapped = true
      } catch (error) {
        logger.warn('Auth', '匿名桶 remap 回 localProfile 失败（仍清会话）', error)
      }
    } else if (binding?.accountId) {
      // binding 与 device 不一致：仍尝试把 binding 桶迁回 local，避免孤儿
      try {
        await remapAccountVaultToLocalProfile(binding.accountId)
        remapped = true
      } catch (error) {
        logger.warn('Auth', '不一致 binding 桶 remap 失败（仍清会话）', error)
      }
    } else {
      // 无 binding：按 device.userId 桶尝试 remap（历史匿名 ensure 可能只迁了 owner）
      const profile = await getOrCreateLocalProfile()
      if (anonUserId !== profile.localProfileId) {
        try {
          await remapAccountVaultToLocalProfile(anonUserId)
          remapped = true
        } catch (error) {
          logger.warn('Auth', '无 binding 匿名桶 remap 失败（仍清会话）', error)
        }
      }
    }

    await clearDeviceSession()
    await clearAccountBinding()
    await clearSubscriptionSnapshot()
    // 物理清水位，避免匿名清退后新绑定沿用残留 lastPushedAt
    await resetSyncPrefsToDefault()
    await ensureMemoryCloudSyncAlarm(false)
    await clearAuthValidationTimestamp()

    flowOk('Auth', 'clearLegacyAnonymousDeviceSession', startedAt, {
      cleared: true,
      remapped,
      anonUserId
    })
    return { cleared: true, remapped }
  } catch (error) {
    flowFail('Auth', 'clearLegacyAnonymousDeviceSession', startedAt, error)
    logger.warn('Auth', '清匿名会话异常（fail-open）', error)
    return { cleared: false, remapped: false }
  }
}

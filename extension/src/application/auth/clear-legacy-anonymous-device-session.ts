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
import { bumpSessionEpoch } from '@/core/identity/session-epoch'
import { enqueueAccountSessionMutation } from '@/infrastructure/auth/account-session-mutation-queue'
import { clearAllAccountScopedCaches } from '@/application/auth/account-scoped-cache-registry'
import { revokeOwnDeviceToken } from '@/infrastructure/auth/device-register-api-client'
import { probeDeviceSessionAlive } from '@/infrastructure/auth/device-session-revalidate'
import { clearExtensionUninstallRevoke } from '@/infrastructure/auth/extension-uninstall-url'
import {
  clearDeviceSession,
  getDeviceSession
} from '@/infrastructure/identity/device-session-service'
import {
  clearAccountBinding,
  getAccountBinding,
  getOrCreateLocalProfile
} from '@/infrastructure/identity/local-profile-service'
import { ensureMemoryCloudSyncAlarm } from '@/infrastructure/sync/memory-cloud-sync-alarm'
import { removeChromeStorageLocal } from '@/infrastructure/storage/chrome-storage-local'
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
 * probe 在串行队列外执行，避免网络阻塞 handoff；确认需清理后才入队，入队后重核同一匿名 token。
 */
export async function clearLegacyAnonymousDeviceSessionIfNeeded(): Promise<ClearLegacyAnonymousDeviceSessionResult> {
  await clearLegacyAnonymousStorageKeys()

  const device = await getDeviceSession()
  if (!device) {
    return { cleared: false, remapped: false }
  }

  const anonToken = device.deviceToken
  const anonUserId = device.userId

  // 网络 probe 在队列外：登录 handoff 不被阻塞
  // 403 残留匿名与 401 作废令牌均须清会话（官网 Connect 不得假 same_account）
  const probe = await probeDeviceSessionAlive(anonToken)
  if (
    probe.kind !== 'invalid' ||
    (probe.reason !== 'anonymous_not_allowed' && probe.reason !== 'device_token_unauthorized')
  ) {
    return { cleared: false, remapped: false }
  }

  // probe 后若 token 已变（例如登录落地）→ 放弃，不入队
  const afterProbe = await getDeviceSession()
  if (!afterProbe || afterProbe.deviceToken !== anonToken) {
    return { cleared: false, remapped: false }
  }

  return enqueueAccountSessionMutation(() =>
    clearLegacyAnonymousDeviceSessionUnlocked({ anonToken, anonUserId })
  )
}

async function clearLegacyAnonymousDeviceSessionUnlocked(input: {
  anonToken: string
  anonUserId: string
}): Promise<ClearLegacyAnonymousDeviceSessionResult> {
  const { anonToken, anonUserId } = input
  const startedAt = flowStart('Auth', 'clearLegacyAnonymousDeviceSession')
  try {
    // 入队后重核仍是同一匿名 token 再执行清理
    const current = await getDeviceSession()
    if (!current || current.deviceToken !== anonToken) {
      flowOk('Auth', 'clearLegacyAnonymousDeviceSession', startedAt, {
        cleared: false,
        reason: 'session_replaced_after_enqueue'
      })
      return { cleared: false, remapped: false }
    }

    const binding = await getAccountBinding()

    // 确认仍是同一匿名 token 后先 bump，再清注册表
    bumpSessionEpoch('legacy_anonymous_clear')

    // best-effort 撤服务端 device token；失败不挡本机清理
    void revokeOwnDeviceToken(anonToken).catch(error => {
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
      try {
        await remapAccountVaultToLocalProfile(binding.accountId)
        remapped = true
      } catch (error) {
        logger.warn('Auth', '不一致 binding 桶 remap 失败（仍清会话）', error)
      }
    } else {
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

    // remap 后再复核：handoff 已落地则不得清新会话
    const afterRemap = await getDeviceSession()
    if (!afterRemap || afterRemap.deviceToken !== anonToken) {
      flowOk('Auth', 'clearLegacyAnonymousDeviceSession', startedAt, {
        cleared: false,
        reason: 'session_replaced_after_remap',
        remapped
      })
      return { cleared: false, remapped }
    }

    try {
      await clearExtensionUninstallRevoke({ revokeRemote: false })
    } catch (error) {
      logger.warn('Auth', '清匿名会话时清卸载票失败（仍清会话）', error)
    }

    await clearDeviceSession()
    await clearAccountBinding()
    await clearAllAccountScopedCaches('legacy_anonymous_clear')
    await ensureMemoryCloudSyncAlarm(false)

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

/**
 * device_invalid 整包回迁：与 handoff / 退出共用会话串行队列；
 * 入队后按最新会话复核 token，避免与 handoff 交错清错号。
 */

import { clearAllAccountScopedCaches } from '@/application/auth/account-scoped-cache-registry'
import { flushAccountExcerptsToCloud } from '@/application/auth/flush-account-excerpts-to-cloud'
import { remapAccountVaultToLocalProfile } from '@/application/identity/clear-account-vault-on-sign-out'
import { bumpSessionEpoch } from '@/core/identity/session-epoch'
import type { DeviceSession } from '@/core/identity/device-session'
import { enqueueAccountSessionMutation } from '@/infrastructure/auth/account-session-mutation-queue'
import { clearExtensionUninstallRevoke } from '@/infrastructure/auth/extension-uninstall-url'
import {
  clearAccountBinding,
  getAccountBinding
} from '@/infrastructure/identity/local-profile-service'
import {
  clearDeviceSession,
  getDeviceSession
} from '@/infrastructure/identity/device-session-service'
import { logger } from '@/infrastructure/logging/logger'
import { writeSignOutRemapNotice } from '@/infrastructure/storage/sign-out-remap-notice-storage'
import { ensureMemoryCloudSyncAlarm } from '@/infrastructure/sync/memory-cloud-sync-alarm'

export type DeviceInvalidRemapResult =
  { aborted: true } | { aborted: false; flushOk: boolean; detail: string }

/**
 * 捕获当前 device + binding 后入队整包回迁。
 * 入队后复核 token/userId：已被 handoff 替换则放弃。
 */
export async function enqueueDeviceInvalidRemap(input: {
  deviceSession: DeviceSession
  accountId: string
  reason: string
}): Promise<DeviceInvalidRemapResult> {
  const capturedToken = input.deviceSession.deviceToken
  const capturedUserId = input.deviceSession.userId
  const displacedAccountId = input.accountId

  return enqueueAccountSessionMutation(async () => {
    const latestDevice = await getDeviceSession()
    if (
      !latestDevice ||
      latestDevice.deviceToken !== capturedToken ||
      latestDevice.userId !== capturedUserId
    ) {
      logger.info('Auth', 'device invalid 清理放弃：会话已被替换', {
        hadDevice: Boolean(latestDevice),
        sameToken: latestDevice?.deviceToken === capturedToken
      })
      return { aborted: true as const }
    }
    const binding = await getAccountBinding()
    if (!binding || binding.accountId !== displacedAccountId) {
      logger.info('Auth', 'device invalid 清理放弃：binding 已变', {
        hadBinding: Boolean(binding)
      })
      return { aborted: true as const }
    }

    let flushOk = false
    try {
      await flushAccountExcerptsToCloud(displacedAccountId)
      flushOk = true
    } catch (error) {
      logger.warn('Auth', 'device invalid 退登前 flush 失败（仍全量回迁）', error)
    }

    bumpSessionEpoch('device_invalid')
    let remapOk = false
    try {
      await remapAccountVaultToLocalProfile(displacedAccountId)
      remapOk = true
    } catch (error) {
      logger.warn('Auth', 'device invalid 退登回迁账号桶失败', error)
    }
    // P1-14：回迁失败不发假提示（flushOk 成功条会误导用户以为已回迁）
    if (remapOk) {
      try {
        await writeSignOutRemapNotice(flushOk)
      } catch (error) {
        logger.warn('Auth', '写回迁提示失败', error)
      }
    } else {
      logger.warn('Auth', 'device invalid 回迁失败，跳过回迁提示', {
        flushOk,
        accountId: displacedAccountId
      })
    }
    try {
      await clearExtensionUninstallRevoke({ revokeRemote: false })
    } catch (error) {
      logger.warn('Auth', 'device invalid 清卸载票失败', error)
    }
    await clearDeviceSession()
    await clearAccountBinding()
    await clearAllAccountScopedCaches('device_invalid')
    await ensureMemoryCloudSyncAlarm(false)
    return { aborted: false as const, flushOk, detail: input.reason }
  })
}

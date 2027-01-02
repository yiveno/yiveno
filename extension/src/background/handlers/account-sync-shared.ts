/**
 * 账户/同步 handler 共用辅助（从 account-sync-handler 机械抽出）。
 * 批 D：Bearer 仅 device token。
 */

import { clearAllAccountScopedCaches } from '@/application/auth/account-scoped-cache-registry'
import { flushAccountExcerptsToCloud } from '@/application/auth/flush-account-excerpts-to-cloud'
import { resetChromeBookmarkImportAfterLocalClear } from '@/application/capture/import-chrome-bookmarks-service'
import { invalidateBookmarkSyncAlignmentCache } from '@/application/memory/bookmark-sync-alignment-cache'
import { syncChromeBookmarkSyncListenersWithSyncSetting } from '@/background/listeners/chrome-bookmark-sync'
import { bumpSessionEpoch } from '@/core/identity/session-epoch'
import { MemoryItemSchema, type MemoryItem } from '@/core/memory/memory-item'
import { clearExtensionUninstallRevoke } from '@/infrastructure/auth/extension-uninstall-url'
import { revokeOwnDeviceToken } from '@/infrastructure/auth/device-register-api-client'
import { clearLegacyAuthSessionIfNeeded } from '@/infrastructure/auth/clear-legacy-auth-session'
import {
  clearDeviceSession,
  getDeviceSession
} from '@/infrastructure/identity/device-session-service'
import { clearAccountBinding } from '@/infrastructure/identity/local-profile-service'
import {
  getSyncPrefs,
  patchSyncPrefs,
  resetSyncPrefsToDefault
} from '@/infrastructure/identity/sync-prefs-service'
import { reportSyncDeviceWatermark } from '@/infrastructure/messaging/memory-sync-api-client'

export { flushAccountExcerptsToCloud }
import {
  clearAllResidualProvenance,
  clearSignOutRemapMarker
} from '@/infrastructure/identity/residual-provenance-service'
import { clearRecallTelemetryEvents } from '@/infrastructure/analytics/recall-telemetry-store'
import { clearRecallOutcomePairs } from '@/infrastructure/storage/recall-outcome-pairs-storage'
import { updateUserSettings } from '@/infrastructure/settings/user-settings-service'
import { bumpMemoryVaultRevision } from '@/infrastructure/storage/memory-vault-revision-storage'
import { clearChromeBookmarkDeleteTombstones } from '@/infrastructure/storage/chrome-bookmark-delete-tombstone-storage'
import { logger } from '@/infrastructure/logging/logger'
import { ensureMemoryCloudSyncAlarm } from '@/infrastructure/sync/memory-cloud-sync-alarm'

/**
 * 确保有可用 Worker Bearer（仅 device token）。
 * 字段名仍叫 accessToken，兼容既有 sync / AI 调用方。
 */
export async function requireAccessToken(): Promise<{
  accessToken: string
  userId: string
} | null> {
  const device = await getDeviceSession()
  if (device?.deviceToken) {
    return { accessToken: device.deviceToken, userId: device.userId }
  }
  return null
}

/**
 * 解析设备水位上报用 device_id：优先复用 device token 身份，缺失时生成持久 UUID 存入 syncPrefs。
 */
export async function resolveSyncDeviceId(): Promise<string> {
  const device = await getDeviceSession()
  if (device?.deviceId) {
    return device.deviceId
  }
  const prefs = await getSyncPrefs()
  if (prefs.syncDeviceId) {
    return prefs.syncDeviceId
  }
  const generated = crypto.randomUUID()
  await patchSyncPrefs({ syncDeviceId: generated })
  return generated
}

/**
 * pull 成功后尽力上报设备确认水位（失败仅告警，不阻断主同步链路）。
 */
export async function reportSyncDeviceWatermarkBestEffort(
  accessToken: string,
  lastPullWatermark: string
): Promise<void> {
  try {
    const deviceId = await resolveSyncDeviceId()
    await reportSyncDeviceWatermark(accessToken, {
      deviceId,
      lastPullWatermark
    })
  } catch (error) {
    logger.warn('MemorySync', '上报设备 pull 水位失败（不阻断同步）', error)
  }
}

export function parseCloudItems(rawItems: MemoryItem[]): MemoryItem[] {
  const items: MemoryItem[] = []
  let dropped = 0
  for (const raw of rawItems) {
    const parsed = MemoryItemSchema.safeParse(raw)
    if (parsed.success) {
      items.push(parsed.data)
    } else {
      dropped += 1
    }
  }
  if (dropped > 0) {
    logger.warn('MemorySync', '云端条目 Zod 校验丢弃', {
      rawCount: rawItems.length,
      kept: items.length,
      dropped
    })
  }
  return items
}

export type FinishSignOutSessionOptions = {
  /**
   * 调用方已在清库 / remap 前 bump 过时传 true，避免 finish 再 bump 误杀新会话。
   * 默认 false：无前置 bump 的路径（如无 binding 早退）仍在此递增。
   */
  epochAlreadyBumped?: boolean
}

/** 清本机会话绑定、账号级缓存与同步闹钟（退出 / 删账号共用）。 */
export async function finishSignOutSession(
  options: FinishSignOutSessionOptions = {}
): Promise<void> {
  if (!options.epochAlreadyBumped) {
    // 递增必须在清会话之前，使旧在途写回失效
    bumpSessionEpoch('sign_out')
  }

  const deviceBeforeClear = await getDeviceSession()

  if (deviceBeforeClear?.deviceToken) {
    try {
      await revokeOwnDeviceToken(deviceBeforeClear.deviceToken)
    } catch (error) {
      logger.warn('Auth', '退出时 device-revoke-self 失败（仍退出）', error)
    }
    try {
      await clearExtensionUninstallRevoke({ revokeRemote: false })
    } catch (error) {
      logger.warn('Auth', '退出时清本地卸载票失败', error)
    }
  } else {
    try {
      await clearExtensionUninstallRevoke({ revokeRemote: true })
    } catch (error) {
      logger.warn('Auth', '退出时卸载 revoke / 清 token 失败', error)
    }
  }

  await clearDeviceSession()
  await clearLegacyAuthSessionIfNeeded()
  await clearAccountBinding()
  // 订阅快照 / syncPrefs 水位 / auth 校验戳 / embed·quota·llm 等统一走注册表
  const cacheClear = await clearAllAccountScopedCaches('sign_out')
  // 先关同步闹钟，再抛 cacheClear.failed（半毁也须停闹钟）
  await ensureMemoryCloudSyncAlarm(false)
  // failed 非空必须上报失败态，禁止假报退出成功
  if (cacheClear.failed.length > 0) {
    throw new Error(`account_scoped_cache_clear_failed:${cacheClear.failed.join(',')}`)
  }
}

/**
 * 清本机 Outcome 对 + TTE 环（A 层缓冲；不碰 Memory）。
 * CLEAR_LOCAL_MEMORY / CLEAR_LOCAL_RECALL_ADAPTATION 共用。
 */
export async function clearLocalRecallAdaptationBuffers(): Promise<void> {
  await clearRecallOutcomePairs()
  await clearRecallTelemetryEvents()
}

/**
 * 整机清空 IDB 桶后的派生副作用：关灌库/跟随、清墓碑、关同步闹钟。
 * 不动 Chrome 书签树；不调云端删除。
 */
export async function finalizeDeviceLocalVaultPurge(): Promise<{ syncDisabled: boolean }> {
  invalidateBookmarkSyncAlignmentCache()
  void bumpMemoryVaultRevision().catch(error => {
    logger.warn('Data', '库修订信号更新失败', error)
  })

  await updateUserSettings({
    chromeBookmarkIngestEnabled: false,
    chromeBookmarkSyncEnabled: false
  })
  await syncChromeBookmarkSyncListenersWithSyncSetting(false)
  await resetChromeBookmarkImportAfterLocalClear()
  await clearChromeBookmarkDeleteTombstones()

  const syncPrefs = await getSyncPrefs()
  const syncDisabled = syncPrefs.enabled
  // 物理清水位（含 lastPushedAt / lastPulledAt），避免清本机后旧水位假 all_synced
  await resetSyncPrefsToDefault()
  await ensureMemoryCloudSyncAlarm(false)

  // 整机 purge / clear_local：清身份残留键；keep_local 回迁写 marker 不经此路径
  await clearSignOutRemapMarker()
  await clearAllResidualProvenance()

  return { syncDisabled }
}

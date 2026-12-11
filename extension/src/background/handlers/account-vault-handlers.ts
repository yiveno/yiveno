/**
 * 账户库维护 / 迁移 / 隐私 / 订阅 Background handlers（从 account-sync-handler 机械抽出）。
 */

import {
  deleteLoginMigrationExcerpts,
  exportLoginMigrationBackup,
  importLoginMigration,
  summarizeLoginMigrationForCurrentBinding
} from '@/application/identity/login-migration'
import { resetChromeBookmarkImportAfterLocalClear } from '@/application/capture/import-chrome-bookmarks-service'
import { purgeOwnerLocalData } from '@/application/identity/purge-owner-local-data'
import { invalidateBookmarkSyncAlignmentCache } from '@/application/memory/bookmark-sync-alignment-cache'
import type {
  ClearLocalMemoryResponse,
  ClearLocalRecallAdaptationResponse,
  DeleteAccountResponse,
  DeleteCloudMemoryResponse,
  ExportLocalMemoryResponse,
  GetLoginMigrationStatusResponse,
  LoginMigrationAction,
  ResolveLoginMigrationResponse,
  GetSubscriptionStatusResponse,
  AckPrivacyNoticeResponse
} from '@/core/messaging/account-sync-messages'

import { stripMemoryItemsEmbeddingsForUi } from '@/core/memory/strip-memory-item-embeddings-for-ui'
import {
  getAccountBinding,
  getOrCreateLocalProfile
} from '@/infrastructure/identity/local-profile-service'
import { getSyncPrefs, patchSyncPrefs } from '@/infrastructure/identity/sync-prefs-service'
import {
  getSubscriptionSnapshot,
  refreshSubscriptionSnapshot
} from '@/infrastructure/identity/subscription-service'
import { updateUserSettings } from '@/infrastructure/settings/user-settings-service'
import { bumpMemoryVaultRevision } from '@/infrastructure/storage/memory-vault-revision-storage'
import { clearChromeBookmarkDeleteTombstones } from '@/infrastructure/storage/chrome-bookmark-delete-tombstone-storage'
import { syncChromeBookmarkSyncListenersWithSyncSetting } from '@/background/listeners/chrome-bookmark-sync'
import {
  ackCurrentPrivacyNotice,
  clearPrivacyPrefs
} from '@/infrastructure/identity/privacy-prefs-service'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'
import { memoryNotesMetaRepository } from '@/infrastructure/indexeddb/memory-notes-meta-repository'
import { memoryNotesRepository } from '@/infrastructure/indexeddb/memory-notes-repository'
import { portraitFactsRepository } from '@/infrastructure/indexeddb/portrait-facts-repository'
import { portraitTombstonesRepository } from '@/infrastructure/indexeddb/portrait-tombstones-repository'
import { userPreferencesRepository } from '@/infrastructure/indexeddb/user-preferences-repository'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'
import { logger } from '@/infrastructure/logging/logger'
import {
  getWebsiteBaseUrl,
  openWebsiteLogoutFromExtension
} from '@/infrastructure/browser/website-page'

import {
  deleteRemoteAccount,
  deleteRemoteCloudMemory
} from '@/infrastructure/messaging/memory-sync-api-client'
import { ensureMemoryCloudSyncAlarm } from '@/infrastructure/sync/memory-cloud-sync-alarm'
import {
  clearLocalRecallAdaptationBuffers,
  finishSignOutSession,
  requireAccessToken
} from '@/background/handlers/account-sync-shared'

export async function handleGetLoginMigrationStatus(): Promise<GetLoginMigrationStatusResponse> {
  const startedAt = flowStart('Identity', 'GET_LOGIN_MIGRATION_STATUS')
  try {
    const summary = await summarizeLoginMigrationForCurrentBinding()
    flowOk('Identity', 'GET_LOGIN_MIGRATION_STATUS', startedAt, {
      pending: summary.pending,
      excerptCount: summary.excerptCount
    })
    return {
      ok: true,
      pending: summary.pending,
      excerptCount: summary.excerptCount,
      sourceOwnerIds: summary.sourceOwnerIds,
      bookmarkCount: summary.bookmarkCount,
      recommendedAction: summary.recommendedAction
    }
  } catch (error) {
    flowFail('Identity', 'GET_LOGIN_MIGRATION_STATUS', startedAt, error)
    return {
      ok: false,
      errorCode: 'LOGIN_MIGRATION_STATUS_FAILED',
      ...(error instanceof Error ? { error: error.message } : {})
    }
  }
}

/** RESOLVE_LOGIN_MIGRATION — Import / Export / Delete 三选一。 */
export async function handleResolveLoginMigration(
  action: LoginMigrationAction
): Promise<ResolveLoginMigrationResponse> {
  const startedAt = flowStart('Identity', 'RESOLVE_LOGIN_MIGRATION', { action })
  try {
    const binding = await getAccountBinding()
    if (!binding) {
      return { ok: false, errorCode: 'SYNC_NOT_AUTHENTICATED' }
    }
    const accountId = binding.accountId

    if (action === 'import') {
      const result = await importLoginMigration(accountId)
      flowOk('Identity', 'RESOLVE_LOGIN_MIGRATION', startedAt, { action, ...result })
      return { ok: true, action: 'import', ...result }
    }
    if (action === 'export') {
      // UI 已改页面侧组装；遗留消息路径仍剥向量，避免 IPC 撞上限
      const payload = await exportLoginMigrationBackup(accountId)
      const stripped = {
        ...payload,
        items: stripMemoryItemsEmbeddingsForUi(payload.items)
      }
      flowOk('Identity', 'RESOLVE_LOGIN_MIGRATION', startedAt, {
        action,
        ownerId: stripped.ownerId,
        itemCount: stripped.items.length,
        noteCount: stripped.memoryNotes.length,
        hasMeta: stripped.memoryNotesMeta != null,
        sourceOwnerCount: stripped.sourceOwnerIds.length
      })
      return { ok: true, action: 'export', ...stripped }
    }
    const deleted = await deleteLoginMigrationExcerpts(accountId)
    flowOk('Identity', 'RESOLVE_LOGIN_MIGRATION', startedAt, { action, ...deleted })
    return { ok: true, action: 'delete', ...deleted }
  } catch (error) {
    flowFail('Identity', 'RESOLVE_LOGIN_MIGRATION', startedAt, error)
    return {
      ok: false,
      errorCode: 'LOGIN_MIGRATION_FAILED',
      ...(error instanceof Error ? { error: error.message } : {})
    }
  }
}

/** ACK_PRIVACY_NOTICE — 确认当前版本隐私说明 */
export async function handleAckPrivacyNotice(): Promise<AckPrivacyNoticeResponse> {
  const startedAt = flowStart('Privacy', 'ACK_PRIVACY_NOTICE')
  try {
    const prefs = await ackCurrentPrivacyNotice()
    flowOk('Privacy', 'ACK_PRIVACY_NOTICE', startedAt, {
      noticeAckedAt: prefs.noticeAckedAt,
      noticeAckedVersion: prefs.noticeAckedVersion
    })
    return {
      ok: true,
      privacyNoticeAcked: true,
      noticeAckedAt: prefs.noticeAckedAt!
    }
  } catch (error) {
    flowFail('Privacy', 'ACK_PRIVACY_NOTICE', startedAt, error)
    return {
      ok: false,
      errorCode: 'PRIVACY_ACK_FAILED',
      ...(error instanceof Error ? { error: error.message } : {})
    }
  }
}

/**
 * DELETE_CLOUD_MEMORY — 删除云端 Memory + backups；关同步；不动本机 IDB。
 */
export async function handleDeleteCloudMemory(): Promise<DeleteCloudMemoryResponse> {
  const startedAt = flowStart('Privacy', 'DELETE_CLOUD_MEMORY')
  try {
    const token = await requireAccessToken()
    if (!token) {
      return { ok: false, errorCode: 'SYNC_NOT_AUTHENTICATED' }
    }

    const result = await deleteRemoteCloudMemory(token.accessToken)
    await patchSyncPrefs({ enabled: false })
    await ensureMemoryCloudSyncAlarm(false)

    flowOk('Privacy', 'DELETE_CLOUD_MEMORY', startedAt, result)
    return { ok: true, ...result }
  } catch (error) {
    flowFail('Privacy', 'DELETE_CLOUD_MEMORY', startedAt, error)
    return {
      ok: false,
      errorCode: 'CLOUD_DELETE_FAILED',
      ...(error instanceof Error ? { error: error.message } : {})
    }
  }
}

/**
 * DELETE_ACCOUNT — 注销 Auth + 清云端 Memory；清本机 accountId 桶；退登。
 * 不动 localProfileId；订阅/支付由服务端按政策保留。
 */
export async function handleDeleteAccount(): Promise<DeleteAccountResponse> {
  const startedAt = flowStart('Privacy', 'DELETE_ACCOUNT')
  try {
    const binding = await getAccountBinding()
    const token = await requireAccessToken()
    if (!binding || !token) {
      return { ok: false, errorCode: 'SYNC_NOT_AUTHENTICATED' }
    }

    const remote = await deleteRemoteAccount(token.accessToken)

    const { clearedItemCount: clearedLocalCount } = await purgeOwnerLocalData(binding.accountId, {
      clearGlobalPrivacyCaches: true
    })
    // 清掉账号桶后对齐表失效（与 CLEAR_LOCAL_MEMORY 同款）
    invalidateBookmarkSyncAlignmentCache()
    void bumpMemoryVaultRevision().catch(error => {
      logger.warn('Privacy', '库修订信号更新失败', error)
    })

    await clearPrivacyPrefs()
    await finishSignOutSession()
    // 注销账号：本浏览器官网会话也应清掉（与普通「只退扩展」解耦不同）
    try {
      await openWebsiteLogoutFromExtension()
    } catch (error) {
      logger.warn('Privacy', '删除账号后打开官网 /logout 失败', error)
    }

    flowOk('Privacy', 'DELETE_ACCOUNT', startedAt, {
      ...remote,
      clearedLocalCount
    })
    return {
      ok: true,
      deletedItems: remote.deletedItems,
      deletedBackups: remote.deletedBackups,
      clearedLocalCount
    }
  } catch (error) {
    flowFail('Privacy', 'DELETE_ACCOUNT', startedAt, error)
    return {
      ok: false,
      errorCode: 'ACCOUNT_DELETE_FAILED',
      ...(error instanceof Error ? { error: error.message } : {})
    }
  }
}

/**
 * EXPORT_LOCAL_MEMORY — 遗留消息路径（UI 已改页面侧 IDB 组装）。
 * 若仍被调用：剥离 embedding 后返回，避免 IPC 撞 64MiB；notes/meta 失败则 fail-closed。
 */
export async function handleExportLocalMemory(): Promise<ExportLocalMemoryResponse> {
  const startedAt = flowStart('Privacy', 'EXPORT_LOCAL_MEMORY')
  try {
    const ownerId =
      (await getAccountBinding())?.accountId ?? (await getOrCreateLocalProfile()).localProfileId
    const items = stripMemoryItemsEmbeddingsForUi(
      await memoryItemRepository.listAllByOwnerId(ownerId, {
        includeDeleted: true
      })
    )
    // limit 先 count 再一次扫完，避开同 updatedAt 开区间分页丢行
    const noteCount = await memoryNotesRepository.countByOwner(ownerId)
    const memoryNotes =
      noteCount === 0
        ? []
        : await memoryNotesRepository.listByOwnerUpdated({ ownerId, limit: noteCount })
    const memoryNotesMeta = await memoryNotesMetaRepository.getMeta(ownerId)
    const preferences = await userPreferencesRepository.listByOwner(ownerId)
    const portraitFacts = (await portraitFactsRepository.listByOwner(ownerId)).filter(
      fact => fact.inPortrait || fact.state !== 'invalid'
    )
    const portraitTombstones = await portraitTombstonesRepository.listByOwner(ownerId)
    flowOk('Privacy', 'EXPORT_LOCAL_MEMORY', startedAt, {
      ownerId,
      itemCount: items.length,
      noteCount: memoryNotes.length,
      hasMeta: memoryNotesMeta != null,
      preferenceCount: preferences.length,
      portraitFactCount: portraitFacts.length,
      portraitTombstoneCount: portraitTombstones.length
    })
    return {
      ok: true,
      ownerId,
      items,
      memoryNotes,
      memoryNotesMeta,
      preferences,
      portraitFacts,
      portraitTombstones
    }
  } catch (error) {
    flowFail('Privacy', 'EXPORT_LOCAL_MEMORY', startedAt, error)
    return {
      ok: false,
      errorCode: 'LOCAL_EXPORT_FAILED',
      ...(error instanceof Error ? { error: error.message } : {})
    }
  }
}

/**
 * CLEAR_LOCAL_MEMORY — 硬清当前 owner 本机 Memory。
 * 不动 Chrome 原生书签；关书签灌库；若同步开着则关同步（云端副本需用户另删）；
 * 并清 Outcome 对 / TTE / 画像缓存 / 行为表；并清书签删除墓碑（文档 §6：清本地数据后墓碑丢失）。
 */
export async function handleClearLocalMemory(): Promise<ClearLocalMemoryResponse> {
  const startedAt = flowStart('Data', 'CLEAR_LOCAL_MEMORY')
  try {
    const ownerId =
      (await getAccountBinding())?.accountId ?? (await getOrCreateLocalProfile()).localProfileId

    const { clearedItemCount: clearedCount } = await purgeOwnerLocalData(ownerId, {
      clearGlobalPrivacyCaches: true
    })
    // 清掉书签行后对齐表失效（与库修订信号并列）
    invalidateBookmarkSyncAlignmentCache()
    void bumpMemoryVaultRevision().catch(error => {
      logger.warn('Data', '库修订信号更新失败', error)
    })

    await updateUserSettings({
      chromeBookmarkIngestEnabled: false,
      chromeBookmarkSyncEnabled: false
    })
    await syncChromeBookmarkSyncListenersWithSyncSetting(false)
    // Memory 已空：抹掉 completed 导入进度，避免再开灌库时误以为已灌满
    await resetChromeBookmarkImportAfterLocalClear()
    await clearChromeBookmarkDeleteTombstones()

    const syncPrefs = await getSyncPrefs()
    let syncDisabled = false
    if (syncPrefs.enabled) {
      await patchSyncPrefs({ enabled: false })
      await ensureMemoryCloudSyncAlarm(false)
      syncDisabled = true
    }

    flowOk('Data', 'CLEAR_LOCAL_MEMORY', startedAt, {
      ownerId,
      clearedCount,
      syncDisabled
    })
    logger.info('Data', '已清除本机记忆（未改 Chrome 原生书签）', {
      ownerId,
      clearedCount,
      syncDisabled
    })
    return {
      ok: true,
      ownerId,
      clearedCount,
      bookmarkIngestDisabled: true,
      syncDisabled
    }
  } catch (error) {
    flowFail('Data', 'CLEAR_LOCAL_MEMORY', startedAt, error)
    return {
      ok: false,
      errorCode: 'LOCAL_CLEAR_FAILED',
      ...(error instanceof Error ? { error: error.message } : {})
    }
  }
}

/**
 * CLEAR_LOCAL_RECALL_ADAPTATION — 仅清 Outcome 对 + TTE 环，保留金库。
 */
export async function handleClearLocalRecallAdaptation(): Promise<ClearLocalRecallAdaptationResponse> {
  const startedAt = flowStart('Data', 'CLEAR_LOCAL_RECALL_ADAPTATION')
  try {
    await clearLocalRecallAdaptationBuffers()
    flowOk('Data', 'CLEAR_LOCAL_RECALL_ADAPTATION', startedAt, {
      outcomePairsCleared: true,
      telemetryCleared: true
    })
    logger.info('Data', '已清除本机 Recall 适应信号（未改金库）')
    return {
      ok: true,
      outcomePairsCleared: true,
      telemetryCleared: true
    }
  } catch (error) {
    flowFail('Data', 'CLEAR_LOCAL_RECALL_ADAPTATION', startedAt, error)
    return {
      ok: false,
      errorCode: 'LOCAL_RECALL_ADAPTATION_CLEAR_FAILED',
      ...(error instanceof Error ? { error: error.message } : {})
    }
  }
}

function buildSubscriptionUrls(accountId: string | null): {
  upgradeUrl: string | null
  manageUrl: string | null
} {
  return {
    upgradeUrl: accountId ? `${getWebsiteBaseUrl()}/pricing` : null,
    manageUrl: `${getWebsiteBaseUrl()}/account`
  }
}

/**
 * GET_SUBSCRIPTION_STATUS — 读本机订阅快照；无缓存或 refresh 时拉 Worker。
 */
export async function handleGetSubscriptionStatus(payload?: {
  refresh?: boolean
}): Promise<GetSubscriptionStatusResponse> {
  const startedAt = flowStart('Subscription', 'GET_SUBSCRIPTION_STATUS', {
    refresh: Boolean(payload?.refresh)
  })
  try {
    const binding = await getAccountBinding()
    let snapshot = await getSubscriptionSnapshot()
    if (!snapshot || payload?.refresh) {
      snapshot = await refreshSubscriptionSnapshot({ force: Boolean(payload?.refresh) })
    }
    const urls = buildSubscriptionUrls(binding?.accountId ?? null)
    flowOk('Subscription', 'GET_SUBSCRIPTION_STATUS', startedAt, {
      isPro: snapshot.isPro,
      tier: snapshot.tier
    })
    return {
      ok: true,
      snapshot,
      upgradeUrl: urls.upgradeUrl,
      manageUrl: urls.manageUrl
    }
  } catch (error) {
    flowFail('Subscription', 'GET_SUBSCRIPTION_STATUS', startedAt, error)
    return {
      ok: false,
      errorCode: 'SUBSCRIPTION_STATUS_FAILED',
      ...(error instanceof Error ? { error: error.message } : {})
    }
  }
}

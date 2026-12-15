/**
 * 账户库维护 / 迁移 / 隐私 / 订阅 Background handlers（从 account-sync-handler 机械抽出）。
 */

import {
  deleteLoginMigrationExcerpts,
  exportLoginMigrationBackup,
  importLoginMigration,
  summarizeLoginMigrationForCurrentBinding
} from '@/application/identity/login-migration'
import { purgeOwnerLocalData } from '@/application/identity/purge-owner-local-data'
import { purgeDeviceLocalVault } from '@/application/identity/purge-device-local-vault'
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

import { bumpSessionEpoch } from '@/core/identity/session-epoch'
import { stripMemoryItemsEmbeddingsForUi } from '@/core/memory/strip-memory-item-embeddings-for-ui'
import { enqueueAccountSessionMutation } from '@/infrastructure/auth/account-session-mutation-queue'
import {
  getAccountBinding,
  getOrCreateLocalProfile
} from '@/infrastructure/identity/local-profile-service'
import { resetSyncPrefsToDefault } from '@/infrastructure/identity/sync-prefs-service'
import { createFreeSubscriptionSnapshot } from '@/core/identity/subscription-snapshot'
import { parseForceFreshReason } from '@/core/data-service/force-fresh-reason'
import { resolveAccountContext } from '@/infrastructure/data-service/account-context-service'
import { AccountContextHttpError } from '@/infrastructure/data-service/account-context-api-client'
import { getSubscriptionSnapshot } from '@/infrastructure/identity/subscription-service'
import { bumpMemoryVaultRevision } from '@/infrastructure/storage/memory-vault-revision-storage'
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
import { getDeviceSession } from '@/infrastructure/identity/device-session-service'
import { ensureMemoryCloudSyncAlarm } from '@/infrastructure/sync/memory-cloud-sync-alarm'
import {
  clearLocalRecallAdaptationBuffers,
  finalizeDeviceLocalVaultPurge,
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
    // 物理清水位：本机存量摘录相对「从未推过」全计 pending，避免假 all_synced
    await resetSyncPrefsToDefault()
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
 * 与 handoff / 退出 / device_invalid 共用串行队列；入队后按最新会话复核 token。
 */
export async function handleDeleteAccount(): Promise<DeleteAccountResponse> {
  const binding = await getAccountBinding()
  const token = await requireAccessToken()
  const device = await getDeviceSession()
  if (!binding || !token || !device) {
    return { ok: false, errorCode: 'SYNC_NOT_AUTHENTICATED' }
  }
  if (device.userId !== binding.accountId || token.userId !== binding.accountId) {
    return { ok: false, errorCode: 'SYNC_NOT_AUTHENTICATED' }
  }
  const captured = {
    accountId: binding.accountId,
    accessToken: token.accessToken,
    deviceToken: device.deviceToken,
    userId: device.userId
  }
  return enqueueAccountSessionMutation(() => handleDeleteAccountUnlocked(captured))
}

async function handleDeleteAccountUnlocked(captured: {
  accountId: string
  accessToken: string
  deviceToken: string
  userId: string
}): Promise<DeleteAccountResponse> {
  const startedAt = flowStart('Privacy', 'DELETE_ACCOUNT')
  try {
    // 入队后复核：等待期间若 handoff 已换号，不得删错账号
    const latestBeforeRemote = await getDeviceSession()
    const bindingBeforeRemote = await getAccountBinding()
    if (
      !latestBeforeRemote ||
      latestBeforeRemote.deviceToken !== captured.deviceToken ||
      latestBeforeRemote.userId !== captured.userId ||
      bindingBeforeRemote?.accountId !== captured.accountId
    ) {
      logger.info('Privacy', '删号放弃：入队后会话已变', {
        hadDevice: Boolean(latestBeforeRemote),
        sameToken: latestBeforeRemote?.deviceToken === captured.deviceToken
      })
      return { ok: false, errorCode: 'SYNC_NOT_AUTHENTICATED' }
    }

    const remote = await deleteRemoteAccount(captured.accessToken)

    // 远端删号后再次复核：并发 handoff 落地则只放弃本机清理，不清新会话
    const latestAfterRemote = await getDeviceSession()
    const bindingAfterRemote = await getAccountBinding()
    if (
      !latestAfterRemote ||
      latestAfterRemote.deviceToken !== captured.deviceToken ||
      latestAfterRemote.userId !== captured.userId ||
      bindingAfterRemote?.accountId !== captured.accountId
    ) {
      logger.info('Privacy', '删号本机清理放弃：远端完成后会话已变', {
        hadDevice: Boolean(latestAfterRemote),
        sameToken: latestAfterRemote?.deviceToken === captured.deviceToken
      })
      flowOk('Privacy', 'DELETE_ACCOUNT', startedAt, {
        ...remote,
        clearedLocalCount: 0,
        localCleanupAborted: true
      })
      return {
        ok: true,
        deletedItems: remote.deletedItems,
        deletedBackups: remote.deletedBackups,
        clearedLocalCount: 0
      }
    }

    // 清库前 bump，使旧在途写回失效；finish 不再二次 bump
    bumpSessionEpoch('delete_account')

    const { clearedItemCount: clearedLocalCount } = await purgeOwnerLocalData(captured.accountId, {
      clearGlobalPrivacyCaches: true
    })
    // 清掉账号桶后对齐表失效（与 CLEAR_LOCAL_MEMORY 同款）
    invalidateBookmarkSyncAlignmentCache()
    void bumpMemoryVaultRevision().catch(error => {
      logger.warn('Privacy', '库修订信号更新失败', error)
    })

    await clearPrivacyPrefs()
    await finishSignOutSession({ epochAlreadyBumped: true })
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
 * CLEAR_LOCAL_MEMORY — 硬清本机全部账号相关 Memory 桶。
 * 不动 Chrome 原生书签 / 不调云端删除；关书签灌库；若同步开着则关同步；
 * 与 AUTH_SIGN_OUT clear_local 共用 purgeDeviceLocalVault。
 */
export async function handleClearLocalMemory(): Promise<ClearLocalMemoryResponse> {
  const startedAt = flowStart('Data', 'CLEAR_LOCAL_MEMORY')
  try {
    const ownerId =
      (await getAccountBinding())?.accountId ?? (await getOrCreateLocalProfile()).localProfileId

    const purged = await purgeDeviceLocalVault()
    const { syncDisabled } = await finalizeDeviceLocalVaultPurge()
    const clearedCount = purged.clearedItemCount

    flowOk('Data', 'CLEAR_LOCAL_MEMORY', startedAt, {
      ownerId,
      clearedCount,
      purgedOwnerCount: purged.purgedOwnerIds.length,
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
    manageUrl: `${getWebsiteBaseUrl()}/pricing`
  }
}

/**
 * GET_SUBSCRIPTION_STATUS — 收编到 account.context 协调核。
 * 软新鲜窗 / force / single-flight 合并；被动不对账。
 */
export async function handleGetSubscriptionStatus(payload?: {
  refresh?: boolean
  forceReason?: string
}): Promise<GetSubscriptionStatusResponse> {
  const startedAt = flowStart('Subscription', 'GET_SUBSCRIPTION_STATUS', {
    refresh: Boolean(payload?.refresh)
  })
  try {
    const binding = await getAccountBinding()
    const force = Boolean(payload?.refresh)
    const forceReason = force
      ? (parseForceFreshReason(payload?.forceReason) ?? 'user_explicit_retry')
      : undefined
    const resolved = await resolveAccountContext({
      force,
      ...(forceReason ? { forceReason } : {}),
      hasVisibleSubscriber: true
    })
    // 订阅字段失败：禁止用 context 信封时间 / Date.now() 冒充新鲜；只认持久化订阅 fetchedAt
    if (resolved.data.subscriptionError) {
      const persisted = await getSubscriptionSnapshot()
      if (!persisted) {
        flowFail('Subscription', 'GET_SUBSCRIPTION_STATUS', startedAt, {
          error: resolved.data.subscriptionError
        })
        return {
          ok: false,
          errorCode: 'SUBSCRIPTION_STATUS_FAILED',
          error: resolved.data.subscriptionError
        }
      }
      const urls = buildSubscriptionUrls(binding?.accountId ?? null)
      flowOk('Subscription', 'GET_SUBSCRIPTION_STATUS', startedAt, {
        isPro: persisted.isPro,
        tier: persisted.tier,
        networked: resolved.networked,
        subscriptionError: resolved.data.subscriptionError
      })
      return {
        ok: true,
        snapshot: persisted,
        upgradeUrl: urls.upgradeUrl,
        manageUrl: urls.manageUrl
      }
    }
    const sub = resolved.data.subscription
    const snapshot = sub
      ? {
          isPro: sub.isPro,
          tier: sub.tier,
          status: sub.status,
          currentPeriodEnd: sub.currentPeriodEnd,
          cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
          fetchedAt: new Date(resolved.envelope.fetchedAtMs).toISOString(),
          planId: sub.planId ?? null
        }
      : createFreeSubscriptionSnapshot()
    const urls = buildSubscriptionUrls(binding?.accountId ?? null)
    flowOk('Subscription', 'GET_SUBSCRIPTION_STATUS', startedAt, {
      isPro: snapshot.isPro,
      tier: snapshot.tier,
      networked: resolved.networked
    })
    return {
      ok: true,
      snapshot,
      upgradeUrl: urls.upgradeUrl,
      manageUrl: urls.manageUrl
    }
  } catch (error) {
    flowFail('Subscription', 'GET_SUBSCRIPTION_STATUS', startedAt, error)
    if (error instanceof AccountContextHttpError && error.status === 401) {
      return {
        ok: false,
        errorCode: 'SUBSCRIPTION_STATUS_FAILED',
        error: 'session_generation_invalidated'
      }
    }
    return {
      ok: false,
      errorCode: 'SUBSCRIPTION_STATUS_FAILED',
      ...(error instanceof Error ? { error: error.message } : {})
    }
  }
}

/**
 * 账户登录与云同步 Background 编排（Phase C 铺路）。
 * 登录主路径：打开官网 → external handoff 写入 session（扩展不做 OAuth）。
 */

import { summarizeOrphanOwnerBuckets } from '@/application/identity/orphan-owner-buckets'
import {
  countPendingBookmarkNotes,
  countPendingNoteEntries,
  countPendingPreference
} from '@/application/sync/count-asset-pending'
import { synthesizeUnbackfilledBookmarkNotes } from '@/application/sync/synthesize-unbackfilled-bookmark-notes'
import { isBookmarkNoteTombstone } from '@/core/memory/bookmark-note-annotation'
import type { MemoryItem } from '@/core/memory/memory-item'
import type { GetSyncStatusResponse } from '@/core/messaging/account-sync-messages'
import { maybeEnqueueFormalSession401Remap } from '@/application/auth/formal-session-401-remap'
import {
  getAccountBinding,
  getOrCreateLocalProfile
} from '@/infrastructure/identity/local-profile-service'
import { countPendingBlockedByDeadLetters } from '@/core/identity/sync-push-dead-letter'
import { getSyncPrefs } from '@/infrastructure/identity/sync-prefs-service'
import { isProActiveFromSnapshot } from '@/infrastructure/identity/subscription-service'
import { getPrivacyPrefs } from '@/infrastructure/identity/privacy-prefs-service'
import { hasAckedBaseSyncPrivacy, hasAckedImageSyncPrivacy } from '@/core/identity/privacy-prefs'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'
import { countSignOutImageBuckets } from '@/application/sync/sign-out-image-counts'
import { summarizeMediaByteSyncSurface } from '@/application/sync/media-byte-sync-surface'
import { isMediaQuotaBlocked } from '@/application/sync/media-byte-sync'
import { snapshotMediaUploadingSha256 } from '@/application/sync/media-upload-queue'
import { memoryMediaRepository } from '@/infrastructure/indexeddb/memory-media-repository'
import { bookmarkNoteAnnotationRepository } from '@/infrastructure/indexeddb/bookmark-note-annotation-repository'
import { noteEntryRepository } from '@/infrastructure/indexeddb/note-entry-repository'
import { userPreferencesRepository } from '@/infrastructure/indexeddb/user-preferences-repository'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'
import { fetchRemoteSyncStatus } from '@/infrastructure/messaging/memory-sync-api-client'
import { requireAccessToken } from '@/background/handlers/account-sync-shared'

export async function handleGetSyncStatus(options?: {
  includeRemote?: boolean
}): Promise<GetSyncStatusResponse> {
  const includeRemote = options?.includeRemote !== false
  const startedAt = flowStart('MemorySync', 'GET_SYNC_STATUS', { includeRemote })
  try {
    const [binding, syncPrefs, profile, privacyPrefs] = await Promise.all([
      getAccountBinding(),
      getSyncPrefs(),
      getOrCreateLocalProfile(),
      getPrivacyPrefs()
    ])
    const privacyNoticeAcked = hasAckedBaseSyncPrivacy(privacyPrefs)
    const imagePrivacyNoticeAcked = hasAckedImageSyncPrivacy(privacyPrefs)

    // 单事务单游标聚合；syncable/bookmarkNote 不含软删；pending 含待推软删且 > 水位
    const sameOwnerAsLocal = Boolean(binding) && binding!.accountId === profile.localProfileId
    const accountAgg = binding
      ? await memoryItemRepository.aggregateOwnerSyncCounts(
          binding.accountId,
          syncPrefs.lastPushedAt ? { lastPushedAt: syncPrefs.lastPushedAt } : {}
        )
      : {
          total: 0,
          syncable: 0,
          pendingPush: 0,
          bookmarkNote: 0,
          tombstoneCount: 0,
          oldestPendingUpdatedAt: null
        }
    const localProfileAgg = sameOwnerAsLocal
      ? accountAgg
      : await memoryItemRepository.aggregateOwnerSyncCounts(profile.localProfileId)
    const accountOwnerCount = accountAgg.total
    const localProfileOwnerCount = localProfileAgg.total
    const localCount =
      binding && binding.accountId !== profile.localProfileId
        ? accountOwnerCount + localProfileOwnerCount
        : binding
          ? accountOwnerCount
          : localProfileOwnerCount
    const localTombstoneCount = binding ? accountAgg.tombstoneCount : 0

    // 待上云：仅账号 owner 桶；扣减仍挡住的死信（诚实：下一轮不会推）
    const deadLetterBlocked = countPendingBlockedByDeadLetters(
      syncPrefs.pushDeadLetters,
      syncPrefs.lastPushedAt
    )
    const pendingPushCount = binding ? Math.max(0, accountAgg.pendingPush - deadLetterBlocked) : 0
    const pushDeadLetterIdList = syncPrefs.pushDeadLetters
      ? Object.keys(syncPrefs.pushDeadLetters)
      : []
    const pushDeadLetterCount = pushDeadLetterIdList.length
    const pushDeadLetterIds = pushDeadLetterIdList.slice(0, 3)

    // localProfile 可云同步摘录（与账号同 owner 时不计第二份）
    const localProfileSyncableCount = sameOwnerAsLocal ? 0 : localProfileAgg.syncable

    // 本机可云同步摘录数（两桶去重；兼容字段）
    const localSyncableCount = accountAgg.syncable + localProfileSyncableCount

    // deprecated 存在计数（两桶 clues.note；不作退出分支）
    const bookmarkNoteCount =
      accountAgg.bookmarkNote + (sameOwnerAsLocal ? 0 : localProfileAgg.bookmarkNote)

    // 亲写偏好 / 附注 / ready 图：仅账号 + localProfile；孤儿不计；远端失败仍返回
    const preferenceOwnerIdsForCount = binding
      ? sameOwnerAsLocal
        ? [binding.accountId]
        : [binding.accountId, profile.localProfileId]
      : [profile.localProfileId]
    const mediaOwnerIdsForCount = preferenceOwnerIdsForCount
    const assetLastPushedAt = syncPrefs.assetLastPushedAt
    const assetBlocked = syncPrefs.assetPreferenceMergeBlocked === true

    const needLocalProfileAssetCounts = !binding || !sameOwnerAsLocal
    // 存量 clues.note 未回填时只读合成进 pending / localOnly（零写；与回填同过滤）
    const needAccountNoteSynth = Boolean(binding) && accountAgg.bookmarkNote > 0
    const needLocalProfileNoteSynth =
      needLocalProfileAssetCounts && localProfileAgg.bookmarkNote > 0

    const [
      orphanSummary,
      preferenceOwnerIds,
      preferenceCounts,
      accountPrefForSync,
      accountNotesAll,
      localProfileNotesRows,
      accountNoteEntriesAll,
      localProfileNoteEntriesRows,
      ownerItemsForMediaAndNotes
    ] = await Promise.all([
      summarizeOrphanOwnerBuckets(),
      userPreferencesRepository.listDistinctOwnerIds(),
      Promise.all(
        preferenceOwnerIdsForCount.map(ownerId => userPreferencesRepository.countByOwner(ownerId))
      ),
      // 账号桶偏好 pending 用 getForSync（含最新墓碑）；未登录无账号桶
      binding ? userPreferencesRepository.getForSync(binding.accountId) : Promise.resolve(null),
      binding
        ? bookmarkNoteAnnotationRepository.listByOwner(binding.accountId, {
            includeDeleted: true
          })
        : Promise.resolve([]),
      needLocalProfileAssetCounts
        ? bookmarkNoteAnnotationRepository.listByOwner(profile.localProfileId, {
            includeDeleted: true
          })
        : Promise.resolve([]),
      binding
        ? noteEntryRepository.listByOwner(binding.accountId, { includeDeleted: true })
        : Promise.resolve([]),
      needLocalProfileAssetCounts
        ? noteEntryRepository.listByOwner(profile.localProfileId, { includeDeleted: true })
        : Promise.resolve([]),
      // 只读：两桶条目一次扫描 → ready 图 + 未回填附注合成
      Promise.all(
        mediaOwnerIdsForCount.map(async ownerId => {
          const items = await memoryItemRepository.listAllByOwnerId(ownerId)
          return { ownerId, items }
        })
      )
    ])

    const mediaStoresByOwner = await Promise.all(
      mediaOwnerIdsForCount.map(async ownerId => {
        const [refs, blobs] = await Promise.all([
          memoryMediaRepository.listRefsByOwner(ownerId),
          memoryMediaRepository.listBlobsByOwner(ownerId)
        ])
        return { ownerId, refs, blobs }
      })
    )
    const refsByOwnerId = new Map(mediaStoresByOwner.map(row => [row.ownerId, row.refs] as const))
    const blobsByOwnerId = new Map(mediaStoresByOwner.map(row => [row.ownerId, row.blobs] as const))

    const liveExcerptItemRefs = (
      rows: { ownerId: string; items: MemoryItem[] }[],
      ownerId: string
    ) =>
      (rows.find(pair => pair.ownerId === ownerId)?.items ?? [])
        .filter(item => item.type === 'text_excerpt' && item.deletedAt == null)
        .map(item => ({ ownerId: item.ownerId, id: item.id }))

    const accountLiveExcerptItems = binding
      ? liveExcerptItemRefs(ownerItemsForMediaAndNotes, binding.accountId)
      : []
    const localProfileLiveExcerptItems = liveExcerptItemRefs(
      ownerItemsForMediaAndNotes,
      profile.localProfileId
    )

    const proActive = binding ? await isProActiveFromSnapshot() : false
    const imageBuckets = countSignOutImageBuckets({
      accountOwnerId: binding?.accountId ?? null,
      localProfileOwnerId: profile.localProfileId,
      sameOwnerAsLocal,
      accountLiveExcerptItems,
      localProfileLiveExcerptItems,
      refsByOwnerId,
      blobsByOwnerId,
      signedIn: Boolean(binding),
      syncEnabled: syncPrefs.enabled,
      imagePrivacyAcked: imagePrivacyNoticeAcked,
      proActive,
      quotaBlocked: isMediaQuotaBlocked(),
      deadLetterKeys: new Set(Object.keys(syncPrefs.mediaPushDeadLetters ?? {}))
    })
    const readyImageCount =
      imageBuckets.pendingImageCount +
      imageBuckets.imagePrivacyBlockedImageCount +
      imageBuckets.localProfileImageCount +
      imageBuckets.unpreservableImageCount

    const mediaOwnerId = binding?.accountId ?? profile.localProfileId
    const mediaRefsForStatus = refsByOwnerId.get(mediaOwnerId) ?? []
    const mediaBlobsForStatus = blobsByOwnerId.get(mediaOwnerId) ?? []
    const syncPrefsForMedia = syncPrefs
    const deadLetterKeys = new Set(Object.keys(syncPrefsForMedia.mediaPushDeadLetters ?? {}))
    const mediaSurface = summarizeMediaByteSyncSurface({
      refs: mediaRefsForStatus,
      blobs: mediaBlobsForStatus,
      imagePrivacyAcked: imagePrivacyNoticeAcked,
      syncEnabled: syncPrefs.enabled,
      signedIn: Boolean(binding),
      quotaBlocked: isMediaQuotaBlocked(),
      uploadingSha256: snapshotMediaUploadingSha256(),
      deadLetterKeys
    })

    // deprecated 存在计数（两桶亲写偏好）
    const localOnlyPreferenceCount = preferenceCounts.reduce((sum, n) => sum + n, 0)

    // localProfile 偏好：复用 preferenceCounts，省一次 IDB 读
    const localProfilePrefIndex = preferenceOwnerIdsForCount.indexOf(profile.localProfileId)
    const localProfilePrefAlive =
      localProfilePrefIndex >= 0 ? (preferenceCounts[localProfilePrefIndex] ?? 0) : 0

    const accountNoteExistingKeys = new Set(accountNotesAll.map(row => row.urlKey))
    const accountSynthNotes =
      needAccountNoteSynth && binding
        ? synthesizeUnbackfilledBookmarkNotes({
            ownerId: binding.accountId,
            items:
              ownerItemsForMediaAndNotes.find(pair => pair.ownerId === binding.accountId)?.items ??
              [],
            existingUrlKeys: accountNoteExistingKeys
          })
        : []

    const localProfileNotesAlive = needLocalProfileAssetCounts
      ? localProfileNotesRows.filter(row => !isBookmarkNoteTombstone(row)).length
      : 0
    const localProfileNoteExistingKeys = new Set(localProfileNotesRows.map(row => row.urlKey))
    const localProfileSynthNotes = needLocalProfileNoteSynth
      ? synthesizeUnbackfilledBookmarkNotes({
          ownerId: profile.localProfileId,
          items:
            ownerItemsForMediaAndNotes.find(pair => pair.ownerId === profile.localProfileId)
              ?.items ?? [],
          existingUrlKeys: localProfileNoteExistingKeys
        })
      : []

    // 账号桶 asset pending（未登录 → 0；与摘录 pending 同纪律）
    const pendingPreferenceCount = binding
      ? countPendingPreference({
          row: accountPrefForSync,
          assetLastPushedAt,
          blocked: assetBlocked
        })
      : 0
    // 合成行必未上云：勿并入 countPending（updatedAt=书签时可能 ≤ 水位漏报）
    // 过渡期：时间轴 pending 并入 pendingBookmarkNoteCount（同 asset 通道，不另开字段）
    const pendingBookmarkNoteCount = binding
      ? countPendingBookmarkNotes({
          rows: accountNotesAll,
          assetLastPushedAt
        }) +
        countPendingNoteEntries({
          rows: accountNoteEntriesAll,
          assetLastPushedAt
        }) +
        accountSynthNotes.length
      : 0

    // localProfile 残留恒 localOnly；同 owner 时并入账号 pending、此处为 0
    // 未登录：偏好/附注挂 localProfile → 全部 localOnly（无账号 pending 通道）
    const localProfilePreferenceCount = needLocalProfileAssetCounts ? localProfilePrefAlive : 0
    const localProfileBookmarkNoteCount = needLocalProfileAssetCounts
      ? localProfileNotesAlive +
        countPendingNoteEntries({
          rows: localProfileNoteEntriesRows,
          assetLastPushedAt: null
        }) +
        localProfileSynthNotes.length
      : 0

    // 清设备：活跃条目为 0 时，偏好 / 附注 / 孤儿桶残留仍可清（不改退出计数构成）
    const keptOwnerIds = new Set<string>([profile.localProfileId])
    if (binding) {
      keptOwnerIds.add(binding.accountId)
    }
    const hasKeptOwnerPreferences = preferenceOwnerIds.some(id => keptOwnerIds.has(id))
    // 两桶含墓碑（与 purgeOwnerLocalData / 偏好孤儿桶一致）；needLocal=false 时 rows=[]
    const hasMediaRefTombstoneResidue = mediaStoresByOwner.some(({ refs }) =>
      refs.some(ref => ref.deletedAt != null)
    )
    const hasClearableLocalResidue =
      orphanSummary.orphanBucketCount > 0 ||
      hasKeptOwnerPreferences ||
      accountNotesAll.length > 0 ||
      localProfileNotesRows.length > 0 ||
      accountNoteEntriesAll.length > 0 ||
      localProfileNoteEntriesRows.length > 0 ||
      hasMediaRefTombstoneResidue

    const localFields = {
      syncEnabled: syncPrefs.enabled,
      localCount,
      localTombstoneCount,
      accountOwnerCount: binding ? accountOwnerCount : 0,
      localProfileOwnerCount,
      privacyNoticeAcked,
      pendingPushCount,
      localSyncableCount,
      localProfileSyncableCount,
      bookmarkNoteCount,
      localOnlyPreferenceCount,
      pendingPreferenceCount,
      pendingBookmarkNoteCount,
      localProfilePreferenceCount,
      localProfileBookmarkNoteCount,
      pendingImageCount: imageBuckets.pendingImageCount,
      imagePrivacyBlockedImageCount: imageBuckets.imagePrivacyBlockedImageCount,
      localProfileImageCount: imageBuckets.localProfileImageCount,
      unpreservableImageCount: imageBuckets.unpreservableImageCount,
      readyImageCount,
      imagePrivacyNoticeAcked,
      mediaUploadPendingCount: mediaSurface.pendingUploadCount,
      mediaUploadFailedCount: mediaSurface.failedCount,
      mediaUploadLocalOnlyCount: mediaSurface.localOnlyCount,
      mediaUploadSyncedCount: mediaSurface.syncedCount,
      ...(mediaSurface.blockCode ? { mediaUploadBlockCode: mediaSurface.blockCode } : {}),
      hasClearableLocalResidue,
      ...(syncPrefs.lastPulledAt ? { lastPulledAt: syncPrefs.lastPulledAt } : {}),
      ...(syncPrefs.lastPushedAt ? { lastPushedAt: syncPrefs.lastPushedAt } : {}),
      ...(assetBlocked ? { assetPreferenceMergeBlocked: true as const } : {}),
      ...(pushDeadLetterCount > 0 ? { pushDeadLetterCount, pushDeadLetterIds } : {})
    } as const

    if (!binding) {
      flowOk('MemorySync', 'GET_SYNC_STATUS', startedAt, {
        signedIn: false,
        includeRemote,
        localCount,
        pendingPushCount,
        localSyncableCount,
        localProfileSyncableCount,
        pendingPreferenceCount,
        pendingBookmarkNoteCount,
        localProfilePreferenceCount,
        localProfileBookmarkNoteCount,
        readyImageCount
      })
      return {
        ok: true,
        signedIn: false,
        remoteCount: 0,
        latestRemoteUpdatedAt: null,
        ...localFields
      }
    }

    // Settings 本机计数路径：跳过云端，调用方保留既有 remoteCount
    if (!includeRemote) {
      flowOk('MemorySync', 'GET_SYNC_STATUS', startedAt, {
        signedIn: true,
        includeRemote: false,
        remoteSkipped: true,
        localCount,
        pendingPushCount,
        localSyncableCount,
        localProfileSyncableCount,
        pendingPreferenceCount,
        pendingBookmarkNoteCount,
        localProfilePreferenceCount,
        localProfileBookmarkNoteCount,
        readyImageCount
      })
      return {
        ok: true,
        signedIn: true,
        remoteCount: 0,
        latestRemoteUpdatedAt: null,
        remoteSkipped: true,
        ...localFields,
        accountOwnerCount
      }
    }

    const token = await requireAccessToken()
    if (!token) {
      // 远端未知：仍返回本机计数，不整包失败
      flowOk('MemorySync', 'GET_SYNC_STATUS', startedAt, {
        signedIn: true,
        remoteStatusUnknown: true,
        localCount,
        pendingPushCount,
        localSyncableCount,
        localProfileSyncableCount,
        pendingPreferenceCount,
        pendingBookmarkNoteCount,
        localProfilePreferenceCount,
        localProfileBookmarkNoteCount,
        readyImageCount
      })
      return {
        ok: true,
        signedIn: true,
        remoteCount: 0,
        latestRemoteUpdatedAt: null,
        remoteStatusUnknown: true,
        ...localFields,
        accountOwnerCount
      }
    }

    try {
      const remote = await fetchRemoteSyncStatus(token.accessToken)

      flowOk('MemorySync', 'GET_SYNC_STATUS', startedAt, {
        localCount,
        remoteCount: remote.remoteCount,
        privacyNoticeAcked,
        pendingPushCount,
        localSyncableCount,
        localProfileSyncableCount,
        pendingPreferenceCount,
        pendingBookmarkNoteCount,
        localProfilePreferenceCount,
        localProfileBookmarkNoteCount,
        readyImageCount
      })

      return {
        ok: true,
        signedIn: true,
        remoteCount: remote.remoteCount,
        latestRemoteUpdatedAt: remote.latestUpdatedAt,
        ...localFields,
        accountOwnerCount
      }
    } catch (remoteError) {
      // 远端 401：收敛到既有 device_invalid 协调者；不清登录于网络不确定
      await maybeEnqueueFormalSession401Remap(remoteError)
      // 远端探测失败：本机计数（含 asset pending / ready 图）仍可用
      flowOk('MemorySync', 'GET_SYNC_STATUS', startedAt, {
        signedIn: true,
        remoteStatusUnknown: true,
        localCount,
        pendingPushCount,
        localSyncableCount,
        localProfileSyncableCount,
        pendingPreferenceCount,
        pendingBookmarkNoteCount,
        localProfilePreferenceCount,
        localProfileBookmarkNoteCount,
        readyImageCount,
        remoteError: remoteError instanceof Error ? remoteError.message : String(remoteError)
      })
      return {
        ok: true,
        signedIn: true,
        remoteCount: 0,
        latestRemoteUpdatedAt: null,
        remoteStatusUnknown: true,
        ...localFields,
        accountOwnerCount
      }
    }
  } catch (error) {
    flowFail('MemorySync', 'GET_SYNC_STATUS', startedAt, error)
    return {
      ok: false,
      errorCode: 'SYNC_STATUS_FAILED',
      ...(error instanceof Error ? { error: error.message } : {})
    }
  }
}

/** SET_MCP_READ_ONLY：本机已由 Settings 写入；此处同步云端 KV 门禁。 */

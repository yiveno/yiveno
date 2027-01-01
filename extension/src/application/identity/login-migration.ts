/**
 * 登录残留一次决策（ADR-018）：禁止静默 absorb。
 * 弹窗触发：源桶有未软删摘录/书签，或媒体/附注/笔记/embeddings 残留时 pending；
 * 仅亲写偏好/画像不进弹窗源（Settings 可清；盘点清无依托 provenance / 空壳）。
 * 弹窗三选一 Import / Export / Delete；同账号回迁可自动恢复。
 */

import { resetChromeBookmarkImportAfterLocalClear } from '@/application/capture/import-chrome-bookmarks-service'
import { remapOwnerBucket } from '@/application/identity/owner-bucket-migration-service'
import { summarizeOrphanOwnerBuckets } from '@/application/identity/orphan-owner-buckets'
import { purgeOwnerLocalData } from '@/application/identity/purge-owner-local-data'
import { normalizeOwnerBucketId } from '@/core/identity/owner-bucket-id'
import { ensureBookmarkNoteAnnotationBackfill } from '@/application/memory/ensure-bookmark-note-annotation-backfill'
import { ensureNoteEntriesBackfill } from '@/application/memory/note-timeline-service'
import { invalidateBookmarkSyncAlignmentCache } from '@/application/memory/bookmark-sync-alignment-cache'
import { DREAMING_SCHEMA_VERSION } from '@/core/dreaming/dreaming-constants'
import type { MemoryItem } from '@/core/memory/memory-item'
import {
  getAccountBinding,
  getOrCreateLocalProfile
} from '@/infrastructure/identity/local-profile-service'
import {
  clearAllResidualProvenance,
  clearResidualProvenanceForOwners,
  clearSignOutRemapMarker,
  getResidualProvenanceMap,
  getSignOutRemapMarker
} from '@/infrastructure/identity/residual-provenance-service'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'
import { memoryMediaRepository } from '@/infrastructure/indexeddb/memory-media-repository'
import { memoryNoteEmbeddingRepository } from '@/infrastructure/indexeddb/memory-note-embedding-repository'
import { memoryNotesMetaRepository } from '@/infrastructure/indexeddb/memory-notes-meta-repository'
import { memoryNotesRepository } from '@/infrastructure/indexeddb/memory-notes-repository'
import {
  createEmptyMemoryNotesMeta,
  type MemoryNoteRecord,
  type MemoryNotesMeta
} from '@/core/dreaming/memory-notes-types'
import { portraitFactsRepository } from '@/infrastructure/indexeddb/portrait-facts-repository'
import { portraitTombstonesRepository } from '@/infrastructure/indexeddb/portrait-tombstones-repository'
import type { PortraitTombstoneRecord } from '@/core/portrait/portrait-tombstone'
import { userPreferencesRepository } from '@/infrastructure/indexeddb/user-preferences-repository'
import type { PortraitFactRecord } from '@/core/portrait/portrait-facts'
import type { BookmarkNoteAnnotation } from '@/core/memory/bookmark-note-annotation'
import { isBookmarkNoteTombstone } from '@/core/memory/bookmark-note-annotation'
import type { NoteEntry } from '@/core/memory/note-entry'
import type { UserPreferenceRecord } from '@/core/preferences/user-preference'
import { bookmarkNoteAnnotationRepository } from '@/infrastructure/indexeddb/bookmark-note-annotation-repository'
import { noteEntryRepository } from '@/infrastructure/indexeddb/note-entry-repository'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'
import { logger } from '@/infrastructure/logging/logger'
import { bumpMemoryVaultRevision } from '@/infrastructure/storage/memory-vault-revision-storage'
import { patchSyncPrefs } from '@/infrastructure/identity/sync-prefs-service'
import { enqueueAccountSessionMutation } from '@/infrastructure/auth/account-session-mutation-queue'
import { rollbackSyncPushWatermarksAfterImport } from '@/application/sync/rollback-sync-push-watermarks-after-import'
import { behaviorStatsRepository } from '@/infrastructure/indexeddb/behavior-stats-repository'
import { regionPreviewRepository } from '@/infrastructure/indexeddb/region-preview-repository'
import { listPortraitSuppressions } from '@/infrastructure/storage/portrait-suppression-storage'

import type { LoginMigrationRecommendedAction } from '@/core/messaging/account-sync-messages'

export type { LoginMigrationRecommendedAction }

export interface LoginMigrationSummary {
  /** 是否需要弹窗 */
  pending: boolean
  /** 全部源桶 active 摘录合计 */
  excerptCount: number
  /** 全部源桶 active 书签合计 */
  bookmarkCount: number
  /** 源桶 ownerId（localProfile 与/或孤儿） */
  sourceOwnerIds: string[]
  /** 推荐动作：全部源 local/anonymous → import；任一 account/unknown → export */
  recommendedAction: LoginMigrationRecommendedAction
}

function emptySummary(
  recommendedAction: LoginMigrationRecommendedAction = 'import'
): LoginMigrationSummary {
  return {
    pending: false,
    excerptCount: 0,
    bookmarkCount: 0,
    sourceOwnerIds: [],
    recommendedAction
  }
}

/** 桶内是否有偏好 / 附注 / 可导出画像（空壳清扫时须保留，不得当无数据依托）。 */
async function ownerHasPersonalizationAssets(ownerId: string): Promise<boolean> {
  const prefCount = await userPreferencesRepository.countByOwner(ownerId)
  if (prefCount > 0) {
    return true
  }
  const noteRows = await bookmarkNoteAnnotationRepository.listByOwner(ownerId, {
    includeDeleted: true
  })
  if (noteRows.length > 0) {
    return true
  }
  const timelineRows = await noteEntryRepository.listByOwner(ownerId, { includeDeleted: true })
  if (timelineRows.length > 0) {
    return true
  }
  const facts = await portraitFactsRepository.listByOwner(ownerId)
  return facts.some(f => f.inPortrait || f.state !== 'invalid')
}

/**
 * 桶内是否有可迁资产残留（媒体 / 附注 / 笔记 / embeddings）。
 * remap 半毁后 memory_items 可能已空，仍须保持门闸 pending 可重试。
 */
async function ownerHasMigratableResidualAssets(ownerId: string): Promise<boolean> {
  const media = await memoryMediaRepository.countByOwner(ownerId)
  if (media.refs > 0 || media.blobs > 0 || media.meta > 0) {
    return true
  }
  const noteCount = await memoryNotesRepository.countByOwner(ownerId)
  if (noteCount > 0) {
    return true
  }
  const embeddings = await memoryNoteEmbeddingRepository.listByOwner(ownerId)
  if (embeddings.length > 0) {
    return true
  }
  const noteRows = await bookmarkNoteAnnotationRepository.listByOwner(ownerId, {
    includeDeleted: true
  })
  if (noteRows.length > 0) {
    return true
  }
  const timelineRows = await noteEntryRepository.listByOwner(ownerId, { includeDeleted: true })
  if (timelineRows.length > 0) {
    return true
  }
  const tombstones = await portraitTombstonesRepository.listByOwner(ownerId)
  if (tombstones.length > 0) {
    return true
  }
  const suppressions = await listPortraitSuppressions(ownerId)
  if (suppressions.length > 0) {
    return true
  }
  const behaviorRows = await behaviorStatsRepository.listByOwner(ownerId)
  if (behaviorRows.length > 0) {
    return true
  }
  const regionPreviewCount = await regionPreviewRepository.countByOwner(ownerId)
  return regionPreviewCount > 0
}

/** 未软删摘录 / 书签计数（与弹窗展示同口径）。 */
function countGateItems(items: readonly MemoryItem[]): {
  excerptCount: number
  bookmarkCount: number
} {
  let excerptCount = 0
  let bookmarkCount = 0
  for (const item of items) {
    if (item.type === 'text_excerpt') {
      excerptCount += 1
    } else if (item.type === 'bookmark') {
      bookmarkCount += 1
    }
  }
  return { excerptCount, bookmarkCount }
}

/**
 * 盘点源桶：未软删摘录/书签，或媒体/附注/笔记/embeddings 残留 → 进门闸。
 * localProfile 仅书签且无迁资产残留仍不 pending（既有口径）。
 * 仅亲写偏好/画像不进弹窗源。
 */
async function collectResidualSources(accountId: string): Promise<{
  sourceOwnerIds: string[]
  excerptCount: number
  bookmarkCount: number
  localProfileId: string
  hasResidualAssets: boolean
}> {
  const profile = await getOrCreateLocalProfile()
  const sourceOwnerIds: string[] = []
  const seen = new Set<string>()
  let excerptCount = 0
  let bookmarkCount = 0
  let hasResidualAssets = false

  const pushSource = (ownerId: string): void => {
    if (seen.has(ownerId) || ownerId === accountId) {
      return
    }
    seen.add(ownerId)
    sourceOwnerIds.push(ownerId)
  }

  if (profile.localProfileId !== accountId) {
    const localItems = await memoryItemRepository.listAllByOwnerId(profile.localProfileId, {
      includeDeleted: false
    })
    const localCounts = countGateItems(localItems)
    const localResidual = await ownerHasMigratableResidualAssets(profile.localProfileId)
    // 本机档：仅书签不弹窗；有摘录或迁资产残留才进源
    if (localCounts.excerptCount > 0 || localResidual) {
      pushSource(profile.localProfileId)
      excerptCount += localCounts.excerptCount
      bookmarkCount += localCounts.bookmarkCount
      if (localResidual) {
        hasResidualAssets = true
      }
    }
  }

  const orphans = await summarizeOrphanOwnerBuckets()
  for (const ownerId of orphans.orphanOwnerIds) {
    const items = await memoryItemRepository.listAllByOwnerId(ownerId, {
      includeDeleted: false
    })
    const orphanCounts = countGateItems(items)
    const orphanResidual = await ownerHasMigratableResidualAssets(ownerId)
    if (orphanCounts.excerptCount === 0 && orphanCounts.bookmarkCount === 0 && !orphanResidual) {
      continue
    }
    pushSource(ownerId)
    excerptCount += orphanCounts.excerptCount
    bookmarkCount += orphanCounts.bookmarkCount
    if (orphanResidual) {
      hasResidualAssets = true
    }
  }

  return {
    sourceOwnerIds,
    excerptCount,
    bookmarkCount,
    localProfileId: profile.localProfileId,
    hasResidualAssets
  }
}

/**
 * 清无数据依托的触发态：空孤儿壳（可重建缓存/空 meta）硬清；
 * provenance 中无未软删摘录/书签/迁资产残留依托的条目删除。不删亲写偏好/附注/画像。
 */
let phantomResidualSweepDoneThisSw = false

/** 测试用：复位本 SW 盘点清扫一次性门闩。 */
export function resetPhantomResidualSweepForTests(): void {
  phantomResidualSweepDoneThisSw = false
}

async function sweepPhantomResidualTriggers(): Promise<{
  purgedEmptyOrphanOwners: string[]
  clearedProvenanceOwnerIds: string[]
}> {
  if (phantomResidualSweepDoneThisSw) {
    return { purgedEmptyOrphanOwners: [], clearedProvenanceOwnerIds: [] }
  }
  phantomResidualSweepDoneThisSw = true

  const orphans = await summarizeOrphanOwnerBuckets()
  const purgedEmptyOrphanOwners: string[] = []
  for (const rawOwnerId of orphans.orphanOwnerIds) {
    const ownerId = normalizeOwnerBucketId(rawOwnerId)
    if (!ownerId) {
      continue
    }
    const items = await memoryItemRepository.listAllByOwnerId(ownerId, {
      includeDeleted: false
    })
    const counts = countGateItems(items)
    if (counts.excerptCount > 0 || counts.bookmarkCount > 0) {
      continue
    }
    if (await ownerHasPersonalizationAssets(ownerId)) {
      continue
    }
    // 媒体/笔记/embeddings/附注任一残留 → 不得当空壳硬清
    if (await ownerHasMigratableResidualAssets(ownerId)) {
      continue
    }
    await purgeOwnerLocalData(ownerId, { clearGlobalPrivacyCaches: false })
    purgedEmptyOrphanOwners.push(ownerId)
  }

  const provenance = await getResidualProvenanceMap()
  const clearedProvenanceOwnerIds: string[] = []
  for (const ownerId of Object.keys(provenance)) {
    const items = await memoryItemRepository.listAllByOwnerId(ownerId, {
      includeDeleted: false
    })
    const counts = countGateItems(items)
    if (counts.excerptCount > 0 || counts.bookmarkCount > 0) {
      continue
    }
    if (await ownerHasMigratableResidualAssets(ownerId)) {
      continue
    }
    clearedProvenanceOwnerIds.push(ownerId)
  }
  if (clearedProvenanceOwnerIds.length > 0) {
    await clearResidualProvenanceForOwners(clearedProvenanceOwnerIds)
  }

  if (purgedEmptyOrphanOwners.length > 0 || clearedProvenanceOwnerIds.length > 0) {
    logger.info('Identity', '盘点清扫无依托残留触发态', {
      purgedEmptyOrphanCount: purgedEmptyOrphanOwners.length,
      clearedProvenanceCount: clearedProvenanceOwnerIds.length
    })
  }

  return { purgedEmptyOrphanOwners, clearedProvenanceOwnerIds }
}

/** 按 provenance 决定推荐：localProfile 恒 local；无记录 = unknown → export。 */
async function resolveRecommendedAction(
  sourceOwnerIds: string[],
  localProfileId: string
): Promise<LoginMigrationRecommendedAction> {
  if (sourceOwnerIds.length === 0) {
    return 'import'
  }
  const provenance = await getResidualProvenanceMap()
  for (const ownerId of sourceOwnerIds) {
    if (ownerId === localProfileId) {
      continue
    }
    const entry = provenance[ownerId]
    if (!entry || entry.origin === 'account') {
      return 'export'
    }
  }
  return 'import'
}

/** 处置终态：清全部 provenance 与回迁标记（禁止残留触发态）。 */
async function clearDispositionMeta(): Promise<void> {
  await clearAllResidualProvenance()
  await clearSignOutRemapMarker()
}

/** 盘点登录后是否须弹残留决策门闸。 */
export async function summarizeLoginMigration(accountId: string): Promise<LoginMigrationSummary> {
  const startedAt = flowStart('Identity', '盘点登录残留决策', { accountId })
  try {
    const { sourceOwnerIds, excerptCount, bookmarkCount, localProfileId, hasResidualAssets } =
      await collectResidualSources(accountId)
    // 摘录/书签或迁资产残留任一非空 → pending（半毁 remap 可重试）
    const pending = excerptCount > 0 || bookmarkCount > 0 || hasResidualAssets
    const gatedSourceOwnerIds = pending ? sourceOwnerIds : []
    const recommendedAction = await resolveRecommendedAction(gatedSourceOwnerIds, localProfileId)
    const result: LoginMigrationSummary = {
      pending,
      excerptCount,
      bookmarkCount,
      sourceOwnerIds: gatedSourceOwnerIds,
      recommendedAction
    }
    flowOk('Identity', '盘点登录残留决策', startedAt, {
      pending: result.pending,
      excerptCount: result.excerptCount,
      bookmarkCount: result.bookmarkCount,
      sourceOwnerCount: result.sourceOwnerIds.length,
      recommendedAction: result.recommendedAction
    })
    return result
  } catch (error) {
    flowFail('Identity', '盘点登录残留决策', startedAt, error)
    throw error
  }
}

/**
 * Import：每个源桶全部类型 remap 到当前 accountId。
 * 返回字段名保持 importedExcerpts / remappedLocalBookmarks（值为全部源合计）。
 */
export async function importLoginMigration(accountId: string): Promise<{
  importedExcerpts: number
  remappedLocalBookmarks: number
}> {
  const startedAt = flowStart('Identity', '登录残留 Import', { accountId })
  try {
    const { sourceOwnerIds } = await collectResidualSources(accountId)
    let importedExcerpts = 0
    let remappedLocalBookmarks = 0

    for (const ownerId of sourceOwnerIds) {
      const before = await memoryItemRepository.listAllByOwnerId(ownerId, {
        includeDeleted: true
      })
      importedExcerpts += before.filter(item => item.type === 'text_excerpt').length
      remappedLocalBookmarks += before.filter(item => item.type === 'bookmark').length
      await remapOwnerBucket(ownerId, accountId)
    }

    await clearDispositionMeta()
    const importUpdatedAts: string[] = []
    for (const ownerId of sourceOwnerIds) {
      const bucketItems = await memoryItemRepository.listAllByOwnerId(ownerId, {
        includeDeleted: true
      })
      for (const item of bucketItems) {
        importUpdatedAts.push(item.updatedAt)
      }
    }
    await rollbackSyncPushWatermarksAfterImport(importUpdatedAts)
    await patchSyncPrefs({
      mediaRefLastPulledAt: undefined,
      mediaRefLastPushedAt: undefined,
      mediaPushBackoff: undefined,
      mediaPullBackoff: undefined,
      mediaPushDeadLetters: undefined
    })
    void bumpMemoryVaultRevision().catch(error => {
      logger.warn('Identity', '登录残留 Import 后库修订信号更新失败', error)
    })

    flowOk('Identity', '登录残留 Import', startedAt, {
      importedExcerpts,
      remappedLocalBookmarks,
      sourceOwnerCount: sourceOwnerIds.length
    })
    return { importedExcerpts, remappedLocalBookmarks }
  } catch (error) {
    flowFail('Identity', '登录残留 Import', startedAt, error)
    throw error
  }
}

/** 登录迁移 Export 载荷（与 EXPORT_LOCAL_MEMORY 成功体同构 + sourceOwnerIds）。 */
export type LoginMigrationExportPayload = {
  ownerId: string
  items: MemoryItem[]
  memoryNotes: MemoryNoteRecord[]
  memoryNotesMeta: MemoryNotesMeta | null
  sourceOwnerIds: string[]
  /** v2：亲写偏好（各源桶合并）。 */
  preferences: UserPreferenceRecord[]
  /** v2：书签附注 annotation（各源桶合并；仅存活）。 */
  bookmarkNoteAnnotations: BookmarkNoteAnnotation[]
  /** v2：附注时间轴节点（各源桶合并；含墓碑语义）。 */
  noteEntries: NoteEntry[]
  /** v2：画像事实（各源桶合并；过滤纯 invalid 且未进画像）。 */
  portraitFacts: PortraitFactRecord[]
  /** v2：画像墓碑（各源桶合并）。 */
  portraitTombstones: PortraitTombstoneRecord[]
}

/**
 * 多源桶 meta 合并：noteHitCounts 叠加、编译累计相加、游标重置。
 * 无任一源 meta → null；单源原样返回（仅改挂主源 ownerId）。
 */
export function mergeLoginMigrationNotesMeta(input: {
  primaryOwnerId: string
  metas: MemoryNotesMeta[]
  noteCount: number
}): MemoryNotesMeta | null {
  if (input.metas.length === 0) {
    return null
  }
  if (input.metas.length === 1) {
    const only = input.metas[0]!
    return only.ownerId === input.primaryOwnerId ? only : { ...only, ownerId: input.primaryOwnerId }
  }

  const noteHitCounts: Record<string, number> = {}
  const emptyCompileSourceUpdatedAt: Record<string, string> = {}
  let compilePromptTokensTotal = 0
  let compileCompletionTokensTotal = 0
  let compileTotalTokensTotal = 0
  let compileUsageCallCount = 0
  let schemaVersion: number = DREAMING_SCHEMA_VERSION

  for (const meta of input.metas) {
    schemaVersion = Math.max(schemaVersion, meta.schemaVersion)
    for (const [key, count] of Object.entries(meta.noteHitCounts)) {
      noteHitCounts[key] = (noteHitCounts[key] ?? 0) + count
    }
    for (const [sourceId, markedAt] of Object.entries(meta.emptyCompileSourceUpdatedAt)) {
      const existing = emptyCompileSourceUpdatedAt[sourceId]
      if (existing == null || markedAt > existing) {
        emptyCompileSourceUpdatedAt[sourceId] = markedAt
      }
    }
    compilePromptTokensTotal += meta.compilePromptTokensTotal
    compileCompletionTokensTotal += meta.compileCompletionTokensTotal
    compileTotalTokensTotal += meta.compileTotalTokensTotal
    compileUsageCallCount += meta.compileUsageCallCount
  }

  const merged: MemoryNotesMeta = {
    ...createEmptyMemoryNotesMeta(input.primaryOwnerId),
    schemaVersion,
    itemCount: input.noteCount,
    dirty: true,
    // 多源合并后游标无意义，重置以免饿死缺口
    lastDreamRunId: null,
    lastCursor: '',
    lastRunAt: null,
    builtAt: null,
    noteHitCounts,
    emptyCompileSourceUpdatedAt,
    compilePromptTokensTotal,
    compileCompletionTokensTotal,
    compileTotalTokensTotal,
    compileUsageCallCount
  }
  return merged
}

/**
 * Export：全部源桶条目（含软删）+ L3 命题/meta + v2 偏好/画像。
 * 多源时 ownerId=主源（collect 序首位），附 sourceOwnerIds；meta 合并命中与编译累计并重置游标。
 * 导出非终态（用户可「返回选择」）；不清 provenance / remap marker。
 * 页面下载须经 `buildLocalMemoryBackupEnvelope`（与 Backup 同构）。
 */
export async function exportLoginMigrationBackup(
  accountId: string
): Promise<LoginMigrationExportPayload> {
  const startedAt = flowStart('Identity', '登录残留 Export', { accountId })
  try {
    const { sourceOwnerIds } = await collectResidualSources(accountId)
    // 读桶前先回填源桶标注层与时间轴，避免登录残留 Export 漏附注
    await ensureBookmarkNoteAnnotationBackfill(sourceOwnerIds)
    await ensureNoteEntriesBackfill(sourceOwnerIds)
    const items: MemoryItem[] = []
    const memoryNotes: MemoryNoteRecord[] = []
    const metas: MemoryNotesMeta[] = []
    const preferences: UserPreferenceRecord[] = []
    const bookmarkNoteAnnotations: BookmarkNoteAnnotation[] = []
    const noteEntries: NoteEntry[] = []
    const portraitFacts: PortraitFactRecord[] = []
    const portraitTombstones: PortraitTombstoneRecord[] = []

    for (const ownerId of sourceOwnerIds) {
      const bucket = await memoryItemRepository.listAllByOwnerId(ownerId, {
        includeDeleted: true
      })
      items.push(...bucket)

      const noteCount = await memoryNotesRepository.countByOwner(ownerId)
      if (noteCount > 0) {
        const notes = await memoryNotesRepository.listByOwnerUpdated({
          ownerId,
          limit: noteCount
        })
        memoryNotes.push(...notes)
      }

      const meta = await memoryNotesMetaRepository.getMeta(ownerId)
      if (meta != null) {
        metas.push(meta)
      }

      preferences.push(...(await userPreferencesRepository.listByOwner(ownerId)))
      bookmarkNoteAnnotations.push(
        ...(
          await bookmarkNoteAnnotationRepository.listByOwner(ownerId, { includeDeleted: true })
        ).filter(row => !isBookmarkNoteTombstone(row))
      )
      noteEntries.push(
        ...(await noteEntryRepository.listByOwner(ownerId, { includeDeleted: true }))
      )
      const facts = await portraitFactsRepository.listByOwner(ownerId)
      portraitFacts.push(...facts.filter(f => f.inPortrait || f.state !== 'invalid'))
      portraitTombstones.push(...(await portraitTombstonesRepository.listByOwner(ownerId)))
    }

    const primaryOwnerId = sourceOwnerIds[0] ?? accountId
    const memoryNotesMeta = mergeLoginMigrationNotesMeta({
      primaryOwnerId,
      metas,
      noteCount: memoryNotes.length
    })

    const payload: LoginMigrationExportPayload = {
      ownerId: primaryOwnerId,
      items,
      memoryNotes,
      memoryNotesMeta,
      sourceOwnerIds,
      preferences,
      bookmarkNoteAnnotations,
      noteEntries,
      portraitFacts,
      portraitTombstones
    }
    flowOk('Identity', '登录残留 Export', startedAt, {
      ownerId: payload.ownerId,
      itemCount: payload.items.length,
      noteCount: payload.memoryNotes.length,
      hasMeta: payload.memoryNotesMeta != null,
      sourceOwnerCount: payload.sourceOwnerIds.length,
      preferenceCount: preferences.length,
      bookmarkNoteAnnotationCount: bookmarkNoteAnnotations.length,
      noteEntryCount: noteEntries.length,
      portraitFactCount: portraitFacts.length,
      portraitTombstoneCount: portraitTombstones.length
    })
    return payload
  } catch (error) {
    flowFail('Identity', '登录残留 Export', startedAt, error)
    throw error
  }
}

/**
 * Delete：每个源桶硬清空；若删了书签行则失效对齐缓存并重置导入状态。
 */
export async function deleteLoginMigrationExcerpts(accountId: string): Promise<{
  deletedCount: number
}> {
  const startedAt = flowStart('Identity', '登录残留 Delete', { accountId })
  try {
    const { sourceOwnerIds } = await collectResidualSources(accountId)
    let deletedCount = 0
    let deletedBookmarkRows = 0

    for (const ownerId of sourceOwnerIds) {
      const before = await memoryItemRepository.listAllByOwnerId(ownerId, {
        includeDeleted: true
      })
      deletedBookmarkRows += before.filter(item => item.type === 'bookmark').length
      const { clearedItemCount } = await purgeOwnerLocalData(ownerId, {
        clearGlobalPrivacyCaches: false
      })
      deletedCount += clearedItemCount
    }

    if (deletedBookmarkRows > 0) {
      invalidateBookmarkSyncAlignmentCache()
      await resetChromeBookmarkImportAfterLocalClear()
    }

    await clearDispositionMeta()
    void bumpMemoryVaultRevision().catch(error => {
      logger.warn('Identity', '登录残留 Delete 后库修订信号更新失败', error)
    })

    flowOk('Identity', '登录残留 Delete', startedAt, {
      deletedCount,
      deletedBookmarkRows,
      sourceOwnerCount: sourceOwnerIds.length
    })
    return { deletedCount }
  } catch (error) {
    flowFail('Identity', '登录残留 Delete', startedAt, error)
    throw error
  }
}

/**
 * Sync 静默吸收封堵：localProfile 桶 active 摘录==0 时才 remap 到 binding，否则跳过。
 */
export async function remapLocalProfileToAccountIfNoPendingExcerpts(
  localProfileId: string,
  accountId: string
): Promise<{ remapped: boolean; activeExcerptCount: number }> {
  if (localProfileId === accountId) {
    return { remapped: false, activeExcerptCount: 0 }
  }
  const items = await memoryItemRepository.listAllByOwnerId(localProfileId, {
    includeDeleted: false
  })
  const activeExcerptCount = items.filter(item => item.type === 'text_excerpt').length
  if (activeExcerptCount > 0) {
    return { remapped: false, activeExcerptCount }
  }
  await remapOwnerBucket(localProfileId, accountId)
  return { remapped: true, activeExcerptCount: 0 }
}

/**
 * 在已登录前提下盘点门闸（无 binding 则不 pending）。
 * 先清空孤儿壳与无依托 provenance，再同账号回迁自动 remap；
 * 摘录/书签全零不弹窗。
 */
export async function summarizeLoginMigrationForCurrentBinding(): Promise<LoginMigrationSummary> {
  const binding = await getAccountBinding()
  if (!binding) {
    return emptySummary()
  }

  // 空壳孤儿会挡回迁并冒充 0/0 弹窗；盘点前先清（与会话变更串行队列对齐）
  await enqueueAccountSessionMutation(() => sweepPhantomResidualTriggers())

  const marker = await getSignOutRemapMarker()
  if (marker && marker.accountId === binding.accountId) {
    const orphans = await summarizeOrphanOwnerBuckets()
    if (orphans.orphanBucketCount === 0) {
      const profile = await getOrCreateLocalProfile()
      const localActive = await memoryItemRepository.listAllByOwnerId(profile.localProfileId, {
        includeDeleted: false
      })
      const hasNewerExcerpts = localActive.some(
        item => item.type === 'text_excerpt' && item.createdAt > marker.remappedAt
      )
      if (!hasNewerExcerpts) {
        const startedAt = flowStart('Identity', '同账号回迁自动恢复', {
          accountId: binding.accountId
        })
        try {
          await remapOwnerBucket(profile.localProfileId, binding.accountId)
          await clearSignOutRemapMarker()
          flowOk('Identity', '同账号回迁自动恢复', startedAt, {
            fromOwnerId: profile.localProfileId,
            toOwnerId: binding.accountId
          })
          return emptySummary()
        } catch (error) {
          flowFail('Identity', '同账号回迁自动恢复', startedAt, error)
          throw error
        }
      }
    }
  }

  return summarizeLoginMigration(binding.accountId)
}

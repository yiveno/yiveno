/**
 * owner 桶迁移编排：memory_items + 不可重建资产 + L3 命题层 + 可重建表旧桶清扫。
 * 调用方禁止再直接调 memoryItemRepository.remapOwnerId*。
 */

import type { SupportedMemoryItemType } from '@/core/memory/memory-item-type'
import { behaviorStatsRepository } from '@/infrastructure/indexeddb/behavior-stats-repository'
import { dreamingDuplicateGroupRepository } from '@/infrastructure/indexeddb/dreaming-duplicate-group-repository'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'
import { memoryLinkStatusRepository } from '@/infrastructure/indexeddb/memory-link-status-repository'
import { memoryNoteEmbeddingRepository } from '@/infrastructure/indexeddb/memory-note-embedding-repository'
import { memoryNotesMetaRepository } from '@/infrastructure/indexeddb/memory-notes-meta-repository'
import { memoryNotesRepository } from '@/infrastructure/indexeddb/memory-notes-repository'
import { memoryMediaRepository } from '@/infrastructure/indexeddb/memory-media-repository'
import { pagePreviewRepository } from '@/infrastructure/indexeddb/page-preview-repository'
import { portraitFactsRepository } from '@/infrastructure/indexeddb/portrait-facts-repository'
import { portraitTombstonesRepository } from '@/infrastructure/indexeddb/portrait-tombstones-repository'
import { regionPreviewRepository } from '@/infrastructure/indexeddb/region-preview-repository'
import { bookmarkNoteAnnotationRepository } from '@/infrastructure/indexeddb/bookmark-note-annotation-repository'
import { noteEntryRepository } from '@/infrastructure/indexeddb/note-entry-repository'
import { userPreferencesRepository } from '@/infrastructure/indexeddb/user-preferences-repository'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'

export type RemapOwnerBucketOptions = {
  /**
   * 缺省 = 全量（条目 + 四表资产 + L3 + 可重建清扫）。
   * 仅 `bookmark`：只迁书签条目及其命题/向量；不迁 behavior_stats / 裁剪图 / 页预览 / 画像 /
   * meta / duplicate-groups / link_status（opt-in 删摘录路径：剩余由后续 purge 清掉）。
   */
  memoryItemType?: SupportedMemoryItemType
}

export type RemapOwnerBucketResult = {
  /** 迁出的 memory_items 条数 */
  remappedItems: number
  /** 裁剪图改写行数（全量时） */
  remappedRegionPreviews: number
  /** 画像事实改写行数（全量时） */
  remappedPortraitFacts: number
  /** 页预览改写行数（全量时） */
  remappedPagePreviews: number
  /** 行为统计改写行数（全量时） */
  remappedBehaviorStats: number
  /** 命题改写行数 */
  remappedMemoryNotes: number
  /** dreaming meta 是否已合并写入目标（0/1；仅全量） */
  remappedMemoryNotesMeta: number
  /** 命题向量改写行数 */
  remappedMemoryNoteEmbeddings: number
  /** 旧桶 duplicate-groups 清除行数（仅全量） */
  clearedDreamingDuplicateGroups: number
  /** 旧桶 link_status 清除行数（仅全量） */
  clearedMemoryLinkStatus: number
  /** 媒体 refs 改写行数（仅全量；书签-only 路径媒体随摘录留给 purge） */
  remappedMediaRefs: number
  /** 媒体 blobs 改写行数（仅全量） */
  remappedMediaBlobs: number
  /** 亲写偏好改写行数（仅全量；含墓碑随迁） */
  remappedUserPreferences: number
  /** 书签附注 annotation 改写行数（仅全量；含墓碑随迁） */
  remappedBookmarkNoteAnnotations: number
  /** 附注时间轴节点改写行数（仅全量；含墓碑随迁） */
  remappedNoteEntries: number
}

function emptyResult(): RemapOwnerBucketResult {
  return {
    remappedItems: 0,
    remappedRegionPreviews: 0,
    remappedPortraitFacts: 0,
    remappedPagePreviews: 0,
    remappedBehaviorStats: 0,
    remappedMemoryNotes: 0,
    remappedMemoryNotesMeta: 0,
    remappedMemoryNoteEmbeddings: 0,
    clearedDreamingDuplicateGroups: 0,
    clearedMemoryLinkStatus: 0,
    remappedMediaRefs: 0,
    remappedMediaBlobs: 0,
    remappedUserPreferences: 0,
    remappedBookmarkNoteAnnotations: 0,
    remappedNoteEntries: 0
  }
}

/**
 * 将 fromOwnerId 桶 remap 到 toOwnerId（含不可重建资产与 L3）。
 * 全量：条目 + region / portrait / page / behavior + notes / meta / embeddings + 清可重建旧桶；
 * 仅 bookmark：书签条目 + 对应命题/向量（itemIds 过滤）。
 */
export async function remapOwnerBucket(
  fromOwnerId: string,
  toOwnerId: string,
  options: RemapOwnerBucketOptions = {}
): Promise<RemapOwnerBucketResult> {
  if (fromOwnerId === toOwnerId) {
    return emptyResult()
  }

  const memoryItemType = options.memoryItemType
  const fullAssetRemap = memoryItemType == null
  const startedAt = flowStart('Identity', 'remapOwnerBucket', {
    fromOwnerId,
    toOwnerId,
    memoryItemType: memoryItemType ?? 'all',
    fullAssetRemap
  })

  try {
    // byType：先收集将迁条目 id，供命题/向量过滤（防误迁摘录命题）
    let itemIdsFilter: ReadonlySet<string> | undefined
    if (memoryItemType != null) {
      const fromItems = await memoryItemRepository.listAllByOwnerId(fromOwnerId, {
        includeDeleted: true
      })
      itemIdsFilter = new Set(
        fromItems.filter(item => item.type === memoryItemType).map(item => item.id)
      )
    }

    if (!fullAssetRemap && memoryItemType != null) {
      const remappedItems = await memoryItemRepository.remapOwnerIdByType(
        fromOwnerId,
        toOwnerId,
        memoryItemType
      )
      const noteRemapOptions = itemIdsFilter != null ? { itemIds: itemIdsFilter } : {}
      const remappedMemoryNotes = await memoryNotesRepository.remapOwnerId(
        fromOwnerId,
        toOwnerId,
        noteRemapOptions
      )
      const remappedMemoryNoteEmbeddings = await memoryNoteEmbeddingRepository.remapOwnerId(
        fromOwnerId,
        toOwnerId,
        noteRemapOptions
      )
      const result: RemapOwnerBucketResult = {
        ...emptyResult(),
        remappedItems,
        remappedMemoryNotes,
        remappedMemoryNoteEmbeddings
      }
      flowOk('Identity', 'remapOwnerBucket', startedAt, {
        ...result,
        mode: 'items_and_notes_filtered'
      })
      return result
    }

    // 全量顺序：亲写偏好先迁（额度错 fail-fast 且零资产半迁）→ 旁路资产 → memory_items 最后
    // 避免偏好超限后条目已迁、门闸 collectResidualSources 只看 items 误判 pending=false
    const remappedUserPreferences = await userPreferencesRepository.remapOwnerId(
      fromOwnerId,
      toOwnerId
    )
    const remappedRegionPreviews = await regionPreviewRepository.remapOwnerId(
      fromOwnerId,
      toOwnerId
    )
    const remappedPortraitFacts = await portraitFactsRepository.remapOwnerId(fromOwnerId, toOwnerId)
    await portraitTombstonesRepository.remapOwnerId(fromOwnerId, toOwnerId)
    const remappedPagePreviews = await pagePreviewRepository.remapOwnerId(fromOwnerId, toOwnerId)
    const remappedBehaviorStats = await behaviorStatsRepository.remapOwnerId(fromOwnerId, toOwnerId)
    const remappedBookmarkNoteAnnotations = await bookmarkNoteAnnotationRepository.remapOwnerId(
      fromOwnerId,
      toOwnerId
    )
    const remappedNoteEntries = await noteEntryRepository.remapOwnerId(fromOwnerId, toOwnerId)
    const remappedMedia = await memoryMediaRepository.remapOwnerId(fromOwnerId, toOwnerId)
    const remappedMemoryNotes = await memoryNotesRepository.remapOwnerId(fromOwnerId, toOwnerId)
    const remappedMemoryNotesMeta = await memoryNotesMetaRepository.remapOwnerId(
      fromOwnerId,
      toOwnerId
    )
    const remappedMemoryNoteEmbeddings = await memoryNoteEmbeddingRepository.remapOwnerId(
      fromOwnerId,
      toOwnerId
    )
    // memory_items 最后：偏好/媒体失败时条目仍在旧桶，门闸可重试
    const remappedItems = await memoryItemRepository.remapOwnerId(fromOwnerId, toOwnerId)

    const clearedDreamingDuplicateGroups =
      await dreamingDuplicateGroupRepository.clearOwnerGroups(fromOwnerId)
    const clearedMemoryLinkStatus = await memoryLinkStatusRepository.clearOwner(fromOwnerId)

    const result: RemapOwnerBucketResult = {
      remappedItems,
      remappedRegionPreviews,
      remappedPortraitFacts,
      remappedPagePreviews,
      remappedBehaviorStats,
      remappedMemoryNotes,
      remappedMemoryNotesMeta,
      remappedMemoryNoteEmbeddings,
      clearedDreamingDuplicateGroups,
      clearedMemoryLinkStatus,
      remappedMediaRefs: remappedMedia.remappedRefs,
      remappedMediaBlobs: remappedMedia.remappedBlobs,
      remappedUserPreferences,
      remappedBookmarkNoteAnnotations,
      remappedNoteEntries
    }
    flowOk('Identity', 'remapOwnerBucket', startedAt, {
      ...result,
      mode: 'full'
    })
    return result
  } catch (error) {
    flowFail('Identity', 'remapOwnerBucket', startedAt, error)
    throw error
  }
}

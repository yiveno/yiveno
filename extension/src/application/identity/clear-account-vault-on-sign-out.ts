/**
 * 退出 / 被挤掉退登：处理本机账号桶 Memory。
 * 默认（G1-a）：摘录 + 书签全部回迁到 localProfileId，不删。
 * opt-in `deleteLocalExcerpts`：旧口径 A——仅书签回迁，删除账号桶摘录等。
 *
 * 偏好 / 附注墓碑：回迁前硬清账号桶墓碑，只迁存活行——禁止跨号静默吸收墓碑
 *（账号 B 登录后 remap localProfile 时用 A 的墓碑 LWW 删 B 云端/本机）。
 * 同账号再登：云端墓碑仍可由 sync 拉回；本机存活偏好经 signOutRemapMarker 恢复。
 */

import { remapOwnerBucket } from '@/application/identity/owner-bucket-migration-service'
import { purgeOwnerLocalData } from '@/application/identity/purge-owner-local-data'
import { getOrCreateLocalProfile } from '@/infrastructure/identity/local-profile-service'
import { writeSignOutRemapMarker } from '@/infrastructure/identity/residual-provenance-service'
import { bookmarkNoteAnnotationRepository } from '@/infrastructure/indexeddb/bookmark-note-annotation-repository'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'
import { noteEntryRepository } from '@/infrastructure/indexeddb/note-entry-repository'
import { userPreferencesRepository } from '@/infrastructure/indexeddb/user-preferences-repository'
import { isUserPreferenceTombstone } from '@/core/preferences/user-preference'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'

/** 硬清账号桶偏好墓碑，只保留存活行供后续 remap。 */
async function hardDeletePreferenceTombstones(accountId: string): Promise<number> {
  const rows = await userPreferencesRepository.listByOwner(accountId, { includeDeleted: true })
  let deleted = 0
  for (const row of rows) {
    if (isUserPreferenceTombstone(row)) {
      await userPreferencesRepository.hardDeleteById(row.id)
      deleted += 1
    }
  }
  return deleted
}

/** 硬清账号桶附注墓碑，只保留存活附注供后续 remap（与偏好同口径）。 */
async function hardDeleteBookmarkNoteTombstones(accountId: string): Promise<number> {
  return bookmarkNoteAnnotationRepository.hardDeleteTombstonesByOwner(accountId)
}

/** 硬清账号桶时间轴墓碑，只保留存活节点供后续 remap。 */
async function hardDeleteNoteEntryTombstones(accountId: string): Promise<number> {
  return noteEntryRepository.hardDeleteTombstonesByOwner(accountId)
}

export interface RemapAccountVaultToLocalOptions {
  /**
   * true = 旧口径 A：删账号桶摘录（书签仍回迁）；
   * false / 缺省 = 全量回迁到 localProfileId，不删。
   */
  deleteLocalExcerpts?: boolean
}

export interface RemapAccountVaultToLocalResult {
  /** 删除的账号桶条数（仅 deleteLocalExcerpts 时非 0） */
  clearedCount: number
  /** 迁回本地档的书签条数 */
  remappedBookmarks: number
  /** 迁回本地档的摘录等非书签条数（全量回迁时） */
  remappedExcerpts: number
}

/**
 * 将 `accountId` 桶回迁到本机 `localProfileId`（可复用：主动退出 / invalid 退登 / 后续 device token）。
 * @returns 删除条数与回迁条数；id 相同则为全 0
 */
export async function remapAccountVaultToLocalProfile(
  accountId: string,
  options: RemapAccountVaultToLocalOptions = {}
): Promise<RemapAccountVaultToLocalResult> {
  const deleteLocalExcerpts = options.deleteLocalExcerpts === true
  const startedAt = flowStart('Identity', '账号桶回迁本地档', {
    accountId,
    deleteLocalExcerpts
  })
  try {
    const profile = await getOrCreateLocalProfile()
    if (profile.localProfileId === accountId) {
      flowOk('Identity', '账号桶回迁本地档', startedAt, {
        clearedCount: 0,
        remappedBookmarks: 0,
        remappedExcerpts: 0,
        reason: 'same_id'
      })
      return { clearedCount: 0, remappedBookmarks: 0, remappedExcerpts: 0 }
    }

    if (deleteLocalExcerpts) {
      // 旧口径 A：书签回迁，其余从本机删除（资产表不随书签迁，留给 purge）
      const remapped = await remapOwnerBucket(accountId, profile.localProfileId, {
        memoryItemType: 'bookmark'
      })
      const remappedBookmarks = remapped.remappedItems
      // 无论 memory_items 是否已空，均 purge（清偏好/墓碑等残留）
      const purged = await purgeOwnerLocalData(accountId, {
        clearGlobalPrivacyCaches: false
      })
      const clearedCount = purged.clearedItemCount
      await writeSignOutRemapMarker(accountId)
      flowOk('Identity', '账号桶回迁本地档', startedAt, {
        clearedCount,
        remappedBookmarks,
        remappedExcerpts: 0,
        mode: 'delete_excerpts',
        fromOwnerId: accountId,
        toOwnerId: profile.localProfileId
      })
      return { clearedCount, remappedBookmarks, remappedExcerpts: 0 }
    }

    // 默认：全量回迁；偏好/附注只迁存活，墓碑硬清（防跨号静默吸收）
    await hardDeletePreferenceTombstones(accountId)
    await hardDeleteBookmarkNoteTombstones(accountId)
    await hardDeleteNoteEntryTombstones(accountId)
    const before = await memoryItemRepository.listAllByOwnerId(accountId, {
      includeDeleted: true
    })
    const remappedBookmarks = before.filter(item => item.type === 'bookmark').length
    const remappedExcerpts = before.length - remappedBookmarks
    await remapOwnerBucket(accountId, profile.localProfileId)
    await writeSignOutRemapMarker(accountId)
    flowOk('Identity', '账号桶回迁本地档', startedAt, {
      clearedCount: 0,
      remappedBookmarks,
      remappedExcerpts,
      mode: 'remap_all',
      fromOwnerId: accountId,
      toOwnerId: profile.localProfileId
    })
    return { clearedCount: 0, remappedBookmarks, remappedExcerpts }
  } catch (error) {
    flowFail('Identity', '账号桶回迁本地档', startedAt, error)
    throw error
  }
}

/**
 * 退出路径入口：默认全量回迁；`deleteLocalExcerpts: true` 走旧口径 A。
 * 实现委托 {@link remapAccountVaultToLocalProfile}，便于 E1' 等复用同一 helper。
 */
export async function clearAccountVaultOnSignOut(
  accountId: string,
  options: RemapAccountVaultToLocalOptions = {}
): Promise<RemapAccountVaultToLocalResult> {
  return remapAccountVaultToLocalProfile(accountId, options)
}

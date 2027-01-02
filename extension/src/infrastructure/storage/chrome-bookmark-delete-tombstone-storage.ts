import {
  CHROME_BOOKMARK_TOMBSTONE_STORAGE_KEY,
  ChromeBookmarkDeleteTombstoneStateSchema,
  type ChromeBookmarkDeleteTombstoneState
} from '@/core/memory/chrome-bookmark-delete-tombstone'
import { getCurrentOwnerId } from '@/infrastructure/identity/local-profile-service'
import {
  readChromeStorageLocal,
  removeChromeStorageLocal,
  writeChromeStorageLocal
} from '@/infrastructure/storage/chrome-storage-local'

function emptyState(): ChromeBookmarkDeleteTombstoneState {
  return { byOwner: {} }
}

/** 读原始状态；损坏或缺省 → 空。 */
async function readRawState(): Promise<ChromeBookmarkDeleteTombstoneState> {
  const state = await readChromeStorageLocal(
    CHROME_BOOKMARK_TOMBSTONE_STORAGE_KEY,
    ChromeBookmarkDeleteTombstoneStateSchema
  )
  return state ?? emptyState()
}

/**
 * 解析指定 owner 的墓碑 id 集；若仅有旧扁平字段则迁入该 owner（写回）。
 */
async function resolveOwnerIds(
  ownerId: string,
  options?: { persistMigration?: boolean }
): Promise<{ ids: Set<string>; state: ChromeBookmarkDeleteTombstoneState; migrated: boolean }> {
  const state = await readRawState()
  const byOwner: Record<string, string[]> = { ...(state.byOwner ?? {}) }
  let migrated = false

  if (Object.keys(byOwner).length === 0 && (state.chromeBookmarkIds?.length ?? 0) > 0) {
    byOwner[ownerId] = [...(state.chromeBookmarkIds ?? [])]
    migrated = true
    if (options?.persistMigration !== false) {
      const next: ChromeBookmarkDeleteTombstoneState = { byOwner }
      await writeChromeStorageLocal(CHROME_BOOKMARK_TOMBSTONE_STORAGE_KEY, next)
    }
  }

  return {
    ids: new Set(byOwner[ownerId] ?? []),
    state: {
      byOwner,
      ...(state.chromeBookmarkIds ? { chromeBookmarkIds: state.chromeBookmarkIds } : {})
    },
    migrated
  }
}

/** 读取当前（或指定）owner 的墓碑集合；损坏或缺省时返回空集。 */
export async function readChromeBookmarkDeleteTombstoneIds(
  ownerId?: string
): Promise<ReadonlySet<string>> {
  const resolvedOwnerId = ownerId ?? (await getCurrentOwnerId())
  const { ids } = await resolveOwnerIds(resolvedOwnerId)
  return ids
}

/** 将多个 chromeBookmarkId 批量记入当前（或指定）owner 墓碑（单次 chrome.storage RMW，幂等）。 */
export async function addChromeBookmarkDeleteTombstones(
  chromeBookmarkIds: readonly string[],
  ownerId?: string
): Promise<void> {
  const uniqueIds = [...new Set(chromeBookmarkIds.map(id => id.trim()).filter(Boolean))]
  if (uniqueIds.length === 0) {
    return
  }
  const resolvedOwnerId = ownerId ?? (await getCurrentOwnerId())
  const { ids, state, migrated } = await resolveOwnerIds(resolvedOwnerId, {
    persistMigration: false
  })
  const toAdd = uniqueIds.filter(id => !ids.has(id))
  if (toAdd.length === 0 && !migrated) {
    return
  }
  const byOwner: Record<string, string[]> = { ...(state.byOwner ?? {}) }
  byOwner[resolvedOwnerId] = [...ids, ...toAdd]
  const next: ChromeBookmarkDeleteTombstoneState = { byOwner }
  await writeChromeStorageLocal(CHROME_BOOKMARK_TOMBSTONE_STORAGE_KEY, next)
}

/** 将单个 chromeBookmarkId 记入当前（或指定）owner 墓碑（幂等）。 */
export async function addChromeBookmarkDeleteTombstone(
  chromeBookmarkId: string,
  ownerId?: string
): Promise<void> {
  await addChromeBookmarkDeleteTombstones([chromeBookmarkId], ownerId)
}

/**
 * 清空墓碑。
 * - 传入 ownerId：只清该 owner 桶（桶空且无其它 owner 时删 key）
 * - 不传：清当前 owner
 * - `ownerId: '*'`：整 key 删除（清本地全量 / 测试）
 */
export async function clearChromeBookmarkDeleteTombstones(ownerId?: string | '*'): Promise<void> {
  if (ownerId === '*') {
    await removeChromeStorageLocal(CHROME_BOOKMARK_TOMBSTONE_STORAGE_KEY)
    return
  }
  const resolvedOwnerId = ownerId ?? (await getCurrentOwnerId())
  const state = await readRawState()
  const byOwner: Record<string, string[]> = { ...(state.byOwner ?? {}) }

  // 旧扁平且尚未迁入：整 key 清（与历史「清本地丢墓碑」一致）
  if (Object.keys(byOwner).length === 0 && (state.chromeBookmarkIds?.length ?? 0) > 0) {
    await removeChromeStorageLocal(CHROME_BOOKMARK_TOMBSTONE_STORAGE_KEY)
    return
  }

  delete byOwner[resolvedOwnerId]
  if (Object.keys(byOwner).length === 0) {
    await removeChromeStorageLocal(CHROME_BOOKMARK_TOMBSTONE_STORAGE_KEY)
    return
  }
  await writeChromeStorageLocal(CHROME_BOOKMARK_TOMBSTONE_STORAGE_KEY, { byOwner })
}

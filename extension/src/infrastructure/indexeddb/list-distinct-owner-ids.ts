/**
 * 只读枚举 IDB store 中出现过的 ownerId（孤儿盘点共用）。
 * keyPath 即 ownerId 的表用 getAllKeys；否则扫行取 ownerId 字段。
 */

import { indexedDBManager, requestToPromise } from '@/infrastructure/indexeddb/manager'

/** 从对象行提取非空 ownerId。 */
function ownerIdFromRaw(raw: unknown): string | null {
  if (!raw || typeof raw !== 'object') {
    return null
  }
  const ownerId = (raw as { ownerId?: unknown }).ownerId
  return typeof ownerId === 'string' && ownerId.length > 0 ? ownerId : null
}

/**
 * 枚举 store 内 distinct ownerId。
 * @param keyPathIsOwnerId true = 主键即 ownerId（meta 类表）
 */
export async function listDistinctOwnerIdsFromStore(
  storeName: string,
  options: { keyPathIsOwnerId?: boolean } = {}
): Promise<string[]> {
  return indexedDBManager.withTransaction(storeName, 'readonly', async transaction => {
    const store = transaction.objectStore(storeName)
    const owners = new Set<string>()

    if (options.keyPathIsOwnerId === true) {
      const keys = await requestToPromise(store.getAllKeys())
      for (const key of Array.isArray(keys) ? keys : []) {
        if (typeof key === 'string' && key.length > 0) {
          owners.add(key)
        }
      }
      return [...owners]
    }

    const rawList = await requestToPromise(store.getAll())
    for (const raw of Array.isArray(rawList) ? rawList : []) {
      const ownerId = ownerIdFromRaw(raw)
      if (ownerId) {
        owners.add(ownerId)
      }
    }
    return [...owners]
  })
}

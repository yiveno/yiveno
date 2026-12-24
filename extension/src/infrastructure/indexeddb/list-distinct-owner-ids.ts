/**
 * 只读枚举 IDB store 中出现过的 ownerId（孤儿盘点共用）。
 * keyPath 即 ownerId 的表用 getAllKeys；否则游标扫行取 ownerId——禁止 getAll 物化全表（含 blob 行 OOM）。
 */

import { normalizeOwnerBucketId } from '@/core/identity/owner-bucket-id'
import { indexedDBManager, requestToPromise } from '@/infrastructure/indexeddb/manager'

/** 从对象行提取非空 ownerId。 */
function ownerIdFromRaw(raw: unknown): string | null {
  if (!raw || typeof raw !== 'object') {
    return null
  }
  const ownerId = (raw as { ownerId?: unknown }).ownerId
  return typeof ownerId === 'string' && ownerId.length > 0 ? normalizeOwnerBucketId(ownerId) : null
}

/** 复合主键 [ownerId, …] 或 ``owner\0…`` 字符串主键 → 规范 UUID。 */
function ownerIdFromPrimaryKey(key: IDBValidKey): string | null {
  if (typeof key === 'string' && key.length > 0) {
    return normalizeOwnerBucketId(key)
  }
  if (Array.isArray(key) && typeof key[0] === 'string' && key[0].length > 0) {
    return normalizeOwnerBucketId(key[0])
  }
  return null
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
          const ownerId = normalizeOwnerBucketId(key)
          if (ownerId) {
            owners.add(ownerId)
          }
        }
      }
      return [...owners]
    }

    await new Promise<void>((resolve, reject) => {
      const request = store.openCursor()
      request.onsuccess = () => {
        const cursor = request.result
        if (!cursor) {
          resolve()
          return
        }
        const fromKey = ownerIdFromPrimaryKey(cursor.primaryKey)
        const fromValue = ownerIdFromRaw(cursor.value)
        const ownerId = fromKey ?? fromValue
        if (ownerId) {
          owners.add(ownerId)
        }
        cursor.continue()
      }
      request.onerror = () =>
        reject(request.error ?? new Error(`枚举 ${storeName} ownerId 游标失败`))
    })

    return [...owners]
  })
}

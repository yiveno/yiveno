/**
 * 书签对齐缓存的零依赖叶状态（避免 schedule-async-memory-embedding ↔ alignment-cache 成环）。
 * 有业务语义的 get 仍在 `bookmark-sync-alignment-cache.ts`；本文件只持有变量与失效。
 * 刻意零 import：类型由调用方约束，避免再拉 repository / service。
 */

type CachedAlignmentEntry = {
  /** 写入时的会话代际 */
  epoch: number
  /** 写入时的账号 owner；未登录为 null */
  ownerId: string | null
  alignment: unknown
}

let cachedAlignment: CachedAlignmentEntry | null = null

/** 读取当前内存缓存（供 get 路径命中）。 */
export function getCachedBookmarkSyncAlignment(): unknown {
  return cachedAlignment?.alignment ?? null
}

/** 读取缓存元数据（epoch / owner），供 get 路径校验。 */
export function getCachedBookmarkSyncAlignmentMeta(): {
  epoch: number
  ownerId: string | null
} | null {
  if (!cachedAlignment) {
    return null
  }
  return { epoch: cachedAlignment.epoch, ownerId: cachedAlignment.ownerId }
}

/** 写入内存缓存（供 get 路径重建后落库；须带 epoch + ownerId）。 */
export function setCachedBookmarkSyncAlignment(
  alignment: unknown,
  meta: { epoch: number; ownerId: string | null }
): void {
  cachedAlignment = {
    epoch: meta.epoch,
    ownerId: meta.ownerId,
    alignment
  }
}

/** 书签 Memory 变更后失效缓存（导入、补注、同步 upsert、配额驱逐等）。 */
export function invalidateBookmarkSyncAlignmentCache(): void {
  cachedAlignment = null
}

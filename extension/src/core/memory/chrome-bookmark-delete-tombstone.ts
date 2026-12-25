import { z } from 'zod'

/** 用户从 Yiveno 删除的书签 chromeBookmarkId 集合（本地-only；防同步复活）。 */
export const CHROME_BOOKMARK_TOMBSTONE_STORAGE_KEY = 'yiveno:chrome_bookmark_tombstones' as const

/**
 * 墓碑状态：按 owner 分桶。
 * 兼容旧扁平 `chromeBookmarkIds`（读时迁入当前 owner）。
 */
export const ChromeBookmarkDeleteTombstoneStateSchema = z.object({
  /** @deprecated 安装级扁平集；仅迁移用 */
  chromeBookmarkIds: z.array(z.string().min(1)).optional(),
  /** ownerId → 已删 chromeBookmarkId 列表 */
  byOwner: z.record(z.string().min(1), z.array(z.string().min(1))).optional()
})

export type ChromeBookmarkDeleteTombstoneState = z.infer<
  typeof ChromeBookmarkDeleteTombstoneStateSchema
>

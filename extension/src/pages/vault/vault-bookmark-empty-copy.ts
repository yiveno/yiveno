/**
 * 金库书签 tab 空态分态：
 * - 开关实证关 → 空态文案（开关在顶部同步胶囊，不在空态重复）
 * - 导入中且空 → 树骨架
 * - 导入失败且空 → 失败可重试
 * - 未知 / 已开仍空 → 纯事实
 */

/** 书签空态文案面（开关未知/开 vs 关）。 */
export type VaultBookmarkEmptyCopyKind =
  | 'fact' // 未知或已开仍空：纯事实
  | 'sync_off' // 开关实证为关：空态提示开启

/** 书签 tab 空相关表面（含导入中/失败）。 */
export type VaultBookmarkTabEmptySurfaceKind =
  | 'sync_off' // 关：空态 + 顶部同步胶囊
  | 'importing' // 导入中：树骨架
  | 'sync_on_empty' // 开仍空：纯事实
  | 'import_failed' // 失败：空态 + 错误可重试

/**
 * 由 chromeBookmarkSyncEnabled 派生文案面。
 * `null` = 尚未读到开关 → 不预设，走事实面。
 */
export function resolveVaultBookmarkEmptyCopyKind(
  chromeBookmarkSyncEnabled: boolean | null
): VaultBookmarkEmptyCopyKind {
  if (chromeBookmarkSyncEnabled === false) {
    return 'sync_off'
  }
  return 'fact'
}

/**
 * 书签 tab 空相关四态（契约测 / UI 分流）。
 * 导入中/失败优先于开关文案面（与 Vault importSurface 口径一致）。
 */
export function resolveVaultBookmarkTabEmptySurface(input: {
  chromeBookmarkSyncEnabled: boolean | null
  /** 导入状态；未知/无 → 不按导入中/失败判 */
  importStatus: 'pending' | 'running' | 'completed' | 'failed' | null | undefined
  /** 当前树叶子数（空才走空态面） */
  bookmarkCount: number
}): VaultBookmarkTabEmptySurfaceKind {
  const empty = input.bookmarkCount <= 0
  if (!empty) {
    // 非空不属空态面；调用方不应依赖。兜底按已开事实。
    return 'sync_on_empty'
  }
  if (input.importStatus === 'pending' || input.importStatus === 'running') {
    return 'importing'
  }
  if (input.importStatus === 'failed') {
    return 'import_failed'
  }
  if (input.chromeBookmarkSyncEnabled === false) {
    return 'sync_off'
  }
  return 'sync_on_empty'
}

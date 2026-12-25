/**
 * 存量摘录媒体盘点缓存的 session storage key（无副作用）。
 * UI 只听 key 时从此导入；勿从带读写逻辑的 storage 模块静态拉整文件。
 */

export const EXCERPT_MEDIA_REPAIR_INVENTORY_CACHE_KEY =
  'yiveno.excerptMediaRepairInventoryCache' as const

/**
 * pending_vault_purge 整桶硬清表分类登记（与 purgeOwnerLocalData 步骤对齐）。
 * 核心资产：脏标后新写须被活动探测 / 写入摘除覆盖；可重建与系统态不进活动探测。
 */

export type OwnerBucketPurgeTableCategory = 'core_asset' | 'rebuildable' | 'system_state'

export type OwnerBucketPurgeTableEntry = {
  /** 表逻辑名（与产品/汇报口径一致） */
  tableId: string
  /** purgeOwnerLocalData 的 runPurgeStep 第一步 id；memory_items 对应 replace_owner_items */
  purgeStepId: string
  category: OwnerBucketPurgeTableCategory
}

/**
 * 18 张 owner 桶表正本。增删 purge 步骤时须同步本表，并由登记一致性测试兜住。
 */
export const OWNER_BUCKET_PURGE_TABLE_REGISTRY: readonly OwnerBucketPurgeTableEntry[] = [
  { tableId: 'memory_items', purgeStepId: 'replace_owner_items', category: 'core_asset' },
  { tableId: 'keyword_index', purgeStepId: 'keyword_index', category: 'rebuildable' },
  { tableId: 'memory_notes', purgeStepId: 'memory_notes', category: 'core_asset' },
  {
    tableId: 'memory_note_embeddings',
    purgeStepId: 'memory_note_embeddings',
    category: 'rebuildable'
  },
  { tableId: 'memory_notes_meta', purgeStepId: 'memory_notes_meta', category: 'rebuildable' },
  {
    tableId: 'dreaming_duplicate_groups',
    purgeStepId: 'dreaming_duplicate_groups',
    category: 'rebuildable'
  },
  { tableId: 'memory_link_status', purgeStepId: 'memory_link_status', category: 'rebuildable' },
  { tableId: 'page_previews', purgeStepId: 'page_previews', category: 'rebuildable' },
  { tableId: 'region_previews', purgeStepId: 'region_previews', category: 'rebuildable' },
  { tableId: 'memory_media', purgeStepId: 'memory_media', category: 'core_asset' },
  { tableId: 'portrait_facts', purgeStepId: 'portrait_facts', category: 'core_asset' },
  { tableId: 'portrait_tombstones', purgeStepId: 'portrait_tombstones', category: 'system_state' },
  { tableId: 'user_preferences', purgeStepId: 'user_preferences', category: 'core_asset' },
  {
    tableId: 'bookmark_note_annotations',
    purgeStepId: 'bookmark_note_annotations',
    category: 'core_asset'
  },
  { tableId: 'note_entries', purgeStepId: 'note_entries', category: 'core_asset' },
  {
    tableId: 'portrait_suppressions',
    purgeStepId: 'portrait_suppressions',
    category: 'system_state'
  },
  { tableId: 'excerpt_dedupe_meta', purgeStepId: 'excerpt_dedupe_meta', category: 'rebuildable' },
  { tableId: 'behavior_stats', purgeStepId: 'behavior_stats', category: 'system_state' }
] as const

/** 核心资产表 id（活动探测 + 写入摘除覆盖面）。 */
export const OWNER_BUCKET_CORE_ASSET_TABLE_IDS: readonly string[] =
  OWNER_BUCKET_PURGE_TABLE_REGISTRY.filter(entry => entry.category === 'core_asset').map(
    entry => entry.tableId
  )

/** 登记表全部 tableId。 */
export function listOwnerBucketPurgeTableIds(): string[] {
  return OWNER_BUCKET_PURGE_TABLE_REGISTRY.map(entry => entry.tableId)
}

/** 登记表全部 purgeStepId（供与源码扫描对齐）。 */
export function listOwnerBucketPurgeStepIds(): string[] {
  return OWNER_BUCKET_PURGE_TABLE_REGISTRY.map(entry => entry.purgeStepId)
}

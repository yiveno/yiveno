/** Yiveno Memory DB 常量。 */
export const MEMORY_DATABASE_NAME = 'YivenoMemoryDB' as const

/**
 * v19：`memory_items` 新增 4 个活条目稀疏索引（`by_owner_active_updated` / `by_owner_type_active_updated` /
 * `by_owner_active_saved_at` / `by_owner_type_active_saved_at`）与 `active_index_backfill_meta`
 * 完成标记表（build-only + contains guard；upgrade 仅建索引不扫表，ADR-022；软删墓碑缺省索引键不入索引）。
 * v18：`memory_items` 新增 `by_owner_saved_at` / `by_owner_type_saved_at` 索引与 `saved_at_backfill_meta`
 * 完成标记表（build-only + contains guard；upgrade 仅建索引不扫表，ADR-022；存量应用层分批幂等回填）。
 * v17：附注时间轴 `note_entries`（按节点 id；云同步 asset `noteEntries`；Backup 含；
 * 升级只建表与索引，存量 clues.note / bookmark annotation 由应用层幂等回填，不在 upgrade 扫 memory_items）。
 * v16：书签附注真相源 `bookmark_note_annotations`（按 owner+urlKey；云同步 asset；Backup 含；
 * 升级建表后由应用层从书签 clues.note 幂等回填，不在 upgrade 事务扫 memory_items）。
 * v15：摘录媒体旁路三表 `memory_media_blobs` / `memory_item_media_refs` / `memory_media_meta`
 * （本地-only；不进 MemoryItem payload / 云同步；Backup 不含；升级只建表不扫 `memory_items`）。
 * v14：画像了解墓碑 `portrait_tombstones`（本地-only；Backup v2 可选含；旧 chrome.storage 抑制迁入）。
 * v13：亲写偏好 `user_preferences`（本地-only；不上云；Backup v2 可选含）。
 * v12：预览 LRU 聚合 meta + LRU 复合索引；摘录去重 `dedupeSourceKey` 索引 + meta。
 * v11：框选裁剪 `memory_region_previews`（本地-only；不进 Backup / 云同步）。
 * v10：B 层画像事实 `portrait_facts`（本地-only；不上云；Backup v2 可选含）。
 * v9：浏览行为聚合 `behavior_stats`（本地-only；不上云；Backup v2 可选含域名汇总）。
 * v8：页面预览截图 `memory_page_previews`（本地-only Blob；不进 Backup / 云同步）。
 * v7：命题向量派生表 `memory_note_embeddings`（可重算缓存；不进 Backup；恢复后重建）。
 * v6：死链巡检派生表 `memory_link_status`（可重算；不进 Backup）。
 */
export const MEMORY_DATABASE_VERSION = 19 as const

export const MEMORY_ITEM_STORE = 'memory_items' as const

/** 关键词倒排：owner+token → itemId 列表。 */
export const KEYWORD_POSTING_STORE = 'keyword_postings' as const

/** 每 owner 一条：是否 dirty / 上次重建。 */
export const KEYWORD_INDEX_META_STORE = 'keyword_index_meta' as const

/**
 * Dreaming 原子命题派生表（L3；不进云同步面；Backup 须含）。
 * 只写派生，永不改 `memory_items` 行。
 */
export const MEMORY_NOTES_STORE = 'memory_notes' as const

/** 每 owner 一条：dreaming run 游标 / dirty / schema。 */
export const MEMORY_NOTES_META_STORE = 'memory_notes_meta' as const

/**
 * Capture 去重键 → 多源链接（只标不删；同一 foldKey 一组）。
 */
export const DREAMING_DUPLICATE_GROUP_STORE = 'dreaming_duplicate_groups' as const

/**
 * 死链巡检状态（独立派生；不进 Backup；不进 `clues`）。
 * keyPath = id（`${ownerId}\0${sourceMemoryItemId}`）。
 */
export const MEMORY_LINK_STATUS_STORE = 'memory_link_status' as const

/**
 * 命题向量缓存（独立派生；可重算；不进 Backup）。
 * keyPath = id（与 `memory_notes.id` 同形）。
 */
export const MEMORY_NOTE_EMBEDDING_STORE = 'memory_note_embeddings' as const

/**
 * 页面预览截图（独立；本地-only Blob；不进 Backup / 云同步）。
 * keyPath = id（`${ownerId}\0${urlKey}`）。
 */
export const MEMORY_PAGE_PREVIEW_STORE = 'memory_page_previews' as const

/**
 * 页预览每 owner 一条：持久化总字节（LRU 字节上限用；可自愈重算）。
 * keyPath = ownerId。
 */
export const MEMORY_PAGE_PREVIEW_META_STORE = 'memory_page_preview_meta' as const

/**
 * 摘录去重索引回填标记（每 owner 一条；本地-only）。
 * keyPath = ownerId。
 */
export const EXCERPT_DEDUPE_META_STORE = 'excerpt_dedupe_meta' as const

/**
 * 浏览行为聚合（独立；本地-only；不上云；不进 Backup）。
 * keyPath = [ownerId, url]（url 已去 fragment）。
 */
export const BEHAVIOR_STATS_STORE = 'behavior_stats' as const

/**
 * B 层画像事实（独立；本地-only；不上云；Backup v2 可选含）。
 * keyPath = id（`${ownerId}\\0${slot}\\0${value}`）；永不因 decline 删行。
 */
export const PORTRAIT_FACTS_STORE = 'portrait_facts' as const

/**
 * 画像了解墓碑（独立；本地-only；不上云；Backup v2 可选含）。
 * keyPath = id（与 portrait_facts 同形）；删除永久抑制，亲写新增主题才可清。
 */
export const PORTRAIT_TOMBSTONES_STORE = 'portrait_tombstones' as const

/**
 * 亲写偏好说明（独立；本地-only；不上云；Backup v2 可选含）。
 * keyPath = id（uuid）；按 ownerId 分桶。
 */
export const USER_PREFERENCES_STORE = 'user_preferences' as const

/** ownerId，按归属枚举亲写偏好。 */
export const USER_PREFERENCES_INDEX_BY_OWNER = 'by_owner' as const

/**
 * 书签附注 annotation（真相源；云同步 asset；Backup 含）。
 * keyPath = id（`${ownerId}\0${urlKey}`）；按 ownerId 分桶。
 */
export const BOOKMARK_NOTE_ANNOTATIONS_STORE = 'bookmark_note_annotations' as const

/** ownerId，按归属枚举书签附注。 */
export const BOOKMARK_NOTE_ANNOTATIONS_INDEX_BY_OWNER = 'by_owner' as const

/** ownerId + updatedAt，增量 push / pull 扫描。 */
export const BOOKMARK_NOTE_ANNOTATIONS_INDEX_BY_OWNER_UPDATED = 'by_owner_updated' as const

/**
 * 附注时间轴节点（真相源；云同步 asset；Backup 含）。
 * keyPath = id；按 ownerId 分桶。
 */
export const NOTE_ENTRIES_STORE = 'note_entries' as const

/** ownerId，按归属枚举时间轴节点。 */
export const NOTE_ENTRIES_INDEX_BY_OWNER = 'by_owner' as const

/** ownerId + updatedAt，增量 push / pull 扫描。 */
export const NOTE_ENTRIES_INDEX_BY_OWNER_UPDATED = 'by_owner_updated' as const

/** ownerId + memoryItemId，按摘录锚点查询。 */
export const NOTE_ENTRIES_INDEX_BY_OWNER_MEMORY_ITEM = 'by_owner_memory_item' as const

/** ownerId + urlKey，按书签 URL 锚点查询。 */
export const NOTE_ENTRIES_INDEX_BY_OWNER_URL_KEY = 'by_owner_url_key' as const

/**
 * 附注时间轴存量回填标记（每 owner 一条；本地-only）。
 * keyPath = ownerId。
 */
export const NOTE_ENTRIES_BACKFILL_META_STORE = 'note_entries_backfill_meta' as const

/**
 * 框选裁剪截图（独立；本地-only；不进 Backup / 云同步）。
 * keyPath = id（= memoryItemId）。
 */
export const MEMORY_REGION_PREVIEW_STORE = 'memory_region_previews' as const

/**
 * 摘录媒体二进制（独立旁路；本地-only；不上云；不进 Backup / MemoryItem）。
 * keyPath = id（`${ownerId}\0${sha256}`）。
 */
export const MEMORY_MEDIA_BLOB_STORE = 'memory_media_blobs' as const

/**
 * 摘录 → 媒体引用（独立旁路；引用计数真相 = 本表 by_owner_blob 索引计数）。
 * keyPath = id（`${ownerId}\0${memoryItemId}\0${refKey}`）。
 */
export const MEMORY_MEDIA_REF_STORE = 'memory_item_media_refs' as const

/**
 * 摘录媒体每 owner 一条：totalBytes / blobCount（可自愈重算）。
 * keyPath = ownerId。
 */
export const MEMORY_MEDIA_META_STORE = 'memory_media_meta' as const

/** ownerId，按归属枚举媒体 blob。 */
export const MEMORY_MEDIA_BLOB_INDEX_BY_OWNER = 'by_owner' as const

/** ownerId + lastAccessedAt，按最近访问淘汰 / 扫描。 */
export const MEMORY_MEDIA_BLOB_INDEX_BY_OWNER_LAST_ACCESSED = 'by_owner_last_accessed' as const

/** ownerId，按归属枚举媒体 refs。 */
export const MEMORY_MEDIA_REF_INDEX_BY_OWNER = 'by_owner' as const

/** ownerId + memoryItemId，按条目枚举 refs。 */
export const MEMORY_MEDIA_REF_INDEX_BY_OWNER_ITEM = 'by_owner_item' as const

/** ownerId + blobSha256，引用计数唯一真相。 */
export const MEMORY_MEDIA_REF_INDEX_BY_OWNER_BLOB = 'by_owner_blob' as const

/** ownerId + status + updatedAt，按状态排队（抓图 / 重试）。 */
export const MEMORY_MEDIA_REF_INDEX_BY_OWNER_STATUS_UPDATED = 'by_owner_status_updated' as const

/** ownerId，按归属枚举画像事实。 */
export const PORTRAIT_FACTS_INDEX_BY_OWNER = 'by_owner' as const

/** ownerId，按归属枚举画像墓碑。 */
export const PORTRAIT_TOMBSTONES_INDEX_BY_OWNER = 'by_owner' as const

/** ownerId，按归属枚举框选裁剪（清库 / 淘汰扫描）。 */
export const MEMORY_REGION_PREVIEW_INDEX_BY_OWNER = 'by_owner' as const

/** ownerId + capturedAt，按捕获时间淘汰最旧。 */
export const MEMORY_REGION_PREVIEW_INDEX_BY_OWNER_CAPTURED = 'by_owner_captured' as const

/** capturedAt 全局序（框选裁剪全局条数上限淘汰；不加载 value）。 */
export const MEMORY_REGION_PREVIEW_INDEX_BY_CAPTURED = 'by_captured' as const

/** ownerId + domain，按域名枚举。 */
export const BEHAVIOR_STATS_INDEX_BY_OWNER_DOMAIN = 'by_owner_domain' as const

/** ownerId + lastVisitTime，按最近访问排序。 */
export const BEHAVIOR_STATS_INDEX_BY_OWNER_LAST_VISIT = 'by_owner_last_visit' as const

/** ownerId + visitCount，按访问次数排序。 */
export const BEHAVIOR_STATS_INDEX_BY_OWNER_VISIT_COUNT = 'by_owner_visit_count' as const

/** ownerId + lastCheckedAt，未检查优先排队。 */
export const MEMORY_LINK_STATUS_INDEX_BY_OWNER_CHECKED = 'by_owner_checked' as const

/** ownerId，按归属枚举命题向量（回填 / 清库）。 */
export const MEMORY_NOTE_EMBEDDING_INDEX_BY_OWNER = 'by_owner' as const

/** ownerId，按归属枚举预览截图（清库 / LRU 扫描）。 */
export const MEMORY_PAGE_PREVIEW_INDEX_BY_OWNER = 'by_owner' as const

/** ownerId + lastShownAt，LRU 淘汰最久未展示。 */
export const MEMORY_PAGE_PREVIEW_INDEX_BY_OWNER_SHOWN = 'by_owner_shown' as const

/**
 * ownerId + lastShownAt + capturedAt + byteSize：
 * openKeyCursor 按 LRU 序淘汰且能读到 byteSize，不加载 ArrayBuffer。
 */
export const MEMORY_PAGE_PREVIEW_INDEX_BY_OWNER_SHOWN_LRU = 'by_owner_shown_lru' as const

/** ownerId + sourceMemoryItemId，按源查命题。 */
export const MEMORY_NOTES_INDEX_BY_OWNER_SOURCE = 'by_owner_source' as const

/** ownerId + updatedAt，增量扫命题。 */
export const MEMORY_NOTES_INDEX_BY_OWNER_UPDATED = 'by_owner_updated' as const

/** 倒排 meta.schemaVersion；与 posting 格式联动，升则强制 rebuild。 */
export const KEYWORD_INDEX_SCHEMA_VERSION = 3 as const

/** 仅 ownerId，按归属枚举（登录后 remap / 同步计数）。 */
export const MEMORY_ITEM_INDEX_BY_OWNER = 'by_owner' as const

/** ownerId + updatedAt，按时间倒序列出。 */
export const MEMORY_ITEM_INDEX_BY_OWNER_UPDATED = 'by_owner_updated' as const

/** ownerId + type + updatedAt，按类型筛选并排序。 */
export const MEMORY_ITEM_INDEX_BY_OWNER_TYPE_UPDATED = 'by_owner_type_updated' as const

/** ownerId + Chrome 书签 ID，导入时 upsert。 */
export const MEMORY_ITEM_INDEX_BY_OWNER_CHROME_BOOKMARK = 'by_owner_chrome_bookmark' as const

/**
 * ownerId + type + payload.dedupeSourceKey：
 * 摘录保存去重收窄到同来源身份候选集（禁止写锁内扫全类型）。
 */
export const MEMORY_ITEM_INDEX_BY_OWNER_TYPE_DEDUPE_SOURCE = 'by_owner_type_dedupe_source' as const

/** ownerId + savedAt，全部 tab 按保存时间倒序游标分页。 */
export const MEMORY_ITEM_INDEX_BY_OWNER_SAVED_AT = 'by_owner_saved_at' as const

/** ownerId + type + savedAt，按类型 + 保存时间倒序游标分页。 */
export const MEMORY_ITEM_INDEX_BY_OWNER_TYPE_SAVED_AT = 'by_owner_type_saved_at' as const

/**
 * memory_items.savedAt 存量回填完成标记（每 owner 一条；本地-only）。
 * keyPath = ownerId。
 */
export const SAVED_AT_BACKFILL_META_STORE = 'saved_at_backfill_meta' as const

/** savedAt 回填 schema 版本；规则升级时递增以触发重跑。 */
export const SAVED_AT_BACKFILL_SCHEMA_VERSION = 1 as const

/** savedAt 存量回填单批扫描/写回上限（避免单事务长锁）。 */
export const SAVED_AT_BACKFILL_BATCH_SIZE = 500 as const

/** ownerId + activeUpdatedAt 稀疏索引（仅活条目入索引，墓碑不入索引）。 */
export const MEMORY_ITEM_INDEX_BY_OWNER_ACTIVE_UPDATED = 'by_owner_active_updated' as const

/** ownerId + type + activeUpdatedAt 稀疏索引（仅活条目入索引，墓碑不入索引）。 */
export const MEMORY_ITEM_INDEX_BY_OWNER_TYPE_ACTIVE_UPDATED =
  'by_owner_type_active_updated' as const

/** ownerId + activeSavedAt 稀疏索引（仅活条目入索引，墓碑不入索引）。 */
export const MEMORY_ITEM_INDEX_BY_OWNER_ACTIVE_SAVED_AT = 'by_owner_active_saved_at' as const

/** ownerId + type + activeSavedAt 稀疏索引（仅活条目入索引，墓碑不入索引）。 */
export const MEMORY_ITEM_INDEX_BY_OWNER_TYPE_ACTIVE_SAVED_AT =
  'by_owner_type_active_saved_at' as const

/**
 * memory_items 活条目稀疏索引（activeUpdatedAt / activeSavedAt）存量回填完成标记（每 owner 一条；本地-only）。
 * keyPath = ownerId。
 */
export const ACTIVE_INDEX_BACKFILL_META_STORE = 'active_index_backfill_meta' as const

/** 稀疏活跃索引回填 schema 版本；规则升级时递增以触发重跑。 */
export const ACTIVE_INDEX_BACKFILL_SCHEMA_VERSION = 1 as const

/** 稀疏活跃索引存量回填单批扫描/写回上限（避免单事务长锁）。 */
export const ACTIVE_INDEX_BACKFILL_BATCH_SIZE = 500 as const

/** 每批 bulk 写入条数（单事务 putMany）。 */
export const MEMORY_ITEM_BULK_IMPORT_BATCH_SIZE = 2000 as const

/** posting 查询并集后的候选 id 上限（再 getById）；截断时按 token 稀有度优先，见 selectPostingCandidateIds。 */
export const KEYWORD_INDEX_CANDIDATE_ID_CAP = 2000 as const

/**
 * putMany / softDeleteMany 走批内增量的最大条数；更大则标 dirty 等 Recall rebuild，避免超长事务。
 */
export const KEYWORD_INDEX_PUT_MANY_INCREMENTAL_MAX = 500 as const

/** 批量软删单块条数（100–200，控制单事务时长与进度颗粒度）。 */
export const MEMORY_ITEM_SOFT_DELETE_BATCH_CHUNK_SIZE = 200 as const

import {
  ACTIVE_INDEX_BACKFILL_META_STORE,
  KEYWORD_INDEX_META_STORE,
  KEYWORD_POSTING_STORE,
  MEMORY_DATABASE_NAME,
  MEMORY_DATABASE_VERSION,
  MEMORY_ITEM_INDEX_BY_OWNER,
  MEMORY_ITEM_INDEX_BY_OWNER_ACTIVE_SAVED_AT,
  MEMORY_ITEM_INDEX_BY_OWNER_ACTIVE_UPDATED,
  MEMORY_ITEM_INDEX_BY_OWNER_CHROME_BOOKMARK,
  MEMORY_ITEM_INDEX_BY_OWNER_SAVED_AT,
  MEMORY_ITEM_INDEX_BY_OWNER_TYPE_ACTIVE_SAVED_AT,
  MEMORY_ITEM_INDEX_BY_OWNER_TYPE_ACTIVE_UPDATED,
  MEMORY_ITEM_INDEX_BY_OWNER_TYPE_DEDUPE_SOURCE,
  MEMORY_ITEM_INDEX_BY_OWNER_TYPE_SAVED_AT,
  MEMORY_ITEM_INDEX_BY_OWNER_TYPE_UPDATED,
  MEMORY_ITEM_INDEX_BY_OWNER_UPDATED,
  MEMORY_ITEM_STORE,
  SAVED_AT_BACKFILL_META_STORE,
  DREAMING_DUPLICATE_GROUP_STORE,
  MEMORY_LINK_STATUS_INDEX_BY_OWNER_CHECKED,
  MEMORY_LINK_STATUS_STORE,
  MEMORY_NOTE_EMBEDDING_INDEX_BY_OWNER,
  MEMORY_NOTE_EMBEDDING_STORE,
  MEMORY_NOTES_INDEX_BY_OWNER_SOURCE,
  MEMORY_NOTES_INDEX_BY_OWNER_UPDATED,
  MEMORY_NOTES_META_STORE,
  MEMORY_NOTES_STORE,
  MEMORY_PAGE_PREVIEW_INDEX_BY_OWNER,
  MEMORY_PAGE_PREVIEW_INDEX_BY_OWNER_SHOWN,
  MEMORY_PAGE_PREVIEW_INDEX_BY_OWNER_SHOWN_LRU,
  MEMORY_PAGE_PREVIEW_META_STORE,
  MEMORY_PAGE_PREVIEW_STORE,
  EXCERPT_DEDUPE_META_STORE,
  BEHAVIOR_STATS_STORE,
  BEHAVIOR_STATS_INDEX_BY_OWNER_DOMAIN,
  BEHAVIOR_STATS_INDEX_BY_OWNER_LAST_VISIT,
  BEHAVIOR_STATS_INDEX_BY_OWNER_VISIT_COUNT,
  PORTRAIT_FACTS_STORE,
  PORTRAIT_FACTS_INDEX_BY_OWNER,
  PORTRAIT_TOMBSTONES_STORE,
  PORTRAIT_TOMBSTONES_INDEX_BY_OWNER,
  USER_PREFERENCES_STORE,
  USER_PREFERENCES_INDEX_BY_OWNER,
  BOOKMARK_NOTE_ANNOTATIONS_STORE,
  BOOKMARK_NOTE_ANNOTATIONS_INDEX_BY_OWNER,
  BOOKMARK_NOTE_ANNOTATIONS_INDEX_BY_OWNER_UPDATED,
  NOTE_ENTRIES_STORE,
  NOTE_ENTRIES_INDEX_BY_OWNER,
  NOTE_ENTRIES_INDEX_BY_OWNER_UPDATED,
  NOTE_ENTRIES_INDEX_BY_OWNER_MEMORY_ITEM,
  NOTE_ENTRIES_INDEX_BY_OWNER_URL_KEY,
  NOTE_ENTRIES_BACKFILL_META_STORE,
  MEMORY_REGION_PREVIEW_STORE,
  MEMORY_REGION_PREVIEW_INDEX_BY_OWNER,
  MEMORY_REGION_PREVIEW_INDEX_BY_OWNER_CAPTURED,
  MEMORY_REGION_PREVIEW_INDEX_BY_CAPTURED,
  MEMORY_MEDIA_BLOB_STORE,
  MEMORY_MEDIA_BLOB_INDEX_BY_OWNER,
  MEMORY_MEDIA_BLOB_INDEX_BY_OWNER_LAST_ACCESSED,
  MEMORY_MEDIA_REF_STORE,
  MEMORY_MEDIA_REF_INDEX_BY_OWNER,
  MEMORY_MEDIA_REF_INDEX_BY_OWNER_ITEM,
  MEMORY_MEDIA_REF_INDEX_BY_OWNER_BLOB,
  MEMORY_MEDIA_REF_INDEX_BY_OWNER_STATUS_UPDATED,
  MEMORY_MEDIA_META_STORE
} from '@/infrastructure/indexeddb/constants'
import type { IndexedDBDefinition } from '@/infrastructure/indexeddb/manager'

/**
 * 创建或升级 memory_items 表与索引；v4 倒排；v5 dreaming；v6 死链；v7 命题向量；v8 页预览；v9 行为统计；v10 画像事实；v11 框选裁剪；v12 LRU meta/索引 + 摘录去重索引；v13 亲写偏好；v14 画像墓碑；v15 摘录媒体三表。
 * @param newVersion 目标版本（缺省 = 无穷：兼容旧单测只传 oldVersion；生产由 manager 传入 event.newVersion）
 */
export function upgradeMemoryDatabase(
  database: IDBDatabase,
  transaction: IDBTransaction,
  oldVersion: number,
  newVersion: number = Number.POSITIVE_INFINITY
): void {
  let store: IDBObjectStore

  if (oldVersion < 1) {
    store = database.createObjectStore(MEMORY_ITEM_STORE, { keyPath: 'id' })
    store.createIndex(MEMORY_ITEM_INDEX_BY_OWNER_UPDATED, ['ownerId', 'updatedAt'], {
      unique: false
    })
    store.createIndex(MEMORY_ITEM_INDEX_BY_OWNER_TYPE_UPDATED, ['ownerId', 'type', 'updatedAt'], {
      unique: false
    })
  } else {
    store = transaction.objectStore(MEMORY_ITEM_STORE)
  }

  if (oldVersion < 2 && !store.indexNames.contains(MEMORY_ITEM_INDEX_BY_OWNER_CHROME_BOOKMARK)) {
    store.createIndex(
      MEMORY_ITEM_INDEX_BY_OWNER_CHROME_BOOKMARK,
      ['ownerId', 'payload.chromeBookmarkId'],
      { unique: false }
    )
  }

  if (oldVersion < 3 && !store.indexNames.contains(MEMORY_ITEM_INDEX_BY_OWNER)) {
    store.createIndex(MEMORY_ITEM_INDEX_BY_OWNER, 'ownerId', { unique: false })
  }

  if (oldVersion < 4) {
    if (!database.objectStoreNames.contains(KEYWORD_POSTING_STORE)) {
      database.createObjectStore(KEYWORD_POSTING_STORE, { keyPath: 'id' })
    }
    if (!database.objectStoreNames.contains(KEYWORD_INDEX_META_STORE)) {
      database.createObjectStore(KEYWORD_INDEX_META_STORE, { keyPath: 'ownerId' })
    }
  }

  // v5：只建 store/索引，不做记录回填 / 全库扫描（ADR-022）。
  if (oldVersion < 5) {
    if (!database.objectStoreNames.contains(MEMORY_NOTES_STORE)) {
      const notesStore = database.createObjectStore(MEMORY_NOTES_STORE, { keyPath: 'id' })
      notesStore.createIndex(
        MEMORY_NOTES_INDEX_BY_OWNER_SOURCE,
        ['ownerId', 'sourceMemoryItemId'],
        {
          unique: false
        }
      )
      notesStore.createIndex(MEMORY_NOTES_INDEX_BY_OWNER_UPDATED, ['ownerId', 'updatedAt'], {
        unique: false
      })
    }
    if (!database.objectStoreNames.contains(MEMORY_NOTES_META_STORE)) {
      database.createObjectStore(MEMORY_NOTES_META_STORE, { keyPath: 'ownerId' })
    }
    if (!database.objectStoreNames.contains(DREAMING_DUPLICATE_GROUP_STORE)) {
      database.createObjectStore(DREAMING_DUPLICATE_GROUP_STORE, { keyPath: 'id' })
    }
  }

  // v6：只建 store/索引，不做记录回填（死链状态可重算）。
  if (oldVersion < 6) {
    if (!database.objectStoreNames.contains(MEMORY_LINK_STATUS_STORE)) {
      const linkStore = database.createObjectStore(MEMORY_LINK_STATUS_STORE, { keyPath: 'id' })
      linkStore.createIndex(
        MEMORY_LINK_STATUS_INDEX_BY_OWNER_CHECKED,
        ['ownerId', 'lastCheckedAt'],
        {
          unique: false
        }
      )
    }
  }

  // v7：命题向量独立 store（可重算；不进 Backup；build-only + contains guard）。
  if (oldVersion < 7) {
    if (!database.objectStoreNames.contains(MEMORY_NOTE_EMBEDDING_STORE)) {
      const embedStore = database.createObjectStore(MEMORY_NOTE_EMBEDDING_STORE, {
        keyPath: 'id'
      })
      embedStore.createIndex(MEMORY_NOTE_EMBEDDING_INDEX_BY_OWNER, 'ownerId', { unique: false })
    }
  }

  // v8：页面预览截图（本地-only Blob；不进 Backup；build-only + contains guard）。
  if (oldVersion < 8) {
    if (!database.objectStoreNames.contains(MEMORY_PAGE_PREVIEW_STORE)) {
      const previewStore = database.createObjectStore(MEMORY_PAGE_PREVIEW_STORE, {
        keyPath: 'id'
      })
      previewStore.createIndex(MEMORY_PAGE_PREVIEW_INDEX_BY_OWNER, 'ownerId', { unique: false })
      previewStore.createIndex(
        MEMORY_PAGE_PREVIEW_INDEX_BY_OWNER_SHOWN,
        ['ownerId', 'lastShownAt'],
        { unique: false }
      )
    }
  }

  // v9：浏览行为聚合（本地-only；不上云；build-only + contains guard）。
  if (oldVersion < 9) {
    if (!database.objectStoreNames.contains(BEHAVIOR_STATS_STORE)) {
      const behaviorStore = database.createObjectStore(BEHAVIOR_STATS_STORE, {
        keyPath: ['ownerId', 'url']
      })
      behaviorStore.createIndex(BEHAVIOR_STATS_INDEX_BY_OWNER_DOMAIN, ['ownerId', 'domain'], {
        unique: false
      })
      behaviorStore.createIndex(
        BEHAVIOR_STATS_INDEX_BY_OWNER_LAST_VISIT,
        ['ownerId', 'lastVisitTime'],
        { unique: false }
      )
      behaviorStore.createIndex(
        BEHAVIOR_STATS_INDEX_BY_OWNER_VISIT_COUNT,
        ['ownerId', 'visitCount'],
        { unique: false }
      )
    }
  }

  // v10：B 层画像事实（本地-only；不上云；build-only + contains guard）。
  if (oldVersion < 10) {
    if (!database.objectStoreNames.contains(PORTRAIT_FACTS_STORE)) {
      const portraitStore = database.createObjectStore(PORTRAIT_FACTS_STORE, {
        keyPath: 'id'
      })
      portraitStore.createIndex(PORTRAIT_FACTS_INDEX_BY_OWNER, 'ownerId', { unique: false })
    }
  }

  // v11：框选裁剪截图（本地-only；不进 Backup / 云同步；build-only + contains guard）。
  if (oldVersion < 11) {
    if (!database.objectStoreNames.contains(MEMORY_REGION_PREVIEW_STORE)) {
      const regionStore = database.createObjectStore(MEMORY_REGION_PREVIEW_STORE, {
        keyPath: 'id'
      })
      regionStore.createIndex(MEMORY_REGION_PREVIEW_INDEX_BY_OWNER, 'ownerId', { unique: false })
      regionStore.createIndex(
        MEMORY_REGION_PREVIEW_INDEX_BY_OWNER_CAPTURED,
        ['ownerId', 'capturedAt'],
        { unique: false }
      )
    }
  }

  // v12：预览 LRU 不 getAll；摘录去重索引；只建 store/索引，不做全库回填。
  if (oldVersion < 12) {
    if (!database.objectStoreNames.contains(MEMORY_PAGE_PREVIEW_META_STORE)) {
      database.createObjectStore(MEMORY_PAGE_PREVIEW_META_STORE, { keyPath: 'ownerId' })
    }
    if (!database.objectStoreNames.contains(EXCERPT_DEDUPE_META_STORE)) {
      database.createObjectStore(EXCERPT_DEDUPE_META_STORE, { keyPath: 'ownerId' })
    }
    if (database.objectStoreNames.contains(MEMORY_PAGE_PREVIEW_STORE)) {
      const previewStore = transaction.objectStore(MEMORY_PAGE_PREVIEW_STORE)
      if (!previewStore.indexNames.contains(MEMORY_PAGE_PREVIEW_INDEX_BY_OWNER_SHOWN_LRU)) {
        previewStore.createIndex(
          MEMORY_PAGE_PREVIEW_INDEX_BY_OWNER_SHOWN_LRU,
          ['ownerId', 'lastShownAt', 'capturedAt', 'byteSize'],
          { unique: false }
        )
      }
    }
    if (database.objectStoreNames.contains(MEMORY_REGION_PREVIEW_STORE)) {
      const regionStore = transaction.objectStore(MEMORY_REGION_PREVIEW_STORE)
      if (!regionStore.indexNames.contains(MEMORY_REGION_PREVIEW_INDEX_BY_CAPTURED)) {
        regionStore.createIndex(MEMORY_REGION_PREVIEW_INDEX_BY_CAPTURED, 'capturedAt', {
          unique: false
        })
      }
    }
    if (!store.indexNames.contains(MEMORY_ITEM_INDEX_BY_OWNER_TYPE_DEDUPE_SOURCE)) {
      store.createIndex(
        MEMORY_ITEM_INDEX_BY_OWNER_TYPE_DEDUPE_SOURCE,
        ['ownerId', 'type', 'payload.dedupeSourceKey'],
        { unique: false }
      )
    }
  }

  // v13：亲写偏好说明（本地-only；不上云；build-only + contains guard）。
  if (oldVersion < 13 && newVersion >= 13) {
    if (!database.objectStoreNames.contains(USER_PREFERENCES_STORE)) {
      const prefStore = database.createObjectStore(USER_PREFERENCES_STORE, {
        keyPath: 'id'
      })
      prefStore.createIndex(USER_PREFERENCES_INDEX_BY_OWNER, 'ownerId', { unique: false })
    }
  }

  // v14：画像了解墓碑（本地-only；Backup 可选含；build-only + contains guard）。
  if (oldVersion < 14 && newVersion >= 14) {
    if (!database.objectStoreNames.contains(PORTRAIT_TOMBSTONES_STORE)) {
      const tombStore = database.createObjectStore(PORTRAIT_TOMBSTONES_STORE, {
        keyPath: 'id'
      })
      tombStore.createIndex(PORTRAIT_TOMBSTONES_INDEX_BY_OWNER, 'ownerId', { unique: false })
    }
  }

  // v15：摘录媒体旁路三表（本地-only；build-only + contains guard；绝不扫 memory_items）。
  if (oldVersion < 15 && newVersion >= 15) {
    if (!database.objectStoreNames.contains(MEMORY_MEDIA_BLOB_STORE)) {
      const blobStore = database.createObjectStore(MEMORY_MEDIA_BLOB_STORE, {
        keyPath: 'id'
      })
      blobStore.createIndex(MEMORY_MEDIA_BLOB_INDEX_BY_OWNER, 'ownerId', { unique: false })
      blobStore.createIndex(
        MEMORY_MEDIA_BLOB_INDEX_BY_OWNER_LAST_ACCESSED,
        ['ownerId', 'lastAccessedAt'],
        { unique: false }
      )
    }
    if (!database.objectStoreNames.contains(MEMORY_MEDIA_REF_STORE)) {
      const refStore = database.createObjectStore(MEMORY_MEDIA_REF_STORE, {
        keyPath: 'id'
      })
      refStore.createIndex(MEMORY_MEDIA_REF_INDEX_BY_OWNER, 'ownerId', { unique: false })
      refStore.createIndex(MEMORY_MEDIA_REF_INDEX_BY_OWNER_ITEM, ['ownerId', 'memoryItemId'], {
        unique: false
      })
      refStore.createIndex(MEMORY_MEDIA_REF_INDEX_BY_OWNER_BLOB, ['ownerId', 'blobSha256'], {
        unique: false
      })
      refStore.createIndex(
        MEMORY_MEDIA_REF_INDEX_BY_OWNER_STATUS_UPDATED,
        ['ownerId', 'status', 'updatedAt'],
        { unique: false }
      )
    }
    if (!database.objectStoreNames.contains(MEMORY_MEDIA_META_STORE)) {
      database.createObjectStore(MEMORY_MEDIA_META_STORE, { keyPath: 'ownerId' })
    }
  }

  // v16：书签附注 annotation（build-only + contains guard；回填由应用层幂等执行，不扫 memory_items）。
  if (oldVersion < 16 && newVersion >= 16) {
    if (!database.objectStoreNames.contains(BOOKMARK_NOTE_ANNOTATIONS_STORE)) {
      const noteStore = database.createObjectStore(BOOKMARK_NOTE_ANNOTATIONS_STORE, {
        keyPath: 'id'
      })
      noteStore.createIndex(BOOKMARK_NOTE_ANNOTATIONS_INDEX_BY_OWNER, 'ownerId', { unique: false })
      noteStore.createIndex(
        BOOKMARK_NOTE_ANNOTATIONS_INDEX_BY_OWNER_UPDATED,
        ['ownerId', 'updatedAt'],
        { unique: false }
      )
    }
  }

  // v17：附注时间轴（build-only + contains guard；存量回填由应用层幂等执行，不扫 memory_items）。
  if (oldVersion < 17 && newVersion >= 17) {
    if (!database.objectStoreNames.contains(NOTE_ENTRIES_STORE)) {
      const timelineStore = database.createObjectStore(NOTE_ENTRIES_STORE, {
        keyPath: 'id'
      })
      timelineStore.createIndex(NOTE_ENTRIES_INDEX_BY_OWNER, 'ownerId', { unique: false })
      timelineStore.createIndex(NOTE_ENTRIES_INDEX_BY_OWNER_UPDATED, ['ownerId', 'updatedAt'], {
        unique: false
      })
      timelineStore.createIndex(
        NOTE_ENTRIES_INDEX_BY_OWNER_MEMORY_ITEM,
        ['ownerId', 'memoryItemId'],
        { unique: false }
      )
      timelineStore.createIndex(NOTE_ENTRIES_INDEX_BY_OWNER_URL_KEY, ['ownerId', 'urlKey'], {
        unique: false
      })
    }
    if (!database.objectStoreNames.contains(NOTE_ENTRIES_BACKFILL_META_STORE)) {
      database.createObjectStore(NOTE_ENTRIES_BACKFILL_META_STORE, { keyPath: 'ownerId' })
    }
  }

  // v18：savedAt 排序索引 + 回填完成标记 meta（build-only + contains guard；绝不扫 memory_items，ADR-022）。
  if (oldVersion < 18 && newVersion >= 18) {
    if (!store.indexNames.contains(MEMORY_ITEM_INDEX_BY_OWNER_SAVED_AT)) {
      store.createIndex(MEMORY_ITEM_INDEX_BY_OWNER_SAVED_AT, ['ownerId', 'savedAt'], {
        unique: false
      })
    }
    if (!store.indexNames.contains(MEMORY_ITEM_INDEX_BY_OWNER_TYPE_SAVED_AT)) {
      store.createIndex(MEMORY_ITEM_INDEX_BY_OWNER_TYPE_SAVED_AT, ['ownerId', 'type', 'savedAt'], {
        unique: false
      })
    }
    if (!database.objectStoreNames.contains(SAVED_AT_BACKFILL_META_STORE)) {
      database.createObjectStore(SAVED_AT_BACKFILL_META_STORE, { keyPath: 'ownerId' })
    }
  }

  // v19：活条目稀疏索引 + 回填完成标记 meta（build-only + contains guard；绝不扫 memory_items，ADR-022）。
  if (oldVersion < 19 && newVersion >= 19) {
    if (!store.indexNames.contains(MEMORY_ITEM_INDEX_BY_OWNER_ACTIVE_UPDATED)) {
      store.createIndex(MEMORY_ITEM_INDEX_BY_OWNER_ACTIVE_UPDATED, ['ownerId', 'activeUpdatedAt'], {
        unique: false
      })
    }
    if (!store.indexNames.contains(MEMORY_ITEM_INDEX_BY_OWNER_TYPE_ACTIVE_UPDATED)) {
      store.createIndex(
        MEMORY_ITEM_INDEX_BY_OWNER_TYPE_ACTIVE_UPDATED,
        ['ownerId', 'type', 'activeUpdatedAt'],
        { unique: false }
      )
    }
    if (!store.indexNames.contains(MEMORY_ITEM_INDEX_BY_OWNER_ACTIVE_SAVED_AT)) {
      store.createIndex(MEMORY_ITEM_INDEX_BY_OWNER_ACTIVE_SAVED_AT, ['ownerId', 'activeSavedAt'], {
        unique: false
      })
    }
    if (!store.indexNames.contains(MEMORY_ITEM_INDEX_BY_OWNER_TYPE_ACTIVE_SAVED_AT)) {
      store.createIndex(
        MEMORY_ITEM_INDEX_BY_OWNER_TYPE_ACTIVE_SAVED_AT,
        ['ownerId', 'type', 'activeSavedAt'],
        { unique: false }
      )
    }
    if (!database.objectStoreNames.contains(ACTIVE_INDEX_BACKFILL_META_STORE)) {
      database.createObjectStore(ACTIVE_INDEX_BACKFILL_META_STORE, { keyPath: 'ownerId' })
    }
  }
}

/** IndexedDB schema 定义。 */
export const memoryDatabaseDefinition: IndexedDBDefinition = {
  name: MEMORY_DATABASE_NAME,
  version: MEMORY_DATABASE_VERSION,
  upgrade: upgradeMemoryDatabase
}

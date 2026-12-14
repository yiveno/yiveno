/**
 * `memory_notes_meta`：每 owner 一条（run 游标 / dirty / schema）。
 */

import { DREAMING_SCHEMA_VERSION } from '@/core/dreaming/dreaming-constants'
import type { DreamRunCursor } from '@/core/dreaming/dream-run-cursor'
import type { LlmChatUsage } from '@/core/recall/understand/llm-chat-usage'
import { MEMORY_NOTES_META_STORE } from '@/infrastructure/indexeddb/constants'
import { initializeMemoryDatabase } from '@/infrastructure/indexeddb/memory-db'
import {
  createEmptyMemoryNotesMeta,
  MemoryNotesMetaSchema,
  remapNoteHitCountKey,
  type MemoryNotesMeta
} from '@/infrastructure/indexeddb/memory-notes-types'
import { memoryNotesRepository } from '@/infrastructure/indexeddb/memory-notes-repository'
import { listDistinctOwnerIdsFromStore } from '@/infrastructure/indexeddb/list-distinct-owner-ids'
import { indexedDBManager, requestToPromise } from '@/infrastructure/indexeddb/manager'
import { logger } from '@/infrastructure/logging/logger'

function parseMeta(raw: unknown): MemoryNotesMeta | null {
  const parsed = MemoryNotesMetaSchema.safeParse(raw)
  return parsed.success ? parsed.data : null
}

export class MemoryNotesMetaRepository {
  async ensureReady(): Promise<void> {
    await initializeMemoryDatabase()
  }

  async getMeta(ownerId: string): Promise<MemoryNotesMeta | null> {
    await this.ensureReady()
    return indexedDBManager.withTransaction(
      MEMORY_NOTES_META_STORE,
      'readonly',
      async transaction => {
        const raw = await requestToPromise(
          transaction.objectStore(MEMORY_NOTES_META_STORE).get(ownerId)
        )
        return parseMeta(raw)
      }
    )
  }

  /** 读 meta；不存在则建空行。 */
  async getOrCreateMeta(ownerId: string): Promise<MemoryNotesMeta> {
    const existing = await this.getMeta(ownerId)
    if (existing != null) {
      return existing
    }
    const empty = createEmptyMemoryNotesMeta(ownerId)
    await this.putMeta(empty)
    return empty
  }

  async putMeta(meta: MemoryNotesMeta): Promise<void> {
    await this.ensureReady()
    const parsed = MemoryNotesMetaSchema.safeParse(meta)
    if (!parsed.success) {
      logger.warn('Dreaming', 'memory_notes_meta schema 校验失败', {
        ownerId: meta.ownerId,
        issues: parsed.error.issues.slice(0, 3)
      })
      return
    }
    await indexedDBManager.withTransaction(
      MEMORY_NOTES_META_STORE,
      'readwrite',
      async transaction => {
        await requestToPromise(transaction.objectStore(MEMORY_NOTES_META_STORE).put(parsed.data))
      }
    )
  }

  async markDirty(ownerId: string): Promise<void> {
    const existing = await this.getOrCreateMeta(ownerId)
    if (existing.dirty) {
      return
    }
    await this.putMeta({ ...existing, dirty: true })
  }

  /**
   * 命题级命中计数 +1（设计稿 §9.2；自有 store，不得复用 settledCount）。
   * Phase 4.1：按 matchKind 分键（`${noteId}#literal` / `${noteId}#semantic`），不得混同字面命中。
   * fail-open：写库失败只记日志，不抛错、不挡 Recall。
   */
  async recordNoteHit(
    ownerId: string,
    noteId: string,
    matchKind: 'literal' | 'semantic' = 'literal'
  ): Promise<void> {
    try {
      const existing = await this.getOrCreateMeta(ownerId)
      const noteHitCounts = { ...existing.noteHitCounts }
      const key = `${noteId}#${matchKind}`
      noteHitCounts[key] = (noteHitCounts[key] ?? 0) + 1
      await this.putMeta({ ...existing, noteHitCounts })
    } catch (error) {
      logger.warn('Dreaming', '命题命中计数写入失败', {
        ownerId,
        noteId,
        matchKind,
        error: error instanceof Error ? error.message : String(error)
      })
    }
  }

  /**
   * 记录 empty 来源已处理（跨 run 不再重编译，直至源 updatedAt 前进）。
   * fail-open。
   */
  async markEmptyCompileSource(
    ownerId: string,
    sourceMemoryItemId: string,
    sourceUpdatedAt: string
  ): Promise<void> {
    try {
      const existing = await this.getOrCreateMeta(ownerId)
      const emptyCompileSourceUpdatedAt = {
        ...existing.emptyCompileSourceUpdatedAt,
        [sourceMemoryItemId]: sourceUpdatedAt
      }
      await this.putMeta({ ...existing, emptyCompileSourceUpdatedAt })
    } catch (error) {
      logger.warn('Dreaming', 'empty 已处理标记写入失败', {
        ownerId,
        sourceMemoryItemId,
        error: error instanceof Error ? error.message : String(error)
      })
    }
  }

  /**
   * 清除某源的 empty 标记（有有效命题写入后，或显式作废）。
   * fail-open。
   */
  async clearEmptyCompileSource(ownerId: string, sourceMemoryItemId: string): Promise<void> {
    try {
      const existing = await this.getOrCreateMeta(ownerId)
      if (!(sourceMemoryItemId in existing.emptyCompileSourceUpdatedAt)) {
        return
      }
      const emptyCompileSourceUpdatedAt = { ...existing.emptyCompileSourceUpdatedAt }
      delete emptyCompileSourceUpdatedAt[sourceMemoryItemId]
      await this.putMeta({ ...existing, emptyCompileSourceUpdatedAt })
    } catch (error) {
      logger.warn('Dreaming', 'empty 已处理标记清除失败', {
        ownerId,
        sourceMemoryItemId,
        error: error instanceof Error ? error.message : String(error)
      })
    }
  }

  /**
   * Q7：累计夜间编译 usage（花费/节省比分子）。
   * fail-open；仅累加非 null 字段；禁止用 prompt+completion 推算 total。
   * 不升 schemaVersion（可选字段 + default，同 noteHitCounts）。
   */
  async recordCompileUsage(ownerId: string, usage: LlmChatUsage): Promise<void> {
    try {
      const hasAny =
        usage.promptTokens != null || usage.completionTokens != null || usage.totalTokens != null
      if (!hasAny) {
        return
      }
      const existing = await this.getOrCreateMeta(ownerId)
      await this.putMeta({
        ...existing,
        compilePromptTokensTotal: existing.compilePromptTokensTotal + (usage.promptTokens ?? 0),
        compileCompletionTokensTotal:
          existing.compileCompletionTokensTotal + (usage.completionTokens ?? 0),
        compileTotalTokensTotal: existing.compileTotalTokensTotal + (usage.totalTokens ?? 0),
        compileUsageCallCount: existing.compileUsageCallCount + 1
      })
    } catch (error) {
      logger.warn('Dreaming', '编译 usage 累计写入失败', {
        ownerId,
        error: error instanceof Error ? error.message : String(error)
      })
    }
  }

  /** meta 健康：schema 匹配且未 dirty（builtAt 可空——首次 run 前仍算可续跑）。 */
  async isSchemaCurrent(ownerId: string): Promise<boolean> {
    const meta = await this.getMeta(ownerId)
    return meta != null && meta.schemaVersion === DREAMING_SCHEMA_VERSION
  }

  /**
   * 把游标快照写回 meta（每批提交一次，供中断续跑）。
   * `touchLastRunAt` 默认 false：失败/延后/仅推进游标不得改 lastRunAt；
   * 仅有 source 成功处理（ok/empty）时传 true，供启动补跑超期判断。
   */
  async commitRunCursor(
    ownerId: string,
    cursor: DreamRunCursor,
    itemCount?: number,
    options?: { touchLastRunAt?: boolean }
  ): Promise<void> {
    const existing = await this.getOrCreateMeta(ownerId)
    const touchLastRunAt = options?.touchLastRunAt === true
    const nextLastRunAt = touchLastRunAt ? cursor.lastRunAt : existing.lastRunAt
    await this.putMeta({
      ...existing,
      schemaVersion: DREAMING_SCHEMA_VERSION,
      lastDreamRunId: cursor.dreamRunId,
      lastCursor: cursor.lastCursor,
      lastRunAt: nextLastRunAt,
      dirty: false,
      ...(itemCount != null ? { itemCount } : {}),
      builtAt: touchLastRunAt ? (cursor.lastRunAt ?? existing.builtAt) : existing.builtAt
    })
    logger.info('Dreaming', 'run 游标已提交', {
      ownerId,
      dreamRunId: cursor.dreamRunId,
      lastCursor: cursor.lastCursor || '(empty)',
      touchLastRunAt
    })
  }

  /** 从 meta 恢复游标；无 run 记录则返回 null（调用方应 startDreamRun）。 */
  async readRunCursor(ownerId: string): Promise<DreamRunCursor | null> {
    const meta = await this.getOrCreateMeta(ownerId)
    if (meta.lastDreamRunId == null || meta.lastDreamRunId === '') {
      return null
    }
    return {
      dreamRunId: meta.lastDreamRunId,
      lastCursor: meta.lastCursor,
      lastRunAt: meta.lastRunAt
    }
  }

  /**
   * 硬清某 owner 的 dreaming meta（随 `purgeOwnerLocalData`）。
   * `CLEAR_LOCAL_RECALL_ADAPTATION` 不得调用。
   */
  async clearOwnerMeta(ownerId: string): Promise<void> {
    await this.ensureReady()
    await indexedDBManager.withTransaction(
      MEMORY_NOTES_META_STORE,
      'readwrite',
      async transaction => {
        await requestToPromise(transaction.objectStore(MEMORY_NOTES_META_STORE).delete(ownerId))
      }
    )
    logger.info('Dreaming', '已清除 owner dreaming meta', { ownerId })
  }

  /**
   * 全量 owner 迁移：noteHitCounts 按新 noteId 重映射累加；编译 token / callCount 相加；
   * empty 已处理标记按 sourceId 合并（取较新 updatedAt）；游标重置 + dirty:true；写新 owner 行后删旧行。
   * @returns 1=写过目标 meta；0=源无 meta 且目标无变更
   */
  async remapOwnerId(fromOwnerId: string, toOwnerId: string): Promise<number> {
    if (fromOwnerId === toOwnerId) {
      return 0
    }
    const fromMeta = await this.getMeta(fromOwnerId)
    if (fromMeta == null) {
      return 0
    }

    const toMeta = await this.getMeta(toOwnerId)
    const remappedHits: Record<string, number> = { ...(toMeta?.noteHitCounts ?? {}) }
    for (const [key, count] of Object.entries(fromMeta.noteHitCounts)) {
      const nextKey = remapNoteHitCountKey(key, toOwnerId)
      remappedHits[nextKey] = (remappedHits[nextKey] ?? 0) + count
    }

    const mergedEmpty: Record<string, string> = {
      ...(toMeta?.emptyCompileSourceUpdatedAt ?? {})
    }
    for (const [sourceId, markedAt] of Object.entries(fromMeta.emptyCompileSourceUpdatedAt)) {
      const existing = mergedEmpty[sourceId]
      if (existing == null || markedAt > existing) {
        mergedEmpty[sourceId] = markedAt
      }
    }

    const noteCount = await memoryNotesRepository.countByOwner(toOwnerId)
    const merged: MemoryNotesMeta = {
      ...createEmptyMemoryNotesMeta(toOwnerId),
      schemaVersion: Math.max(
        DREAMING_SCHEMA_VERSION,
        fromMeta.schemaVersion,
        toMeta?.schemaVersion ?? 0
      ),
      itemCount: noteCount,
      dirty: true,
      lastDreamRunId: null,
      lastCursor: '',
      lastRunAt: null,
      builtAt: null,
      noteHitCounts: remappedHits,
      emptyCompileSourceUpdatedAt: mergedEmpty,
      compilePromptTokensTotal:
        (toMeta?.compilePromptTokensTotal ?? 0) + fromMeta.compilePromptTokensTotal,
      compileCompletionTokensTotal:
        (toMeta?.compileCompletionTokensTotal ?? 0) + fromMeta.compileCompletionTokensTotal,
      compileTotalTokensTotal:
        (toMeta?.compileTotalTokensTotal ?? 0) + fromMeta.compileTotalTokensTotal,
      compileUsageCallCount: (toMeta?.compileUsageCallCount ?? 0) + fromMeta.compileUsageCallCount
    }

    await this.putMeta(merged)
    await this.clearOwnerMeta(fromOwnerId)
    logger.info('Dreaming', '已 remap dreaming meta owner', {
      fromOwnerId,
      toOwnerId,
      noteCount,
      hitKeys: Object.keys(remappedHits).length
    })
    return 1
  }

  /** 全表去重 ownerId（孤儿盘点；主键即 ownerId）。 */
  async listDistinctOwnerIds(): Promise<string[]> {
    await this.ensureReady()
    return listDistinctOwnerIdsFromStore(MEMORY_NOTES_META_STORE, { keyPathIsOwnerId: true })
  }
}

export const memoryNotesMetaRepository = new MemoryNotesMetaRepository()

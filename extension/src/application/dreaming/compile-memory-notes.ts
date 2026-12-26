/**
 * 夜间命题编译主路径（暗线）：缺口扫描 → 分片 → LLM → 引用校验写库 → 游标提交。
 * 本 Phase 不进 Recall。
 */

import {
  advanceDreamRunCursor,
  pickPendingSourceIdsAfterCursor,
  startDreamRun,
  type DreamRunCursor
} from '@/core/dreaming/dream-run-cursor'
import {
  DREAMING_ALARM_PERIOD_MINUTES,
  DREAMING_COMPILE_BATCH_SIZE,
  DREAMING_COMPILE_MAX_BATCHES_PER_TICK,
  DREAMING_MAX_PROPOSITIONS_PER_SOURCE,
  DREAMING_PREFER_READ_ENABLED
} from '@/core/dreaming/dreaming-constants'
import type { MemoryItem } from '@/core/memory/memory-item'
import {
  requestDreamingCompileBatch,
  type DreamingCompileResultRow,
  type DreamingCompileSourceInput,
  type DreamingCompileSourceStatus
} from '@/application/dreaming/dreaming-llm-client'
import { embedPropositionsForWrittenNotes } from '@/application/dreaming/schedule-proposition-embeddings'
import { getCurrentOwnerId } from '@/infrastructure/identity/local-profile-service'
import { getWorkerApiAccessToken } from '@/infrastructure/identity/worker-api-access-token'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'
import { memoryNoteEmbeddingRepository } from '@/infrastructure/indexeddb/memory-note-embedding-repository'
import { memoryNotesMetaRepository } from '@/infrastructure/indexeddb/memory-notes-meta-repository'
import { memoryNotesRepository } from '@/infrastructure/indexeddb/memory-notes-repository'
import type { MemoryNoteRecord } from '@/core/dreaming/memory-notes-types'
import { getUserSettings } from '@/infrastructure/settings/user-settings-service'
import { logger } from '@/infrastructure/logging/logger'

const CANDIDATE_SCAN_LIMIT = 500

function buildSourceText(item: MemoryItem): string | null {
  if (item.type === 'text_excerpt') {
    const text = item.payload.selectedText.trim()
    return text.length > 0 ? text.slice(0, 4000) : null
  }
  const title = item.payload.title.trim()
  const url = item.payload.url.trim()
  const combined = [title, url].filter(Boolean).join('\n')
  return combined.length > 0 ? combined.slice(0, 4000) : null
}

/** 与 Worker DreamingCompileSourceSchema 对齐：title≤500、note≤2000。 */
export const DREAMING_COMPILE_TITLE_MAX_CHARS = 500
export const DREAMING_COMPILE_NOTE_MAX_CHARS = 2000

/** 将 MemoryItem 转为编译请求输入；title/note 超长 slice，避免毒丸撑爆 schema。 */
export function toCompileInput(item: MemoryItem): DreamingCompileSourceInput | null {
  const text = buildSourceText(item)
  if (!text) {
    return null
  }
  const titleRaw =
    item.type === 'text_excerpt'
      ? item.payload.pageTitle?.trim() || item.clues.title?.trim()
      : item.payload.title.trim()
  const noteRaw = item.clues.note?.trim()
  const title = titleRaw ? titleRaw.slice(0, DREAMING_COMPILE_TITLE_MAX_CHARS) : undefined
  const note = noteRaw ? noteRaw.slice(0, DREAMING_COMPILE_NOTE_MAX_CHARS) : undefined
  return {
    id: item.id,
    type: item.type,
    text,
    ...(title ? { title } : {}),
    ...(note ? { note } : {})
  }
}

/**
 * 缺口扫描：按 updatedAt 升序扫库，取最旧至多 CANDIDATE_SCAN_LIMIT 条未编译源。
 * 已编译判定以命题存在为准；无命题时若 empty 标记仍覆盖当前 updatedAt 则跳过。
 * 返回 id 字典序（供游标 pick）；集合本身已是「最旧未编译」窗，避免新条目挤出旧缺口。
 */
async function listGapSourceIds(ownerId: string): Promise<string[]> {
  const meta = await memoryNotesMetaRepository.getMeta(ownerId)
  const emptyMarkers = meta?.emptyCompileSourceUpdatedAt ?? {}
  const gapIds: string[] = []
  /** 分页扫 oldest，避免一次拉全库；每页大小与扫描上限同量级。 */
  const pageSize = CANDIDATE_SCAN_LIMIT
  let offset = 0

  while (gapIds.length < CANDIDATE_SCAN_LIMIT) {
    const page = await memoryItemRepository.listByOwner({
      sort: 'oldest',
      limit: pageSize,
      offset
    })
    if (page.length === 0) {
      break
    }

    for (const item of page) {
      if (item.ownerId !== ownerId || item.deletedAt != null) {
        continue
      }

      const notes = await memoryNotesRepository.listBySource({
        ownerId,
        sourceMemoryItemId: item.id
      })

      if (notes.length > 0) {
        // 有命题 = 已编译；仅源前进（stale）才再入队
        const stale = notes.some(note => item.updatedAt > note.sourceUpdatedAt)
        if (stale) {
          gapIds.push(item.id)
        }
      } else {
        const markedAt = emptyMarkers[item.id]
        // empty 已处理且源未前进 → 不入队；标记缺失或源 updatedAt 前进 → 入队
        if (markedAt != null && item.updatedAt <= markedAt) {
          continue
        }
        gapIds.push(item.id)
      }

      if (gapIds.length >= CANDIDATE_SCAN_LIMIT) {
        break
      }
    }

    offset += page.length
    if (page.length < pageSize) {
      break
    }
  }

  gapIds.sort((left, right) => left.localeCompare(right))
  return gapIds
}

async function writePropositionsForSource(input: {
  ownerId: string
  item: MemoryItem
  dreamRunId: string
  propositions: Array<{ text: string; sourceQuote: string; topicAnchor: string[] }>
  accessToken: string
}): Promise<number> {
  // 重算复用：先删后写前快照旧向量（文本+模型未变则跳过重烧）
  const previousRows = await memoryNoteEmbeddingRepository.listBySource({
    ownerId: input.ownerId,
    sourceMemoryItemId: input.item.id
  })
  const previousByNoteId = new Map(previousRows.map(row => [row.id, row]))

  await memoryNotesRepository.deleteBySource({
    ownerId: input.ownerId,
    sourceMemoryItemId: input.item.id
  })
  await memoryNoteEmbeddingRepository.deleteBySource({
    ownerId: input.ownerId,
    sourceMemoryItemId: input.item.id
  })

  let written = 0
  const writtenRows: MemoryNoteRecord[] = []
  const capped = input.propositions.slice(0, DREAMING_MAX_PROPOSITIONS_PER_SOURCE)
  for (let index = 0; index < capped.length; index += 1) {
    const prop = capped[index]!
    const row = await memoryNotesRepository.putProposition({
      ownerId: input.ownerId,
      sourceMemoryItemId: input.item.id,
      sourceType: input.item.type,
      text: prop.text,
      sourceQuote: prop.sourceQuote,
      topicAnchor: prop.topicAnchor,
      dreamRunId: input.dreamRunId,
      sourceUpdatedAt: input.item.updatedAt,
      propositionIndex: index
    })
    if (row != null) {
      written += 1
      writtenRows.push(row)
    }
  }

  if (writtenRows.length > 0) {
    await embedPropositionsForWrittenNotes({
      accessToken: input.accessToken,
      notes: writtenRows.map(row => ({
        noteId: row.id,
        ownerId: row.ownerId,
        sourceMemoryItemId: row.sourceMemoryItemId,
        text: row.text,
        sourceQuote: row.sourceQuote
      })),
      previousByNoteId
    })
  }

  return written
}

/**
 * 解析某 source 的编译行状态。
 * 缺行 → omitted；有行则用行内 status（客户端已兼容旧 Worker）。
 */
export function resolveCompileSourceStatus(
  row: DreamingCompileResultRow | undefined
): DreamingCompileSourceStatus {
  if (row == null) {
    return 'omitted'
  }
  return row.status
}

export type CompileMemoryNotesTickResult = {
  skipped: boolean
  reason?: string
  /** 仅 ok + empty（已写库替换） */
  processedSources: number
  /** dropped + omitted（跳过写入、旧命题保留） */
  failedSources: number
  writtenPropositions: number
  deferred: boolean
  dreamRunId: string | null
  /** 本 tick 因 failed source 开了新 run，供下一 tick 重试 */
  restartedRunForRetry: boolean
}

function skippedTickResult(reason: string, deferred: boolean): CompileMemoryNotesTickResult {
  return {
    skipped: true,
    reason,
    processedSources: 0,
    failedSources: 0,
    writtenPropositions: 0,
    deferred,
    dreamRunId: null,
    restartedRunForRetry: false
  }
}

/**
 * 启动补跑是否到期：从未成功（lastRunAt 空）或距今超过一个闹钟周期。
 * 与 meta.lastRunAt / DREAMING_ALARM_PERIOD_MINUTES 对齐；不另造阈值。
 */
export function isCompileCatchUpDue(
  lastRunAt: string | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (lastRunAt == null || lastRunAt === '') {
    return true
  }
  const lastMs = Date.parse(lastRunAt)
  if (!Number.isFinite(lastMs)) {
    return true
  }
  const periodMs = DREAMING_ALARM_PERIOD_MINUTES * 60 * 1000
  return nowMs - lastMs >= periodMs
}

/**
 * SW 启动补跑：存在待编译缺口且上次成功编译超期（或从未成功）时跑一次 tick。
 * 复用 listGapSourceIds + meta.lastRunAt；失败只记日志，不阻塞启动。
 */
export async function maybeCatchUpCompileOnStartup(): Promise<void> {
  try {
    const ownerId = await getCurrentOwnerId()
    const gapIds = await listGapSourceIds(ownerId)
    if (gapIds.length === 0) {
      logger.info('Dreaming', '启动补跑跳过：无待编译缺口', { ownerId })
      return
    }

    const meta = await memoryNotesMetaRepository.getMeta(ownerId)
    if (!isCompileCatchUpDue(meta?.lastRunAt ?? null)) {
      logger.info('Dreaming', '启动补跑跳过：距上次成功仍在周期内', {
        ownerId,
        gapCount: gapIds.length,
        lastRunAt: meta?.lastRunAt ?? null
      })
      return
    }

    logger.info('Dreaming', '启动补跑：有缺口且上次成功超期，立即 tick', {
      ownerId,
      gapCount: gapIds.length,
      lastRunAt: meta?.lastRunAt ?? null
    })
    const result = await compileMemoryNotesTick()
    logger.info('Dreaming', '启动补跑 tick 完成', result)
  } catch (error) {
    logger.warn('Dreaming', '启动补跑失败（fail-open）', {
      error: error instanceof Error ? error.message : String(error)
    })
  }
}

/** 模块级 in-flight：并发 tick 不得双跑 LLM。 */
let compileTickInFlight: Promise<CompileMemoryNotesTickResult> | null = null

/** 一次 alarm tick：有界批次数；中断后续跑靠游标。 */
export async function compileMemoryNotesTick(): Promise<CompileMemoryNotesTickResult> {
  if (compileTickInFlight != null) {
    logger.info('Dreaming', '编译跳过：tick 已在进行中')
    return skippedTickResult('tick_in_flight', false)
  }

  compileTickInFlight = runCompileMemoryNotesTick().finally(() => {
    compileTickInFlight = null
  })
  return compileTickInFlight
}

/** 测试用：重置 in-flight 守卫（单测隔离）。 */
export function resetCompileMemoryNotesTickInFlightForTests(): void {
  compileTickInFlight = null
}

async function runCompileMemoryNotesTick(): Promise<CompileMemoryNotesTickResult> {
  // 优先读未开时编译产出召回主路径不读；空转避免烧远端 LLM + Embedding。
  // 仓内无独立 dreaming compile dev 开关；仅认 DREAMING_PREFER_READ_ENABLED。
  if (!DREAMING_PREFER_READ_ENABLED) {
    logger.info('Dreaming', '编译跳过：DREAMING_PREFER_READ_ENABLED=false')
    return skippedTickResult('prefer_read_disabled', false)
  }

  const settings = await getUserSettings()
  if (!settings.aiFeaturesEnabled) {
    logger.info('Dreaming', '编译跳过：aiFeaturesEnabled=false')
    return skippedTickResult('ai_disabled', false)
  }

  const accessToken = await getWorkerApiAccessToken()
  if (!accessToken) {
    logger.info('Dreaming', '编译跳过：未登录（Embed/托管门）')
    return skippedTickResult('not_signed_in', true)
  }

  const ownerId = await getCurrentOwnerId()
  const existingCursor = await memoryNotesMetaRepository.readRunCursor(ownerId)
  let cursor: DreamRunCursor = existingCursor ?? startDreamRun()
  if (existingCursor == null) {
    // 开新 run 不推进 lastRunAt（尚无成功进展）
    await memoryNotesMetaRepository.commitRunCursor(ownerId, cursor, undefined, {
      touchLastRunAt: false
    })
  }

  let gapIds = await listGapSourceIds(ownerId)
  logger.info('Dreaming', '缺口扫描完成', {
    ownerId,
    gapCount: gapIds.length,
    dreamRunId: cursor.dreamRunId,
    lastCursor: cursor.lastCursor || '(empty)'
  })

  let processedSources = 0
  let failedSources = 0
  let writtenPropositions = 0
  let deferred = false
  /** 每 tick 至多回绕一次，防止无限开新 run */
  let wrappedThisTick = false
  /** 本 tick 已尝试过的源（回绕时排除，避免同 tick 双跑 LLM） */
  const attemptedSourceIds = new Set<string>()

  for (let batchIndex = 0; batchIndex < DREAMING_COMPILE_MAX_BATCHES_PER_TICK; batchIndex += 1) {
    let pending = pickPendingSourceIdsAfterCursor(
      gapIds,
      cursor,
      DREAMING_COMPILE_BATCH_SIZE
    ).filter(id => !attemptedSourceIds.has(id))
    if (pending.length === 0) {
      // 游标停在高位、仍有不可达缺口 → 开新 run 回绕；重扫 gap，排除本 tick 已尝试 id
      if (!wrappedThisTick) {
        gapIds = await listGapSourceIds(ownerId)
        const unreachableGaps = gapIds.filter(
          id =>
            !attemptedSourceIds.has(id) &&
            (cursor.lastCursor === '' || id.localeCompare(cursor.lastCursor) <= 0)
        )
        if (unreachableGaps.length === 0) {
          break
        }
        cursor = startDreamRun()
        wrappedThisTick = true
        await memoryNotesMetaRepository.commitRunCursor(ownerId, cursor, undefined, {
          touchLastRunAt: false
        })
        logger.info('Dreaming', '游标回绕：pending 空但 gap 非空，开新 run 继续本 tick', {
          gapCount: gapIds.length,
          unreachableCount: unreachableGaps.length,
          dreamRunId: cursor.dreamRunId
        })
        pending = pickPendingSourceIdsAfterCursor(
          gapIds,
          cursor,
          DREAMING_COMPILE_BATCH_SIZE
        ).filter(id => !attemptedSourceIds.has(id))
        if (pending.length === 0) {
          break
        }
      } else {
        break
      }
    }

    for (const id of pending) {
      attemptedSourceIds.add(id)
    }

    const items: MemoryItem[] = []
    for (const id of pending) {
      const item = await memoryItemRepository.getById(id, ownerId)
      if (item != null && item.deletedAt == null) {
        items.push(item)
      }
    }
    const compileInputs = items
      .map(toCompileInput)
      .filter((row): row is DreamingCompileSourceInput => row != null)

    if (compileInputs.length === 0) {
      // 推进游标跳过空文本源（不推进 lastRunAt）
      for (const id of pending) {
        cursor = advanceDreamRunCursor(cursor, id)
      }
      await memoryNotesMetaRepository.commitRunCursor(ownerId, cursor, undefined, {
        touchLastRunAt: false
      })
      continue
    }

    const llm = await requestDreamingCompileBatch(compileInputs)
    if (!llm.ok) {
      if (llm.deferred) {
        deferred = true
        logger.info('Dreaming', '编译延后到下次 run', {
          errorCode: llm.errorCode,
          dreamRunId: cursor.dreamRunId
        })
      }
      break
    }

    // Q7：累计编译 prompt/completion token（与 commitRunCursor 串行，避免丢更新）
    await memoryNotesMetaRepository.recordCompileUsage(ownerId, llm.usage)

    const bySource = new Map(llm.results.map(row => [row.sourceId, row]))
    for (const item of items) {
      const row = bySource.get(item.id)
      const status = resolveCompileSourceStatus(row)
      const succeeded = status === 'ok' || status === 'empty'

      if (succeeded) {
        writtenPropositions += await writePropositionsForSource({
          ownerId,
          item,
          dreamRunId: cursor.dreamRunId,
          propositions: row?.propositions ?? [],
          accessToken
        })
        if (status === 'empty') {
          // empty：落已处理标记，跨 run 不再重编译（源 updatedAt 前进后重新入队）
          await memoryNotesMetaRepository.markEmptyCompileSource(ownerId, item.id, item.updatedAt)
        } else {
          // ok：有有效命题，清掉可能残留的 empty 标记
          await memoryNotesMetaRepository.clearEmptyCompileSource(ownerId, item.id)
        }
        processedSources += 1
      } else {
        // dropped / omitted：不删旧 notes / embeddings，保持可重试
        failedSources += 1
        logger.info('Dreaming', '编译跳过写入（保留旧命题）', {
          sourceId: item.id,
          status
        })
      }

      cursor = advanceDreamRunCursor(cursor, item.id)
      await memoryNotesMetaRepository.commitRunCursor(ownerId, cursor, undefined, {
        touchLastRunAt: succeeded
      })
    }
  }

  // 有 failed source 时开新 run：下一 tick 重新扫 gap 并重试（避免游标越过后永不重试）
  let restartedRunForRetry = false
  if (failedSources > 0) {
    cursor = startDreamRun()
    restartedRunForRetry = true
    logger.info('Dreaming', '因 failed source 开新 run 供重试', {
      failedSources,
      dreamRunId: cursor.dreamRunId
    })
  }

  const itemCount = await memoryNotesRepository.countByOwner(ownerId)
  // 失败/延后且无成功处理 → 不推进 lastRunAt
  await memoryNotesMetaRepository.commitRunCursor(ownerId, cursor, itemCount, {
    touchLastRunAt: processedSources > 0
  })

  logger.info('Dreaming', '编译 tick 完成', {
    dreamRunId: cursor.dreamRunId,
    processedSources,
    failedSources,
    writtenPropositions,
    deferred,
    restartedRunForRetry,
    wrappedThisTick,
    itemCount
  })

  return {
    skipped: false,
    processedSources,
    failedSources,
    writtenPropositions,
    deferred,
    dreamRunId: cursor.dreamRunId,
    restartedRunForRetry
  }
}

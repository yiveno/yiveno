import {
  clearBehaviorHistoryData,
  getBehaviorHistorySwitchStatus,
  importBehaviorHistory
} from '@/application/behavior/import-behavior-history-service'
import { countUnsyncedChromeBookmarkLeaves } from '@/application/capture/chrome-bookmark-sync-staleness'
import {
  ensureChromeBookmarksImported,
  getChromeBookmarkImportStatus,
  scheduleEnsureChromeBookmarksImportedIfNeeded
} from '@/application/capture/import-chrome-bookmarks-service'
import {
  LocalMemoryImportError,
  importLocalMemoryBackup
} from '@/application/capture/import-local-memory-service'
import { getBookmarkSyncAlignmentCached } from '@/application/memory/bookmark-sync-alignment-cache'
import {
  getLastBuiltBookmarkVaultTree,
  invalidateBookmarkVaultTreeCache,
  rememberBookmarkVaultTreeBuild
} from '@/application/memory/bookmark-vault-tree-cache'
import { generateGettingStartedClueSamples } from '@/application/onboarding/generate-getting-started-clue-samples'
import { readColdStartEnrichmentBatch } from '@/application/onboarding/cold-start-enrichment-batch-store'
import { readColdStartPipelineState } from '@/application/onboarding/cold-start-pipeline-service'
import { resolveVaultChromeBookmarkReadMode } from '@/application/vault/vault-chrome-bookmark-read-gate'
import {
  computeBookmarkVaultStructureHash,
  createEmptyBookmarkVaultIndex,
  mapChromeBookmarkTreeToVaultIndex
} from '@/core/memory/bookmark-vault-index'
import type {
  BehaviorHistoryImportStatusResponse,
  BookmarkSyncStalenessResponse,
  ChromeBookmarkImportStatusResponse,
  ClearBehaviorHistoryResponse,
  ColdStartStatusResponse,
  EnsureChromeBookmarksImportedResponse,
  GenerateGettingStartedClueSamplesResponse,
  GetBookmarkVaultTreeResponse,
  ImportBehaviorHistoryResponse,
  ImportLocalMemoryResponse
} from '@/core/messaging/import-messages'
import {
  parseGenerateGettingStartedClueSamplesPayload,
  parseImportLocalMemoryPayload
} from '@/core/messaging/import-messages'
import { t } from '@/infrastructure/i18n/t'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'
import { readChromeBookmarkDeleteTombstoneIds } from '@/infrastructure/storage/chrome-bookmark-delete-tombstone-storage'

/**
 * 书签 ensure（Vault 重试 / 内部续跑）：sync 门禁由 service 查；
 * completed 且库存 0 时重跑 bulk；其余 completed 时 finalize。
 */
export async function handleEnsureChromeBookmarksImported(): Promise<EnsureChromeBookmarksImportedResponse> {
  const startedAt = flowStart('Import', 'ensure Chrome 书签同步')
  try {
    const state = await ensureChromeBookmarksImported({ rerunWhenInventoryEmpty: true })
    flowOk('Import', 'ensure Chrome 书签同步', startedAt, {
      status: state.status,
      importedCount: state.importedCount,
      totalCount: state.totalCount ?? null
    })
    return { ok: true, state }
  } catch (error) {
    flowFail('Import', 'ensure Chrome 书签同步', startedAt, error)
    return {
      ok: false,
      errorCode: 'IMPORT_STATUS_READ_FAILED',
      ...(error instanceof Error ? { error: error.message } : {})
    }
  }
}

/** 返回浏览习惯开关态与读取进度。 */
export async function handleGetBehaviorHistoryImportStatus(): Promise<BehaviorHistoryImportStatusResponse> {
  const startedAt = flowStart('Import', '读取浏览习惯状态')
  try {
    const status = await getBehaviorHistorySwitchStatus()
    flowOk('Import', '读取浏览习惯状态', startedAt, {
      enabled: status.enabled,
      intent: status.intent,
      permissionGranted: status.permissionGranted,
      statsCount: status.statsCount,
      status: status.state?.status ?? null,
      importedCount: status.state?.importedCount ?? null
    })
    return {
      ok: true,
      state: status.state,
      enabled: status.enabled,
      intent: status.intent,
      permissionGranted: status.permissionGranted,
      statsCount: status.statsCount
    }
  } catch (error) {
    flowFail('Import', '读取浏览习惯状态', startedAt, error)
    return {
      ok: false,
      errorCode: 'BEHAVIOR_IMPORT_STATUS_READ_FAILED',
      ...(error instanceof Error ? { error: error.message } : {})
    }
  }
}

/** 启动浏览习惯读取（90 天聚合 / 增量刷新）。 */
export async function handleImportBehaviorHistory(): Promise<ImportBehaviorHistoryResponse> {
  const startedAt = flowStart('Import', '读取浏览习惯')
  try {
    const state = await importBehaviorHistory()
    flowOk('Import', '读取浏览习惯', startedAt, {
      status: state.status,
      importedCount: state.importedCount,
      skippedCount: state.skippedCount,
      errorCode: state.errorCode ?? null
    })
    return { ok: true, state }
  } catch (error) {
    flowFail('Import', '读取浏览习惯', startedAt, error)
    return {
      ok: false,
      errorCode: 'BEHAVIOR_IMPORT_START_FAILED',
      ...(error instanceof Error ? { error: error.message } : {})
    }
  }
}

/** 清除当前 owner 行为数据。 */
export async function handleClearBehaviorHistory(): Promise<ClearBehaviorHistoryResponse> {
  const startedAt = flowStart('Import', '清除行为数据')
  try {
    const { deleted } = await clearBehaviorHistoryData()
    flowOk('Import', '清除行为数据', startedAt, { deleted })
    return { ok: true, deleted }
  } catch (error) {
    flowFail('Import', '清除行为数据', startedAt, error)
    return {
      ok: false,
      errorCode: 'BEHAVIOR_CLEAR_FAILED',
      ...(error instanceof Error ? { error: error.message } : {})
    }
  }
}

/** 返回 Chrome 书签导入进度（成功路径静默；轮询高频，避免刷屏）。 */
export async function handleGetChromeBookmarkImportStatus(): Promise<ChromeBookmarkImportStatusResponse> {
  const startedAt = Date.now()
  try {
    const state = await getChromeBookmarkImportStatus()
    // Side Panel / GS 读状态时顺便会话级补洞（sync 开且 Memory 被掏空后的 completed 残留；关 sync 门内早退）
    scheduleEnsureChromeBookmarksImportedIfNeeded('import_status_read')
    return { ok: true, state }
  } catch (error) {
    flowFail('Import', '读取书签导入状态', startedAt, error)
    return {
      ok: false,
      errorCode: 'IMPORT_STATUS_READ_FAILED',
      ...(error instanceof Error ? { error: error.message } : {})
    }
  }
}

/** 返回冷启动三阶段门禁进度（成功路径静默；轮询高频，避免刷屏）。 */
export async function handleGetColdStartStatus(): Promise<ColdStartStatusResponse> {
  const startedAt = Date.now()
  try {
    const [state, enrichmentBatch] = await Promise.all([
      readColdStartPipelineState(),
      readColdStartEnrichmentBatch()
    ])
    return { ok: true, state, enrichmentBatch }
  } catch (error) {
    flowFail('ColdStart', '读取冷启动门禁状态', startedAt, error)
    return {
      ok: false,
      errorCode: 'COLD_START_STATUS_READ_FAILED',
      ...(error instanceof Error ? { error: error.message } : {})
    }
  }
}

/** Getting Started：生成示意 clue（LLM 或模板回退）。 */
export async function handleGenerateGettingStartedClueSamples(
  payload: unknown
): Promise<GenerateGettingStartedClueSamplesResponse> {
  const startedAt = flowStart('Onboarding', '生成 GS 示意 clue')
  try {
    const parsed = parseGenerateGettingStartedClueSamplesPayload(payload)
    const tree = await handleGetBookmarkVaultTree({})
    if (!tree.ok || !('index' in tree) || !tree.index) {
      flowFail('Onboarding', '生成 GS 示意 clue', startedAt, new Error('vault_tree_unavailable'))
      return { ok: false, errorCode: 'VAULT_TREE_READ_FAILED' }
    }

    const result = await generateGettingStartedClueSamples({
      nodes: tree.index.nodes,
      fallbackClue: parsed.fallbackClue ?? 'something I bookmarked'
    })
    if (!result) {
      return { ok: false, errorCode: 'GS_CLUE_SAMPLES_FAILED', error: 'no_clues' }
    }
    flowOk('Onboarding', '生成 GS 示意 clue', startedAt, {
      origin: result.origin,
      fromCache: result.fromCache,
      clueCount: result.clues.length
    })
    return {
      ok: true,
      clues: result.clues,
      origin: result.origin,
      chromeId: result.chromeId,
      title: result.title,
      ...(result.url ? { url: result.url } : {}),
      fromCache: result.fromCache
    }
  } catch (error) {
    flowFail('Onboarding', '生成 GS 示意 clue', startedAt, error)
    return {
      ok: false,
      errorCode: 'GS_CLUE_SAMPLES_FAILED',
      ...(error instanceof Error ? { error: error.message } : {})
    }
  }
}

function toChromeTreeInput(node: chrome.bookmarks.BookmarkTreeNode): {
  id: string
  title?: string
  url?: string
  dateAdded?: number
  children?: ReturnType<typeof toChromeTreeInput>[]
} {
  return {
    id: node.id,
    ...(node.title !== undefined ? { title: node.title } : {}),
    ...(node.url !== undefined ? { url: node.url } : {}),
    ...(typeof node.dateAdded === 'number' ? { dateAdded: node.dateAdded } : {}),
    ...(node.children ? { children: node.children.map(child => toChromeTreeInput(child)) } : {})
  }
}

export interface GetBookmarkVaultTreeOptions {
  clientHash?: string | undefined
}

/** 读取 Chrome 书签扁平索引并与 Memory 对齐（只读 · ADR-031 同步门控）。 */
export async function handleGetBookmarkVaultTree(
  options: GetBookmarkVaultTreeOptions = {}
): Promise<GetBookmarkVaultTreeResponse> {
  const startedAt = flowStart('Import', '读取书签目录树')
  try {
    // 先对齐表 + 读模式：同步关且无已入库可跳过 getTree（与 Side Panel IDB 口径一致）
    const alignment = await getBookmarkSyncAlignmentCached()
    const readMode = await resolveVaultChromeBookmarkReadMode(alignment)

    if (readMode === 'empty') {
      const importState = await getChromeBookmarkImportStatus()
      const index = createEmptyBookmarkVaultIndex()
      const structureHash = computeBookmarkVaultStructureHash(index)
      const syncReady = importState?.status === 'completed'
      if (options.clientHash && options.clientHash === structureHash) {
        const last = getLastBuiltBookmarkVaultTree()
        if (last && last.structureHash === structureHash) {
          flowOk('Import', '读取书签目录树', startedAt, {
            bookmarkCount: 0,
            syncReady,
            unchanged: true,
            readMode
          })
          return {
            ok: true,
            unchanged: true,
            structureHash,
            bookmarkCount: 0,
            syncReady
          }
        }
      }
      rememberBookmarkVaultTreeBuild(index, structureHash)
      flowOk('Import', '读取书签目录树', startedAt, {
        bookmarkCount: 0,
        syncReady,
        unchanged: false,
        readMode
      })
      return {
        ok: true,
        index,
        structureHash,
        bookmarkCount: 0,
        syncReady
      }
    }

    const [chromeTree, importState, tombstonedChromeBookmarkIds] = await Promise.all([
      chrome.bookmarks.getTree(),
      getChromeBookmarkImportStatus(),
      readChromeBookmarkDeleteTombstoneIds()
    ])

    const index = mapChromeBookmarkTreeToVaultIndex(
      chromeTree.map(node => toChromeTreeInput(node)),
      alignment.byChromeBookmarkId,
      {
        unnamedFolderTitle: t('vault_folder_unnamed'),
        memoryIdByUrl: alignment.byUrl,
        noteByMemoryId: alignment.noteByMemoryId,
        savedAtByMemoryId: alignment.savedAtByMemoryId,
        tombstonedChromeBookmarkIds,
        ...(readMode === 'aligned_only' ? { onlyAligned: true } : {})
      }
    )

    const structureHash = computeBookmarkVaultStructureHash(index)
    const syncReady = importState?.status === 'completed'

    if (options.clientHash && options.clientHash === structureHash) {
      const last = getLastBuiltBookmarkVaultTree()
      if (last && last.structureHash === structureHash) {
        flowOk('Import', '读取书签目录树', startedAt, {
          bookmarkCount: index.bookmarkCount,
          syncReady,
          unchanged: true,
          readMode
        })
        return {
          ok: true,
          unchanged: true,
          structureHash,
          bookmarkCount: index.bookmarkCount,
          syncReady
        }
      }
    }

    rememberBookmarkVaultTreeBuild(index, structureHash)

    flowOk('Import', '读取书签目录树', startedAt, {
      bookmarkCount: index.bookmarkCount,
      syncReady,
      unchanged: false,
      readMode
    })
    return {
      ok: true,
      index,
      structureHash,
      bookmarkCount: index.bookmarkCount,
      syncReady
    }
  } catch (error) {
    flowFail('Import', '读取书签目录树', startedAt, error)
    invalidateBookmarkVaultTreeCache()
    return {
      ok: false,
      errorCode: 'VAULT_TREE_READ_FAILED',
      ...(error instanceof Error ? { error: error.message } : {})
    }
  }
}

/** Chrome 书签树结构变更：失效 SW 侧索引缓存。 */
export function invalidateBookmarkVaultTreeOnChromeChange(): void {
  invalidateBookmarkVaultTreeCache()
}

/** 恢复本地 Backup JSON（含 L3）。 */
export async function handleImportLocalMemory(
  payload: unknown
): Promise<ImportLocalMemoryResponse> {
  const startedAt = flowStart('Import', '本地 Backup 恢复')
  try {
    const input = parseImportLocalMemoryPayload(payload)
    const result = await importLocalMemoryBackup({ content: input.content })
    invalidateBookmarkVaultTreeOnChromeChange()
    flowOk('Import', '本地 Backup 恢复', startedAt, result)
    return { ok: true, ...result }
  } catch (error) {
    if (error instanceof LocalMemoryImportError) {
      flowFail('Import', '本地 Backup 恢复', startedAt, error)
      return { ok: false, errorCode: error.errorCode, error: error.message }
    }
    flowFail('Import', '本地 Backup 恢复', startedAt, error)
    return {
      ok: false,
      errorCode: 'LOCAL_IMPORT_FAILED',
      ...(error instanceof Error ? { error: error.message } : {})
    }
  }
}

/** 同步关时未进库的 Chrome 书签叶子数（只读计数）。 */
export async function handleGetBookmarkSyncStaleness(): Promise<BookmarkSyncStalenessResponse> {
  const startedAt = flowStart('Import', '读取书签同步 stale 计数')
  try {
    const unsyncedCount = await countUnsyncedChromeBookmarkLeaves()
    flowOk('Import', '读取书签同步 stale 计数', startedAt, { unsyncedCount })
    return { ok: true, unsyncedCount }
  } catch (error) {
    flowFail('Import', '读取书签同步 stale 计数', startedAt, error)
    return {
      ok: false,
      errorCode: 'IMPORT_STATUS_READ_FAILED',
      ...(error instanceof Error ? { error: error.message } : {})
    }
  }
}

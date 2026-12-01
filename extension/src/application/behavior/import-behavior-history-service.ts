/**
 * 浏览习惯：请求 history 可选权限（仅页面）→ chrome.history.search 游标分页 → upsert。
 * 本地-only；重导入 max 合并；计数永不下降；关开关只停读取不删行。
 */

import {
  BEHAVIOR_HISTORY_IMPORT_STORAGE_KEY,
  BehaviorHistoryImportStateSchema,
  type BehaviorHistoryImportState
} from '@/core/behavior/behavior-history-import-state'
import { USER_SETTINGS_STORAGE_KEY } from '@/core/settings/user-settings'
import { getCurrentOwnerId } from '@/infrastructure/identity/local-profile-service'
import { behaviorStatsRepository } from '@/infrastructure/indexeddb/behavior-stats-repository'
import {
  readChromeStorageLocal,
  removeChromeStorageLocal,
  writeChromeStorageLocal
} from '@/infrastructure/storage/chrome-storage-local'
import { logger } from '@/infrastructure/logging/logger'

const HISTORY_BATCH_SIZE = 1000
const HISTORY_WINDOW_MS = 90 * 24 * 60 * 60 * 1000
const PROGRESS_WRITE_EVERY = 200

let importInFlight: Promise<BehaviorHistoryImportState> | null = null
/** 在途取消标记：下一轮 history.search 前检查。 */
let importCancelRequested = false

function yieldToEventLoop(): Promise<void> {
  return new Promise(resolve => {
    setTimeout(resolve, 0)
  })
}

/** 读取导入状态（不触发导入）。 */
export async function getBehaviorHistoryImportStatus(): Promise<BehaviorHistoryImportState | null> {
  return readChromeStorageLocal(
    BEHAVIOR_HISTORY_IMPORT_STORAGE_KEY,
    BehaviorHistoryImportStateSchema
  )
}

export async function writeBehaviorHistoryImportState(
  state: BehaviorHistoryImportState
): Promise<void> {
  await writeChromeStorageLocal(
    BEHAVIOR_HISTORY_IMPORT_STORAGE_KEY,
    BehaviorHistoryImportStateSchema.parse(state)
  )
}

export async function clearBehaviorHistoryImportState(): Promise<void> {
  await removeChromeStorageLocal(BEHAVIOR_HISTORY_IMPORT_STORAGE_KEY)
}

/**
 * 读原始存储判断浏览习惯开关意图。
 * 字段存在时取其值；缺失时按当前 owner 的 behavior_stats 行数推断（有行 → true）。
 * 不用 parseUserSettings，避免 default(false) 掩盖字段缺失。
 */
export async function resolveBehaviorHistoryIntent(): Promise<boolean> {
  const result = await chrome.storage.local.get(USER_SETTINGS_STORAGE_KEY)
  const raw = result[USER_SETTINGS_STORAGE_KEY]
  if (raw && typeof raw === 'object' && 'behaviorHistoryEnabled' in raw) {
    const value = (raw as Record<string, unknown>).behaviorHistoryEnabled
    if (typeof value === 'boolean') {
      return value
    }
  }
  const ownerId = await getCurrentOwnerId()
  const rows = await behaviorStatsRepository.listByOwner(ownerId)
  return rows.length > 0
}

/** 浏览习惯开关状态（Settings / 闹钟共用）。 */
export type BehaviorHistorySwitchStatus = {
  /** 有效态 = intent && permissionGranted */
  enabled: boolean
  intent: boolean
  permissionGranted: boolean
  /** 当前 owner 的 behavior_stats 真实行数 */
  statsCount: number
  state: BehaviorHistoryImportState | null
}

/** 汇总开关有效态、权限、真实行数与导入状态。 */
export async function getBehaviorHistorySwitchStatus(): Promise<BehaviorHistorySwitchStatus> {
  const [intent, permissionGranted, state, ownerId] = await Promise.all([
    resolveBehaviorHistoryIntent(),
    requestHistoryPermission(),
    getBehaviorHistoryImportStatus(),
    getCurrentOwnerId()
  ])
  const rows = await behaviorStatsRepository.listByOwner(ownerId)
  const statsCount = rows.length
  return {
    enabled: intent && permissionGranted,
    intent,
    permissionGranted,
    statsCount,
    state
  }
}

/**
 * SW 内无用户手势，permissions 的 request API 恒抛 gesture 错误——
 * 即使权限已授予也一样（2026-11-24 真机实证：contains 为 true 时 request 仍抛）。
 * 因此 SW 侧只做 contains 检查，绝不调 request；授权由 Settings 页开关 handler 的首个 await 负责。
 */
export async function requestHistoryPermission(): Promise<boolean> {
  return chrome.permissions.contains({ permissions: ['history'] })
}

/**
 * 请求取消在途导入；等待 in-flight 落定后返回其终态（无在途则 null）。
 */
export async function cancelBehaviorHistoryImport(): Promise<BehaviorHistoryImportState | null> {
  if (!importInFlight) {
    importCancelRequested = false
    return null
  }
  importCancelRequested = true
  logger.info('BehaviorImport', '已请求取消浏览习惯读取')
  try {
    return await importInFlight
  } finally {
    importCancelRequested = false
  }
}

/**
 * 启动导入（去重 in-flight）。
 * 权限拒绝 → failed + BEHAVIOR_IMPORT_PERMISSION_DENIED，不写任何行为行。
 */
export async function importBehaviorHistory(): Promise<BehaviorHistoryImportState> {
  if (importInFlight) {
    return importInFlight
  }
  importCancelRequested = false
  importInFlight = runBehaviorHistoryImport().finally(() => {
    importInFlight = null
    importCancelRequested = false
  })
  return importInFlight
}

/**
 * 清除当前 owner 行为表 + 导入状态。
 * 先取消在途导入并等落定，避免清除后被在途写回。
 */
export async function clearBehaviorHistoryData(): Promise<{ deleted: number }> {
  await cancelBehaviorHistoryImport()
  const ownerId = await getCurrentOwnerId()
  const deleted = await behaviorStatsRepository.clearByOwner(ownerId)
  await clearBehaviorHistoryImportState()
  logger.info('BehaviorImport', '已清除行为数据与导入状态', { ownerId, deleted })
  return { deleted }
}

async function runBehaviorHistoryImport(): Promise<BehaviorHistoryImportState> {
  const startedAt = new Date().toISOString()
  const previousState = await getBehaviorHistoryImportStatus()
  logger.info('BehaviorImport', '浏览习惯读取开始')

  const granted = await requestHistoryPermission()
  if (!granted) {
    const denied: BehaviorHistoryImportState = {
      status: 'failed',
      importedCount: 0,
      skippedCount: 0,
      startedAt,
      completedAt: new Date().toISOString(),
      errorCode: 'BEHAVIOR_IMPORT_PERMISSION_DENIED'
    }
    await writeBehaviorHistoryImportState(denied)
    logger.info('BehaviorImport', '未获得 history 权限，未读取任何记录')
    return denied
  }

  const ownerId = await getCurrentOwnerId()
  const nowMs = Date.now()
  const windowStart = nowMs - HISTORY_WINDOW_MS
  let endTime = nowMs
  let importedCount = 0
  let skippedCount = 0
  let scannedCount = 0

  const running: BehaviorHistoryImportState = {
    status: 'running',
    importedCount: 0,
    skippedCount: 0,
    scannedCount: 0,
    startedAt
  }
  await writeBehaviorHistoryImportState(running)

  async function restorePreviousOrClear(): Promise<BehaviorHistoryImportState | null> {
    if (previousState) {
      await writeBehaviorHistoryImportState(previousState)
      return previousState
    }
    await clearBehaviorHistoryImportState()
    return null
  }

  try {
    if (!chrome.history?.search) {
      throw new Error('chrome.history.search 不可用')
    }

    while (endTime > windowStart) {
      if (importCancelRequested) {
        const restored = await restorePreviousOrClear()
        logger.info('BehaviorImport', '浏览习惯读取已取消，恢复进入前状态', {
          hadPrevious: previousState != null
        })
        return (
          restored ?? {
            status: 'failed',
            importedCount: 0,
            skippedCount: 0,
            startedAt,
            completedAt: new Date().toISOString(),
            errorCode: 'BEHAVIOR_IMPORT_READ_FAILED',
            error: 'cancelled'
          }
        )
      }

      const batch = await chrome.history.search({
        text: '',
        startTime: windowStart,
        endTime,
        maxResults: HISTORY_BATCH_SIZE
      })
      if (batch.length === 0) {
        break
      }

      let oldestInBatch = endTime
      for (const item of batch) {
        scannedCount += 1
        const url = item.url?.trim()
        const visitCount = item.visitCount ?? 0
        const lastVisitTime = item.lastVisitTime ?? 0
        if (lastVisitTime > 0 && lastVisitTime < oldestInBatch) {
          oldestInBatch = lastVisitTime
        }
        if (!url || visitCount <= 0) {
          skippedCount += 1
          continue
        }
        try {
          const row = await behaviorStatsRepository.upsert({
            ownerId,
            url,
            visitCount,
            lastVisitTime,
            totalDwellMs: 0
          })
          if (row) {
            importedCount += 1
          } else {
            skippedCount += 1
          }
        } catch {
          skippedCount += 1
        }
      }

      if (scannedCount % PROGRESS_WRITE_EVERY < batch.length) {
        await writeBehaviorHistoryImportState({
          status: 'running',
          importedCount,
          skippedCount,
          scannedCount,
          startedAt
        })
        await yieldToEventLoop()
      }

      // 游标：下一批 endTime = 本批最老 lastVisitTime（严格更早，避免死循环）
      if (oldestInBatch >= endTime || batch.length < HISTORY_BATCH_SIZE) {
        if (batch.length < HISTORY_BATCH_SIZE) {
          break
        }
        // 同毫秒撞车：微移
        endTime = oldestInBatch - 1
      } else {
        endTime = oldestInBatch
      }
      if (endTime <= windowStart) {
        break
      }
    }

    if (importCancelRequested) {
      const restored = await restorePreviousOrClear()
      logger.info('BehaviorImport', '浏览习惯读取已取消（批间），恢复进入前状态')
      return (
        restored ?? {
          status: 'failed',
          importedCount: 0,
          skippedCount: 0,
          startedAt,
          completedAt: new Date().toISOString(),
          errorCode: 'BEHAVIOR_IMPORT_READ_FAILED',
          error: 'cancelled'
        }
      )
    }

    const completed: BehaviorHistoryImportState = {
      status: 'completed',
      importedCount,
      skippedCount,
      scannedCount,
      startedAt,
      completedAt: new Date().toISOString()
    }
    await writeBehaviorHistoryImportState(completed)
    logger.info('BehaviorImport', '浏览习惯读取完成', {
      importedCount,
      skippedCount,
      scannedCount
    })
    return completed
  } catch (error) {
    if (importCancelRequested) {
      const restored = await restorePreviousOrClear()
      logger.info('BehaviorImport', '浏览习惯读取取消期间异常，恢复进入前状态')
      return (
        restored ?? {
          status: 'failed',
          importedCount: 0,
          skippedCount: 0,
          startedAt,
          completedAt: new Date().toISOString(),
          errorCode: 'BEHAVIOR_IMPORT_READ_FAILED',
          error: 'cancelled'
        }
      )
    }
    const failed: BehaviorHistoryImportState = {
      status: 'failed',
      importedCount,
      skippedCount,
      scannedCount,
      startedAt,
      completedAt: new Date().toISOString(),
      errorCode: 'BEHAVIOR_IMPORT_READ_FAILED',
      error: error instanceof Error ? error.message : String(error)
    }
    await writeBehaviorHistoryImportState(failed)
    logger.warn('BehaviorImport', '浏览习惯读取失败', {
      error: failed.error,
      importedCount,
      skippedCount
    })
    return failed
  }
}

import { z } from 'zod'
import { STORAGE_KEYS } from '@yiveno/types'

/**
 * 云同步运行态（完成时间 / 进行中 / 失败），与水位 SyncPrefs 分离。
 * lastPulledAt / lastPushedAt 仍是水位；本对象 lastCompletedAt 才是「上次同步完成」墙钟。
 */
export const SyncRuntimeStateSchema = z.enum([
  'idle', // 空闲
  'running', // 同步进行中
  'error' // 最近一次失败
])

/**
 * 同步进度阶段（写入 runtime；UI 映射 i18n）。
 * 仅标注当前真实段；有分片计数的段才配 progressProcessed/Total。
 */
export const SyncRuntimeProgressPhaseSchema = z.enum([
  'align_local', // 开同步：本机盖云（整侧 replace · 开段用并集 total）
  'align_remote', // 开同步：云盖本机（pull+本机写 · 开段用云端 total）
  'align_merge', // 开同步：双边合并（pull+replace · 开段用并集上界）
  'pull', // 增量：云端 pull（已知 remoteCount 时 counted；否则仅阶段）
  'push', // 增量：摘录 push（按批 counted；空段仅阶段）
  'asset', // 偏好/附注 asset push（按片 counted；空段仅阶段）
  'media' // 图片字节上传/下拉（用户主动同步等待段 · 原始张数计数）
])

export type SyncRuntimeProgressPhase = z.infer<typeof SyncRuntimeProgressPhaseSchema>

export const SyncRuntimeSchema = z.object({
  /** 当前运行态 */
  state: SyncRuntimeStateSchema,
  /** running 起始墙钟；用于页面 stale 自愈 */
  startedAt: z.string().datetime().optional(),
  /** 最近一次成功完成的墙钟（非水位） */
  lastCompletedAt: z.string().datetime().optional(),
  /** 最近一次失败的 errorCode（成功时清除） */
  lastErrorCode: z.string().optional(),
  /**
   * 当前进度阶段。成功收起时清除；失败保留以便状态行停在真实位置。
   */
  progressPhase: SyncRuntimeProgressPhaseSchema.optional(),
  /**
   * 已完成批次数（条数累计）。仅分片段写入；禁止估算推进。
   */
  progressProcessed: z.number().int().nonnegative().optional(),
  /**
   * 本段总数（开段时已知）。仅分片段写入；缺省或与 processed 不成对 → UI 未知段空槽。
   */
  progressTotal: z.number().int().positive().optional(),
  /**
   * 计数字段版本标记。仅本阶段原始计数写入时置 `'raw'`。
   * 缺标记的旧 storage 残留（含 continuum 折算帧）不得当 counted 展示。
   */
  progressCountKind: z.literal('raw').optional()
})

export type SyncRuntime = z.infer<typeof SyncRuntimeSchema>

/** 写入侧原始计数标记（与 progressProcessed/Total 成对出现）。 */
export const SYNC_PROGRESS_COUNT_KIND_RAW = 'raw' as const

/** 是否为本阶段原始计数（有成对 processed/total 且带 raw 标记）。 */
export function hasTrustedRawProgressCounts(
  runtime:
    | Pick<SyncRuntime, 'progressProcessed' | 'progressTotal' | 'progressCountKind'>
    | null
    | undefined
): boolean {
  if (!runtime || runtime.progressCountKind !== SYNC_PROGRESS_COUNT_KIND_RAW) {
    return false
  }
  return (
    typeof runtime.progressProcessed === 'number' &&
    typeof runtime.progressTotal === 'number' &&
    Number.isFinite(runtime.progressProcessed) &&
    Number.isFinite(runtime.progressTotal) &&
    runtime.progressTotal > 0 &&
    runtime.progressProcessed >= 0
  )
}

/**
 * 有计数但对但无 raw 标记 → 旧残留（含 continuum），不得当真实段。
 */
export function isUntrustedProgressCountResidual(
  runtime:
    | Pick<SyncRuntime, 'progressProcessed' | 'progressTotal' | 'progressCountKind'>
    | null
    | undefined
): boolean {
  if (!runtime || runtime.progressCountKind === SYNC_PROGRESS_COUNT_KIND_RAW) {
    return false
  }
  return (
    typeof runtime.progressProcessed === 'number' &&
    typeof runtime.progressTotal === 'number' &&
    Number.isFinite(runtime.progressProcessed) &&
    Number.isFinite(runtime.progressTotal) &&
    runtime.progressTotal > 0 &&
    runtime.progressProcessed >= 0
  )
}

/** chrome.storage.local 键名。 */
export const SYNC_RUNTIME_STORAGE_KEY = STORAGE_KEYS.SYNC_RUNTIME

/** running 超过此时长按 idle 展示（SW 被杀残留自愈）。 */
export const SYNC_RUNTIME_STALE_RUNNING_MS = 5 * 60 * 1000

/** 默认运行态（空闲、无完成时间）。 */
export function createDefaultSyncRuntime(): SyncRuntime {
  return { state: 'idle' }
}

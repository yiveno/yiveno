import { z } from 'zod'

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
  'align_local', // 开同步：本机盖云（整侧 replace · 无中间计数）
  'align_remote', // 开同步：云盖本机（pull+本机写 · 无中间计数）
  'align_merge', // 开同步：双边合并（pull+replace · 无中间计数）
  'pull', // 增量/对齐：云端 pull（开段 counted：已知 remoteCount 或延续/bootstrap）
  'push', // 增量：摘录 push（按 2000 批 · 可计数；空段延续分母）
  'asset' // 偏好/附注 asset push（按 2000 片 · 可计数；空段延续分母）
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
   * 本段总数（开段时已知）。仅分片段写入；缺省或与 processed 不成对 → UI 不显示百分比。
   */
  progressTotal: z.number().int().positive().optional()
})

export type SyncRuntime = z.infer<typeof SyncRuntimeSchema>

/** chrome.storage.local 键名。 */
export const SYNC_RUNTIME_STORAGE_KEY = 'yiveno:sync_runtime' as const

/** running 超过此时长按 idle 展示（SW 被杀残留自愈）。 */
export const SYNC_RUNTIME_STALE_RUNNING_MS = 5 * 60 * 1000

/** 默认运行态（空闲、无完成时间）。 */
export function createDefaultSyncRuntime(): SyncRuntime {
  return { state: 'idle' }
}

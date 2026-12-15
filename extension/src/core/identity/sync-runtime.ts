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

export const SyncRuntimeSchema = z.object({
  /** 当前运行态 */
  state: SyncRuntimeStateSchema,
  /** running 起始墙钟；用于页面 stale 自愈 */
  startedAt: z.string().datetime().optional(),
  /** 最近一次成功完成的墙钟（非水位） */
  lastCompletedAt: z.string().datetime().optional(),
  /** 最近一次失败的 errorCode（成功时清除） */
  lastErrorCode: z.string().optional()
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

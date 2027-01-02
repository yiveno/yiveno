import { z } from 'zod'

import { PushBackoffStateSchema } from '@/core/identity/sync-push-backoff'
import { STORAGE_KEYS } from '@yiveno/types'
import {
  PushDeadLetterEntrySchema,
  PushDeadLettersSchema
} from '@/core/identity/sync-push-dead-letter'

/**
 * 云同步偏好。
 * 默认 enabled=false：登录 ≠ 自动上传。
 */
/** pull 游标：与 Worker MemoryPullCursor 同构（ASC 排他下界）。 */
export const MemoryPullCursorSchema = z.object({
  updatedAt: z.string().datetime(),
  id: z.string().uuid()
})

export type MemoryPullCursor = z.infer<typeof MemoryPullCursorSchema>

export const SyncPrefsSchema = z.object({
  /** 是否开启云同步；缺省由 createDefaultSyncPrefs 补 false（登录 ≠ 自动上传） */
  enabled: z.boolean(),
  lastPulledAt: z.string().datetime().optional(),
  /**
   * 多页 pull 未完成时的续拉游标；完成拉全后物理移除。
   * 中途失败保留 → 下次从游标续拉，不重拉已 merge 页。
   */
  lastPullCursor: MemoryPullCursorSchema.optional(),
  lastPushedAt: z.string().datetime().optional(),
  /**
   * 增量/首次大窗 push 中途游标（按 (updatedAt, id) 排他下界）；
   * 每批成功后随 lastPushedAt 落盘，SW 被杀重开续推不重推已推批、且同刻集群不漏推；
   * 整轮 push 完成后物理移除。
   */
  lastPushCursor: MemoryPullCursorSchema.optional(),
  /**
   * asset 通道独立水位（ADR-033）；缺失 = 从未对齐。
   * resetSyncPrefsToDefault 整对象替换为默认 → 物理移除（与 lastPushedAt 同纪律）。
   */
  assetLastPulledAt: z.string().datetime().optional(),
  assetLastPushedAt: z.string().datetime().optional(),
  /**
   * 媒体 refs 独立水位（ADR-035）；F 批仅 push；pull 由 G 批接线。
   * reset 时物理移除。
   */
  mediaRefLastPulledAt: z.string().datetime().optional(),
  mediaRefLastPushedAt: z.string().datetime().optional(),
  /** 媒体字节上传瞬时失败退避（与摘录 pushBackoff 解耦）。 */
  mediaPushBackoff: PushBackoffStateSchema.optional(),
  /** 媒体 refs/字节下拉瞬时失败退避。 */
  mediaPullBackoff: PushBackoffStateSchema.optional(),
  /** 媒体上传死信（键 = ``${sha256}:${variant}` ``）。 */
  mediaPushDeadLetters: z.record(z.string().min(1), PushDeadLetterEntrySchema).optional(),
  /**
   * Asset 通道死信（键 = bookmark `urlKey` 或 noteEntry `id`）。
   * 二分隔离后跳过同 updatedAt；手动同步清零（P1-09）。
   */
  assetPushDeadLetters: z.record(z.string().min(1), PushDeadLetterEntrySchema).optional(),
  /**
   * 亲写偏好首次对齐并集超 20000：阻断 asset 水位推进（I1）。
   * 摘录同步照跑；用户改短后下一轮自动重试并清除本标志。
   */
  assetPreferenceMergeBlocked: z.boolean().optional(),
  /**
   * 增量 push 死信表（条目 id → 隔离标记）。
   * 缺省 / 空 = 无死信；旧数据无此字段兼容。reset 时物理移除。
   */
  pushDeadLetters: PushDeadLettersSchema.optional(),
  /**
   * 增量 push 瞬时失败退避。
   * 缺省 = 无退避；成功清零。reset 时物理移除。
   */
  pushBackoff: PushBackoffStateSchema.optional(),
  /**
   * 墓碑回收设备水位上报用持久设备 ID 兜底（优先复用 deviceSession.deviceId）。
   */
  syncDeviceId: z.string().min(1).optional()
})

export type SyncPrefs = z.infer<typeof SyncPrefsSchema>

/** chrome.storage.local 键名。 */
export const SYNC_PREFS_STORAGE_KEY = STORAGE_KEYS.SYNC_PREFS

/** 默认同步偏好（不同步）。 */
export function createDefaultSyncPrefs(): SyncPrefs {
  return { enabled: false }
}

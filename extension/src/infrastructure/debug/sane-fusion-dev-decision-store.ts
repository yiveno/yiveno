/**
 * DEV：最近一次 SANE 融合判定（触发原因 / A1 选中数 / UI 推送接受或丢弃 / 耗时）。
 * 写入 chrome.storage.session（SW 与 Side Panel 跨上下文可读）；无 chrome 时回落内存。
 * 仅 import.meta.env.DEV 写入；不记 clue / 查询原文。
 */

import type { SaneFusionMode, SaneFusionStatus } from '@/core/recall/sane/sane-types'
import {
  readChromeStorageSession,
  writeChromeStorageSession
} from '@/infrastructure/storage/chrome-storage-session'

/** chrome.storage.session 键（DEV 观测；非遥测环）。 */
export const SANE_FUSION_DEV_DECISION_KEY = 'yiveno.dev.lastSaneFusionDecision'

/** UI 对补位推送的处置。 */
export type SaneFusionUiPushDisposition =
  | 'not_applicable' // 未异步补位（未触发 / 无推送）
  | 'awaiting' // 已触发，等待 UI 消费推送
  | 'accepted' // 守卫通过且写回助手轮
  | 'discarded_guard' // 守卫拒绝（过期 / 已清）
  | 'discarded_no_pending_turn' // 守卫通过但无 pending 助手轮

/** 最近一次融合判定快照（禁止含 clue）。 */
export type SaneFusionDevDecision = {
  at: string
  triggered: boolean
  /** shouldTriggerSane.reason 或回落码 */
  triggerReason: string | null
  status: SaneFusionStatus
  mode: SaneFusionMode | null
  /** A1 解析选出的 id 数；未调用先选则为 null */
  a1SelectedCount: number | null
  rankedCountAfter: number | null
  latencyMs: number | null
  fallbackReason: string | null
  keywordLeaderProtected: boolean
  uiPush: SaneFusionUiPushDisposition
}

export type SaneFusionDevDecisionPatch = Partial<Omit<SaneFusionDevDecision, 'at'>> & {
  /** 缺省刷新为 now */
  at?: string
}

/** 测试 / 无 chrome 时的内存回落。 */
let memoryDecision: SaneFusionDevDecision | null = null

function isDevBuild(): boolean {
  return Boolean(import.meta.env.DEV)
}

function isChromeSessionAvailable(): boolean {
  try {
    return typeof chrome !== 'undefined' && Boolean(chrome.storage?.session)
  } catch {
    return false
  }
}

const decisionSchema = {
  safeParse(
    raw: unknown
  ):
    | { success: true; data: SaneFusionDevDecision }
    | { success: false; error: { issues: unknown[] } } {
    if (!raw || typeof raw !== 'object') {
      return { success: false, error: { issues: ['not_object'] } }
    }
    const bag = raw as Record<string, unknown>
    if (typeof bag.at !== 'string' || typeof bag.triggered !== 'boolean') {
      return { success: false, error: { issues: ['shape'] } }
    }
    if (typeof bag.status !== 'string' || typeof bag.keywordLeaderProtected !== 'boolean') {
      return { success: false, error: { issues: ['shape'] } }
    }
    if (typeof bag.uiPush !== 'string') {
      return { success: false, error: { issues: ['uiPush'] } }
    }
    // 硬拒：任何含查询原文的键都不入库（防误写）
    if ('clue' in bag || 'query' in bag || 'effectiveRaw' in bag) {
      return { success: false, error: { issues: ['forbidden_clue_field'] } }
    }
    return {
      success: true,
      data: {
        at: bag.at,
        triggered: bag.triggered,
        triggerReason: typeof bag.triggerReason === 'string' ? bag.triggerReason : null,
        status: bag.status as SaneFusionStatus,
        mode: (typeof bag.mode === 'string' ? bag.mode : null) as SaneFusionMode | null,
        a1SelectedCount: typeof bag.a1SelectedCount === 'number' ? bag.a1SelectedCount : null,
        rankedCountAfter: typeof bag.rankedCountAfter === 'number' ? bag.rankedCountAfter : null,
        latencyMs: typeof bag.latencyMs === 'number' ? bag.latencyMs : null,
        fallbackReason: typeof bag.fallbackReason === 'string' ? bag.fallbackReason : null,
        keywordLeaderProtected: bag.keywordLeaderProtected,
        uiPush: bag.uiPush as SaneFusionUiPushDisposition
      }
    }
  }
}

function emptyBase(): SaneFusionDevDecision {
  return {
    at: new Date().toISOString(),
    triggered: false,
    triggerReason: null,
    status: 'skipped',
    mode: 'a0_only',
    a1SelectedCount: null,
    rankedCountAfter: null,
    latencyMs: null,
    fallbackReason: null,
    keywordLeaderProtected: false,
    uiPush: 'not_applicable'
  }
}

/** 合并写入最近一次判定（DEV only；生产 no-op）。 */
export async function recordSaneFusionDevDecision(
  patch: SaneFusionDevDecisionPatch
): Promise<SaneFusionDevDecision | null> {
  if (!isDevBuild()) {
    return null
  }
  const prev = (await getLastSaneFusionDevDecision()) ?? emptyBase()
  const next: SaneFusionDevDecision = {
    ...prev,
    ...patch,
    at: patch.at ?? new Date().toISOString()
  }
  // 再次硬拒误写
  const asRecord = next as unknown as Record<string, unknown>
  if ('clue' in asRecord || 'query' in asRecord) {
    return prev
  }
  memoryDecision = next
  if (isChromeSessionAvailable()) {
    try {
      await writeChromeStorageSession(SANE_FUSION_DEV_DECISION_KEY, next)
    } catch {
      // session 不可用：保留内存
    }
  }
  return next
}

/** 读最近一次判定（DEV；生产恒 null）。 */
export async function getLastSaneFusionDevDecision(): Promise<SaneFusionDevDecision | null> {
  if (!isDevBuild()) {
    return null
  }
  if (isChromeSessionAvailable()) {
    try {
      const fromSession = await readChromeStorageSession(
        SANE_FUSION_DEV_DECISION_KEY,
        decisionSchema
      )
      if (fromSession) {
        memoryDecision = fromSession
        return fromSession
      }
    } catch {
      // fall through
    }
  }
  return memoryDecision
}

/** 测试用：清空内存与（若可用）session。 */
export async function resetSaneFusionDevDecisionForTests(): Promise<void> {
  memoryDecision = null
  if (isChromeSessionAvailable()) {
    try {
      await chrome.storage.session.remove(SANE_FUSION_DEV_DECISION_KEY)
    } catch {
      // ignore
    }
  }
}

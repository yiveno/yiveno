/**
 * 了解卡异步区布局提示：只存行数/拓扑，不存 fact 文案。
 * sessionStorage 同步读 → 首帧即可出同几何骨架；无提示则门控到 ready。
 */

import { partitionPortraitUnderstandingFacts } from '@/core/portrait/partition-portrait-understanding'
import type { PortraitFactRecord } from '@/core/portrait/portrait-facts'

/** sessionStorage 键（布局提示 · 非事实正文） */
export const UNDERSTANDING_LAYOUT_HINT_KEY =
  'yiveno.settings.personalization.understandingLayout.v1'

/** 骨架 confirmed 行数上限，防极端库拖垮首帧 */
export const UNDERSTANDING_LAYOUT_SKELETON_CONFIRMED_CAP = 24

/** 了解卡异步区拓扑提示（无文案） */
export type UnderstandingLayoutHint = {
  /** 默认可信档行数（骨架上限内） */
  confirmedCount: number
  /** 是否有「未确认推断」折叠计数行 */
  hasUnconfirmedRow: boolean
  /** 是否有「已失效」折叠计数行 */
  hasExpiredRow: boolean
  /** 是否展示 empty hint（无 confirmed、无未确认） */
  showEmptyHint: boolean
}

/** 由当前 facts 派生布局提示（与面板分区口径一致） */
export function buildUnderstandingLayoutHint(
  facts: readonly PortraitFactRecord[],
  nowMs: number = Date.now()
): UnderstandingLayoutHint {
  const part = partitionPortraitUnderstandingFacts(facts, nowMs)
  const confirmedCount = Math.min(
    part.confirmed.length,
    UNDERSTANDING_LAYOUT_SKELETON_CONFIRMED_CAP
  )
  const hasUnconfirmedRow = part.unconfirmedInferred.length > 0
  const hasExpiredRow = part.expired.length > 0
  const showEmptyHint = part.confirmed.length === 0 && part.unconfirmedInferred.length === 0
  return {
    confirmedCount,
    hasUnconfirmedRow,
    hasExpiredRow,
    showEmptyHint
  }
}

function isHintShape(raw: unknown): raw is UnderstandingLayoutHint {
  if (!raw || typeof raw !== 'object') {
    return false
  }
  const bag = raw as Record<string, unknown>
  return (
    typeof bag.confirmedCount === 'number' &&
    Number.isFinite(bag.confirmedCount) &&
    bag.confirmedCount >= 0 &&
    typeof bag.hasUnconfirmedRow === 'boolean' &&
    typeof bag.hasExpiredRow === 'boolean' &&
    typeof bag.showEmptyHint === 'boolean'
  )
}

/** 同步读布局提示；损坏/缺失 → null（首帧改门控，不猜计数） */
export function readUnderstandingLayoutHint(
  storage: Pick<Storage, 'getItem'> | null = typeof sessionStorage !== 'undefined'
    ? sessionStorage
    : null
): UnderstandingLayoutHint | null {
  if (!storage) {
    return null
  }
  try {
    const raw = storage.getItem(UNDERSTANDING_LAYOUT_HINT_KEY)
    if (!raw) {
      return null
    }
    const parsed: unknown = JSON.parse(raw)
    if (!isHintShape(parsed)) {
      return null
    }
    return {
      confirmedCount: Math.min(
        Math.floor(parsed.confirmedCount),
        UNDERSTANDING_LAYOUT_SKELETON_CONFIRMED_CAP
      ),
      hasUnconfirmedRow: parsed.hasUnconfirmedRow,
      hasExpiredRow: parsed.hasExpiredRow,
      showEmptyHint: parsed.showEmptyHint
    }
  } catch {
    return null
  }
}

/** 持久化布局提示（reload / 删除 / 清空 / 导入后刷新） */
export function writeUnderstandingLayoutHint(
  hint: UnderstandingLayoutHint,
  storage: Pick<Storage, 'setItem'> | null = typeof sessionStorage !== 'undefined'
    ? sessionStorage
    : null
): void {
  if (!storage) {
    return
  }
  try {
    const normalized: UnderstandingLayoutHint = {
      confirmedCount: Math.min(
        Math.max(0, Math.floor(hint.confirmedCount)),
        UNDERSTANDING_LAYOUT_SKELETON_CONFIRMED_CAP
      ),
      hasUnconfirmedRow: hint.hasUnconfirmedRow,
      hasExpiredRow: hint.hasExpiredRow,
      showEmptyHint: hint.showEmptyHint
    }
    storage.setItem(UNDERSTANDING_LAYOUT_HINT_KEY, JSON.stringify(normalized))
  } catch {
    // sessionStorage 满/禁用：静默；下次无提示则门控
  }
}

/** 退登 / 换号：清了解卡布局提示（页内 sessionStorage，非 chrome.storage）。 */
export function clearUnderstandingLayoutHint(
  storage: Pick<Storage, 'removeItem'> | null = typeof sessionStorage !== 'undefined'
    ? sessionStorage
    : null
): void {
  if (!storage) {
    return
  }
  try {
    storage.removeItem(UNDERSTANDING_LAYOUT_HINT_KEY)
  } catch {
    // 忽略
  }
}

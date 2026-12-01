import type { ChromeBookmarkImportStatusView } from '@/pages/settings/chrome-bookmark-import-status-copy'

/**
 * Settings 长任务进度条派生（无假百分比）。
 * 书签导入：running + 有总量 → 0–1；running 无总量 → undefined（不确定态）；非 running → null（不渲染）。
 */
export function resolveChromeBookmarkImportProgressValue(
  view: ChromeBookmarkImportStatusView
): number | undefined | null {
  if (view.kind !== 'running') {
    return null
  }
  if (view.totalCount == null || view.totalCount <= 0) {
    return undefined
  }
  return Math.min(1, Math.max(0, view.importedCount / view.totalCount))
}

/** 浏览记录导入：busy 或 state.running → 渲染不确定态进度条。 */
export function shouldShowBehaviorImportProgress(
  busy: boolean,
  status: string | null | undefined
): boolean {
  return busy || status === 'running'
}

/** 第三方导入：working 时渲染不确定态；删除进行中不渲染。 */
export function shouldShowThirdPartyImportProgress(importWorking: boolean): boolean {
  return importWorking
}

/** 云同步进度槽位：savingSync 优先于立即同步，同一时刻只一处。 */
export type SyncProgressSlot = 'saving' | 'incremental' | null

export function resolveSyncProgressSlot(
  savingSync: boolean,
  runningIncrementalSync: boolean
): SyncProgressSlot {
  if (savingSync) {
    return 'saving'
  }
  if (runningIncrementalSync) {
    return 'incremental'
  }
  return null
}

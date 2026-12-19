import type { ChromeBookmarkImportStatusView } from '@/pages/settings/chrome-bookmark-import-status-copy'

/**
 * Settings 书签导入真进度（0–1）。
 * running + 有总量 → 比值；running 无总量 → null（旁侧 spinner，禁止 undefined→0%）；非 running → null。
 */
export function resolveChromeBookmarkImportProgressValue(
  view: ChromeBookmarkImportStatusView
): number | null {
  if (view.kind !== 'running') {
    return null
  }
  if (view.totalCount == null || view.totalCount <= 0) {
    return null
  }
  return Math.min(1, Math.max(0, view.importedCount / view.totalCount))
}

/** 浏览记录导入：busy 或 state.running → 渲染 spinner（无真计数条）。 */
export function shouldShowBehaviorImportProgress(
  busy: boolean,
  status: string | null | undefined
): boolean {
  return busy || status === 'running'
}

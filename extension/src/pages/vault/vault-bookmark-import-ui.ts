import type { ChromeBookmarkImportState } from '@/core/memory/chrome-bookmark-import-state'

/** Vault 书签 Tab：同步首次全量进行中（与 Getting Started consentUiPhase 同一谓词；不用 syncReady 反义）。 */
export function isVaultBookmarkImporting(
  status: ChromeBookmarkImportState['status'] | null | undefined
): boolean {
  return status === 'running' || status === 'pending'
}

/** Vault 书签 Tab：同步首次全量失败（与 importing 互斥；用于失败面板/横幅）。 */
export function isVaultBookmarkImportFailed(
  status: ChromeBookmarkImportState['status'] | null | undefined
): boolean {
  return status === 'failed'
}

/**
 * Vault「重试同步」是否应拦在发 ENSURE 之前。
 * `undefined` = 设置读取失败 → fail-open（不拦）。
 * 不自动开同步（ADR-031）；只归因到同步开关关闭。
 */
export function resolveVaultBookmarkRetryBlockedReason(
  ingestEnabled: boolean | undefined
): 'sync_off' | null {
  if (ingestEnabled === false) {
    return 'sync_off'
  }
  return null
}

/** 设置页域：金库库存 / Chrome 书签导入状态（纯重构，零行为变化）。 */
import { computed, type ComputedRef, type Ref } from 'vue'
import type { ChromeBookmarkImportState } from '@/core/memory/chrome-bookmark-import-state'
import type { ImportErrorCode } from '@/core/messaging/import-messages'
import {
  fetchChromeBookmarkImportStatus,
  listMemoryItems
} from '@/infrastructure/messaging/background-client'
import { tChromeBookmarkImportError, tImportError } from '@/infrastructure/i18n/background-error'
import { t } from '@/infrastructure/i18n/t'
import { resolveChromeBookmarkImportStatusView } from '@/pages/settings/chrome-bookmark-import-status-copy'
import { resolveChromeBookmarkImportProgressValue } from '@/pages/settings/settings-long-running-progress'

type SettingsLoadState = 'loading' | 'ready' | 'error'

export type UseSettingsPageInventoryDeps = {
  bookmarkInventoryCount: Ref<number | null>
  excerptInventoryCount: Ref<number | null>
  vaultInventoryState: Ref<SettingsLoadState>
  vaultInventoryError: Ref<string>
  chromeBookmarkImportState: Ref<ChromeBookmarkImportState | null>
  chromeBookmarkImportQueryFailed: Ref<boolean>
  chromeBookmarkImportErrorCode: Ref<ImportErrorCode | null>
  bookmarkImportListeningCell: { value: boolean }
}

export type UseSettingsPageInventoryApi = {
  loadBookmarkInventoryCount: () => Promise<boolean>
  loadExcerptInventoryCount: () => Promise<boolean>
  loadVaultInventoryCounts: () => Promise<void>
  loadChromeBookmarkImportStatus: () => Promise<void>
  chromeBookmarkImportStatusView: ComputedRef<
    ReturnType<typeof resolveChromeBookmarkImportStatusView>
  >
  chromeBookmarkImportStatusKind: ComputedRef<string>
  chromeBookmarkImportStatusCopy: ComputedRef<string>
  chromeBookmarkImportProgressValue: ComputedRef<number | null>
  startBookmarkImportListening: () => void
  stopBookmarkImportListening: () => void
}

export function useSettingsPageInventory(
  deps: UseSettingsPageInventoryDeps
): UseSettingsPageInventoryApi {
  const {
    bookmarkInventoryCount,
    excerptInventoryCount,
    vaultInventoryState,
    vaultInventoryError,
    chromeBookmarkImportState,
    chromeBookmarkImportQueryFailed,
    chromeBookmarkImportErrorCode,
    bookmarkImportListeningCell
  } = deps

  /** 读库内活跃书签库存；失败返回 false（保留旧值）。 */
  async function loadBookmarkInventoryCount(): Promise<boolean> {
    try {
      const response = await listMemoryItems({ type: 'bookmark', limit: 1 })
      if (response.ok && 'total' in response) {
        bookmarkInventoryCount.value = response.total
        return true
      }
      return false
    } catch {
      return false
    }
  }

  /** 读库内活跃摘录库存；失败返回 false（保留旧值）。 */
  async function loadExcerptInventoryCount(): Promise<boolean> {
    try {
      const response = await listMemoryItems({ type: 'text_excerpt', limit: 1 })
      if (response.ok && 'total' in response) {
        excerptInventoryCount.value = response.total
        return true
      }
      return false
    } catch {
      return false
    }
  }

  /**
   * 使用情况栏金库块：书签 + 摘录并行；与 auth/远端配额独立。
   * 双失败 → error + 字段级文案；单成功仍 ready 并填已到值。
   */
  async function loadVaultInventoryCounts(): Promise<void> {
    vaultInventoryError.value = ''
    if (vaultInventoryState.value !== 'ready') {
      vaultInventoryState.value = 'loading'
    }
    const [bookmarkOk, excerptOk] = await Promise.all([
      loadBookmarkInventoryCount(),
      loadExcerptInventoryCount()
    ])
    if (!bookmarkOk && !excerptOk) {
      vaultInventoryState.value = 'error'
      vaultInventoryError.value = t('settings_usage_vault_inventory_failed')
      return
    }
    vaultInventoryState.value = 'ready'
  }

  /** 查询 Chrome 书签导入状态；失败时置 queryFailed；随后刷新库存（互不影响）。 */
  async function loadChromeBookmarkImportStatus(): Promise<void> {
    try {
      const response = await fetchChromeBookmarkImportStatus()
      if (!response.ok) {
        chromeBookmarkImportState.value = null
        chromeBookmarkImportQueryFailed.value = true
        chromeBookmarkImportErrorCode.value = response.errorCode
        stopBookmarkImportListening()
      } else {
        chromeBookmarkImportState.value = response.state
        chromeBookmarkImportQueryFailed.value = false
        chromeBookmarkImportErrorCode.value = null
        const status = response.state?.status
        if (status === 'running' || status === 'pending') {
          startBookmarkImportListening()
        } else {
          stopBookmarkImportListening()
        }
      }
    } catch {
      chromeBookmarkImportState.value = null
      chromeBookmarkImportQueryFailed.value = true
      chromeBookmarkImportErrorCode.value = null
      stopBookmarkImportListening()
    }
    await loadBookmarkInventoryCount()
  }

  const chromeBookmarkImportStatusView = computed(() =>
    resolveChromeBookmarkImportStatusView(
      chromeBookmarkImportState.value,
      !chromeBookmarkImportQueryFailed.value,
      chromeBookmarkImportErrorCode.value ?? undefined,
      bookmarkInventoryCount.value
    )
  )

  const chromeBookmarkImportStatusKind = computed(() => chromeBookmarkImportStatusView.value.kind)

  /** 书签同步状态行文案（none → 空串；模板靠 kind 决定是否渲染）。 */
  const chromeBookmarkImportStatusCopy = computed(() => {
    const view = chromeBookmarkImportStatusView.value
    if (view.kind === 'none') {
      return ''
    }
    if (view.kind === 'query_failed') {
      return tImportError(view.errorCode ?? 'IMPORT_STATUS_READ_FAILED')
    }
    if (view.kind === 'running') {
      if (view.totalCount != null) {
        return t('settings_chrome_bookmark_sync_progress', [
          String(view.importedCount),
          String(view.totalCount)
        ])
      }
      return t('settings_chrome_bookmark_sync_progress_unknown')
    }
    if (view.kind === 'completed') {
      return t('settings_chrome_bookmark_sync_done', [String(view.bookmarkCount)])
    }
    return tChromeBookmarkImportError(view.errorCode ?? 'BOOKMARK_IMPORT_FAILED')
  })

  /**
   * 书签同步进度条派生：running + 有总量 → 0–1；running 无总量 → undefined；非 running → null（不渲染）。
   */
  const chromeBookmarkImportProgressValue = computed(() =>
    resolveChromeBookmarkImportProgressValue(chromeBookmarkImportStatusView.value)
  )

  /** 书签导入进行中：听 storage.onChanged，首屏已 get 快照。 */
  function startBookmarkImportListening(): void {
    bookmarkImportListeningCell.value = true
  }

  function stopBookmarkImportListening(): void {
    bookmarkImportListeningCell.value = false
  }

  /** 账号分区内登录（官网 handoff；成功后由 watchAuthSessionStorage 刷新）。 */

  return {
    loadBookmarkInventoryCount,
    loadExcerptInventoryCount,
    loadVaultInventoryCounts,
    loadChromeBookmarkImportStatus,
    chromeBookmarkImportStatusView,
    chromeBookmarkImportStatusKind,
    chromeBookmarkImportStatusCopy,
    chromeBookmarkImportProgressValue,
    startBookmarkImportListening,
    stopBookmarkImportListening
  }
}

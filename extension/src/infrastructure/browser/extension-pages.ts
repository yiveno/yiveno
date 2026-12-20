/**
 * 打开扩展 HTML 页的薄封装（设置 / 金库 / Getting Started）。
 * 由原 options-page / vault-page / getting-started-page 机械合并。
 */

import {
  focusOrOpenVaultTab,
  focusOrOpenReviewTab,
  focusOrOpenSettingsTab
} from '@/infrastructure/browser/extension-tab'

/**
 * 打开或聚焦扩展设置页（与快捷键 / open_settings 同路径）。
 */
export async function openExtensionOptionsPage(): Promise<void> {
  const ok = await focusOrOpenSettingsTab()
  if (!ok) {
    throw new Error('OPEN_SETTINGS_FAILED')
  }
}

/**
 * 打开扩展金库页（轻浏览）。
 * 与快捷键同一路径：已有 vault 标签则聚焦，否则新建。
 * @param options.query 预填查找词（写入 `?q=`；标签 chip 点跳等）
 */
export async function openExtensionVaultPage(options?: { query?: string }): Promise<void> {
  const query = options?.query?.trim()
  const ok = await focusOrOpenVaultTab(query ? { query } : undefined)
  if (!ok) {
    throw new Error('OPEN_VAULT_FAILED')
  }
}

/**
 * 打开或聚焦 Dreaming 每日回顾页（楔子 #1）。
 */
export async function openExtensionReviewPage(): Promise<void> {
  const ok = await focusOrOpenReviewTab()
  if (!ok) {
    throw new Error('OPEN_REVIEW_FAILED')
  }
}

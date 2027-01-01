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
 * 返回重点本并关闭当前详情标签页（读完关闭 / 删除后返回共用）：
 * 先激活已有 vault 标签页（不重载不改址，天然保持列表滚动位置），再温和关闭当前 detail 标签页。
 */
export async function returnToExtensionVaultAndCloseCurrent(): Promise<void> {
  await openExtensionVaultPage()
  try {
    const currentTab = await chrome.tabs?.getCurrent?.()
    if (typeof currentTab?.id === 'number') {
      await chrome.tabs.remove(currentTab.id)
    }
  } catch {
    // 忽略：关闭当前标签失败不影响已切回重点本
  }
}

/** 详情删除完成后返回重点本并关闭当前已删详情标签页（同 returnToExtensionVaultAndCloseCurrent）。 */
export async function returnToExtensionVaultAfterDelete(): Promise<void> {
  await returnToExtensionVaultAndCloseCurrent()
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

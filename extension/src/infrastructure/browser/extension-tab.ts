/**
 * 打开扩展 HTML 页：优先激活已有标签，避免每次堆新 Tab。
 * 契约实现见 {@link focusOrOpenTab}（session tabId → URL 扫描 → 新建）。
 */

import { EXTENSION_OPTIONS_PAGE } from '@/core/extension/extension-options-contract'
import { buildVaultQueryLocationSearch } from '@/core/memory/vault-tabs'
import {
  buildSettingsSectionLocationSearch,
  type SettingsSectionId
} from '@/core/settings/settings-sections'
import { focusOrOpenTab } from '@/infrastructure/browser/focus-or-open-tab'

export const VAULT_TAB_SESSION_KEY = 'yiveno.vaultTabId'
/**
 * Vault 改名前的 session key（读旧写新删旧）。
 * 字面值保留供迁移与 grep 例外对账；勿作新写入目标。
 */
export const LEGACY_VAULT_TAB_SESSION_PRE_VAULT_KEY = 'yiveno.libraryTabId'
const SETTINGS_TAB_SESSION_KEY = 'yiveno.settingsTabId'
const GETTING_STARTED_TAB_SESSION_KEY = 'yiveno.gettingStartedTabId'
const REVIEW_TAB_SESSION_KEY = 'yiveno.reviewTabId'

/** 若仅有旧 tabId key：拷到新 key 并删除旧 key。 */
export async function migrateVaultTabSessionKey(): Promise<void> {
  const result = await chrome.storage.session.get([
    VAULT_TAB_SESSION_KEY,
    LEGACY_VAULT_TAB_SESSION_PRE_VAULT_KEY
  ])
  const current = result[VAULT_TAB_SESSION_KEY]
  const legacy = result[LEGACY_VAULT_TAB_SESSION_PRE_VAULT_KEY]
  if (typeof current === 'number' && Number.isInteger(current)) {
    if (legacy !== undefined) {
      await chrome.storage.session.remove(LEGACY_VAULT_TAB_SESSION_PRE_VAULT_KEY)
    }
    return
  }
  if (typeof legacy === 'number' && Number.isInteger(legacy)) {
    await chrome.storage.session.set({ [VAULT_TAB_SESSION_KEY]: legacy })
    await chrome.storage.session.remove(LEGACY_VAULT_TAB_SESSION_PRE_VAULT_KEY)
  } else if (legacy !== undefined) {
    await chrome.storage.session.remove(LEGACY_VAULT_TAB_SESSION_PRE_VAULT_KEY)
  }
}

/** chrome.tabs.query url 过滤：匹配扩展页及其 query/hash 变体，避免全量 tabs.query({})。 */
export function buildExtensionPageTabQueryPattern(path: string): string {
  return `${chrome.runtime.getURL(path)}*`
}

async function focusOrCreateExtensionPage(path: string, sessionKey: string): Promise<boolean> {
  const result = await focusOrOpenTab({
    targetUrl: chrome.runtime.getURL(path),
    match: { kind: 'urlPatterns', patterns: buildExtensionPageTabQueryPattern(path) },
    sessionKey,
    logScope: 'ExtensionTab'
  })
  return result.status === 'focused' || result.status === 'created'
}

/**
 * 打开或聚焦扩展包内任意 HTML 页（金库 / 设置 / DEV probe-console 等）。
 * sessionKey 用于记住 tabId，避免重复堆 Tab。
 */
export async function focusOrOpenExtensionHtmlPage(
  path: string,
  sessionKey: string
): Promise<boolean> {
  return focusOrCreateExtensionPage(path, sessionKey)
}

/**
 * 快捷键 / 顶栏 / Omnibox：打开或切到金库页。
 * @param options.query 预填查找词（写入 `?q=`；空则打开无查询金库）
 */
export async function focusOrOpenVaultTab(options?: { query?: string }): Promise<boolean> {
  await migrateVaultTabSessionKey()
  const query = options?.query?.trim() ?? ''
  if (!query) {
    return focusOrCreateExtensionPage('vault.html', VAULT_TAB_SESSION_KEY)
  }
  const baseUrl = chrome.runtime.getURL('vault.html')
  const search = buildVaultQueryLocationSearch(query)
  const targetUrl = `${baseUrl}${search}`
  const result = await focusOrOpenTab({
    targetUrl,
    match: {
      kind: 'urlPatterns',
      patterns: buildExtensionPageTabQueryPattern('vault.html')
    },
    sessionKey: VAULT_TAB_SESSION_KEY,
    canKeepExistingUrl: current => {
      const expected = new URL(targetUrl)
      return current.search === expected.search
    },
    logScope: 'ExtensionTab'
  })
  return result.status === 'focused' || result.status === 'created'
}

/**
 * 快捷键 / 顶栏 / 空库「导入」：打开或切到设置页。
 * 与金库同路径：session → URL 扫描 → 新建；避免 openOptionsPage 重复开 Tab。
 * @param options.hash 不含 `#`；有则改址并对齐深链（滚到书签开关等）
 * @param options.section Settings 分区 id（`?section=`）；与 hash 互斥时优先 section
 */
export async function focusOrOpenSettingsTab(options?: {
  hash?: string
  section?: SettingsSectionId
}): Promise<boolean> {
  const section = options?.section
  if (section) {
    const baseUrl = chrome.runtime.getURL(EXTENSION_OPTIONS_PAGE)
    const search = buildSettingsSectionLocationSearch(section)
    const targetUrl = `${baseUrl}${search}`
    const result = await focusOrOpenTab({
      targetUrl,
      match: {
        kind: 'urlPatterns',
        patterns: buildExtensionPageTabQueryPattern(EXTENSION_OPTIONS_PAGE)
      },
      sessionKey: SETTINGS_TAB_SESSION_KEY,
      canKeepExistingUrl: current => {
        const expected = new URL(targetUrl)
        return current.search === expected.search && current.hash === ''
      },
      logScope: 'ExtensionTab'
    })
    return result.status === 'focused' || result.status === 'created'
  }

  const hashRaw = options?.hash?.trim() ?? ''
  const hash = hashRaw.replace(/^#/, '')
  if (!hash) {
    return focusOrCreateExtensionPage(EXTENSION_OPTIONS_PAGE, SETTINGS_TAB_SESSION_KEY)
  }

  const baseUrl = chrome.runtime.getURL(EXTENSION_OPTIONS_PAGE)
  const targetUrl = `${baseUrl}#${hash}`
  const expectedHash = `#${hash}`
  const result = await focusOrOpenTab({
    targetUrl,
    match: {
      kind: 'urlPatterns',
      patterns: buildExtensionPageTabQueryPattern(EXTENSION_OPTIONS_PAGE)
    },
    sessionKey: SETTINGS_TAB_SESSION_KEY,
    // 已有 Settings tab 时也要对齐 hash（否则空库深链无效）
    canKeepExistingUrl: current => current.hash === expectedHash,
    logScope: 'ExtensionTab'
  })
  return result.status === 'focused' || result.status === 'created'
}

/** Side Panel / 安装引导：打开或切到 Getting Started 页。 */
export async function focusOrOpenGettingStartedTab(): Promise<boolean> {
  return focusOrCreateExtensionPage('getting-started.html', GETTING_STARTED_TAB_SESSION_KEY)
}

/**
 * 当前窗口（取不到则任意窗口）是否已有 Getting Started 标签页。
 * 查询失败 fail-open 返回 false，让 Side Panel 仍可显示首存引导。
 */
export async function hasOpenGettingStartedTab(): Promise<boolean> {
  const urlPattern = buildExtensionPageTabQueryPattern('getting-started.html')
  try {
    let windowId: number | undefined
    try {
      const currentWindow = await chrome.windows.getCurrent()
      if (typeof currentWindow.id === 'number') {
        windowId = currentWindow.id
      }
    } catch {
      // 取不到当前窗口：回退任意 GS tab
    }

    const tabs = await chrome.tabs.query(
      windowId === undefined ? { url: urlPattern } : { url: urlPattern, windowId }
    )
    return tabs.some(tab => typeof tab.id === 'number')
  } catch {
    return false
  }
}

/** Vault / Side Panel：打开或切到 Dreaming 每日回顾页。 */
export async function focusOrOpenReviewTab(): Promise<boolean> {
  return focusOrCreateExtensionPage('review.html', REVIEW_TAB_SESSION_KEY)
}

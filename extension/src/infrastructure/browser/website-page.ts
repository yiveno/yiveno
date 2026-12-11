/**
 * 官网产品页打开：login / Connect 回退走 {@link focusOrOpenTab}（有则聚焦，无则新建）。
 * logout：例外——不抢焦点，优先改址任一官网页。
 *
 * 账户管理已迁入扩展 Settings；头像入口不再开官网账户页。
 */

import {
  focusOrOpenTab,
  isSameOriginPathTabUrl,
  normalizeUrlPathname
} from '@/infrastructure/browser/focus-or-open-tab'
import { focusOrOpenSettingsTab } from '@/infrastructure/browser/extension-tab'
import { logger } from '@/infrastructure/logging/logger'

/** 官网登录/接通流共用：login 跳转后仍聚焦同一标签。 */
const WEBSITE_ACCOUNT_AUTH_TAB_SESSION_KEY = 'yiveno.websiteAccountAuthTabId'

/** 从官网环境读取站点根 URL。 */
export function getWebsiteBaseUrl(): string {
  const fromEnv = import.meta.env.VITE_WEBSITE_URL?.trim()
  return fromEnv ? fromEnv.replace(/\/$/, '') : 'https://yiveno.com'
}

/**
 * 官网接通相关页：login（同 origin）。
 * 历史 `/account` / `/auth/from-extension` 已下线，不再当作可复用标签。
 */
export function isWebsiteAccountAuthFlowTabUrl(tabUrl: string, originBase: string): boolean {
  return isSameOriginPathTabUrl(tabUrl, originBase, '/login')
}

/**
 * 打开扩展 Settings 账户分区（取代旧官网账户页 / 反向接通）。
 */
export async function openExtensionAccountSettings(): Promise<void> {
  logger.info('Auth', '打开扩展 Settings 账户分区')
  const ok = await focusOrOpenSettingsTab({ section: 'account' })
  if (!ok) {
    throw new Error('open_settings_account_failed')
  }
}

/** 构造 `/login?connect_extension=1&extension_id=…`（Connect 回退与被动接通共用）。 */
function buildWebsiteConnectUrl(): string {
  const url = new URL('/login', `${getWebsiteBaseUrl()}/`)
  url.searchParams.set('connect_extension', '1')
  url.searchParams.set('extension_id', chrome.runtime.id)
  return url.toString()
}

/**
 * Connect 回退：打开/聚焦 `/login?connect_extension=1&extension_id=…`。
 * 已登录时 LoginForm 原地正向接通并落完成态；未登录走登录表单。
 */
export async function openWebsiteAccountConnectPage(): Promise<void> {
  const target = buildWebsiteConnectUrl()
  const base = getWebsiteBaseUrl()

  const result = await focusOrOpenTab({
    targetUrl: target,
    match: {
      kind: 'predicate',
      match: tabUrl => isWebsiteAccountAuthFlowTabUrl(tabUrl, base)
    },
    canKeepExistingUrl: current =>
      normalizeUrlPathname(current.pathname) === '/login' &&
      current.searchParams.get('connect_extension') === '1' &&
      current.searchParams.get('extension_id') === chrome.runtime.id,
    sessionKey: WEBSITE_ACCOUNT_AUTH_TAB_SESSION_KEY,
    logScope: 'Auth'
  })
  // focusOrOpenTab 失败不抛错；此处抛出让 Connect 调用方立即 finish，避免干等超时
  if (result.status === 'failed') {
    throw new Error('open_tab_failed')
  }
}

/**
 * 被动接通回退：后台新建接通页，绝不聚焦、绝不复用/改址已有标签。
 * @returns 新建 tabId；无 tabId 时返回 null
 */
export async function openWebsiteAccountConnectPagePassive(): Promise<number | null> {
  const result = await focusOrOpenTab({
    targetUrl: buildWebsiteConnectUrl(),
    match: {
      kind: 'predicate',
      match: () => false
    },
    forceNew: true,
    activeOnCreate: false,
    focusWindow: false,
    logScope: 'Auth'
  })
  if (result.status === 'created' || result.status === 'focused') {
    return result.tabId
  }
  return null
}

/**
 * 打开官网登录页：已有 `/login` 标签则激活并聚焦窗口，否则新建。
 * Connect / 头像登录会带 `connect_extension` + `extension_id`；已有纯 `/login` 时改址补参。
 */
export async function openWebsiteLoginPage(url?: string): Promise<void> {
  const target = url ?? `${getWebsiteBaseUrl()}/login`
  let wantConnect = false
  let wantExtensionId: string | null = null
  try {
    const parsed = new URL(target)
    wantConnect = parsed.searchParams.get('connect_extension') === '1'
    wantExtensionId = parsed.searchParams.get('extension_id')
  } catch {
    // 非法 URL：交给浏览器（仍走模块 forceNew，避免业务层裸 create）
    await focusOrOpenTab({
      targetUrl: target,
      match: { kind: 'predicate', match: () => false },
      forceNew: true,
      logScope: 'Auth'
    })
    return
  }

  const base = getWebsiteBaseUrl()
  await focusOrOpenTab({
    targetUrl: target,
    match: {
      kind: 'predicate',
      match: tabUrl => isWebsiteAccountAuthFlowTabUrl(tabUrl, base)
    },
    canKeepExistingUrl: current => {
      const path = normalizeUrlPathname(current.pathname)
      if (path !== '/login') {
        return false
      }
      if (wantConnect && current.searchParams.get('connect_extension') !== '1') {
        return false
      }
      if (wantExtensionId && current.searchParams.get('extension_id') !== wantExtensionId) {
        return false
      }
      return true
    },
    sessionKey: WEBSITE_ACCOUNT_AUTH_TAB_SESSION_KEY,
    logScope: 'Auth'
  })
}

/**
 * 打开官网 `/logout` 清本浏览器官网 session。
 * **仅**删除账号等须连带清官网的路径使用；普通扩展 Sign out **不**调用（退出解耦）。
 */
export async function openWebsiteLogoutFromExtension(): Promise<void> {
  const logoutUrl = new URL('/logout', `${getWebsiteBaseUrl()}/`)
  logoutUrl.searchParams.set('from_extension', '1')
  const target = logoutUrl.toString()
  const base = getWebsiteBaseUrl()

  await focusOrOpenTab({
    targetUrl: target,
    match: {
      kind: 'predicate',
      match: tabUrl => tabUrl === base || tabUrl.startsWith(`${base}/`)
    },
    canKeepExistingUrl: () => false,
    activateOnReuse: false,
    activeOnCreate: false,
    focusWindow: false,
    logScope: 'Auth'
  })
}

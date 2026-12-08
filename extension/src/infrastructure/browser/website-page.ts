/**
 * 官网产品页打开：login / account 走 {@link focusOrOpenTab}（有则聚焦，无则新建）。
 * logout：例外——不抢焦点，优先改址任一官网页。
 *
 * 账户/登录复用同一 session tabId：反向接通常会落到 `/login`，若只认
 * `/auth/from-extension` 会每次新建，堆出多份「Sign in」。
 */

import {
  focusOrOpenTab,
  isSameOriginPathTabUrl,
  normalizeUrlPathname
} from '@/infrastructure/browser/focus-or-open-tab'
import { readWebsiteAuthUiState } from '@/infrastructure/auth/website-auth-ui-storage'
import { getAuthSession } from '@/infrastructure/identity/auth-session-service'
import { getDeviceSession } from '@/infrastructure/identity/device-session-service'
import { logger } from '@/infrastructure/logging/logger'

/** 官网账户/登录流共用：from-extension → login/account 跳转后仍聚焦同一标签。 */
const WEBSITE_ACCOUNT_AUTH_TAB_SESSION_KEY = 'yiveno.websiteAccountAuthTabId'

/** 从官网环境读取站点根 URL。 */
export function getWebsiteBaseUrl(): string {
  const fromEnv = import.meta.env.VITE_WEBSITE_URL?.trim()
  return fromEnv ? fromEnv.replace(/\/$/, '') : 'https://yiveno.com'
}

/**
 * 账户接通相关页：from-extension / login / account（同 origin）。
 * from-extension 失败或需转正时常 `replace` 到 `/login?next=/account`。
 */
export function isWebsiteAccountAuthFlowTabUrl(tabUrl: string, originBase: string): boolean {
  return (
    isSameOriginPathTabUrl(tabUrl, originBase, '/auth/from-extension') ||
    isSameOriginPathTabUrl(tabUrl, originBase, '/login') ||
    isSameOriginPathTabUrl(tabUrl, originBase, '/account')
  )
}

/**
 * 打开官网账户页（扩展已登录）。
 * - 桥态显示官网已是同一 userId → 直接 `/account`
 * - 否则 → `/auth/from-extension` 反向接通（扩展铸官网会话）后再进账户页
 */
export async function openWebsiteAccountPage(): Promise<void> {
  const extensionId = chrome.runtime.id
  const base = getWebsiteBaseUrl()
  let useReverseHandoff = true
  try {
    // 优先真实 device.userId；匿名占位回退 legacy auth session
    const [device, session, websiteUi] = await Promise.all([
      getDeviceSession(),
      getAuthSession(),
      readWebsiteAuthUiState()
    ])
    const extUserId =
      device?.userId && device.isAnonymous !== true ? device.userId.trim() : session?.userId?.trim()
    if (extUserId && websiteUi?.signedIn === true && websiteUi.userId?.trim() === extUserId) {
      useReverseHandoff = false
    }
  } catch (error) {
    logger.warn('Auth', '打开账户页前读官网 UI 态失败，走反向接通', error)
  }

  if (!useReverseHandoff) {
    const url = new URL('/account', `${base}/`)
    url.searchParams.set('extension_id', extensionId)
    await focusOrOpenTab({
      targetUrl: url.toString(),
      match: {
        kind: 'predicate',
        match: tabUrl => isWebsiteAccountAuthFlowTabUrl(tabUrl, base)
      },
      canKeepExistingUrl: current => {
        const path = normalizeUrlPathname(current.pathname)
        // 仅同 extension 的 /account 可原样保留；/login、from-extension 须改址
        if (path === '/account') {
          return current.searchParams.get('extension_id') === extensionId
        }
        return false
      },
      sessionKey: WEBSITE_ACCOUNT_AUTH_TAB_SESSION_KEY,
      logScope: 'Auth'
    })
    return
  }

  const url = new URL('/auth/from-extension', `${base}/`)
  url.searchParams.set('extension_id', extensionId)
  url.searchParams.set('next', '/account')
  logger.info('Auth', '打开官网反向接通页', { next: '/account' })
  await focusOrOpenTab({
    targetUrl: url.toString(),
    match: {
      kind: 'predicate',
      match: tabUrl => isWebsiteAccountAuthFlowTabUrl(tabUrl, base)
    },
    canKeepExistingUrl: current => {
      const path = normalizeUrlPathname(current.pathname)
      if (path === '/auth/from-extension') {
        return current.searchParams.get('extension_id') === extensionId
      }
      if (path === '/account') {
        return current.searchParams.get('extension_id') === extensionId
      }
      // 空登录表单不可保留；仅带 connect 参的 /login 可复用
      if (path === '/login') {
        return (
          current.searchParams.get('connect_extension') === '1' &&
          current.searchParams.get('extension_id') === extensionId
        )
      }
      return false
    },
    sessionKey: WEBSITE_ACCOUNT_AUTH_TAB_SESSION_KEY,
    logScope: 'Auth'
  })
}

/** 构造 `/account?connect_extension=1&extension_id=…`（Connect 回退与被动接通共用）。 */
function buildWebsiteAccountConnectUrl(): string {
  const url = new URL('/account', `${getWebsiteBaseUrl()}/`)
  url.searchParams.set('connect_extension', '1')
  url.searchParams.set('extension_id', chrome.runtime.id)
  return url.toString()
}

/**
 * Connect 回退：打开/聚焦 `/account?connect_extension=1&extension_id=…` 原地 mint。
 * **不**进 `/login`（避免已登录仍出 Google 壳）。
 */
export async function openWebsiteAccountConnectPage(): Promise<void> {
  const target = buildWebsiteAccountConnectUrl()
  const base = getWebsiteBaseUrl()

  const result = await focusOrOpenTab({
    targetUrl: target,
    match: {
      kind: 'predicate',
      match: tabUrl => isWebsiteAccountAuthFlowTabUrl(tabUrl, base)
    },
    canKeepExistingUrl: current =>
      normalizeUrlPathname(current.pathname) === '/account' &&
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
 * 被动接通回退：后台新建账户接通页，绝不聚焦、绝不复用/改址已有标签。
 * @returns 新建 tabId；无 tabId 时返回 null
 */
export async function openWebsiteAccountConnectPagePassive(): Promise<number | null> {
  const result = await focusOrOpenTab({
    targetUrl: buildWebsiteAccountConnectUrl(),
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
      // 与账户流共用：头像反向接通落到 /login 后，未登录入口也应复用同一标签
      match: tabUrl => isWebsiteAccountAuthFlowTabUrl(tabUrl, base)
    },
    canKeepExistingUrl: current => {
      const path = normalizeUrlPathname(current.pathname)
      if (path !== '/login') {
        // 已在 from-extension / account：改址到目标 login（补 connect 参）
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

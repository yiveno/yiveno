/**
 * 扩展卸载落地页：与登录解耦——安装后始终 setUninstallURL 开反馈页；
 * 仅登录态才把一次性 revoke token 挂进 URL，卸载时落地页再清远程 device token。
 * Chrome 卸载时 SW 不再运行，只能靠卸载 URL 打开官网。
 */

import { z } from 'zod'

import { getWebsiteBaseUrl } from '@/infrastructure/browser/website-page'
import { classifyFetchFailure, sanitizeUrlForLog } from '@/infrastructure/logging/fetch-failure'
import { logger } from '@/infrastructure/logging/logger'
import {
  readChromeStorageLocal,
  removeChromeStorageLocal,
  writeChromeStorageLocal
} from '@/infrastructure/storage/chrome-storage-local'
import { WORKER_ROUTES } from '@yiveno/types'

/** chrome.storage.local：当前活跃扩展设备的卸载 revoke token */
export const UNINSTALL_REVOKE_TOKEN_STORAGE_KEY = 'yiveno:uninstall_revoke_token' as const

const UninstallRevokeTokenRecordSchema = z.object({
  token: z.string().min(32)
})

function getApiBaseUrl(): string {
  const fromEnv = import.meta.env.VITE_API_BASE_URL?.trim()
  return fromEnv ? fromEnv.replace(/\/$/, '') : 'http://localhost:8787'
}

/**
 * 组装卸载落地页 URL。
 * @param token 有值时落地页会先 revoke 本设备；无值则仅反馈
 */
export function buildExtensionUninstallPageUrl(token?: string | null): string {
  const url = new URL('/auth/extension-uninstalled', `${getWebsiteBaseUrl()}/`)
  const trimmed = typeof token === 'string' ? token.trim() : ''
  if (trimmed) {
    url.searchParams.set('token', trimmed)
  }
  return url.toString()
}

/** 登记卸载落地页（Chrome 99+ Promise；失败只 warn）。 */
async function setChromeUninstallUrl(url: string): Promise<void> {
  try {
    await chrome.runtime.setUninstallURL(url)
  } catch (error) {
    logger.warn('Auth', 'setUninstallURL 失败', {
      error: error instanceof Error ? error.message : String(error)
    })
  }
}

/**
 * 安装/启动幂等：确保卸载必开反馈页。
 * storage 若仍有 revoke token（已登录），URL 带上 token。
 */
export async function ensureExtensionUninstallFeedbackUrl(): Promise<void> {
  const stored = await readChromeStorageLocal(
    UNINSTALL_REVOKE_TOKEN_STORAGE_KEY,
    UninstallRevokeTokenRecordSchema
  )
  const token = stored?.token?.trim() || null
  await setChromeUninstallUrl(buildExtensionUninstallPageUrl(token))
  logger.info('Auth', '已确保扩展卸载反馈 URL', { hasRevokeToken: Boolean(token) })
}

/**
 * 登录 handoff 成功后：持久化 token 并登记带 token 的卸载 URL。
 * token 为空则清旧 token，仍保留无 token 反馈 URL（不整段清空）。
 * P1-14 替换票：先写新票再尽力销旧票（禁先删旧导致空窗）。
 */
export async function registerExtensionUninstallRevoke(
  token: string | null | undefined
): Promise<void> {
  const trimmed = typeof token === 'string' ? token.trim() : ''
  if (!trimmed) {
    await clearExtensionUninstallRevoke({ revokeRemote: false })
    return
  }
  const previous = await readChromeStorageLocal(
    UNINSTALL_REVOKE_TOKEN_STORAGE_KEY,
    UninstallRevokeTokenRecordSchema
  )
  const previousToken = previous?.token?.trim() || ''
  // 先发新：本机 URL 立刻挂新票
  await writeChromeStorageLocal(UNINSTALL_REVOKE_TOKEN_STORAGE_KEY, { token: trimmed })
  await setChromeUninstallUrl(buildExtensionUninstallPageUrl(trimmed))
  logger.info('Auth', '已登记扩展卸载 revoke URL')
  // 后删旧：仅当新旧不同且旧票非空时尽力远程销旧（失败不阻断）
  if (previousToken && previousToken !== trimmed) {
    const revoked = await postExtensionUninstallRevoke(previousToken)
    logger.info('Auth', '替换卸载票后销旧票', { revoked })
  }
}

/**
 * 向 Worker 消费一次性 revoke token（销远程 device）。
 * 网络失败不抛；返回是否 HTTP 成功。
 */
export async function postExtensionUninstallRevoke(token: string): Promise<boolean> {
  const trimmed = token.trim()
  if (!trimmed) {
    return false
  }
  const url = `${getApiBaseUrl()}${WORKER_ROUTES.AUTH_EXTENSION_UNINSTALL_REVOKE}`
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: trimmed }),
      signal: AbortSignal.timeout(8_000)
    })
    if (!res.ok) {
      logger.warn('Auth', '卸载 revoke API 非成功', {
        status: res.status,
        failureKind: 'http',
        url: sanitizeUrlForLog(url)
      })
      return false
    }
    return true
  } catch (error) {
    const classified = classifyFetchFailure(error, url)
    logger.warn('Auth', '卸载 revoke API 请求失败', classified)
    return false
  }
}

/**
 * 无 uninstallRevokeToken 时：用 device Bearer 走 revoke-self。
 * 网络失败不抛；返回是否 HTTP 成功。
 */
export async function postDeviceRevokeSelf(deviceToken: string): Promise<boolean> {
  const trimmed = deviceToken.trim()
  if (!trimmed) {
    return false
  }
  const url = `${getApiBaseUrl()}${WORKER_ROUTES.AUTH_DEVICE_REVOKE_SELF}`
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${trimmed}`,
        'content-type': 'application/json'
      },
      body: '{}',
      signal: AbortSignal.timeout(8_000)
    })
    if (!res.ok) {
      logger.warn('Auth', 'device-revoke-self 非成功', {
        status: res.status,
        tokenSuffix: trimmed.slice(-4),
        failureKind: 'http',
        url: sanitizeUrlForLog(url)
      })
      return false
    }
    return true
  } catch (error) {
    const classified = classifyFetchFailure(error, url)
    logger.warn('Auth', 'device-revoke-self 请求失败', classified)
    return false
  }
}

export type ClearExtensionUninstallRevokeOptions = {
  /** 是否先调 Worker 销远程（主动退出时应 true；仅换 token 时 false） */
  revokeRemote?: boolean
  /**
   * 无本地 revoke token 时的兜底：当前 device token。
   * 走 `POST /api/auth/device-revoke-self`。
   */
  deviceTokenFallback?: string
}

/**
 * 退出 / 换发：P1-14 **先清本地后删票**（本机 URL/storage 先摘票，再尽力远程销）。
 * **仍保留**无 token 的卸载反馈 URL（卸载与反馈强绑定，不因退登而关掉）。
 * @returns 远程是否已成功释放
 */
export async function clearExtensionUninstallRevoke(
  options: ClearExtensionUninstallRevokeOptions = {}
): Promise<boolean> {
  const revokeRemote = options.revokeRemote === true
  const stored = await readChromeStorageLocal(
    UNINSTALL_REVOKE_TOKEN_STORAGE_KEY,
    UninstallRevokeTokenRecordSchema
  )
  const storedToken = stored?.token?.trim() || ''
  const deviceFallback = options.deviceTokenFallback?.trim() || ''

  // 先清本地：即使远程失败，卸载 URL 也不再带旧票
  await removeChromeStorageLocal(UNINSTALL_REVOKE_TOKEN_STORAGE_KEY)
  await setChromeUninstallUrl(buildExtensionUninstallPageUrl(null))

  let remoteReleased = false
  if (revokeRemote && storedToken) {
    remoteReleased = await postExtensionUninstallRevoke(storedToken)
  } else if (revokeRemote && deviceFallback) {
    logger.info('Auth', '无 uninstall revoke token，改用 device-revoke-self')
    remoteReleased = await postDeviceRevokeSelf(deviceFallback)
  }
  logger.info('Auth', '已清卸载 revoke token，保留反馈 URL', { remoteReleased, revokeRemote })
  return remoteReleased
}

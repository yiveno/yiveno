/**
 * website_connect 横幅持久忽略（chrome.storage.local）。
 * 绑定官网账号 userKey：同账号忽略后不再重现；换账号（userKey 变）重新提示。
 * 理由：Connect 是「把这个官网账号接到扩展」；换人登录应再问一次，同人 dismiss 属有意忽略。
 */

import {
  readChromeStorageLocal,
  writeChromeStorageLocal,
  type ChromeStorageSchema
} from '@/infrastructure/storage/chrome-storage-local'

export const WEBSITE_CONNECT_BANNER_DISMISS_STORAGE_KEY =
  'yiveno.websiteConnectBannerDismissed' as const

/** 无 userId 时的官网已登录哨兵（UI 桥仅 signedIn / probe 兜底）。 */
export const WEBSITE_CONNECT_DISMISS_SIGNED_IN_SENTINEL = '__website_signed_in__' as const

export type WebsiteConnectBannerDismiss = {
  /** 官网账号键（userId 或哨兵） */
  websiteUserKey: string
  dismissedAt: string
}

const DismissSchema: ChromeStorageSchema<WebsiteConnectBannerDismiss> = {
  safeParse(value: unknown) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return { success: false, error: { issues: [{ message: 'not_object' }] } }
    }
    const row = value as Record<string, unknown>
    const websiteUserKey = row.websiteUserKey
    const dismissedAt = row.dismissedAt
    if (typeof websiteUserKey !== 'string' || websiteUserKey.trim().length === 0) {
      return { success: false, error: { issues: [{ message: 'websiteUserKey' }] } }
    }
    if (typeof dismissedAt !== 'string' || !Number.isFinite(Date.parse(dismissedAt))) {
      return { success: false, error: { issues: [{ message: 'dismissedAt' }] } }
    }
    return {
      success: true,
      data: {
        websiteUserKey: websiteUserKey.trim(),
        dismissedAt: new Date(Date.parse(dismissedAt)).toISOString()
      }
    }
  }
}

/**
 * 从官网 UI / probe 收敛 dismiss 键。
 * 有 userId 用 userId；仅知已登录用哨兵。
 */
export function resolveWebsiteConnectDismissUserKey(input: {
  userId?: string | null
  signedIn: boolean
}): string | null {
  if (!input.signedIn) {
    return null
  }
  const id = typeof input.userId === 'string' ? input.userId.trim() : ''
  if (id.length > 0) {
    return id
  }
  return WEBSITE_CONNECT_DISMISS_SIGNED_IN_SENTINEL
}

/** 读持久忽略记录。 */
export async function readWebsiteConnectBannerDismiss(): Promise<WebsiteConnectBannerDismiss | null> {
  return readChromeStorageLocal(WEBSITE_CONNECT_BANNER_DISMISS_STORAGE_KEY, DismissSchema)
}

/** 写入忽略（绑定当前官网账号键）。 */
export async function writeWebsiteConnectBannerDismiss(websiteUserKey: string): Promise<void> {
  const key = websiteUserKey.trim()
  if (!key) {
    return
  }
  await writeChromeStorageLocal(WEBSITE_CONNECT_BANNER_DISMISS_STORAGE_KEY, {
    websiteUserKey: key,
    dismissedAt: new Date().toISOString()
  })
}

/** 当前官网账号是否已被用户持久忽略。 */
export async function isWebsiteConnectBannerDismissedFor(
  websiteUserKey: string | null
): Promise<boolean> {
  if (!websiteUserKey) {
    return false
  }
  const stored = await readWebsiteConnectBannerDismiss()
  return stored?.websiteUserKey === websiteUserKey
}

/**
 * 冷启动放行后轻条：本会话 dismiss 的 readyAt（chrome.storage.session）。
 * 手写校验（无 Zod），避免 Side Panel 首帧拖入 Zod 运行时。
 */
import type { ChromeStorageSchema } from '@/infrastructure/storage/chrome-storage-local'
import {
  readChromeStorageSession,
  writeChromeStorageSession
} from '@/infrastructure/storage/chrome-storage-session'

export const COLD_START_POST_RELEASE_BANNER_DISMISS_KEY =
  'yiveno.coldStartPostReleaseBannerDismissedReadyAt' as const

type DismissPayload = { readyAt: string }

const DismissPayloadSchema: ChromeStorageSchema<DismissPayload> = {
  safeParse(value: unknown) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return { success: false, error: { issues: [{ message: 'not_object' }] } }
    }
    const readyAt = (value as Record<string, unknown>).readyAt
    if (typeof readyAt !== 'string' || !Number.isFinite(Date.parse(readyAt))) {
      return { success: false, error: { issues: [{ message: 'readyAt' }] } }
    }
    return { success: true, data: { readyAt } }
  }
}

/** 读取本会话已关闭轻条对应的 readyAt。 */
export async function readColdStartPostReleaseBannerDismissedReadyAt(): Promise<string | null> {
  const payload = await readChromeStorageSession(
    COLD_START_POST_RELEASE_BANNER_DISMISS_KEY,
    DismissPayloadSchema
  )
  return payload?.readyAt ?? null
}

/** 记录用户关闭轻条（绑定该次放行 readyAt）。 */
export async function writeColdStartPostReleaseBannerDismissedReadyAt(
  readyAt: string
): Promise<void> {
  await writeChromeStorageSession(COLD_START_POST_RELEASE_BANNER_DISMISS_KEY, { readyAt })
}

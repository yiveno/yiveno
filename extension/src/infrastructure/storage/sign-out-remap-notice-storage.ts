/**
 * 会话作废 / 被挤掉退登后：账号桶已回迁到本地档的提示（chrome.storage.session）。
 * 文案须感知 flush 成败（诚实归因）；与 displaced elsewhere 软条独立。
 * 手写校验（无 Zod），避免 Side Panel 首帧拖入 Zod 运行时。
 */

import type { ChromeStorageSchema } from '@/infrastructure/storage/chrome-storage-local'
import {
  readChromeStorageSession,
  removeChromeStorageSession,
  writeChromeStorageSession
} from '@/infrastructure/storage/chrome-storage-session'

export const SIGN_OUT_REMAP_NOTICE_KEY = 'yiveno:sign_out_remap_notice' as const

export type SignOutRemapNotice = {
  /** 退登前 flush 是否成功 */
  flushOk: boolean
  at: number
}

const NoticeSchema: ChromeStorageSchema<SignOutRemapNotice> = {
  safeParse(value: unknown) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return { success: false, error: { issues: [{ message: 'not_object' }] } }
    }
    const record = value as Record<string, unknown>
    if (
      typeof record.flushOk !== 'boolean' ||
      typeof record.at !== 'number' ||
      !Number.isFinite(record.at)
    ) {
      return { success: false, error: { issues: [{ message: 'shape' }] } }
    }
    return { success: true, data: { flushOk: record.flushOk, at: record.at } }
  }
}

/** 读取待展示的回迁提示；无则 null。 */
export async function readSignOutRemapNotice(): Promise<SignOutRemapNotice | null> {
  return readChromeStorageSession(SIGN_OUT_REMAP_NOTICE_KEY, NoticeSchema)
}

/** 写入回迁提示（invalid 退登路径）。 */
export async function writeSignOutRemapNotice(flushOk: boolean): Promise<void> {
  await writeChromeStorageSession(SIGN_OUT_REMAP_NOTICE_KEY, {
    flushOk,
    at: Date.now()
  })
}

/** 用户关闭软条或再次登录后清除。 */
export async function clearSignOutRemapNotice(): Promise<void> {
  await removeChromeStorageSession(SIGN_OUT_REMAP_NOTICE_KEY)
}

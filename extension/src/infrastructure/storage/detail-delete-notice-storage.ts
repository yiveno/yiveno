/**
 * 详情页删除成功后返回重点本的一次性提示标记（chrome.storage.session）。
 * 覆盖两条路径：聚焦已有 vault 标签页（visibilitychange / storage.onChanged）与新建 vault 标签页（onMounted）。
 * 手写校验（无 Zod），避免页面入口拖入 Zod 运行时。
 */

import type { ChromeStorageSchema } from '@/infrastructure/storage/chrome-storage-local'
import {
  readChromeStorageSession,
  removeChromeStorageSession,
  writeChromeStorageSession
} from '@/infrastructure/storage/chrome-storage-session'

export const DETAIL_DELETE_SUCCESS_NOTICE_KEY = 'yiveno:detail_delete_success_notice' as const

/** 提示标记最长有效期：超过视为过期（避免意外未切回重点本时日后误弹）。 */
export const DETAIL_DELETE_SUCCESS_NOTICE_TTL_MS = 15_000

/** 允许的极小正向时钟偏移容差。 */
const CLOCK_SKEW_TOLERANCE_MS = 5_000

export type DetailDeleteSuccessNotice = {
  at: number
}

const NoticeSchema: ChromeStorageSchema<DetailDeleteSuccessNotice> = {
  safeParse(value: unknown) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return { success: false, error: { issues: [{ message: 'not_object' }] } }
    }
    const record = value as Record<string, unknown>
    if (typeof record.at !== 'number' || !Number.isFinite(record.at)) {
      return { success: false, error: { issues: [{ message: 'shape' }] } }
    }
    return { success: true, data: { at: record.at } }
  }
}

/** 详情页删除成功、准备返回重点本前写入一次性提示标记。 */
export async function writeDetailDeleteSuccessNotice(now = Date.now()): Promise<void> {
  await writeChromeStorageSession(DETAIL_DELETE_SUCCESS_NOTICE_KEY, { at: now })
}

/**
 * 重点本消费一次性删除成功提示标记：
 * - 无标记返回 false；
 * - 有标记立即清除（防重复弹），在 TTL 内返回 true，过期返回 false。
 */
export async function consumeDetailDeleteSuccessNotice(now = Date.now()): Promise<boolean> {
  const notice = await readChromeStorageSession(DETAIL_DELETE_SUCCESS_NOTICE_KEY, NoticeSchema)
  if (!notice) {
    return false
  }
  await removeChromeStorageSession(DETAIL_DELETE_SUCCESS_NOTICE_KEY)
  const elapsed = now - notice.at
  return elapsed >= -CLOCK_SKEW_TOLERANCE_MS && elapsed <= DETAIL_DELETE_SUCCESS_NOTICE_TTL_MS
}

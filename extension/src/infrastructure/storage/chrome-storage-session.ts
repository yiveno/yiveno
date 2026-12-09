/**
 * chrome.storage.session 读写辅助。
 * 与 chrome-storage-local 同：不用 `import type { z } from 'zod'`，避免 Rolldown 把 Zod 打进引用方。
 */

import { logger } from '@/infrastructure/logging/logger'
import type { ChromeStorageSchema } from '@/infrastructure/storage/chrome-storage-local'

/**
 * 读取 chrome.storage.session 中的 JSON 值并用 schema 校验。
 * 键不存在或校验失败时返回 null。
 */
export async function readChromeStorageSession<T>(
  key: string,
  schema: ChromeStorageSchema<T>
): Promise<T | null> {
  const result = await chrome.storage.session.get(key)
  const raw = result[key]
  if (raw === undefined) {
    return null
  }

  const parsed = schema.safeParse(raw)
  if (!parsed.success) {
    logger.warn('ChromeStorageSession', '存储数据校验失败，忽略损坏项', {
      key,
      issues: parsed.error.issues
    })
    return null
  }

  return parsed.data
}

/** 写入 chrome.storage.session（对象或原始值，如被动接通 tabId 数字）。 */
export async function writeChromeStorageSession<T>(key: string, value: T): Promise<void> {
  await chrome.storage.session.set({ [key]: value })
}

/** 删除 chrome.storage.session 中的键。 */
export async function removeChromeStorageSession(key: string | string[]): Promise<void> {
  await chrome.storage.session.remove(key)
}

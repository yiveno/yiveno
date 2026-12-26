/**
 * LLM parse 缓存 → chrome.storage.session 适配器。
 * core 只认 LlmParseCacheSessionPersist；本文件承担 Chrome 调用。
 * session 不可用时不接线 → 纯内存降级。
 */

import {
  configureLlmParseCacheSessionPersist,
  hydrateLlmParseCacheFromSession,
  LLM_PARSE_CACHE_STORAGE_KEY,
  LlmParseCachePersistedSchema,
  type LlmParseCachePersisted,
  type LlmParseCacheSessionPersist
} from '@/core/recall/understand/llm-parse-cache'
import {
  removeChromeStorageSession,
  writeChromeStorageSession
} from '@/infrastructure/storage/chrome-storage-session'

function isChromeSessionStorageAvailable(): boolean {
  try {
    return Boolean(chrome.storage?.session)
  } catch {
    return false
  }
}

/** chrome.storage.session 落盘实现。 */
export const chromeLlmParseCacheSessionPersist: LlmParseCacheSessionPersist = {
  async read(): Promise<LlmParseCachePersisted | null> {
    const result = await chrome.storage.session.get(LLM_PARSE_CACHE_STORAGE_KEY)
    const raw = result[LLM_PARSE_CACHE_STORAGE_KEY]
    if (raw === undefined) {
      return null
    }
    const parsed = LlmParseCachePersistedSchema.safeParse(raw)
    if (!parsed.success) {
      return null
    }
    return parsed.data
  },
  async write(value: LlmParseCachePersisted): Promise<void> {
    await writeChromeStorageSession(LLM_PARSE_CACHE_STORAGE_KEY, value)
  },
  async remove(): Promise<void> {
    await removeChromeStorageSession(LLM_PARSE_CACHE_STORAGE_KEY)
  }
}

/** Background 入口：有 session 则接线 + hydrate；失败静默。 */
export async function installLlmParseCacheSessionPersist(): Promise<void> {
  if (!isChromeSessionStorageAvailable()) {
    configureLlmParseCacheSessionPersist(null)
    return
  }
  configureLlmParseCacheSessionPersist(chromeLlmParseCacheSessionPersist)
  await hydrateLlmParseCacheFromSession()
}

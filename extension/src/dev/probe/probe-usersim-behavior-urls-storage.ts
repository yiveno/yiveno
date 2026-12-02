/**
 * DEV-only：user-sim 导入成功写入的 behavior_stats URL 清单（chrome.storage.local）。
 * 供 noiseOrDiversity 清理删除对应行为行后清空。
 */

import { z } from 'zod'

import {
  readChromeStorageLocal,
  removeChromeStorageLocal,
  writeChromeStorageLocal
} from '@/infrastructure/storage/chrome-storage-local'
import { logger } from '@/infrastructure/logging/logger'

export const PROBE_USERSIM_BEHAVIOR_URLS_STORAGE_KEY = 'yiveno.dev.probeUsersimBehaviorUrls.v1'

const storeSchema = z.object({
  version: z.literal(1),
  updatedAtIso: z.string(),
  /** 已导入并成功写入的行为统计 URL（规范化后） */
  urls: z.array(z.string())
})

export type ProbeUsersimBehaviorUrlsStore = z.infer<typeof storeSchema>

export async function readProbeUsersimBehaviorUrls(): Promise<ProbeUsersimBehaviorUrlsStore> {
  const stored = await readChromeStorageLocal(PROBE_USERSIM_BEHAVIOR_URLS_STORAGE_KEY, storeSchema)
  if (stored) {
    return stored
  }
  return {
    version: 1,
    updatedAtIso: new Date(0).toISOString(),
    urls: []
  }
}

export async function writeProbeUsersimBehaviorUrls(
  store: ProbeUsersimBehaviorUrlsStore
): Promise<void> {
  await writeChromeStorageLocal(PROBE_USERSIM_BEHAVIOR_URLS_STORAGE_KEY, store)
}

/** 与既有清单合并去重后写回。 */
export async function mergeProbeUsersimBehaviorUrls(
  urls: readonly string[]
): Promise<ProbeUsersimBehaviorUrlsStore> {
  const current = await readProbeUsersimBehaviorUrls()
  const merged = [...new Set([...current.urls, ...urls.filter(url => url.trim().length > 0)])]
  const next: ProbeUsersimBehaviorUrlsStore = {
    version: 1,
    updatedAtIso: new Date().toISOString(),
    urls: merged
  }
  await writeProbeUsersimBehaviorUrls(next)
  logger.info('DevProbe', '已合并 user-sim 行为统计 URL 清单', {
    added: urls.length,
    total: merged.length
  })
  return next
}

/** 清理后清空清单。 */
export async function clearProbeUsersimBehaviorUrls(): Promise<void> {
  await removeChromeStorageLocal(PROBE_USERSIM_BEHAVIOR_URLS_STORAGE_KEY)
  logger.info('DevProbe', '已清空 user-sim 行为统计 URL 清单')
}

/**
 * CacheEnvelope chrome.storage.local 读写（仅 Background / SW 写；页面只读走 reader）。
 */

import type { ZodType } from 'zod'

import { CacheEnvelopeMetaSchema, type CacheEnvelope } from '@/core/data-service/cache-envelope'
import {
  getDataResourceCatalogEntry,
  type DataResourceKey
} from '@/core/data-service/resource-catalog'
import {
  readChromeStorageLocal,
  removeChromeStorageLocal,
  writeChromeStorageLocal
} from '@/infrastructure/storage/chrome-storage-local'
import { logger } from '@/infrastructure/logging/logger'

function envelopeSchema<T extends ZodType>(dataSchema: T) {
  return CacheEnvelopeMetaSchema.extend({
    data: dataSchema
  })
}

/** 读信封；损坏 / 缺失 → null。 */
export async function readCacheEnvelope<T>(
  resourceKey: DataResourceKey,
  dataSchema: ZodType<T>
): Promise<CacheEnvelope<T> | null> {
  const entry = getDataResourceCatalogEntry(resourceKey)
  if (!entry) {
    return null
  }
  return readChromeStorageLocal(entry.storageKey, envelopeSchema(dataSchema))
}

/** 写信封。 */
export async function writeCacheEnvelope<T>(envelope: CacheEnvelope<T>): Promise<void> {
  const entry = getDataResourceCatalogEntry(envelope.resourceKey as DataResourceKey)
  if (!entry) {
    logger.warn('DataService', '未登记资源拒绝写信封', { resourceKey: envelope.resourceKey })
    return
  }
  await writeChromeStorageLocal(entry.storageKey, envelope as unknown as Record<string, unknown>)
}

/** 清单个资源信封。 */
export async function clearCacheEnvelope(resourceKey: DataResourceKey): Promise<void> {
  const entry = getDataResourceCatalogEntry(resourceKey)
  if (!entry) {
    return
  }
  await removeChromeStorageLocal(entry.storageKey)
}

/** 清本批全部账号级数据信封（退登注册表）。 */
export async function clearAllAccountDataEnvelopes(): Promise<void> {
  await removeChromeStorageLocal([
    'yiveno.data.account.context',
    'yiveno.data.account.subscription',
    'yiveno.data.account.preferred_name',
    'yiveno.data.ai.hosted_quota'
  ])
}

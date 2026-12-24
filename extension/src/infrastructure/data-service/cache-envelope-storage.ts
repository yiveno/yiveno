/**
 * CacheEnvelope chrome.storage.local 读写（仅 Background / SW 写；页面只读走 reader）。
 */

import type { ZodType } from 'zod'

import { STORAGE_KEYS } from '@yiveno/types'
import {
  classifyCacheEnvelope,
  CacheEnvelopeMetaSchema,
  type CacheEnvelope
} from '@/core/data-service/cache-envelope'
import {
  getDataResourceCatalogEntry,
  type DataResourceKey
} from '@/core/data-service/resource-catalog'
import { getDataServiceApiEnv } from '@/infrastructure/data-service/api-env'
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
    STORAGE_KEYS.DATA_ACCOUNT_CONTEXT,
    STORAGE_KEYS.DATA_ACCOUNT_SUBSCRIPTION,
    STORAGE_KEYS.DATA_ACCOUNT_PREFERRED_NAME,
    STORAGE_KEYS.DATA_AI_HOSTED_QUOTA
  ])
}

/**
 * 统一校验 scopeKey / apiEnv / schemaVersion；不匹配 → null。
 * previous 合并与错误回落须先过本校验，异号异环境不得合并或返还。
 */
export async function readMatchingLocalEnvelope<T>(input: {
  resourceKey: DataResourceKey
  dataSchema: ZodType<T>
  scopeKey: string
  apiEnv?: string
}): Promise<CacheEnvelope<T> | null> {
  const envelope = await readCacheEnvelope(input.resourceKey, input.dataSchema)
  if (!envelope) {
    return null
  }
  const entry = getDataResourceCatalogEntry(input.resourceKey)
  if (!entry) {
    return null
  }
  const freshness = classifyCacheEnvelope(envelope, {
    resourceKey: input.resourceKey,
    scopeKey: input.scopeKey,
    apiEnv: input.apiEnv ?? getDataServiceApiEnv(),
    schemaVersion: entry.schemaVersion
  })
  if (freshness === 'miss') {
    return null
  }
  return envelope
}

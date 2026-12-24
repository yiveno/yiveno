/**
 * 退登 / 清库半毁后的脏标记：下次 SW 启动补清未完成的 owner 桶。
 */

import { z } from 'zod'

import { normalizeOwnerBucketId } from '@/core/identity/owner-bucket-id'

import { STORAGE_KEYS } from '@yiveno/types'
import {
  readChromeStorageLocal,
  removeChromeStorageLocal,
  writeChromeStorageLocal
} from '@/infrastructure/storage/chrome-storage-local'

/** chrome.storage.local 键 */
export const PENDING_VAULT_PURGE_STORAGE_KEY = STORAGE_KEYS.PENDING_VAULT_PURGE

const PendingVaultPurgeSchema = z.object({
  /** 待补清的 ownerId 列表 */
  ownerIds: z.array(z.string().min(1)).min(1),
  /** 是否连带清全局隐私缓存 */
  clearGlobalPrivacyCaches: z.boolean(),
  /** 脏标记写入时刻（ISO） */
  setAt: z.string().min(1)
})

export type PendingVaultPurge = z.infer<typeof PendingVaultPurgeSchema>

/** 读脏标记；损坏 → null 并清键。 */
export async function readPendingVaultPurge(): Promise<PendingVaultPurge | null> {
  return readChromeStorageLocal(PENDING_VAULT_PURGE_STORAGE_KEY, PendingVaultPurgeSchema)
}

/** 落盘脏标记（半毁清库后供启动补清）。 */
export async function writePendingVaultPurge(input: {
  ownerIds: readonly string[]
  clearGlobalPrivacyCaches: boolean
}): Promise<void> {
  const ownerIds = [
    ...new Set(
      input.ownerIds.map(id => normalizeOwnerBucketId(id)).filter((id): id is string => id != null)
    )
  ]
  if (ownerIds.length === 0) {
    return
  }
  await writeChromeStorageLocal(PENDING_VAULT_PURGE_STORAGE_KEY, {
    ownerIds,
    clearGlobalPrivacyCaches: input.clearGlobalPrivacyCaches,
    setAt: new Date().toISOString()
  } satisfies PendingVaultPurge)
}

/** 清脏标记（补清成功或无需再跑）。 */
export async function clearPendingVaultPurge(): Promise<void> {
  await removeChromeStorageLocal(PENDING_VAULT_PURGE_STORAGE_KEY)
}

/**
 * 按 canonicalOwnerId 差集移除；无剩余则整键删除。
 * 禁止成功清一桶时 `clearPendingVaultPurge` 误抹其它待补清 owner。
 */
export async function removeOwnersFromPendingVaultPurge(
  ownerIdsToRemove: readonly string[]
): Promise<void> {
  const pending = await readPendingVaultPurge()
  if (!pending) {
    return
  }
  const removeSet = new Set(
    ownerIdsToRemove.map(id => normalizeOwnerBucketId(id)).filter((id): id is string => id != null)
  )
  if (removeSet.size === 0) {
    return
  }
  const remaining = pending.ownerIds.filter(id => {
    const canonical = normalizeOwnerBucketId(id)
    return canonical == null || !removeSet.has(canonical)
  })
  if (remaining.length === 0) {
    await clearPendingVaultPurge()
    return
  }
  await writePendingVaultPurge({
    ownerIds: remaining,
    clearGlobalPrivacyCaches: pending.clearGlobalPrivacyCaches
  })
}

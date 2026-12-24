/**
 * SW 启动：若存在 pending_vault_purge 脏标记，best-effort 补清未完成的 owner 桶。
 */

import { purgeOwnerLocalData } from '@/application/identity/purge-owner-local-data'
import { normalizeOwnerBucketId } from '@/core/identity/owner-bucket-id'
import {
  clearPendingVaultPurge,
  readPendingVaultPurge,
  writePendingVaultPurge
} from '@/infrastructure/identity/pending-vault-purge-storage'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'
import { logger } from '@/infrastructure/logging/logger'

export type ResumePendingVaultPurgeResult = {
  /** 是否发现脏标记 */
  hadPending: boolean
  /** 本次成功补清的 owner 数 */
  resumedOwnerCount: number
  /** 仍失败的 ownerId */
  stillFailedOwnerIds: string[]
}

/** 读取脏标记并逐 owner 补清；全成则清标记。 */
export async function resumePendingVaultPurge(): Promise<ResumePendingVaultPurgeResult> {
  const startedAt = flowStart('Identity', 'resumePendingVaultPurge')
  const pending = await readPendingVaultPurge()
  if (!pending) {
    flowOk('Identity', 'resumePendingVaultPurge', startedAt, { hadPending: false })
    return { hadPending: false, resumedOwnerCount: 0, stillFailedOwnerIds: [] }
  }

  const canonicalOwnerIds = [
    ...new Set(
      pending.ownerIds
        .map(id => normalizeOwnerBucketId(id))
        .filter((id): id is string => id != null)
    )
  ]
  if (canonicalOwnerIds.length === 0) {
    logger.warn('Identity', 'pending_vault_purge 无合法 UUID，丢弃脏标记')
    await clearPendingVaultPurge()
    flowOk('Identity', 'resumePendingVaultPurge', startedAt, {
      hadPending: true,
      resumedOwnerCount: 0,
      discardedInvalid: pending.ownerIds.length
    })
    return { hadPending: true, resumedOwnerCount: 0, stillFailedOwnerIds: [] }
  }

  const stillFailedOwnerIds: string[] = []
  let resumedOwnerCount = 0
  let clearGlobalPrivacyCaches = pending.clearGlobalPrivacyCaches
  for (const ownerId of canonicalOwnerIds) {
    try {
      await purgeOwnerLocalData(ownerId, { clearGlobalPrivacyCaches })
      clearGlobalPrivacyCaches = false
      resumedOwnerCount += 1
    } catch (error) {
      stillFailedOwnerIds.push(ownerId)
      logger.warn('Identity', '启动补清 vault 单桶仍失败', {
        ownerId,
        error: error instanceof Error ? error.message : String(error)
      })
    }
  }

  if (stillFailedOwnerIds.length > 0) {
    await writePendingVaultPurge({
      ownerIds: stillFailedOwnerIds,
      clearGlobalPrivacyCaches: pending.clearGlobalPrivacyCaches
    })
    logger.warn('Identity', '启动补清 vault 部分 owner 仍失败', {
      resumedOwnerCount,
      stillFailedCount: stillFailedOwnerIds.length
    })
    flowOk('Identity', 'resumePendingVaultPurge', startedAt, {
      hadPending: true,
      resumedOwnerCount,
      stillFailedOwnerIds,
      partial: true
    })
    return { hadPending: true, resumedOwnerCount, stillFailedOwnerIds }
  }

  await clearPendingVaultPurge()
  flowOk('Identity', 'resumePendingVaultPurge', startedAt, {
    hadPending: true,
    resumedOwnerCount
  })
  return { hadPending: true, resumedOwnerCount, stillFailedOwnerIds: [] }
}

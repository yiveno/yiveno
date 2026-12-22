/**
 * 本机金库多桶清空（退出默认清库 / 数据管理共用的删除核）。
 * 清当前账号桶 + localProfile 桶 + 孤儿桶；不动云端删除、不动 Chrome 书签树。
 * 灌库开关 / 墓碑 / 同步闹钟等副作用由调用方（handler）在成功后补做。
 *
 * 不变量：先清 accountId 再清 localProfileId（禁止先摘身份键后半毁账号桶）。
 */

import { purgeOwnerLocalData } from '@/application/identity/purge-owner-local-data'
import { summarizeOrphanOwnerBuckets } from '@/application/identity/orphan-owner-buckets'
import {
  getAccountBinding,
  getOrCreateLocalProfile
} from '@/infrastructure/identity/local-profile-service'
import { writePendingVaultPurge } from '@/infrastructure/identity/pending-vault-purge-storage'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'
import { logger } from '@/infrastructure/logging/logger'

export type PurgeDeviceLocalVaultResult = {
  /** 各 owner 清前 memory_items 条数之和 */
  clearedItemCount: number
  /** 实际 purge 的 ownerId 列表 */
  purgedOwnerIds: string[]
}

/**
 * 硬清本机全部账号相关 Memory 桶（含偏好画像 / 行为 / 媒体）。
 * 界面偏好（语言/主题）不在此清。
 */
export async function purgeDeviceLocalVault(): Promise<PurgeDeviceLocalVaultResult> {
  const startedAt = flowStart('Identity', 'purgeDeviceLocalVault')
  try {
    const [binding, profile, orphans] = await Promise.all([
      getAccountBinding(),
      getOrCreateLocalProfile(),
      summarizeOrphanOwnerBuckets()
    ])

    // 顺序：accountId → localProfileId → 孤儿（禁止先清 local 后半毁账号桶）
    const ownerIds: string[] = []
    const seen = new Set<string>()
    const pushOwner = (ownerId: string | undefined | null): void => {
      const trimmed = typeof ownerId === 'string' ? ownerId.trim() : ''
      if (!trimmed || seen.has(trimmed)) {
        return
      }
      seen.add(trimmed)
      ownerIds.push(trimmed)
    }
    pushOwner(binding?.accountId)
    pushOwner(profile.localProfileId)
    for (const orphanId of orphans.orphanOwnerIds) {
      pushOwner(orphanId)
    }

    let clearedItemCount = 0
    const purgedOwnerIds: string[] = []
    const failedOwnerIds: string[] = []
    // 全局隐私缓存只清一次（首个 owner）
    let clearedGlobalPrivacy = false
    for (const ownerId of ownerIds) {
      try {
        const purged = await purgeOwnerLocalData(ownerId, {
          clearGlobalPrivacyCaches: !clearedGlobalPrivacy
        })
        clearedGlobalPrivacy = true
        clearedItemCount += purged.clearedItemCount
        purgedOwnerIds.push(ownerId)
      } catch (error) {
        failedOwnerIds.push(ownerId)
        clearedGlobalPrivacy = true
        logger.warn('Identity', 'purgeDeviceLocalVault 单桶失败（继续其余桶）', {
          ownerId,
          error: error instanceof Error ? error.message : String(error)
        })
      }
    }

    if (failedOwnerIds.length > 0) {
      await writePendingVaultPurge({
        ownerIds: failedOwnerIds,
        clearGlobalPrivacyCaches: true
      })
      const error = new Error(`purge_device_partial_failure:${failedOwnerIds.join(',')}`)
      flowFail('Identity', 'purgeDeviceLocalVault', startedAt, error, {
        clearedItemCount,
        purgedOwnerCount: purgedOwnerIds.length,
        failedOwnerIds
      })
      throw error
    }

    flowOk('Identity', 'purgeDeviceLocalVault', startedAt, {
      clearedItemCount,
      purgedOwnerCount: purgedOwnerIds.length
    })
    return { clearedItemCount, purgedOwnerIds }
  } catch (error) {
    flowFail('Identity', 'purgeDeviceLocalVault', startedAt, error)
    throw error
  }
}

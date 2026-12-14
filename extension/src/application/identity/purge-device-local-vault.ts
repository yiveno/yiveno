/**
 * 本机金库多桶清空（退出默认清库 / 数据管理共用的删除核）。
 * 清当前账号桶 + localProfile 桶 + 孤儿桶；不动云端删除、不动 Chrome 书签树。
 * 灌库开关 / 墓碑 / 同步闹钟等副作用由调用方（handler）在成功后补做。
 */

import { purgeOwnerLocalData } from '@/application/identity/purge-owner-local-data'
import { summarizeOrphanOwnerBuckets } from '@/application/identity/orphan-owner-buckets'
import {
  getAccountBinding,
  getOrCreateLocalProfile
} from '@/infrastructure/identity/local-profile-service'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'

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

    const ownerIds = new Set<string>()
    ownerIds.add(profile.localProfileId)
    if (binding?.accountId) {
      ownerIds.add(binding.accountId)
    }
    for (const orphanId of orphans.orphanOwnerIds) {
      ownerIds.add(orphanId)
    }

    let clearedItemCount = 0
    const purgedOwnerIds: string[] = []
    // 全局隐私缓存只清一次（首个 owner）
    let clearedGlobalPrivacy = false
    for (const ownerId of ownerIds) {
      const purged = await purgeOwnerLocalData(ownerId, {
        clearGlobalPrivacyCaches: !clearedGlobalPrivacy
      })
      clearedGlobalPrivacy = true
      clearedItemCount += purged.clearedItemCount
      purgedOwnerIds.push(ownerId)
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

/**
 * 本机多 owner 孤儿桶盘点：换号后残留的其它 accountId（及异常 owner）。
 * 保留集 = localProfileId ∪ 当前 AccountBinding.accountId（若已登录）。
 * 处置入口已并入登录残留一次决策（login-migration）；本模块仅 summarize。
 */

import {
  getAccountBinding,
  getOrCreateLocalProfile
} from '@/infrastructure/identity/local-profile-service'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'

export interface OrphanOwnerBucketSummary {
  /** 孤儿 owner 个数（totalCount > 0） */
  orphanBucketCount: number
  /** 孤儿桶未软删条数之和（UI 展示） */
  orphanActiveCount: number
  /** 孤儿桶含软删总条数 */
  orphanTotalCount: number
  orphanOwnerIds: string[]
}

/** 当前应保留的 owner 集合。 */
export async function resolveKeptOwnerIds(): Promise<Set<string>> {
  const [profile, binding] = await Promise.all([getOrCreateLocalProfile(), getAccountBinding()])
  const keep = new Set<string>([profile.localProfileId])
  if (binding) {
    keep.add(binding.accountId)
  }
  return keep
}

/** 盘点保留集外的 owner 桶。 */
export async function summarizeOrphanOwnerBuckets(): Promise<OrphanOwnerBucketSummary> {
  const startedAt = flowStart('Identity', '盘点孤儿 owner 桶')
  try {
    const keep = await resolveKeptOwnerIds()
    const summaries = await memoryItemRepository.listOwnerBucketSummaries()
    const orphans = summaries.filter(row => !keep.has(row.ownerId) && row.totalCount > 0)

    const result: OrphanOwnerBucketSummary = {
      orphanBucketCount: orphans.length,
      orphanActiveCount: orphans.reduce((sum, row) => sum + row.activeCount, 0),
      orphanTotalCount: orphans.reduce((sum, row) => sum + row.totalCount, 0),
      orphanOwnerIds: orphans.map(row => row.ownerId)
    }
    flowOk('Identity', '盘点孤儿 owner 桶', startedAt, {
      orphanBucketCount: result.orphanBucketCount,
      orphanActiveCount: result.orphanActiveCount,
      orphanTotalCount: result.orphanTotalCount
    })
    return result
  } catch (error) {
    flowFail('Identity', '盘点孤儿 owner 桶', startedAt, error)
    throw error
  }
}

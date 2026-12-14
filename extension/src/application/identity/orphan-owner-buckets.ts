/**
 * 本机多 owner 孤儿桶盘点：换号后残留的其它 accountId（及异常 owner）。
 * 保留集 = localProfileId ∪ 当前 AccountBinding.accountId（若已登录）。
 * 须覆盖全部 owner 键控存储，不只 memory_items。
 */

import {
  getAccountBinding,
  getOrCreateLocalProfile
} from '@/infrastructure/identity/local-profile-service'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'
import { memoryMediaRepository } from '@/infrastructure/indexeddb/memory-media-repository'
import { portraitFactsRepository } from '@/infrastructure/indexeddb/portrait-facts-repository'
import { userPreferencesRepository } from '@/infrastructure/indexeddb/user-preferences-repository'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'

export interface OrphanOwnerBucketSummary {
  /** 孤儿 owner 个数（任一键控表有残留） */
  orphanBucketCount: number
  /** 孤儿桶未软删 memory_items 条数之和（UI 展示） */
  orphanActiveCount: number
  /** 孤儿桶含软删 memory_items 总条数 */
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

/**
 * 汇总全部 owner 键控存储出现过的 ownerId（memory / 偏好 / 画像 / 媒体）。
 * 无 memory_items 仅有媒体或偏好的残留也须进孤儿盘点。
 */
export async function listAllOwnerKeyedOwnerIds(): Promise<string[]> {
  const [memorySummaries, prefOwners, factOwners, mediaOwners] = await Promise.all([
    memoryItemRepository.listOwnerBucketSummaries(),
    userPreferencesRepository.listDistinctOwnerIds(),
    portraitFactsRepository.listDistinctOwnerIds(),
    memoryMediaRepository.listDistinctOwnerIds()
  ])
  const owners = new Set<string>()
  for (const row of memorySummaries) {
    owners.add(row.ownerId)
  }
  for (const ownerId of prefOwners) {
    owners.add(ownerId)
  }
  for (const ownerId of factOwners) {
    owners.add(ownerId)
  }
  for (const ownerId of mediaOwners) {
    owners.add(ownerId)
  }
  return [...owners]
}

/** 盘点保留集外的 owner 桶。 */
export async function summarizeOrphanOwnerBuckets(): Promise<OrphanOwnerBucketSummary> {
  const startedAt = flowStart('Identity', '盘点孤儿 owner 桶')
  try {
    const keep = await resolveKeptOwnerIds()
    const [allOwnerIds, memorySummaries] = await Promise.all([
      listAllOwnerKeyedOwnerIds(),
      memoryItemRepository.listOwnerBucketSummaries()
    ])
    const memoryByOwner = new Map(memorySummaries.map(row => [row.ownerId, row]))

    const orphanOwnerIds = allOwnerIds.filter(ownerId => !keep.has(ownerId))
    const orphansWithMemory = orphanOwnerIds
      .map(ownerId => memoryByOwner.get(ownerId))
      .filter((row): row is NonNullable<typeof row> => row != null && row.totalCount > 0)

    const result: OrphanOwnerBucketSummary = {
      orphanBucketCount: orphanOwnerIds.length,
      orphanActiveCount: orphansWithMemory.reduce((sum, row) => sum + row.activeCount, 0),
      orphanTotalCount: orphansWithMemory.reduce((sum, row) => sum + row.totalCount, 0),
      orphanOwnerIds
    }
    flowOk('Identity', '盘点孤儿 owner 桶', startedAt, {
      orphanBucketCount: result.orphanBucketCount,
      orphanActiveCount: result.orphanActiveCount,
      orphanTotalCount: result.orphanTotalCount,
      scannedOwnerCount: allOwnerIds.length
    })
    return result
  } catch (error) {
    flowFail('Identity', '盘点孤儿 owner 桶', startedAt, error)
    throw error
  }
}

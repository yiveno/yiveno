/**
 * 一键修复 job 进度推进：与队列解耦，避免 queue ↔ repair-service 环依赖。
 */

import { getCurrentOwnerId } from '@/infrastructure/identity/local-profile-service'
import { memoryMediaRepository } from '@/infrastructure/indexeddb/memory-media-repository'
import type {
  MemoryMediaFailureCode,
  MemoryMediaRefRecord
} from '@/infrastructure/indexeddb/memory-media-types'
import {
  clearExcerptMediaRepairInventoryCache,
  writeExcerptMediaRepairInventoryCache,
  type ExcerptMediaRepairMediaMetaFingerprint
} from '@/infrastructure/storage/excerpt-media-repair-inventory-cache'
import {
  readExcerptMediaRepairJob,
  writeExcerptMediaRepairJob,
  type ExcerptMediaRepairFailureBucket,
  type ExcerptMediaRepairJobRow
} from '@/infrastructure/storage/excerpt-media-repair-job-storage'
import { MEMORY_VAULT_REVISION_LOCAL_KEY } from '@/infrastructure/storage/memory-vault-revision-key'
import { migrateMemoryVaultRevisionKey } from '@/infrastructure/storage/memory-vault-revision-storage'

export type ExcerptMediaRepairProgressSummary = {
  total: number
  completed: number
  failed: number
  remaining: number
  failureBuckets: ExcerptMediaRepairFailureBucket[]
  goneCount: number
  authRequiredCount: number
}

async function readVaultRevision(): Promise<number> {
  await migrateMemoryVaultRevisionKey()
  const result = await chrome.storage.local.get(MEMORY_VAULT_REVISION_LOCAL_KEY)
  const value = result[MEMORY_VAULT_REVISION_LOCAL_KEY]
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0
}

async function readMediaMetaFingerprint(
  ownerId: string
): Promise<ExcerptMediaRepairMediaMetaFingerprint> {
  const meta = await memoryMediaRepository.getMeta(ownerId)
  if (!meta) {
    return { blobCount: 0, totalBytes: 0, updatedAt: '' }
  }
  return {
    blobCount: meta.blobCount,
    totalBytes: meta.totalBytes,
    updatedAt: meta.updatedAt
  }
}

export function summarizeRepairTrackedRefs(
  refs: readonly MemoryMediaRefRecord[]
): ExcerptMediaRepairProgressSummary {
  let completed = 0
  let failed = 0
  let remaining = 0
  let goneCount = 0
  let authRequiredCount = 0
  const bucketMap = new Map<MemoryMediaFailureCode | 'unknown', number>()

  for (const ref of refs) {
    if (ref.status === 'ready') {
      completed += 1
      continue
    }
    if (ref.status === 'pending' || ref.status === 'fetching') {
      remaining += 1
      continue
    }
    failed += 1
    const code = ref.failureCode ?? 'unknown'
    bucketMap.set(code, (bucketMap.get(code) ?? 0) + 1)
    if (code === 'gone') {
      goneCount += 1
    }
    if (code === 'auth_required') {
      authRequiredCount += 1
    }
  }

  const failureBuckets: ExcerptMediaRepairFailureBucket[] = [...bucketMap.entries()]
    .map(([failureCode, count]) => ({ failureCode, count }))
    .sort((a, b) => b.count - a.count || String(a.failureCode).localeCompare(String(b.failureCode)))

  return {
    total: refs.length,
    completed,
    failed,
    remaining,
    failureBuckets,
    goneCount,
    authRequiredCount
  }
}

export async function loadTrackedRepairRefs(
  trackedRefIds: readonly string[]
): Promise<MemoryMediaRefRecord[]> {
  const refs: MemoryMediaRefRecord[] = []
  for (const refId of trackedRefIds) {
    const ref = await memoryMediaRepository.getRef(refId)
    if (ref) {
      refs.push(ref)
    }
  }
  return refs
}

/**
 * running 且剩余为 0 → completed，并按失败数处理盘点缓存：
 * - failed === 0：写 0 缺口缓存
 * - failed > 0：清缓存（不归零），下次盘点重扫真实缺口
 */
export async function finalizeRepairJobIfDrained(
  job: ExcerptMediaRepairJobRow,
  summary: ExcerptMediaRepairProgressSummary
): Promise<ExcerptMediaRepairJobRow['status']> {
  if (job.status !== 'running' || summary.remaining !== 0) {
    return job.status
  }
  const nowIso = new Date().toISOString()
  await writeExcerptMediaRepairJob({
    ...job,
    status: 'completed',
    updatedAt: nowIso
  })
  if (summary.failed === 0) {
    const ownerId = await getCurrentOwnerId()
    const mediaMetaFingerprint = await readMediaMetaFingerprint(ownerId)
    await writeExcerptMediaRepairInventoryCache({
      ownerId,
      vaultRevision: await readVaultRevision(),
      excerptCount: 0,
      imageCount: 0,
      scannedAt: nowIso,
      mediaMetaFingerprint
    })
  } else {
    await clearExcerptMediaRepairInventoryCache()
  }
  return 'completed'
}

/**
 * 队列每处理完一 ref 调用：推进 job key（updatedAt）供 UI 监听；
 * 若已无剩余则落 completed 并释放 busy（终态）。
 */
export async function notifyExcerptMediaRepairJobAfterRefProcessed(): Promise<void> {
  const job = await readExcerptMediaRepairJob()
  if (!job || job.status !== 'running') {
    return
  }
  const summary = summarizeRepairTrackedRefs(await loadTrackedRepairRefs(job.trackedRefIds))
  const status = await finalizeRepairJobIfDrained(job, summary)
  if (status === 'running') {
    await writeExcerptMediaRepairJob({
      ...job,
      updatedAt: new Date().toISOString()
    })
  }
}

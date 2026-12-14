/**
 * 存量摘录媒体一键修复作业状态（chrome.storage.session）。
 * 跟踪已入队 refIds；取消时只删仍 pending 的未开始项。
 */

import type { MemoryMediaFailureCode } from '@/infrastructure/indexeddb/memory-media-types'

export const EXCERPT_MEDIA_REPAIR_JOB_KEY = 'yiveno.excerptMediaRepairJob' as const

export type ExcerptMediaRepairJobStatus =
  | 'running' // 进行中
  | 'cancelled' // 用户取消
  | 'completed' // 全部终态

export type ExcerptMediaRepairJobRow = {
  jobId: string
  ownerId: string
  status: ExcerptMediaRepairJobStatus
  /** 本轮跟踪的全部 ref（新建 + 重入队 + 已在途） */
  trackedRefIds: string[]
  startedAt: string
  updatedAt: string
}

export type ExcerptMediaRepairFailureBucket = {
  failureCode: MemoryMediaFailureCode | 'unknown'
  count: number
}

function isJobStatus(value: unknown): value is ExcerptMediaRepairJobStatus {
  return value === 'running' || value === 'cancelled' || value === 'completed'
}

function parseJob(raw: unknown): ExcerptMediaRepairJobRow | null {
  if (!raw || typeof raw !== 'object') {
    return null
  }
  const row = raw as Record<string, unknown>
  if (
    typeof row.jobId !== 'string' ||
    typeof row.ownerId !== 'string' ||
    !isJobStatus(row.status) ||
    !Array.isArray(row.trackedRefIds) ||
    typeof row.startedAt !== 'string' ||
    typeof row.updatedAt !== 'string'
  ) {
    return null
  }
  const trackedRefIds = row.trackedRefIds.filter(
    (id): id is string => typeof id === 'string' && id.length > 0
  )
  return {
    jobId: row.jobId,
    ownerId: row.ownerId,
    status: row.status,
    trackedRefIds,
    startedAt: row.startedAt,
    updatedAt: row.updatedAt
  }
}

/** 读当前修复作业。 */
export async function readExcerptMediaRepairJob(): Promise<ExcerptMediaRepairJobRow | null> {
  if (typeof chrome === 'undefined' || !chrome.storage?.session) {
    return null
  }
  const result = await chrome.storage.session.get(EXCERPT_MEDIA_REPAIR_JOB_KEY)
  return parseJob(result[EXCERPT_MEDIA_REPAIR_JOB_KEY])
}

/** 写修复作业。 */
export async function writeExcerptMediaRepairJob(row: ExcerptMediaRepairJobRow): Promise<void> {
  if (typeof chrome === 'undefined' || !chrome.storage?.session) {
    return
  }
  await chrome.storage.session.set({ [EXCERPT_MEDIA_REPAIR_JOB_KEY]: row })
}

/** 清修复作业。 */
export async function clearExcerptMediaRepairJob(): Promise<void> {
  if (typeof chrome === 'undefined' || !chrome.storage?.session) {
    return
  }
  await chrome.storage.session.remove(EXCERPT_MEDIA_REPAIR_JOB_KEY)
}

/**
 * 增量 push：确定性整批拒绝 → 二分拆批隔离毒条目；瞬时失败带部分成功结果上抛。
 */

import type { PushDeadLetterReason } from '@/core/identity/sync-push-dead-letter'
import type { MemoryItem } from '@/core/memory/memory-item'
import {
  reportLinkFailure,
  reportLinkSuccess
} from '@/infrastructure/dev-hooks/report-link-outcome'
import { FetchFailureError } from '@/infrastructure/logging/fetch-failure'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'
import {
  MEMORY_SYNC_PUSH_BATCH_SIZE,
  type MemorySyncPushBatchProgress,
  pushRemoteMemoryItemsHttpBatch
} from '@/infrastructure/messaging/memory-sync-api-client'

/** 被隔离的单条。 */
export type IsolatedPushItem = {
  id: string
  updatedAt: string
  reason: PushDeadLetterReason
}

/** 弹性 push 结果（可含死信）。 */
export type ResilientPushResult = {
  written: number
  /** 本轮 HTTP 成功上云的条目（水位只取这些的 max updatedAt） */
  pushedItems: MemoryItem[]
  isolated: IsolatedPushItem[]
}

/** 弹性 push 逐批进度回调载荷（含本批连续前缀落盘所需的条目与隔离结果）。 */
export type ResilientPushBatchProgress = MemorySyncPushBatchProgress & {
  batchSlice: readonly MemoryItem[]
  batchPushedItems: readonly MemoryItem[]
  batchIsolated: readonly IsolatedPushItem[]
}

/**
 * 瞬时/鉴权失败且已有部分成功：调用方应先推进已成功水位，再按 cause 退避或联动。
 */
export class MemorySyncPushPartialTransientError extends Error {
  readonly partial: ResilientPushResult
  readonly causeError: unknown

  constructor(partial: ResilientPushResult, causeError: unknown) {
    const message =
      causeError instanceof Error && causeError.message.trim()
        ? causeError.message
        : 'push_transient_failed'
    super(message)
    this.name = 'MemorySyncPushPartialTransientError'
    this.partial = partial
    this.causeError = causeError
  }
}

/** 400 invalid_payload / 403 owner_mismatch → 可二分隔离。 */
export function isDeterministicPushBatchReject(
  error: unknown
): error is FetchFailureError & { message: PushDeadLetterReason } {
  if (!(error instanceof FetchFailureError) || error.failureKind !== 'http') {
    return false
  }
  if (error.status === 400 && error.message === 'invalid_payload') {
    return true
  }
  if (error.status === 403 && error.message === 'owner_mismatch') {
    return true
  }
  return false
}

/** 401 / 403 pro_required：整轮停，不二分。 */
export function isPushAuthLinkageFailure(error: unknown): boolean {
  if (!(error instanceof FetchFailureError) || error.failureKind !== 'http') {
    return false
  }
  if (error.status === 401) {
    return true
  }
  return error.status === 403 && error.message === 'pro_required'
}

/** IndexedDB / 存储配额耗尽：确定性本地失败，禁进 pushBackoff。 */
function isQuotaExceededError(error: unknown): boolean {
  if (error == null || typeof error !== 'object') {
    return false
  }
  const name = 'name' in error && typeof error.name === 'string' ? error.name : ''
  const message = error instanceof Error ? error.message : String(error)
  return name === 'QuotaExceededError' || /QuotaExceeded/i.test(message)
}

/** 429 / 5xx / 网络 / 超时 / 中止 → 瞬时，进退避不进死信。 */
export function isTransientPushFailure(error: unknown): boolean {
  // P2-06：QuotaExceeded 不进 pushBackoff（确定性本地配额，非瞬时网络）
  if (isQuotaExceededError(error)) {
    return false
  }
  if (!(error instanceof FetchFailureError)) {
    // 非 FetchFailure：保守当瞬时（如测试抛 Error）
    return true
  }
  if (
    error.failureKind === 'network' ||
    error.failureKind === 'timeout' ||
    error.failureKind === 'aborted'
  ) {
    return true
  }
  if (
    error.failureKind === 'http' &&
    error.status != null &&
    (error.status === 429 || error.status >= 500)
  ) {
    return true
  }
  return false
}

function reasonFromReject(error: FetchFailureError): PushDeadLetterReason {
  return error.message === 'owner_mismatch' ? 'owner_mismatch' : 'invalid_payload'
}

function emptyResult(): ResilientPushResult {
  return { written: 0, pushedItems: [], isolated: [] }
}

function mergeResults(a: ResilientPushResult, b: ResilientPushResult): ResilientPushResult {
  return {
    written: a.written + b.written,
    pushedItems: [...a.pushedItems, ...b.pushedItems],
    isolated: [...a.isolated, ...b.isolated]
  }
}

function rethrowWithPartial(partial: ResilientPushResult, error: unknown): never {
  if (partial.written > 0 || partial.isolated.length > 0) {
    if (error instanceof MemorySyncPushPartialTransientError) {
      throw new MemorySyncPushPartialTransientError(
        mergeResults(partial, error.partial),
        error.causeError
      )
    }
    throw new MemorySyncPushPartialTransientError(partial, error)
  }
  throw error
}

/**
 * 服务端单请求内部分批已落库：按 confirmedCount 前缀收成成功，剩余作瞬时失败上抛。
 * 水位只认已确认前缀；禁止把未确认条目当成功。
 */
function partialFromServerConfirmedPrefix(
  items: readonly MemoryItem[],
  error: FetchFailureError
): MemorySyncPushPartialTransientError | null {
  if (error.message !== 'memory_upsert_partial_failed') {
    return null
  }
  const confirmed =
    typeof error.confirmedCount === 'number' && Number.isFinite(error.confirmedCount)
      ? Math.max(0, Math.min(items.length, Math.floor(error.confirmedCount)))
      : 0
  if (confirmed <= 0) {
    return null
  }
  const confirmedItems = items.slice(0, confirmed)
  return new MemorySyncPushPartialTransientError(
    {
      written:
        typeof error.written === 'number' && Number.isFinite(error.written)
          ? Math.max(0, Math.floor(error.written))
          : confirmedItems.length,
      pushedItems: [...confirmedItems],
      isolated: []
    },
    error
  )
}

/**
 * 对单片（≤200）递归二分：成功收下；单条确定性拒绝 → 死信；瞬时/鉴权带 partial 上抛。
 */
async function pushSliceWithBinarySplit(
  accessToken: string,
  items: readonly MemoryItem[]
): Promise<ResilientPushResult> {
  if (items.length === 0) {
    return emptyResult()
  }

  try {
    const data = await pushRemoteMemoryItemsHttpBatch(accessToken, items)
    return {
      written: data.written,
      pushedItems: [...items],
      isolated: []
    }
  } catch (error) {
    if (isPushAuthLinkageFailure(error)) {
      throw error
    }
    if (error instanceof FetchFailureError) {
      const serverPartial = partialFromServerConfirmedPrefix(items, error)
      if (serverPartial) {
        throw serverPartial
      }
    }
    if (isDeterministicPushBatchReject(error)) {
      if (items.length === 1) {
        const only = items[0]!
        return {
          written: 0,
          pushedItems: [],
          isolated: [
            {
              id: only.id,
              updatedAt: only.updatedAt,
              reason: reasonFromReject(error)
            }
          ]
        }
      }
      const mid = Math.ceil(items.length / 2)
      let left = emptyResult()
      try {
        left = await pushSliceWithBinarySplit(accessToken, items.slice(0, mid))
      } catch (leftError) {
        rethrowWithPartial(emptyResult(), leftError)
      }
      try {
        const right = await pushSliceWithBinarySplit(accessToken, items.slice(mid))
        return mergeResults(left, right)
      } catch (rightError) {
        rethrowWithPartial(left, rightError)
      }
    }
    throw error
  }
}

/**
 * 增量弹性 push：200 切片 + 确定性拒绝二分隔离。
 * 瞬时失败：若已有部分成功 → MemorySyncPushPartialTransientError；否则原样抛。
 */
export async function pushRemoteMemoryItemsResilient(
  accessToken: string,
  items: readonly MemoryItem[],
  options?: {
    onBatchProgress?: (progress: ResilientPushBatchProgress) => void | Promise<void>
  }
): Promise<ResilientPushResult> {
  const startedAt = flowStart('MemorySync', 'push 云端（弹性）', { count: items.length })
  const total = items.length
  let acc = emptyResult()

  try {
    if (items.length === 0) {
      flowOk('MemorySync', 'push 云端（弹性）', startedAt, { written: 0, isolated: 0 })
      return acc
    }

    for (let i = 0; i < items.length; i += MEMORY_SYNC_PUSH_BATCH_SIZE) {
      const slice = items.slice(i, i + MEMORY_SYNC_PUSH_BATCH_SIZE)
      try {
        const part = await pushSliceWithBinarySplit(accessToken, slice)
        acc = mergeResults(acc, part)
        if (options?.onBatchProgress) {
          await options.onBatchProgress({
            processed: acc.written,
            total,
            batchSlice: slice,
            batchPushedItems: part.pushedItems,
            batchIsolated: part.isolated
          })
        }
      } catch (error) {
        rethrowWithPartial(acc, error)
      }
    }

    flowOk('MemorySync', 'push 云端（弹性）', startedAt, {
      written: acc.written,
      isolated: acc.isolated.length
    })
    if (import.meta.env.DEV) {
      reportLinkSuccess('sync-push')
    }
    return acc
  } catch (error) {
    flowFail('MemorySync', 'push 云端（弹性）', startedAt, error)
    if (import.meta.env.DEV) {
      reportLinkFailure('sync-push', error)
    }
    throw error
  }
}

/**
 * 冷启动 enrichment 批次：类型与纯函数（无 Zod）。
 * Schema 仍在 `cold-start-enrichment-batch.ts`。
 */

export const COLD_START_ENRICHMENT_BATCH_STORAGE_KEY = 'yiveno.coldStartEnrichmentBatch' as const

/**
 * 批次状态。
 * - running：串行队列进行中
 * - paused_quota：日配额熔断，剩余任务已丢弃；进度停在 settled
 * - completed：settled === total 且正常跑完
 * - cleared：非配额原因清空队列（剩余记入 settled）
 */
export type ColdStartEnrichmentBatchStatus = 'running' | 'paused_quota' | 'completed' | 'cleared'

export type ColdStartEnrichmentBatch = {
  /** 本批稳定 id */
  batchId: string
  /** 本批入队任务总数 */
  total: number
  /** 已结算条数（成功/失败/清空均计入） */
  settled: number
  /** 批次状态 */
  status: ColdStartEnrichmentBatchStatus
  /** 最近更新时间（ISO） */
  updatedAt: string
}

/** 0–1；total=0 视为 1（无任务）。 */
export function coldStartEnrichmentBatchProgressRatio(batch: ColdStartEnrichmentBatch): number {
  if (batch.total <= 0) {
    return 1
  }
  return Math.min(1, Math.max(0, batch.settled / batch.total))
}

/** 轻条是否应展示本批进度（不含 dismiss / TTL；由调用方叠）。 */
export function shouldShowColdStartEnrichmentBatchProgress(
  batch: ColdStartEnrichmentBatch | null | undefined
): boolean {
  if (!batch || batch.total <= 0) {
    return false
  }
  if (batch.status === 'paused_quota') {
    return true
  }
  if (batch.status === 'running' && batch.settled < batch.total) {
    return true
  }
  return false
}

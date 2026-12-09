/**
 * 冷启动 LLM enrichment 批次进度（本轮入队 done/total；非全库监视）。
 */
import { z } from 'zod'

export {
  COLD_START_ENRICHMENT_BATCH_STORAGE_KEY,
  coldStartEnrichmentBatchProgressRatio,
  shouldShowColdStartEnrichmentBatchProgress,
  type ColdStartEnrichmentBatch
} from '@/core/memory/cold-start-enrichment-batch-model'

/**
 * 批次状态。
 * - running：串行队列进行中
 * - paused_quota：日配额熔断，剩余任务已丢弃；进度停在 settled
 * - completed：settled === total 且正常跑完
 * - cleared：非配额原因清空队列（剩余记入 settled）
 */
export const ColdStartEnrichmentBatchStatusSchema = z.enum([
  'running', // 进行中
  'paused_quota', // 配额暂停
  'completed', // 本批完成
  'cleared' // 队列被清空（非配额）
])

export const ColdStartEnrichmentBatchSchema = z.object({
  /** 本批稳定 id */
  batchId: z.string().min(1),
  /** 本批入队任务总数 */
  total: z.number().int().nonnegative(),
  /** 已结算条数（成功/失败/清空均计入） */
  settled: z.number().int().nonnegative(),
  /** 批次状态 */
  status: ColdStartEnrichmentBatchStatusSchema,
  /** 最近更新时间（ISO） */
  updatedAt: z.string().datetime()
})

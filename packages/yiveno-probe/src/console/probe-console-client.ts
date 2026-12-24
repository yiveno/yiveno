/**
 * Probe Console → Background（造数 / 清理 / 批量跑分相关 DEV 消息）。
 * 故意不依赖 extension background-client；消息 type 与扩展 DEV 契约对齐。
 */

import type { ProbeSeedPayload } from '../presets/seed-presets'

type FailResponse = {
  ok: false
  errorCode?: string
  error?: string
}

export type ProbeSeedRecallResponse =
  | {
      ok: true
      persona: string[]
      bookmarkCount: number
      excerptCount: number
      diversityBookmarkCount: number
      diversityExcerptCount: number
      noiseBookmarkCount: number
      noiseExcerptCount: number
      clusterBookmarkCount?: number
      clusterExcerptCount?: number
      chromeBookmarkSync: 'all' | 'curated_only'
      indexRebuilt: boolean
      wipedChromeFolders: number
      clearedMemoryCount: number
      probeKeys: string[]
      mappedCount: number
    }
  | FailResponse

export type ProbeCleanupPayload = {
  /** 清噪声 / 多样性层 */
  noiseOrDiversity?: boolean
  /** 清精选探针 */
  curatedProbe?: boolean
  /** 清当前 owner 全部 Memory */
  allMemory?: boolean
  /** 类型过滤 */
  types?: 'all' | 'bookmark' | 'text_excerpt'
  /** 移除 Chrome「Yiveno Probe」文件夹 */
  removeProbeFolder?: boolean
  /** 清空 Chrome 书签根下全部子树 */
  wipeChromeBookmarkChildren?: boolean
  /** true=只预览计划计数，零写入 */
  dryRun?: boolean
}

export type ProbeCleanupResponse =
  | {
      ok: true
      dryRun: false
      scannedCount: number
      purgedExcerptCount: number
      purgedBookmarkCount: number
      keptCount: number
      removedChromeProbeFolder: boolean
      removedChromeBookmarkNodes: number
      wipedChromeFolders: number
      clearedAllMemory: boolean
      indexRebuilt: boolean
      purgedBehaviorStatsCount: number
    }
  | {
      ok: true
      dryRun: true
      scannedCount: number
      wouldPurgeBookmarkCount: number
      wouldPurgeExcerptCount: number
      keptCount: number
      probeFolderNodeCount: number
      bookmarkBarChildCount: number
      wouldRemoveProbeFolder: boolean
      wouldPurgeBehaviorStatsCount: number
    }
  | FailResponse

type ProbeGroupStatsView = {
  total: number
  top1: number
  in_topk: number
  miss: number
  unmapped: number
  error: number
  false_positive?: number
  rejected?: number
}

export type ProbeBatchCaseRow = {
  caseId: string
  clue: string
  clueType?: string
  expectedKey: string
  expectedId: string | null
  expectedIds?: string[]
  preferredId?: string
  clusterId?: string
  persona: string
  source: 'curated' | 'diversity' | 'cluster' | 'negative'
  kind: 'bookmark' | 'excerpt' | 'negative'
  label: string
  verdict: 'top1' | 'in_topk' | 'miss' | 'unmapped' | 'error' | 'false_positive' | 'rejected'
  actualTop1Title: string | null
  latencyMs: number
  error?: string
}

export type ProbeBatchAggregatesView = {
  total: number
  judged: number
  top1Count: number
  inTopkCount: number
  missCount: number
  unmappedCount: number
  errorCount: number
  top1Rate: number
  inTop3Rate: number
  missRate: number
  byPersona: Record<string, ProbeGroupStatsView>
  bySource: Record<string, ProbeGroupStatsView>
  byClueType?: Record<string, ProbeGroupStatsView>
  clusters?: {
    total: number
    anyHitCount: number
    preferredTop1Count: number
    anyHitRate: number
    preferredTop1Rate: number
  }
  negatives?: {
    total: number
    falsePositiveCount: number
    rejectedCount: number
    falsePositiveRate: number
  }
  latencyMs: { p50: number; p95: number }
}

export type ProbeBatchReportView = {
  recipeId: string
  fillerSeed: number
  startedAtIso: string
  finishedAtIso: string
  cases: ProbeBatchCaseRow[]
  aggregates: ProbeBatchAggregatesView
}

export type ProbeRunBatchPayload = {
  recipeId?: string
  fillerSeed?: number
  personas?: ProbeSeedPayload['personas']
  diversityBookmarkCount?: number
  diversityExcerptCount?: number
  clusterBookmarkCount?: number
  clusterExcerptCount?: number
  includeNegatives?: boolean
}

export type ProbeRunBatchResponse =
  { ok: true; runId: string; report: ProbeBatchReportView } | FailResponse

export type ProbeBatchProgressView = {
  runId: string
  phase: 'running' | 'done' | 'error'
  current: number
  total: number
  lastClue?: string
  updatedAtIso: string
  error?: string
}

export type ProbeBatchProgressResponse =
  { ok: true; progress: ProbeBatchProgressView | null } | FailResponse

export type ProbeRunHistorySummary = {
  runId: string
  recipeId: string
  fillerSeed: number
  startedAtIso: string
  finishedAtIso: string
  total: number
  top1Rate: number
  inTop3Rate: number
  missRate: number
  unmappedCount: number
  latencyP50: number
  latencyP95: number
  /** 语料版本；旧记录为 null */
  corpusVersion: string | null
}

export type ProbeListRunsResponse = { ok: true; runs: ProbeRunHistorySummary[] } | FailResponse

export type ProbeRunHistoryExportRecord = {
  runId: string
  recipeId: string
  fillerSeed: number
  startedAtIso: string
  finishedAtIso: string
  report: ProbeBatchReportView
  corpusVersion?: string
  genParams?: {
    weakTitleRateBookmark: number
    weakTitleRateExcerpt: number
    noteRateBookmark: number
    noteRateExcerpt: number
    excerptSegments: 1 | 2 | 3
    subjectConcentration: number
  }
  assertionSummary?: {
    passed: number
    total: number
    failedKeys: string[]
  }
}

export type ProbeExportRunHistoryResponse =
  { ok: true; runs: ProbeRunHistoryExportRecord[] } | FailResponse

export type ProbeGetRunResponse =
  { ok: true; runId: string; report: ProbeBatchReportView } | FailResponse

export type ProbeDiffRow = {
  metric: string
  before: number
  after: number
  delta: number
}

export type ProbeDiffRunsResponse =
  | {
      ok: true
      beforeRunId: string
      afterRunId: string
      rows: ProbeDiffRow[]
    }
  | FailResponse

async function sendProbeMessage<T>(message: {
  scope: 'background'
  type: string
  payload?: unknown
}): Promise<T> {
  try {
    const response = await chrome.runtime.sendMessage(message)
    if (response === undefined) {
      return {
        ok: false,
        errorCode: 'MESSAGE_NO_RESPONSE',
        error: 'Background 无响应'
      } as T
    }
    return response as T
  } catch (error) {
    return {
      ok: false,
      errorCode: 'MESSAGE_SEND_FAILED',
      ...(error instanceof Error ? { error: error.message } : {})
    } as T
  }
}

export async function probeSeedRecall(
  payload?: Partial<ProbeSeedPayload>
): Promise<ProbeSeedRecallResponse> {
  if (payload === undefined) {
    return sendProbeMessage({
      scope: 'background',
      type: 'DEV_SEED_RECALL_PROBE'
    })
  }
  return sendProbeMessage({
    scope: 'background',
    type: 'DEV_SEED_RECALL_PROBE',
    payload
  })
}

/** 按选项批量清理（DEV_PROBE_CLEANUP）。 */
export async function probeCleanup(payload: ProbeCleanupPayload): Promise<ProbeCleanupResponse> {
  return sendProbeMessage({
    scope: 'background',
    type: 'DEV_PROBE_CLEANUP',
    payload
  })
}

/** 数据驱动批量探针跑分。 */
export async function probeRunBatch(
  payload?: ProbeRunBatchPayload
): Promise<ProbeRunBatchResponse> {
  return sendProbeMessage({
    scope: 'background',
    type: 'DEV_RUN_PROBE_BATCH',
    ...(payload !== undefined ? { payload } : {})
  })
}

/** 批量跑分进度。 */
export async function probeGetBatchProgress(): Promise<ProbeBatchProgressResponse> {
  return sendProbeMessage({
    scope: 'background',
    type: 'DEV_GET_PROBE_BATCH_PROGRESS'
  })
}

/** 运行历史摘要列表。 */
export async function probeListRuns(): Promise<ProbeListRunsResponse> {
  return sendProbeMessage({
    scope: 'background',
    type: 'DEV_LIST_PROBE_RUNS'
  })
}

/** 导出全部运行历史记录（完整数组）。 */
export async function probeExportRunHistory(): Promise<ProbeExportRunHistoryResponse> {
  return sendProbeMessage({
    scope: 'background',
    type: 'DEV_EXPORT_PROBE_RUN_HISTORY'
  })
}

/** 读取单次运行报告。 */
export async function probeGetRun(runId: string): Promise<ProbeGetRunResponse> {
  return sendProbeMessage({
    scope: 'background',
    type: 'DEV_GET_PROBE_RUN',
    payload: { runId }
  })
}

/** 两次运行指标 diff。 */
export async function probeDiffRuns(
  beforeRunId: string,
  afterRunId: string
): Promise<ProbeDiffRunsResponse> {
  return sendProbeMessage({
    scope: 'background',
    type: 'DEV_DIFF_PROBE_RUNS',
    payload: { beforeRunId, afterRunId }
  })
}

export type ProbeSeedAssertItemView = {
  id: string
  label: string
  pass: boolean
  detail: string
}

export type ProbeSeedAssertResponse =
  | {
      ok: true
      pass: boolean
      items: ProbeSeedAssertItemView[]
      corpusVersion: string | null
    }
  | FailResponse

/** 种库后轻量断言（读映射 + 抽检；不写库）。 */
export async function probeSeedAssert(): Promise<ProbeSeedAssertResponse> {
  return sendProbeMessage({
    scope: 'background',
    type: 'DEV_PROBE_SEED_ASSERT'
  })
}

export type ProbeUsersimImportPayload = {
  memoryItems: unknown
  behaviorStats?: unknown
}

export type ProbeUsersimImportResponse =
  | {
      ok: true
      importedBookmarks: number
      importedExcerpts: number
      skippedDeleted: number
      skippedExisting: number
      mappedAdded: number
      behaviorStatsImported: number
      behaviorStatsSkipped: number
    }
  | FailResponse

/** 导入 user-sim 可见包（memory-items 必填；behavior-stats 可选）。 */
export async function probeUsersimImport(
  payload: ProbeUsersimImportPayload
): Promise<ProbeUsersimImportResponse> {
  return sendProbeMessage({
    scope: 'background',
    type: 'DEV_PROBE_USERSIM_IMPORT',
    payload
  })
}

export type ProbeSetWriteTokenResponse = { ok: true; configured: true } | FailResponse
export type ProbeClearWriteTokenResponse = { ok: true } | FailResponse
export type ProbeHasWriteTokenResponse =
  { ok: true; configured: boolean; statusLine?: string; queuePending?: number } | FailResponse
export type ProbeTriggerSyntheticResponse =
  | {
      ok: true
      eventCount: number
      triggeredAt: number
      triggerId: string
      flushedImmediately: boolean
      sent: number
      queuePending: number
      statusLine: string
      flushFailed: boolean
      failureKind: string | null
    }
  | (FailResponse & { statusLine?: string })
export type ProbeGetFlushStatusResponse =
  | {
      ok: true
      tokenConfigured: boolean
      statusLine: string
      queuePending: number
      lastFlushOk: boolean | null
      lastSent: number
      lastFailureKind: string | null
      lastSuccessAt: number | null
      lastHttpStatus: number | null
    }
  | FailResponse
export type ProbeResetBaselineResponse = { ok: true; buildId: string } | FailResponse

/** 录入中继写令牌（不回显；仅 SW 持久化）。 */
export async function probeSetWriteToken(token: string): Promise<ProbeSetWriteTokenResponse> {
  return sendProbeMessage({
    scope: 'background',
    type: 'DEV_PROBE_SET_WRITE_TOKEN',
    payload: { token }
  })
}

/** 清除写令牌。 */
export async function probeClearWriteToken(): Promise<ProbeClearWriteTokenResponse> {
  return sendProbeMessage({
    scope: 'background',
    type: 'DEV_PROBE_CLEAR_WRITE_TOKEN'
  })
}

/** 是否已配置写令牌（布尔，不回显）。 */
export async function probeHasWriteToken(): Promise<ProbeHasWriteTokenResponse> {
  return sendProbeMessage({
    scope: 'background',
    type: 'DEV_PROBE_HAS_WRITE_TOKEN'
  })
}

/** 触发 synthetic 测试探针。 */
export async function probeTriggerSynthetic(): Promise<ProbeTriggerSyntheticResponse> {
  return sendProbeMessage({
    scope: 'background',
    type: 'DEV_PROBE_TRIGGER_SYNTHETIC'
  })
}

/** 读 flush 诚实状态。 */
export async function probeGetFlushStatus(): Promise<ProbeGetFlushStatusResponse> {
  return sendProbeMessage({
    scope: 'background',
    type: 'DEV_PROBE_GET_FLUSH_STATUS'
  })
}

export type ProbeGetEnrichmentBackfillStatusResponse =
  | {
      ok: true
      storageVersion: number | null
      targetVersion: number
      lastUpdated: number | null
      statusLine: string
    }
  | FailResponse

/** 只读：enrichment 存量回填 version / 上次 updated 计数。 */
export async function probeGetEnrichmentBackfillStatus(): Promise<ProbeGetEnrichmentBackfillStatusResponse> {
  return sendProbeMessage({
    scope: 'background',
    type: 'DEV_PROBE_GET_ENRICHMENT_BACKFILL_STATUS'
  })
}

/** 重置验收基线（清聚合计数与 buildId 基线）。 */
export async function probeResetBaseline(): Promise<ProbeResetBaselineResponse> {
  return sendProbeMessage({
    scope: 'background',
    type: 'DEV_PROBE_RESET_BASELINE'
  })
}

/** 语义根因 Memory 探针行（只读）。 */
export type ProbeInspectMemoryMatchedRow = {
  id: string
  type: string
  cluesTitle: string | null
  payloadTitle: string | null
  url: string | null
  domain: string | null
  note: string | null
  summary: string | null
  textExcerpt: string | null
  keywords: string[]
  tags: string[]
  updatedAt: string
  hasEmbedding: boolean
  embeddingDim: number | null
  embeddingModel: string | null
  indexDirty: boolean | null
  tokenCount: number
  tokenSample: string[]
}

export type ProbeInspectMemoryResponse =
  | {
      ok: true
      totalVault: number
      needle: string
      matched: ProbeInspectMemoryMatchedRow[]
    }
  | FailResponse

/**
 * 语义根因探针：标题/URL 子串只读盘点（含 embedding / posting meta）。
 * 不触发 embed / rebuild / IDB 写。
 */
export async function probeInspectMemory(needle: string): Promise<ProbeInspectMemoryResponse> {
  return sendProbeMessage({
    scope: 'background',
    type: 'DEV_PROBE_INSPECT_MEMORY',
    payload: { needle }
  })
}

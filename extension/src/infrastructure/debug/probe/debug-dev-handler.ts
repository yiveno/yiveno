/**
 * DEV Background 消息处理。
 * 服务均为静态 import：避免 SW 内嵌套 dynamic import 触发 Vite preload（会碰 document/window）。
 * 仍由 message-handler 在 DEV 分支动态加载本模块，便于 production 剔除语料。
 */

import { diffProbeBatchAggregates } from '@yiveno/probe'
import type { BackgroundMessage } from '@/core/messaging/background-messages'
import {
  parseBackdateMemorySavedAtPayload,
  parseDiffProbeRunsPayload,
  parseGetProbeRunPayload,
  parseInspectMemoryPayload,
  parseListProbeFixturesPayload,
  parseProbeCleanupPayload,
  parseProbeUsersimImportPayload,
  parseRunProbeBatchPayload,
  parseSeedRecallProbePayload,
  type DebugBackgroundResponse,
  type DevBackdateMemorySavedAtResponse,
  type DevColdMemoryImpactResponse,
  type DevColdMemoryLatencyResponse,
  type DevDiffProbeRunsResponse,
  type DevExportProbeRunHistoryResponse,
  type DevGetProbeBatchProgressResponse,
  type DevGetProbeRunResponse,
  type DevListProbeFixturesResponse,
  type DevListProbeRunsResponse,
  type DevProbeCleanupResponse,
  type DevProbeVaultSnapshotResponse,
  type DevProbeInspectMemoryResponse,
  type DevProbeSeedAssertResponse,
  type DevProbeUsersimImportResponse,
  type DevPurgeProbeNoiseResponse,
  type DevProbeBatchReportDto,
  type DevRunProbeBatchResponse,
  type DevSeedRecallProbeResponse,
  type DevProbeUnderstandDecomposeResponse,
  type DevProbeGetEnrichmentBackfillStatusResponse,
  parseUnderstandDecomposePayload
} from '@/core/messaging/debug-messages'
import {
  MEMORY_ENRICHMENT_BACKFILL_STORAGE_KEY,
  MEMORY_ENRICHMENT_BACKFILL_VERSION,
  MemoryEnrichmentBackfillStateSchema
} from '@/core/memory/memory-enrichment-backfill'
import { readChromeStorageLocal } from '@/infrastructure/storage/chrome-storage-local'
import { backdateMemorySavedAt } from '@/infrastructure/debug/memory-dev-backdate-saved-at'
import type { BackdateMemorySavedAtInput } from '@/infrastructure/debug/memory-dev-backdate-saved-at'
import { runProbeBatch } from '@/infrastructure/debug/probe/probe-batch-runner'
import { readProbeBatchProgress } from '@/infrastructure/debug/probe/probe-batch-progress-storage'
import { listProbeFixtureCatalog } from '@/infrastructure/debug/probe/probe-fixture-catalog'
import { buildColdMemoryImpactReport } from '@/infrastructure/debug/probe/probe-cold-memory-impact'
import {
  PROBE_COLD_MEMORY_CLUE,
  measureRecallFallbackLatency
} from '@/infrastructure/debug/probe/probe-cold-memory-latency'
import { inspectMemoryByUrlOrTitle } from '@/infrastructure/debug/probe/inspect-memory-debug'
import { buildProbeVaultSnapshot } from '@/infrastructure/debug/probe/probe-vault-snapshot'
import {
  getProbeRunRecord,
  listProbeRunHistorySummaries,
  listProbeRunRecords
} from '@/infrastructure/debug/probe/probe-run-history-storage'
import { runProbeSeedAssertions } from '@/infrastructure/debug/probe/recall-probe-assert-service'
import { cleanupProbeVault } from '@/infrastructure/debug/probe/recall-probe-cleanup-service'
import { purgeProbeNoiseFromVault } from '@/infrastructure/debug/probe/recall-probe-purge-service'
import { seedRecallProbeCorpus } from '@/infrastructure/debug/probe/recall-probe-seed-service'
import { importUserSimVisiblePackage } from '@/infrastructure/debug/probe/recall-probe-usersim-import-service'
import {
  handleDevProbeClearWriteToken,
  handleDevProbeGetFlushStatus,
  handleDevProbeHasWriteToken,
  handleDevProbeResetBaseline,
  handleDevProbeSample,
  handleDevProbeSetWriteToken,
  handleDevProbeTriggerSynthetic
} from '@/infrastructure/debug/metric-probe/handler'
import { runUnderstandDecomposeProbe } from '@/infrastructure/debug/probe/understand-decompose-probe-service'

async function handleDevProbeGetEnrichmentBackfillStatus(): Promise<DevProbeGetEnrichmentBackfillStatusResponse> {
  const state = await readChromeStorageLocal(
    MEMORY_ENRICHMENT_BACKFILL_STORAGE_KEY,
    MemoryEnrichmentBackfillStateSchema
  )
  const storageVersion = state?.version ?? null
  const lastUpdated = state?.updated ?? null
  const target = MEMORY_ENRICHMENT_BACKFILL_VERSION
  let statusLine: string
  if (storageVersion == null) {
    statusLine = `回填未跑 · 目标 v${target}`
  } else if (storageVersion >= target) {
    statusLine =
      lastUpdated != null
        ? `已对齐 v${storageVersion} · 上次更新 ${lastUpdated} 条`
        : `已对齐 v${storageVersion}`
  } else {
    statusLine = `待升级 v${storageVersion} → v${target}`
  }
  return {
    ok: true,
    storageVersion,
    targetVersion: target,
    lastUpdated,
    statusLine
  }
}

/** 处理全部 DEV_* 消息。 */
export async function handleDebugBackgroundMessage(
  message: Extract<BackgroundMessage, { type: `DEV_${string}` }>
): Promise<DebugBackgroundResponse> {
  if (!import.meta.env.DEV) {
    return {
      ok: false,
      errorCode: 'DEV_ONLY',
      error: `${message.type} 仅开发构建可用`
    }
  }

  switch (message.type) {
    case 'DEV_SEED_RECALL_PROBE': {
      try {
        const parsed = parseSeedRecallProbePayload(message.payload)
        const result = await seedRecallProbeCorpus(parsed)
        const ok: DevSeedRecallProbeResponse = { ok: true, ...result }
        return ok
      } catch (error) {
        const failed: DevSeedRecallProbeResponse = {
          ok: false,
          errorCode: 'DEV_SEED_FAILED',
          ...(error instanceof Error ? { error: error.message } : {})
        }
        return failed
      }
    }
    case 'DEV_PURGE_PROBE_NOISE': {
      try {
        const result = await purgeProbeNoiseFromVault()
        const ok: DevPurgeProbeNoiseResponse = { ok: true, ...result }
        return ok
      } catch (error) {
        const failed: DevPurgeProbeNoiseResponse = {
          ok: false,
          errorCode: 'DEV_PURGE_FAILED',
          ...(error instanceof Error ? { error: error.message } : {})
        }
        return failed
      }
    }
    case 'DEV_PROBE_CLEANUP': {
      try {
        const parsed = parseProbeCleanupPayload(message.payload)
        const result = await cleanupProbeVault(parsed)
        const ok: DevProbeCleanupResponse = { ok: true, ...result }
        return ok
      } catch (error) {
        const failed: DevProbeCleanupResponse = {
          ok: false,
          errorCode: 'DEV_PURGE_FAILED',
          ...(error instanceof Error ? { error: error.message } : {})
        }
        return failed
      }
    }
    case 'DEV_BACKDATE_MEMORY_SAVED_AT': {
      try {
        const parsed = parseBackdateMemorySavedAtPayload(message.payload)
        const input: BackdateMemorySavedAtInput = { ids: parsed.ids }
        if (parsed.daysAgo !== undefined) {
          input.daysAgo = parsed.daysAgo
        } else if (parsed.savedAtIso !== undefined) {
          input.savedAtIso = parsed.savedAtIso
        }
        const result = await backdateMemorySavedAt(input)
        const ok: DevBackdateMemorySavedAtResponse = { ok: true, ...result }
        return ok
      } catch (error) {
        const failed: DevBackdateMemorySavedAtResponse = {
          ok: false,
          errorCode: 'DEV_BACKDATE_FAILED',
          ...(error instanceof Error ? { error: error.message } : {})
        }
        return failed
      }
    }
    case 'DEV_PROBE_VAULT_SNAPSHOT': {
      try {
        const snapshot = await buildProbeVaultSnapshot()
        const ok: DevProbeVaultSnapshotResponse = { ok: true, ...snapshot }
        return ok
      } catch (error) {
        const failed: DevProbeVaultSnapshotResponse = {
          ok: false,
          errorCode: 'DEV_SNAPSHOT_FAILED',
          ...(error instanceof Error ? { error: error.message } : {})
        }
        return failed
      }
    }
    case 'DEV_PROBE_INSPECT_MEMORY': {
      try {
        const payload = parseInspectMemoryPayload(message.payload)
        const result = await inspectMemoryByUrlOrTitle(payload)
        const ok: DevProbeInspectMemoryResponse = { ok: true, ...result }
        return ok
      } catch (error) {
        const isZod =
          error != null &&
          typeof error === 'object' &&
          'name' in error &&
          (error as { name?: unknown }).name === 'ZodError'
        const failed: DevProbeInspectMemoryResponse = {
          ok: false,
          errorCode: isZod ? 'INVALID_PAYLOAD' : 'DEV_INSPECT_FAILED',
          ...(error instanceof Error ? { error: error.message } : {})
        }
        return failed
      }
    }
    case 'DEV_LIST_PROBE_FIXTURES': {
      try {
        const parsed = parseListProbeFixturesPayload(message.payload)
        const catalog =
          parsed?.personas !== undefined
            ? listProbeFixtureCatalog(parsed.personas)
            : listProbeFixtureCatalog()
        const ok: DevListProbeFixturesResponse = {
          ok: true,
          defaultPersonas: [...catalog.defaultPersonas],
          personaOrder: [...catalog.personaOrder],
          rows: catalog.rows
        }
        return ok
      } catch (error) {
        const failed: DevListProbeFixturesResponse = {
          ok: false,
          errorCode: 'DEV_FIXTURES_FAILED',
          ...(error instanceof Error ? { error: error.message } : {})
        }
        return failed
      }
    }
    case 'DEV_COLD_MEMORY_IMPACT': {
      try {
        const report = await buildColdMemoryImpactReport()
        const ok: DevColdMemoryImpactResponse = {
          ok: true,
          totalCount: report.totalCount,
          probeTruncated: report.probeTruncated,
          beyondLimitCount: report.beyondLimitCount,
          beyondLimitRate: report.beyondLimitRate,
          indexedCount: report.indexedCount,
          indexedRate: report.indexedRate,
          beyondLimitIndexedCount: report.beyondLimitIndexedCount,
          beyondLimitIndexedRate: report.beyondLimitIndexedRate,
          oldestBeyondLimitIso: report.oldestBeyondLimitIso,
          newestBeyondLimitIso: report.newestBeyondLimitIso,
          byType: report.byType,
          byLayer: report.byLayer,
          scanLimit: report.scanLimit
        }
        return ok
      } catch (error) {
        const failed: DevColdMemoryImpactResponse = {
          ok: false,
          errorCode: 'DEV_COLD_MEMORY_FAILED',
          ...(error instanceof Error ? { error: error.message } : {})
        }
        return failed
      }
    }
    case 'DEV_COLD_MEMORY_LATENCY': {
      try {
        const clue =
          (message.payload as { clue?: string } | undefined)?.clue ?? PROBE_COLD_MEMORY_CLUE
        const result = await measureRecallFallbackLatency(clue)
        const ok: DevColdMemoryLatencyResponse = {
          ok: true,
          seedSize: result.seedSize,
          recallLatencyMs: result.recallLatencyMs,
          itemsReturned: result.itemsReturned,
          recallSource: result.recallSource,
          clue: result.clue
        }
        return ok
      } catch (error) {
        const failed: DevColdMemoryLatencyResponse = {
          ok: false,
          errorCode: 'DEV_COLD_MEMORY_LATENCY_FAILED',
          ...(error instanceof Error ? { error: error.message } : {})
        }
        return failed
      }
    }
    case 'DEV_RUN_PROBE_BATCH': {
      try {
        const parsed = parseRunProbeBatchPayload(message.payload)
        const result = await runProbeBatch(parsed)
        const ok: DevRunProbeBatchResponse = {
          ok: true,
          runId: result.runId,
          report: result.report as DevProbeBatchReportDto
        }
        return ok
      } catch (error) {
        const failed: DevRunProbeBatchResponse = {
          ok: false,
          errorCode: 'DEV_PROBE_BATCH_FAILED',
          ...(error instanceof Error ? { error: error.message } : {})
        }
        return failed
      }
    }
    case 'DEV_GET_PROBE_BATCH_PROGRESS': {
      try {
        const progress = await readProbeBatchProgress()
        const ok: DevGetProbeBatchProgressResponse = { ok: true, progress }
        return ok
      } catch (error) {
        const failed: DevGetProbeBatchProgressResponse = {
          ok: false,
          errorCode: 'DEV_PROBE_BATCH_PROGRESS_FAILED',
          ...(error instanceof Error ? { error: error.message } : {})
        }
        return failed
      }
    }
    case 'DEV_LIST_PROBE_RUNS': {
      try {
        const runs = await listProbeRunHistorySummaries()
        const ok: DevListProbeRunsResponse = { ok: true, runs }
        return ok
      } catch (error) {
        const failed: DevListProbeRunsResponse = {
          ok: false,
          errorCode: 'DEV_PROBE_RUNS_FAILED',
          ...(error instanceof Error ? { error: error.message } : {})
        }
        return failed
      }
    }
    case 'DEV_EXPORT_PROBE_RUN_HISTORY': {
      try {
        const records = await listProbeRunRecords()
        const ok: DevExportProbeRunHistoryResponse = {
          ok: true,
          runs: records.map(record => ({
            runId: record.runId,
            recipeId: record.recipeId,
            fillerSeed: record.fillerSeed,
            startedAtIso: record.startedAtIso,
            finishedAtIso: record.finishedAtIso,
            report: record.report as DevProbeBatchReportDto,
            ...(record.corpusVersion !== undefined ? { corpusVersion: record.corpusVersion } : {}),
            ...(record.genParams !== undefined ? { genParams: record.genParams } : {}),
            ...(record.assertionSummary !== undefined
              ? { assertionSummary: record.assertionSummary }
              : {})
          }))
        }
        return ok
      } catch (error) {
        const failed: DevExportProbeRunHistoryResponse = {
          ok: false,
          errorCode: 'DEV_PROBE_RUNS_FAILED',
          ...(error instanceof Error ? { error: error.message } : {})
        }
        return failed
      }
    }
    case 'DEV_GET_PROBE_RUN': {
      try {
        const parsed = parseGetProbeRunPayload(message.payload)
        const record = await getProbeRunRecord(parsed.runId)
        if (!record) {
          const missing: DevGetProbeRunResponse = {
            ok: false,
            errorCode: 'DEV_PROBE_RUN_NOT_FOUND',
            error: `未找到运行 ${parsed.runId}`
          }
          return missing
        }
        const ok: DevGetProbeRunResponse = {
          ok: true,
          runId: record.runId,
          report: record.report as DevProbeBatchReportDto
        }
        return ok
      } catch (error) {
        const failed: DevGetProbeRunResponse = {
          ok: false,
          errorCode: 'DEV_PROBE_RUNS_FAILED',
          ...(error instanceof Error ? { error: error.message } : {})
        }
        return failed
      }
    }
    case 'DEV_DIFF_PROBE_RUNS': {
      try {
        const parsed = parseDiffProbeRunsPayload(message.payload)
        const before = await getProbeRunRecord(parsed.beforeRunId)
        const after = await getProbeRunRecord(parsed.afterRunId)
        if (!before || !after) {
          const missing: DevDiffProbeRunsResponse = {
            ok: false,
            errorCode: 'DEV_PROBE_RUN_NOT_FOUND',
            error: !before ? `未找到运行 ${parsed.beforeRunId}` : `未找到运行 ${parsed.afterRunId}`
          }
          return missing
        }
        const diff = diffProbeBatchAggregates({
          beforeRunId: before.runId,
          afterRunId: after.runId,
          before: before.report.aggregates,
          after: after.report.aggregates
        })
        const ok: DevDiffProbeRunsResponse = {
          ok: true,
          beforeRunId: diff.beforeRunId,
          afterRunId: diff.afterRunId,
          rows: diff.rows
        }
        return ok
      } catch (error) {
        const failed: DevDiffProbeRunsResponse = {
          ok: false,
          errorCode: 'DEV_PROBE_DIFF_FAILED',
          ...(error instanceof Error ? { error: error.message } : {})
        }
        return failed
      }
    }
    case 'DEV_PROBE_SEED_ASSERT': {
      try {
        const result = await runProbeSeedAssertions()
        const ok: DevProbeSeedAssertResponse = {
          ok: true,
          pass: result.pass,
          items: result.items,
          corpusVersion: result.corpusVersion
        }
        return ok
      } catch (error) {
        const failed: DevProbeSeedAssertResponse = {
          ok: false,
          errorCode: 'DEV_PROBE_SEED_ASSERT_FAILED',
          ...(error instanceof Error ? { error: error.message } : {})
        }
        return failed
      }
    }
    case 'DEV_PROBE_USERSIM_IMPORT': {
      try {
        const parsed = parseProbeUsersimImportPayload(message.payload)
        const result = await importUserSimVisiblePackage(parsed)
        const ok: DevProbeUsersimImportResponse = { ok: true, ...result }
        return ok
      } catch (error) {
        const failed: DevProbeUsersimImportResponse = {
          ok: false,
          errorCode: 'DEV_PROBE_USERSIM_IMPORT_FAILED',
          ...(error instanceof Error ? { error: error.message } : {})
        }
        return failed
      }
    }
    case 'DEV_PROBE_SAMPLE':
      return handleDevProbeSample(message.payload)
    case 'DEV_PROBE_SET_WRITE_TOKEN':
      return handleDevProbeSetWriteToken(message.payload)
    case 'DEV_PROBE_CLEAR_WRITE_TOKEN':
      return handleDevProbeClearWriteToken()
    case 'DEV_PROBE_HAS_WRITE_TOKEN':
      return handleDevProbeHasWriteToken()
    case 'DEV_PROBE_TRIGGER_SYNTHETIC':
      return handleDevProbeTriggerSynthetic()
    case 'DEV_PROBE_GET_FLUSH_STATUS':
      return handleDevProbeGetFlushStatus()
    case 'DEV_PROBE_GET_ENRICHMENT_BACKFILL_STATUS':
      return handleDevProbeGetEnrichmentBackfillStatus()
    case 'DEV_PROBE_RESET_BASELINE':
      return handleDevProbeResetBaseline()
    case 'DEV_PROBE_UNDERSTAND_DECOMPOSE': {
      try {
        const parsed = parseUnderstandDecomposePayload(message.payload)
        const result = await runUnderstandDecomposeProbe(parsed)
        const ok: DevProbeUnderstandDecomposeResponse = { ok: true, ...result }
        return ok
      } catch (error) {
        const failed: DevProbeUnderstandDecomposeResponse = {
          ok: false,
          errorCode:
            error instanceof Error && error.name === 'ZodError'
              ? 'INVALID_PAYLOAD'
              : 'DEV_UNDERSTAND_DECOMPOSE_FAILED',
          ...(error instanceof Error ? { error: error.message } : {})
        }
        return failed
      }
    }
    default: {
      return {
        ok: false,
        errorCode: 'DEV_ONLY',
        error: `未处理的 DEV 消息: ${(message as { type: string }).type}`
      }
    }
  }
}

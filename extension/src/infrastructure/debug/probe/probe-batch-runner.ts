/**
 * DEV-only：数据驱动批量探针 Runner。
 * 精选 / diversity / cluster / 负例 → recallWithClue(主要面) → 邻域或集合判定 / 负例判定。
 * P2-01：默认覆盖 omnibox + sidepanel 主要面（不再只跑 omnibox）。
 */

import {
  aggregateProbeBatchResults,
  buildProbeBatchCasePlan,
  DEFAULT_PROBE_FILLER_SEED,
  judgeProbeNeighborhood,
  judgeProbeNeighborhoodForSet,
  rankedIdsFromRecallResult,
  type ProbeBatchCaseResult,
  type ProbeBatchReport,
  type RecallProbePersonaId
} from '@yiveno/probe'
import { recallService } from '@/application/recall/recall-service'
import type { RecallEntryPoint } from '@/application/recall/recall-backend'
import type { MemoryItem } from '@/core/memory/memory-item'

/** P2-01：批量探针默认覆盖的主要产品面。 */
export const PROBE_BATCH_MAIN_SURFACES = [
  'omnibox',
  'sidepanel'
] as const satisfies readonly RecallEntryPoint[]
import {
  clearProbeBatchProgress,
  writeProbeBatchProgress
} from '@/infrastructure/debug/probe/probe-batch-progress-storage'
import { readProbeKeyIdMap } from '@/infrastructure/debug/probe/probe-key-id-map-storage'
import {
  appendProbeRunRecord,
  type ProbeRunAssertionSummary
} from '@/infrastructure/debug/probe/probe-run-history-storage'
import { runProbeSeedAssertions } from '@/infrastructure/debug/probe/recall-probe-assert-service'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'
import { logger } from '@/infrastructure/logging/logger'

export type RunProbeBatchInput = {
  /** 覆盖映射内 seedContext；缺省用映射内上下文 */
  recipeId?: string | undefined
  fillerSeed?: number | undefined
  personas?: readonly RecallProbePersonaId[] | undefined
  diversityBookmarkCount?: number | undefined
  diversityExcerptCount?: number | undefined
  clusterBookmarkCount?: number | undefined
  clusterExcerptCount?: number | undefined
  includeNegatives?: boolean | undefined
  /**
   * P2-01：覆盖默认主要面；缺省 = omnibox + sidepanel。
   * 传入单面时只跑该面（调试用）。
   */
  surfaces?: readonly RecallEntryPoint[] | undefined
}

function topPickDisplayTitle(item: MemoryItem | undefined): string | null {
  if (!item) {
    return null
  }
  if (item.type === 'bookmark') {
    return item.payload.title.trim() || null
  }
  if (item.type === 'text_excerpt') {
    return item.payload.pageTitle.trim() || null
  }
  return null
}

/**
 * 跑完全部带标注线索；持久化运行记录；过程写入进度供 Console 轮询。
 */
export async function runProbeBatch(input: RunProbeBatchInput = {}): Promise<{
  runId: string
  report: ProbeBatchReport
}> {
  if (!import.meta.env.DEV) {
    throw new Error('runProbeBatch 仅允许 DEV 构建')
  }

  const startedAt = flowStart('DevProbe', '批量探针 Runner')
  const startedAtDate = new Date()
  const startedAtIso = startedAtDate.toISOString()
  const startedAtMs = startedAtDate.getTime()

  try {
    const map = await readProbeKeyIdMap()
    const ctx = map.seedContext
    const personas: readonly RecallProbePersonaId[] =
      input.personas ??
      ctx?.personas ??
      (['researcher', 'creator', 'developer'] satisfies RecallProbePersonaId[])
    const fillerSeed = input.fillerSeed ?? ctx?.fillerSeed ?? DEFAULT_PROBE_FILLER_SEED
    const diversityBookmarkCount = input.diversityBookmarkCount ?? ctx?.diversityBookmarkCount ?? 0
    const diversityExcerptCount = input.diversityExcerptCount ?? ctx?.diversityExcerptCount ?? 0
    const clusterBookmarkCount = input.clusterBookmarkCount ?? ctx?.clusterBookmarkCount ?? 0
    const clusterExcerptCount = input.clusterExcerptCount ?? ctx?.clusterExcerptCount ?? 0
    const includeNegatives = input.includeNegatives ?? true
    const recipeId = input.recipeId ?? ctx?.recipeId ?? 'adhoc'
    const surfaces: readonly RecallEntryPoint[] =
      input.surfaces && input.surfaces.length > 0 ? input.surfaces : PROBE_BATCH_MAIN_SURFACES

    // 运行前种库断言：失败不阻断，摘要如实写入历史
    let assertionSummary: ProbeRunAssertionSummary | undefined
    try {
      const assertResult = await runProbeSeedAssertions()
      assertionSummary = {
        passed: assertResult.items.filter(item => item.pass).length,
        total: assertResult.items.length,
        failedKeys: assertResult.items.filter(item => !item.pass).map(item => item.id)
      }
      logger.info('DevProbe', '批量探针运行前种库断言', {
        pass: assertResult.pass,
        passed: assertionSummary.passed,
        total: assertionSummary.total,
        failedKeys: assertionSummary.failedKeys
      })
    } catch (error) {
      logger.warn('DevProbe', '批量探针运行前种库断言抛错（不阻断运行）', {
        error: error instanceof Error ? error.message : String(error)
      })
    }

    const plan = buildProbeBatchCasePlan({
      personas,
      fillerSeed,
      diversityBookmarkCount,
      diversityExcerptCount,
      clusterBookmarkCount,
      clusterExcerptCount,
      includeNegatives
    })

    const totalSlots = plan.length * surfaces.length
    const runIdPreview = `${recipeId}__${fillerSeed}__${startedAtMs}`
    // 新批次前清旧进度，避免 Console 读到上一轮残片
    await clearProbeBatchProgress()
    await writeProbeBatchProgress({
      runId: runIdPreview,
      phase: 'running',
      current: 0,
      total: totalSlots,
      updatedAtIso: new Date().toISOString()
    })

    logger.info('DevProbe', '批量探针开始', {
      totalCases: plan.length,
      surfaces: [...surfaces],
      totalSlots,
      mappedKeys: Object.keys(map.entries).length,
      recipeId,
      fillerSeed,
      clusterBookmarkCount,
      clusterExcerptCount,
      corpusVersion: ctx?.corpusVersion ?? null
    })

    const rawResults: ProbeBatchCaseResult[] = []
    const shouldWriteProgress = (slot: number, total: number): boolean => {
      return slot === 1 || slot % 10 === 0 || slot === total
    }

    let slotIndex = 0
    for (const casePlan of plan) {
      for (const entry of surfaces) {
        slotIndex += 1
        const caseId = surfaces.length === 1 ? casePlan.caseId : `${casePlan.caseId}__${entry}`

        if (shouldWriteProgress(slotIndex, totalSlots)) {
          await writeProbeBatchProgress({
            runId: runIdPreview,
            phase: 'running',
            current: slotIndex,
            total: totalSlots,
            lastClue: casePlan.clue,
            updatedAtIso: new Date().toISOString()
          })
        }

        // 负例：不查映射
        if (casePlan.source === 'negative') {
          const caseStarted = performance.now()
          try {
            const recall = await recallService.recallWithClue(casePlan.clue, { entry })
            const latencyMs = Math.round(performance.now() - caseStarted)
            const hasTop = recall.topPick != null
            rawResults.push({
              caseId,
              clue: casePlan.clue,
              clueType: casePlan.clueType,
              expectedKey: '',
              expectedId: null,
              persona: casePlan.persona,
              source: 'negative',
              kind: 'negative',
              label: casePlan.label,
              verdict: hasTop ? 'false_positive' : 'rejected',
              actualTop1Title: topPickDisplayTitle(recall.topPick?.item),
              latencyMs
            })
          } catch (error) {
            rawResults.push({
              caseId,
              clue: casePlan.clue,
              clueType: casePlan.clueType,
              expectedKey: '',
              expectedId: null,
              persona: casePlan.persona,
              source: 'negative',
              kind: 'negative',
              label: casePlan.label,
              verdict: 'error',
              actualTop1Title: null,
              latencyMs: Math.round(performance.now() - caseStarted),
              error: error instanceof Error ? error.message : String(error)
            })
          }
          continue
        }

        // 集合 case（ambiguous）
        if (casePlan.expectedKeys && casePlan.preferredKey) {
          const expectedIds = casePlan.expectedKeys
            .map(key => map.entries[key])
            .filter((id): id is string => typeof id === 'string' && id.length > 0)
          const preferredId = map.entries[casePlan.preferredKey] ?? null
          if (!preferredId || expectedIds.length !== casePlan.expectedKeys.length) {
            rawResults.push({
              caseId,
              clue: casePlan.clue,
              clueType: casePlan.clueType,
              expectedKey: casePlan.expectedKey,
              expectedId: preferredId,
              expectedIds: expectedIds.length > 0 ? expectedIds : undefined,
              preferredId: preferredId ?? undefined,
              clusterId: casePlan.clusterId,
              persona: casePlan.persona,
              source: casePlan.source,
              kind: casePlan.kind,
              label: casePlan.label,
              verdict: 'unmapped',
              actualTop1Title: null,
              latencyMs: 0
            })
            continue
          }

          const caseStarted = performance.now()
          try {
            const recall = await recallService.recallWithClue(casePlan.clue, { entry })
            const latencyMs = Math.round(performance.now() - caseStarted)
            const rankedIds = rankedIdsFromRecallResult(recall)
            const verdict = judgeProbeNeighborhoodForSet(rankedIds, expectedIds, preferredId, 3)
            rawResults.push({
              caseId,
              clue: casePlan.clue,
              clueType: casePlan.clueType,
              expectedKey: casePlan.expectedKey,
              expectedId: preferredId,
              expectedIds,
              preferredId,
              clusterId: casePlan.clusterId,
              persona: casePlan.persona,
              source: casePlan.source,
              kind: casePlan.kind,
              label: casePlan.label,
              verdict,
              actualTop1Title: topPickDisplayTitle(recall.topPick?.item),
              latencyMs
            })
          } catch (error) {
            rawResults.push({
              caseId,
              clue: casePlan.clue,
              clueType: casePlan.clueType,
              expectedKey: casePlan.expectedKey,
              expectedId: preferredId,
              expectedIds,
              preferredId,
              clusterId: casePlan.clusterId,
              persona: casePlan.persona,
              source: casePlan.source,
              kind: casePlan.kind,
              label: casePlan.label,
              verdict: 'error',
              actualTop1Title: null,
              latencyMs: Math.round(performance.now() - caseStarted),
              error: error instanceof Error ? error.message : String(error)
            })
          }
          continue
        }

        const expectedId = map.entries[casePlan.expectedKey] ?? null
        if (!expectedId) {
          rawResults.push({
            caseId,
            clue: casePlan.clue,
            clueType: casePlan.clueType,
            expectedKey: casePlan.expectedKey,
            expectedId: null,
            clusterId: casePlan.clusterId,
            persona: casePlan.persona,
            source: casePlan.source,
            kind: casePlan.kind,
            label: casePlan.label,
            verdict: 'unmapped',
            actualTop1Title: null,
            latencyMs: 0
          })
          continue
        }

        const caseStarted = performance.now()
        try {
          const recall = await recallService.recallWithClue(casePlan.clue, { entry })
          const latencyMs = Math.round(performance.now() - caseStarted)
          const rankedIds = rankedIdsFromRecallResult(recall)
          const verdict = judgeProbeNeighborhood(rankedIds, expectedId, 3)
          rawResults.push({
            caseId,
            clue: casePlan.clue,
            clueType: casePlan.clueType,
            expectedKey: casePlan.expectedKey,
            expectedId,
            clusterId: casePlan.clusterId,
            persona: casePlan.persona,
            source: casePlan.source,
            kind: casePlan.kind,
            label: casePlan.label,
            verdict,
            actualTop1Title: topPickDisplayTitle(recall.topPick?.item),
            latencyMs
          })
        } catch (error) {
          rawResults.push({
            caseId,
            clue: casePlan.clue,
            clueType: casePlan.clueType,
            expectedKey: casePlan.expectedKey,
            expectedId,
            clusterId: casePlan.clusterId,
            persona: casePlan.persona,
            source: casePlan.source,
            kind: casePlan.kind,
            label: casePlan.label,
            verdict: 'error',
            actualTop1Title: null,
            latencyMs: Math.round(performance.now() - caseStarted),
            error: error instanceof Error ? error.message : String(error)
          })
        }
      }
    }

    const finishedAtIso = new Date().toISOString()
    const aggregated = aggregateProbeBatchResults(rawResults)
    const report: ProbeBatchReport = {
      recipeId,
      fillerSeed,
      startedAtIso,
      finishedAtIso,
      cases: aggregated.cases,
      aggregates: {
        total: aggregated.total,
        judged: aggregated.judged,
        top1Count: aggregated.top1Count,
        inTopkCount: aggregated.inTopkCount,
        missCount: aggregated.missCount,
        unmappedCount: aggregated.unmappedCount,
        errorCount: aggregated.errorCount,
        top1Rate: aggregated.top1Rate,
        inTop3Rate: aggregated.inTop3Rate,
        missRate: aggregated.missRate,
        byPersona: aggregated.byPersona,
        bySource: aggregated.bySource,
        byClueType: aggregated.byClueType,
        clusters: aggregated.clusters,
        negatives: aggregated.negatives,
        latencyMs: aggregated.latencyMs
      }
    }

    const record = await appendProbeRunRecord(report, {
      corpusVersion: ctx?.corpusVersion ?? null,
      ...(ctx?.genParams !== undefined ? { genParams: ctx.genParams } : {}),
      ...(assertionSummary !== undefined ? { assertionSummary } : {})
    })
    await writeProbeBatchProgress({
      runId: record.runId,
      phase: 'done',
      current: totalSlots,
      total: totalSlots,
      updatedAtIso: finishedAtIso
    })

    flowOk('DevProbe', '批量探针 Runner', startedAt, {
      runId: record.runId,
      total: report.aggregates.total,
      surfaces: [...surfaces],
      top1Rate: report.aggregates.top1Rate,
      inTop3Rate: report.aggregates.inTop3Rate,
      unmappedCount: report.aggregates.unmappedCount,
      clusterAnyHitRate: report.aggregates.clusters?.anyHitRate,
      negativeFpRate: report.aggregates.negatives?.falsePositiveRate
    })

    return { runId: record.runId, report }
  } catch (error) {
    await writeProbeBatchProgress({
      runId: `error__${startedAtMs}`,
      phase: 'error',
      current: 0,
      total: 0,
      updatedAtIso: new Date().toISOString(),
      error: error instanceof Error ? error.message : String(error)
    }).catch(() => {
      // 进度写入失败不掩盖主错误
    })
    flowFail('DevProbe', '批量探针 Runner', startedAt, error)
    throw error
  }
}

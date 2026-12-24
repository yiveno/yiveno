/**
 * DEV-only：种库后轻量断言编排。
 * 取映射 / 库快照、跑精选与负例抽检 recall，再交给 @yiveno/probe 纯判定。
 * 不写库、不清理、不写运行历史。
 */

import {
  buildProbeBatchCasePlan,
  countProbeMapEntriesByLayer,
  emptyProbeSeedAssertionResult,
  evaluateProbeSeedAssertions,
  judgeProbeNeighborhood,
  judgeProbeNeighborhoodForSet,
  rankedIdsFromRecallResult,
  type ProbeSeedAssertionCaseResult,
  type ProbeSeedAssertionResult,
  type RecallProbePersonaId
} from '@yiveno/probe'
import { recallService } from '@/application/recall/recall-service'
import type { MemoryItem } from '@/core/memory/memory-item'
import { readProbeKeyIdMap } from '@/infrastructure/debug/probe/probe-key-id-map-storage'
import { getCurrentOwnerId } from '@/infrastructure/identity/local-profile-service'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'
import { logger } from '@/infrastructure/logging/logger'

const VAULT_SCAN_LIMIT = 20000
const CURATED_SPOT_CHECK_LIMIT = 6
const NEGATIVE_SPOT_CHECK_LIMIT = 4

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
 * 跑种库断言五项。
 * 映射为空 → 五项全 fail（尚未播种），不抛错。
 */
export async function runProbeSeedAssertions(): Promise<ProbeSeedAssertionResult> {
  if (!import.meta.env.DEV) {
    throw new Error('runProbeSeedAssertions 仅允许 DEV 构建')
  }

  const startedAt = flowStart('DevProbe', '种库断言')
  try {
    const map = await readProbeKeyIdMap()
    const entryKeys = Object.keys(map.entries)
    if (entryKeys.length === 0 || !map.seedContext) {
      const empty = emptyProbeSeedAssertionResult('尚未播种')
      flowOk('DevProbe', '种库断言（尚未播种）', startedAt, { pass: false })
      return empty
    }

    const ctx = map.seedContext
    const personas = ctx.personas as readonly RecallProbePersonaId[]
    const entryCounts = countProbeMapEntriesByLayer(map.entries, personas)

    await getCurrentOwnerId()
    const vaultItems = await memoryItemRepository.listByOwner({ limit: VAULT_SCAN_LIMIT })
    const vaultIds = new Set(vaultItems.map(item => item.id))

    const plan = buildProbeBatchCasePlan({
      personas,
      fillerSeed: ctx.fillerSeed,
      diversityBookmarkCount: ctx.diversityBookmarkCount,
      diversityExcerptCount: ctx.diversityExcerptCount,
      clusterBookmarkCount: ctx.clusterBookmarkCount ?? 0,
      clusterExcerptCount: ctx.clusterExcerptCount ?? 0,
      includeNegatives: true
    })

    const curatedPlans = plan
      .filter(row => row.source === 'curated')
      .slice(0, CURATED_SPOT_CHECK_LIMIT)
    const negativePlans = plan
      .filter(row => row.source === 'negative')
      .slice(0, NEGATIVE_SPOT_CHECK_LIMIT)

    const probeMappedIds = new Set(Object.values(map.entries))
    const curatedCaseResults: ProbeSeedAssertionCaseResult[] = []
    for (const casePlan of curatedPlans) {
      curatedCaseResults.push(await runCuratedCase(casePlan, map.entries))
    }

    const negativeCaseResults: ProbeSeedAssertionCaseResult[] = []
    for (const casePlan of negativePlans) {
      negativeCaseResults.push(await runNegativeCase(casePlan, probeMappedIds))
    }

    const result = evaluateProbeSeedAssertions({
      seedContext: {
        personas,
        fillerSeed: ctx.fillerSeed,
        diversityBookmarkCount: ctx.diversityBookmarkCount,
        diversityExcerptCount: ctx.diversityExcerptCount,
        noiseBookmarkCount: ctx.noiseBookmarkCount,
        noiseExcerptCount: ctx.noiseExcerptCount,
        ...(ctx.clusterBookmarkCount !== undefined
          ? { clusterBookmarkCount: ctx.clusterBookmarkCount }
          : {}),
        ...(ctx.clusterExcerptCount !== undefined
          ? { clusterExcerptCount: ctx.clusterExcerptCount }
          : {}),
        ...(ctx.genParams !== undefined ? { genParams: ctx.genParams } : {}),
        ...(ctx.corpusVersion !== undefined ? { corpusVersion: ctx.corpusVersion } : {})
      },
      entryCounts,
      entries: map.entries,
      vaultIds,
      curatedCaseResults,
      negativeCaseResults
    })

    logger.info('DevProbe', '种库断言完成', {
      pass: result.pass,
      corpusVersion: result.corpusVersion,
      failed: result.items.filter(item => !item.pass).map(item => item.id)
    })
    flowOk('DevProbe', '种库断言', startedAt, {
      pass: result.pass,
      itemCount: result.items.length
    })
    return result
  } catch (error) {
    flowFail('DevProbe', '种库断言', startedAt, error)
    throw error
  }
}

type CasePlanLike = {
  caseId: string
  clue: string
  expectedKey: string
  expectedKeys?: string[] | undefined
  preferredKey?: string | undefined
  label: string
}

async function runCuratedCase(
  casePlan: CasePlanLike,
  entries: Record<string, string>
): Promise<ProbeSeedAssertionCaseResult> {
  const key = casePlan.expectedKey || casePlan.caseId
  try {
    // 集合 case（ambiguous）：与 runner 同口径
    if (casePlan.expectedKeys && casePlan.preferredKey) {
      const expectedIds = casePlan.expectedKeys
        .map(k => entries[k])
        .filter((id): id is string => typeof id === 'string' && id.length > 0)
      const preferredId = entries[casePlan.preferredKey] ?? null
      if (!preferredId || expectedIds.length !== casePlan.expectedKeys.length) {
        return { key, pass: false }
      }
      const recall = await recallService.recallWithClue(casePlan.clue, { entry: 'omnibox' })
      const rankedIds = rankedIdsFromRecallResult(recall)
      const verdict = judgeProbeNeighborhoodForSet(rankedIds, expectedIds, preferredId, 3)
      const title = topPickDisplayTitle(recall.topPick?.item) ?? undefined
      return {
        key,
        pass: verdict === 'top1' || verdict === 'in_topk',
        ...(title ? { topPickTitle: title } : {})
      }
    }

    const expectedId = entries[casePlan.expectedKey]
    if (!expectedId) {
      return { key, pass: false }
    }
    const recall = await recallService.recallWithClue(casePlan.clue, { entry: 'omnibox' })
    const rankedIds = rankedIdsFromRecallResult(recall)
    const verdict = judgeProbeNeighborhood(rankedIds, expectedId, 3)
    const title = topPickDisplayTitle(recall.topPick?.item) ?? undefined
    return {
      key,
      pass: verdict === 'top1' || verdict === 'in_topk',
      ...(title ? { topPickTitle: title } : {})
    }
  } catch (error) {
    logger.warn('DevProbe', '精选抽检 recall 失败', {
      key,
      error: error instanceof Error ? error.message : String(error)
    })
    return { key, pass: false }
  }
}

async function runNegativeCase(
  casePlan: { caseId: string; clue: string; label: string },
  probeMappedIds: ReadonlySet<string>
): Promise<ProbeSeedAssertionCaseResult> {
  const key = casePlan.caseId || casePlan.label
  try {
    const recall = await recallService.recallWithClue(casePlan.clue, { entry: 'omnibox' })
    const topId = recall.topPick?.item.id
    // 无 topPick，或 topPick 不在探针映射内 → 通过（断言口径）
    const pass = topId == null || !probeMappedIds.has(topId)
    const title = topPickDisplayTitle(recall.topPick?.item) ?? undefined
    return {
      key,
      pass,
      ...(title ? { topPickTitle: title } : {})
    }
  } catch (error) {
    logger.warn('DevProbe', '负例抽检 recall 失败', {
      key,
      error: error instanceof Error ? error.message : String(error)
    })
    return { key, pass: false }
  }
}

/**
 * 「你了解我多少」：读 B 层 → 构建摘要（确定性，零 LLM）。
 */

import { buildPortraitSummary, type PortraitSummary } from '@/core/portrait/build-portrait-summary'
import type { RecallResult } from '@/core/recall/recall-result'
import type { ParsedRecallClue } from '@/core/recall/parse-recall-clue-types'
import { getCurrentOwnerId } from '@/infrastructure/identity/local-profile-service'
import { portraitFactsRepository } from '@/infrastructure/indexeddb/portrait-facts-repository'
import { logger } from '@/infrastructure/logging/logger'

/**
 * 本机直达画像摘要（零 LLM）：当前 owner → B 层事实 → 确定性摘要。
 * 供 `resolvePortraitInspect` 与固定入口 `GET_PORTRAIT_SUMMARY` 共用。
 */
export async function loadPortraitSummary(): Promise<PortraitSummary> {
  const ownerId = await getCurrentOwnerId()
  const facts = await portraitFactsRepository.listByOwner(ownerId)
  const summary = buildPortraitSummary(facts)
  logger.info('Portrait', '画像可查性摘要', {
    ownerId,
    empty: summary.empty,
    pendingClusters: summary.clusters.length,
    hiddenPendingCount: summary.hiddenPendingCount,
    verified: summary.groups.verified.length,
    corroborated: summary.groups.corroborated.length,
    unconfirmed: summary.groups.unconfirmed.length,
    contested: summary.groups.contested.length
  })
  return summary
}

export async function resolvePortraitInspect(input: {
  clue: string
  parsed: ParsedRecallClue
}): Promise<RecallResult> {
  const summary = await loadPortraitSummary()
  return {
    outcome: 'no_match',
    topPick: null,
    alsoPossible: [],
    totalRankedCount: 0,
    clue: input.clue,
    emptyKind: 'portrait_inspect',
    parsed: input.parsed,
    portraitSummary: summary,
    effectiveClue: input.clue
  }
}

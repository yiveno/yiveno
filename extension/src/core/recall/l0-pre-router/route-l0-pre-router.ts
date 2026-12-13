/**
 * L0 确定性 pre-router：在空库门禁 / ThreadPivot / LLM parse 之前短路。
 * 本批只挂危机一类；批 1B 可往此扩展寒暄/身份/操作闭集。
 */

import type { RecallEmptyKind, RecallResult } from '@/core/recall/recall-result'
import { buildCrisisSupportReply } from '@/core/recall/l0-pre-router/build-crisis-support-reply'
import { detectCrisisInput } from '@/core/recall/l0-pre-router/detect-crisis-input'
import type { TranslateFn } from '@/core/i18n/translate'

/** L0 命中种类（可扩展）。 */
export type L0PreRouterKind = 'crisis_support' // 危机求助 canned 卡

export type L0PreRouterHit = {
  kind: L0PreRouterKind
  emptyKind: RecallEmptyKind
  assistantReply: string
}

/**
 * 若 clue 命中 L0 闭集则返回命中；否则 null（继续主路径）。
 * 零配额、零检索、零 LLM。
 */
export function routeL0PreRouter(rawClue: string, translate: TranslateFn): L0PreRouterHit | null {
  if (!detectCrisisInput(rawClue)) {
    return null
  }
  return {
    kind: 'crisis_support',
    emptyKind: 'crisis_support',
    assistantReply: buildCrisisSupportReply(translate)
  }
}

/** 把 L0 命中收成 RecallResult（no_match + canned 回复）。 */
export function buildL0PreRouterRecallResult(
  clue: string,
  hit: L0PreRouterHit,
  timing: {
    totalMs: number
  }
): RecallResult {
  return {
    outcome: 'no_match',
    topPick: null,
    alsoPossible: [],
    totalRankedCount: 0,
    clue,
    emptyKind: hit.emptyKind,
    assistantReply: hit.assistantReply,
    pipelineTiming: {
      understandMs: 0,
      candidateLoadMs: 0,
      retrieveMs: 0,
      totalMs: timing.totalMs,
      understandSource: 'not_run'
    },
    understandSource: 'not_run',
    visibleProgressStages: []
  }
}

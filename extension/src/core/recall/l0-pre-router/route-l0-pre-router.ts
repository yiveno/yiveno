/**
 * L0 确定性 pre-router：在空库门禁 / ThreadPivot / LLM parse 之前短路。
 *
 * 闭集纪律（后续批次不得绕过）：
 * - L0 只装可证明的闭集（整句或强锚定匹配）。
 * - 禁止为开放问题新增 canned 文案或扩词表兜底。
 * - 未命中闭集的输入一律放行 L1，由模型生成回复。
 * - 危机优先于一切其它 L0 类与交互条。
 * - 文案语言跟回复语言决策（非 UI locale）。
 */

import type { RecallEmptyKind, RecallResult } from '@/core/recall/recall-result'
import { buildCrisisSupportReply } from '@/core/recall/l0-pre-router/build-crisis-support-reply'
import {
  buildActionCannedReply,
  buildGreetingCannedReply,
  buildIdentityCannedReply
} from '@/core/recall/l0-pre-router/build-l0-canned-replies'
import {
  detectActionInput,
  type L0ActionExit
} from '@/core/recall/l0-pre-router/detect-action-input'
import { detectCrisisInput } from '@/core/recall/l0-pre-router/detect-crisis-input'
import { detectGreetingInput } from '@/core/recall/l0-pre-router/detect-greeting-input'
import { detectIdentityInput } from '@/core/recall/l0-pre-router/detect-identity-input'
import { clueHasRecallIntent } from '@/core/recall/l0-pre-router/l0-recall-intent-guard'
import type { TranslateFn } from '@/core/i18n/translate'
import type { ReplyLanguage } from '@/core/recall/understand/resolve-reply-language'

/** L0 命中种类。 */
export type L0PreRouterKind =
  | 'crisis_support' // 危机求助 canned 卡
  | 'greeting' // 寒暄
  | 'identity' // 身份 / 能力
  | 'action' // 操作出口（不执行）

export type L0PreRouterHit = {
  kind: L0PreRouterKind
  emptyKind: RecallEmptyKind
  assistantReply: string
  /** 操作类出口（测试 / UI 深链提示）。 */
  actionExit?: L0ActionExit
}

export type RouteL0PreRouterOptions = {
  /** 已决议回复语言（危机不定可为 bilingual）。 */
  replyLanguage: ReplyLanguage
  /**
   * 单语 translate；bilingual 危机卡忽略此函数。
   * 非危机路径必须提供。
   */
  translate: TranslateFn
}

/**
 * 若 clue 命中 L0 闭集则返回命中；否则 null（继续主路径）。
 * 零配额、零检索、零 LLM。危机优先；带检索意图的混合句不拦截寒暄/身份/操作。
 */
export function routeL0PreRouter(
  rawClue: string,
  options: RouteL0PreRouterOptions
): L0PreRouterHit | null {
  const { replyLanguage, translate } = options
  if (detectCrisisInput(rawClue)) {
    return {
      kind: 'crisis_support',
      emptyKind: 'crisis_support',
      assistantReply: buildCrisisSupportReply(translate, replyLanguage)
    }
  }

  // 检索意图混合句：寒暄/身份/操作一律放行 L1（误杀护栏）
  if (clueHasRecallIntent(rawClue)) {
    return null
  }

  if (detectGreetingInput(rawClue)) {
    return {
      kind: 'greeting',
      emptyKind: 'chitchat',
      assistantReply: buildGreetingCannedReply(translate)
    }
  }

  if (detectIdentityInput(rawClue)) {
    return {
      kind: 'identity',
      emptyKind: 'chitchat',
      assistantReply: buildIdentityCannedReply(translate)
    }
  }

  const actionExit = detectActionInput(rawClue)
  if (actionExit) {
    return {
      kind: 'action',
      emptyKind: 'chitchat',
      assistantReply: buildActionCannedReply(actionExit, translate),
      actionExit
    }
  }

  return null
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

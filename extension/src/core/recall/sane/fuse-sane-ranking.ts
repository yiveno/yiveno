/**
 * SANE S4 融合 + abstain 双信号门。
 * 不变量：A0 top1 永不被 A1 替换；A1 abstain 时不并入 A1 id。
 */

import {
  HYBRID_KEYWORD_LEADER_MARGIN,
  HYBRID_KEYWORD_LEADER_MIN_SCORE
} from '@/core/recall/hybrid-fusion'
import type {
  SaneFusedRanking,
  SaneFusionMode,
  SaneKeywordLeaderSignal
} from '@/core/recall/sane/sane-types'

/** 邻域截断（与 RECALL_RESULT_PAGE_SIZE / eval top5 对齐）。 */
export const SANE_FUSION_TOP_K = 5

/**
 * 从关键词有序池检测词面领先者（生产门槛 score≥18 且 margin≥18）。
 */
export function detectSaneKeywordLeader(
  keywordOrdered: readonly { id: string; score: number }[]
): SaneKeywordLeaderSignal {
  if (keywordOrdered.length === 0) {
    return { leaderId: null, leaderScore: 0, margin: 0, protected: false }
  }
  const leader = keywordOrdered[0]!
  const runner = keywordOrdered[1]
  const margin = runner ? leader.score - runner.score : leader.score
  const protectedFlag =
    leader.score >= HYBRID_KEYWORD_LEADER_MIN_SCORE && margin >= HYBRID_KEYWORD_LEADER_MARGIN
  return {
    leaderId: leader.id,
    leaderScore: leader.score,
    margin,
    protected: protectedFlag
  }
}

/**
 * 融合：A0[:protectN] ⊕ A1（非 abstain）⊕ A0 余量，截 topK。
 * A1 abstain 时不引入 A1 id。
 */
export function fuseA0PrefixA1Fill(
  a0Top: readonly string[],
  a1Selected: readonly string[],
  abstain: boolean,
  options?: { protectN?: number; topK?: number }
): string[] {
  const protectN = options?.protectN ?? 1
  const topK = options?.topK ?? SANE_FUSION_TOP_K
  const a0 = Array.isArray(a0Top) ? a0Top : []
  const a1 = Array.isArray(a1Selected) ? a1Selected : []
  const out: string[] = []
  for (const id of a0.slice(0, Math.max(0, protectN))) {
    if (id && !out.includes(id)) out.push(id)
  }
  if (!abstain) {
    for (const id of a1) {
      if (id && !out.includes(id)) out.push(id)
      if (out.length >= topK) break
    }
  }
  for (const id of a0) {
    if (id && !out.includes(id)) out.push(id)
    if (out.length >= topK) break
  }
  return out.slice(0, topK)
}

/**
 * abstain 双信号门：
 * - abstain ∧ !protected → 诚实空
 * - abstain ∧ protected → 仅 A0 top1
 * - 非 abstain → S4 融合
 */
export function applySaneAbstainGate(input: {
  a0Top: readonly string[]
  a1Selected: readonly string[]
  abstain: boolean
  keywordLeaderProtected: boolean
  protectN?: number
  topK?: number
}): SaneFusedRanking {
  const protectN = input.protectN ?? 1
  const topK = input.topK ?? SANE_FUSION_TOP_K
  const a0 = Array.isArray(input.a0Top) ? input.a0Top : []
  const protectedFlag = Boolean(input.keywordLeaderProtected)

  if (input.abstain) {
    if (protectedFlag) {
      return {
        rankedIds: a0.slice(0, Math.max(0, protectN)),
        mode: 'abstain_keep_top1',
        abstain: true,
        keywordLeaderProtected: true
      }
    }
    return {
      rankedIds: [],
      mode: 'abstain_empty',
      abstain: true,
      keywordLeaderProtected: false
    }
  }

  return {
    rankedIds: fuseA0PrefixA1Fill(a0, input.a1Selected, false, { protectN, topK }),
    mode: 'fuse' satisfies SaneFusionMode,
    abstain: false,
    keywordLeaderProtected: protectedFlag
  }
}

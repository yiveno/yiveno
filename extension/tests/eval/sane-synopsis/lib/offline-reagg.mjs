/**
 * SANE synopsis 离线重聚合（零 LLM）：分流信号、救援/融合策略、per-run 口径。
 * 只读冻结集与确认轮逐案；禁止 import deepseek / load-env。
 */

/** 生产 Hybrid 词面领先阈值（与 hybrid-fusion.ts 对齐，离线脚本不得依赖生产 import）。 */
export const KEYWORD_LEADER_MARGIN_PROD = 18
export const KEYWORD_LEADER_MIN_SCORE_PROD = 18

/**
 * 从冻结案 + 单次 run 抽取运行时可得分流信号（禁止 gold / fullRankStrict / band）。
 * @param {any} frozen
 * @param {any} [run]
 */
export function extractRuntimeSignals(frozen, run = null) {
  const kl =
    frozen?.keywordLeader && typeof frozen.keywordLeader === 'object' ? frozen.keywordLeader : null
  const candidates = Array.isArray(frozen?.candidates) ? frozen.candidates : []
  const unionIds = Array.isArray(frozen?.unionIds) ? frozen.unionIds : []
  const a0Top5 = Array.isArray(run?.a0Top5) ? run.a0Top5 : null
  const kwHits = candidates.filter(c => (c?.keywordScore || 0) > 0).length
  const semHits = candidates.filter(c => c?.semanticCosine != null).length
  const leaderScore = kl && typeof kl.leaderScore === 'number' ? kl.leaderScore : null
  const margin = kl && typeof kl.margin === 'number' ? kl.margin : null
  const protectedFlag = Boolean(kl?.protected)
  const leaderId = typeof kl?.leaderId === 'string' ? kl.leaderId : null

  return {
    hasKeywordLeader: Boolean(kl),
    keywordLeaderProtected: protectedFlag,
    keywordLeaderMargin: margin,
    keywordLeaderScore: leaderScore,
    keywordLeaderId: leaderId,
    unionSize: unionIds.length,
    candidateCount: candidates.length,
    keywordHitCount: kwHits,
    semanticHitCount: semHits,
    a0Top5Size: a0Top5 ? a0Top5.length : null,
    a0Empty: a0Top5 ? a0Top5.length === 0 : null
  }
}

/**
 * 救援分流判据（运行时信号 only）。
 * 用固定键对象而非 `Record<string, …>`，避免索引访问被标成 possibly undefined。
 * @typedef {{ id: string, label: string, trigger: (signals: ReturnType<typeof extractRuntimeSignals>) => boolean }} RescueRouter
 * @type {{ not_protected: RescueRouter, empty_or_kw_weak: RescueRouter }}
 */
export const RESCUE_ROUTERS = {
  /** 判据 A：词面领先者未达生产 protected（margin/score 门槛）→ 视为 A0 弱 */
  not_protected: {
    id: 'not_protected',
    label: 'keywordLeader.protected === false（生产门槛 score≥18 且 margin≥18）',
    trigger(s) {
      return !s.keywordLeaderProtected
    }
  },
  /** 判据 B：A0 邻域空，或关键词命中池为空 / 领先分低于生产 minScore */
  empty_or_kw_weak: {
    id: 'empty_or_kw_weak',
    label: 'a0Top5 空 OR keywordHitCount===0 OR leaderScore < 18',
    trigger(s) {
      if (s.a0Empty === true) return true
      if (s.keywordHitCount === 0) return true
      if (s.keywordLeaderScore != null && s.keywordLeaderScore < KEYWORD_LEADER_MIN_SCORE_PROD) {
        return true
      }
      return false
    }
  }
}

/**
 * 融合：A0 前列保护 + A1 补位进 top5。
 * 规则：先取 A0 top1（若有）；再按 A1 序补未出现 id；再用剩余 A0 填满；截 5。
 * A1 abstain 时不引入 A1 id（仍保留 A0 前缀/填充）。
 * @param {string[]} a0Top5
 * @param {string[]} a1Top5
 * @param {boolean} abstain
 * @param {number} [protectN=1]
 */
export function fuseA0PrefixA1Fill(a0Top5, a1Top5, abstain, protectN = 1) {
  const a0 = Array.isArray(a0Top5) ? a0Top5 : []
  const a1 = Array.isArray(a1Top5) ? a1Top5 : []
  const out = []
  for (const id of a0.slice(0, Math.max(0, protectN))) {
    if (id && !out.includes(id)) out.push(id)
  }
  if (!abstain) {
    for (const id of a1) {
      if (id && !out.includes(id)) out.push(id)
      if (out.length >= 5) break
    }
  }
  for (const id of a0) {
    if (id && !out.includes(id)) out.push(id)
    if (out.length >= 5) break
  }
  return out.slice(0, 5)
}

/**
 * @param {string[]} rankedIds
 * @param {string|null|undefined} goldId
 * @param {number} k
 */
export function hitAt(rankedIds, goldId, k) {
  if (!goldId) return false
  const idx = rankedIds.indexOf(goldId)
  return idx >= 0 && idx < k
}

/**
 * @param {string[]} rankedIds
 * @param {string|null|undefined} goldId
 * @param {string|null|undefined} goldSiblingKey
 * @param {Map<string, any>} candById
 * @param {number} k
 */
export function hitAtAdjusted(rankedIds, goldId, goldSiblingKey, candById, k) {
  if (!goldId) return false
  for (let i = 0; i < Math.min(k, rankedIds.length); i += 1) {
    const id = rankedIds[i]
    if (id === goldId) return true
    const c = candById.get(id)
    if (goldSiblingKey && c && c.siblingKey === goldSiblingKey) return true
  }
  return false
}

/**
 * @param {string[]} rankedIds
 * @param {string|null|undefined} goldId
 */
export function mrrOf(rankedIds, goldId) {
  if (!goldId) return 0
  const idx = rankedIds.indexOf(goldId)
  return idx < 0 ? 0 : 1 / (idx + 1)
}

/**
 * 策略产出单次 run 的 rankedIds + 是否触发 LLM（救援/融合期望调用）。
 * @param {'S0'|'S1'|'S2'|string} strategyId  S3:* / S4:*
 * @param {any} run
 * @param {ReturnType<typeof extractRuntimeSignals>} signals
 * @param {{ protectN?: number }} [opts]
 */
export function applyStrategy(strategyId, run, signals, opts = {}) {
  const a0 = Array.isArray(run?.a0Top5) ? run.a0Top5 : []
  const a1 = Array.isArray(run?.a1Top5) ? run.a1Top5 : []
  const a2 = Array.isArray(run?.a2Top5) ? run.a2Top5 : []
  const abstain = Boolean(run?.abstain)

  if (strategyId === 'S0') {
    return { rankedIds: [...a0], llmCall: 0, rescued: false, routerId: null, mode: 'a0' }
  }
  if (strategyId === 'S1') {
    return {
      rankedIds: abstain ? [] : [...a1],
      llmCall: 1,
      rescued: false,
      routerId: null,
      mode: abstain ? 'a1_abstain' : 'a1'
    }
  }
  if (strategyId === 'S2') {
    return {
      rankedIds: abstain ? [] : [...a2],
      llmCall: 1,
      rescued: false,
      routerId: null,
      mode: abstain ? 'a2_abstain' : 'a2'
    }
  }
  if (strategyId.startsWith('S3:')) {
    const routerId = strategyId.slice(3)
    const router = RESCUE_ROUTERS[routerId]
    if (!router) throw new Error(`unknown rescue router: ${routerId}`)
    const rescued = router.trigger(signals)
    if (rescued) {
      return {
        rankedIds: abstain ? [] : [...a1],
        llmCall: 1,
        rescued: true,
        routerId,
        mode: abstain ? 'rescue_abstain' : 'rescue_a1'
      }
    }
    return { rankedIds: [...a0], llmCall: 0, rescued: false, routerId, mode: 'a0' }
  }
  if (strategyId === 'S4:a0_top1_a1_fill') {
    const protectN = opts.protectN ?? 1
    return {
      rankedIds: fuseA0PrefixA1Fill(a0, a1, abstain, protectN),
      llmCall: 1,
      rescued: false,
      routerId: null,
      mode: abstain ? 'fuse_abstain_keep_a0' : 'fuse'
    }
  }
  // S4 + abstain 双信号弃答门：A1 abstain 且 !protected → 诚实空；abstain 且 protected → 仅留 A0 top1
  if (strategyId === 'S4:abstain_gate') {
    return applyS4AbstainGate(run, signals, opts)
  }
  // S4 + protected 跳过触发：protected → 纯 A0、不调 LLM；否则 S4 融合
  if (strategyId === 'S4:protected_skip') {
    return applyS4ProtectedSkip(run, signals, opts)
  }
  // 组合：先 protected 跳过（若启用），再叠 abstain 门
  if (strategyId === 'S4:combo_gate') {
    return applyS4Combo(run, signals, { ...opts, protectedSkip: false })
  }
  if (strategyId === 'S4:combo_gate_prot_skip') {
    return applyS4Combo(run, signals, { ...opts, protectedSkip: true })
  }
  throw new Error(`unknown strategy: ${strategyId}`)
}

/**
 * abstain 双信号弃答门（生产设计核数）：
 * - A1 abstain ∧ !keywordLeader.protected → 诚实空结果
 * - A1 abstain ∧ protected → 保留 A0 top1
 * - 非 abstain → 常规 S4 融合
 * @param {any} run
 * @param {ReturnType<typeof extractRuntimeSignals>} signals
 * @param {{ protectN?: number }} [opts]
 */
export function applyS4AbstainGate(run, signals, opts = {}) {
  const a0 = Array.isArray(run?.a0Top5) ? run.a0Top5 : []
  const a1 = Array.isArray(run?.a1Top5) ? run.a1Top5 : []
  const abstain = Boolean(run?.abstain)
  const protectN = opts.protectN ?? 1
  if (abstain) {
    if (signals.keywordLeaderProtected) {
      return {
        rankedIds: a0.slice(0, Math.max(0, protectN)),
        llmCall: 1,
        rescued: false,
        routerId: null,
        mode: 'abstain_keep_top1'
      }
    }
    return {
      rankedIds: [],
      llmCall: 1,
      rescued: false,
      routerId: null,
      mode: 'abstain_empty'
    }
  }
  return {
    rankedIds: fuseA0PrefixA1Fill(a0, a1, false, protectN),
    llmCall: 1,
    rescued: false,
    routerId: null,
    mode: 'fuse'
  }
}

/**
 * protected 强命中跳过 A1 触发：protected → A0 全量、llmCall=0；否则 S4。
 * @param {any} run
 * @param {ReturnType<typeof extractRuntimeSignals>} signals
 * @param {{ protectN?: number }} [opts]
 */
export function applyS4ProtectedSkip(run, signals, opts = {}) {
  const a0 = Array.isArray(run?.a0Top5) ? run.a0Top5 : []
  if (signals.keywordLeaderProtected) {
    return {
      rankedIds: [...a0],
      llmCall: 0,
      rescued: false,
      routerId: null,
      mode: 'skip_a1'
    }
  }
  const a1 = Array.isArray(run?.a1Top5) ? run.a1Top5 : []
  const abstain = Boolean(run?.abstain)
  const protectN = opts.protectN ?? 1
  return {
    rankedIds: fuseA0PrefixA1Fill(a0, a1, abstain, protectN),
    llmCall: 1,
    rescued: false,
    routerId: null,
    mode: abstain ? 'fuse_abstain_keep_a0' : 'fuse'
  }
}

/**
 * 组合形态：可选 protected 跳过 + abstain 门。
 * @param {any} run
 * @param {ReturnType<typeof extractRuntimeSignals>} signals
 * @param {{ protectN?: number, protectedSkip?: boolean }} [opts]
 */
export function applyS4Combo(run, signals, opts = {}) {
  if (opts.protectedSkip && signals.keywordLeaderProtected) {
    return {
      rankedIds: [...(Array.isArray(run?.a0Top5) ? run.a0Top5 : [])],
      llmCall: 0,
      rescued: false,
      routerId: null,
      mode: 'skip_a1'
    }
  }
  return applyS4AbstainGate(run, signals, opts)
}

/**
 * 负例 false-hit：与确认轮一致——非 abstain 且结果非空。
 * 救援未触发走 A0：A0 无 abstain 概念，非空即 FH。
 * @param {{ rankedIds: string[], llmCall: number, rescued: boolean }} applied
 * @param {boolean} abstain
 * @param {boolean} usedA1Path
 */
export function negativeFalseHit(applied, abstain, usedA1Path) {
  if (usedA1Path) {
    return !abstain && applied.rankedIds.length > 0
  }
  return applied.rankedIds.length > 0
}

/**
 * @param {number[]} values
 */
export function mean(values) {
  if (values.length === 0) return null
  return values.reduce((a, b) => a + b, 0) / values.length
}

/**
 * 总体标准差（population）。
 * @param {number[]} values
 */
export function populationStdev(values) {
  if (values.length === 0) return null
  const m = mean(values)
  if (m == null) return null
  const varSum = values.reduce((acc, v) => acc + (v - m) ** 2, 0)
  return Math.sqrt(varSum / values.length)
}

/**
 * Hybrid Recall 融合：余弦相似度 + Reciprocal Rank Fusion（RRF）。
 * 纯函数；不依赖 Chrome / IndexedDB。
 */

/** 两向量余弦相似度；维度不一致或零向量 → 0。支持 `number[]` / `Float32Array`。 */
export function cosineSimilarity(left: ArrayLike<number>, right: ArrayLike<number>): number {
  if (left.length === 0 || left.length !== right.length) {
    return 0
  }
  let dot = 0
  let leftNorm = 0
  let rightNorm = 0
  for (let i = 0; i < left.length; i += 1) {
    const a = left[i] ?? 0
    const b = right[i] ?? 0
    dot += a * b
    leftNorm += a * a
    rightNorm += b * b
  }
  if (leftNorm === 0 || rightNorm === 0) {
    return 0
  }
  return dot / (Math.sqrt(leftNorm) * Math.sqrt(rightNorm))
}

/**
 * Reciprocal Rank Fusion：score(id) = Σ 1/(k + rank + 1)
 * @param lists 多路已排序 id 列表（每路按相关性从高到低）
 * @param k RRF 常数，常用 60
 */
export function reciprocalRankFusion(lists: string[][], k = 60): Map<string, number> {
  const scores = new Map<string, number>()
  for (const list of lists) {
    list.forEach((id, rank) => {
      const prev = scores.get(id) ?? 0
      scores.set(id, prev + 1 / (k + rank + 1))
    })
  }
  return scores
}

/**
 * 按 RRF 分降序返回 id；同分保持首次出现顺序稳定。
 */
export function sortIdsByRrf(lists: string[][], k = 60): string[] {
  const scores = reciprocalRankFusion(lists, k)
  return [...scores.entries()]
    .sort((a, b) => {
      if (b[1] !== a[1]) {
        return b[1] - a[1]
      }
      return a[0].localeCompare(b[0])
    })
    .map(([id]) => id)
}

/** Hybrid 关键词召回池（再与向量融合）。 */
export const HYBRID_KEYWORD_POOL = 100

/** Hybrid 语义近邻：从全扫描集取 Top-K（不限关键词池）。 */
export const HYBRID_SEMANTIC_NEIGHBOR_LIMIT = 24

/**
 * keyword miss 时扩大的 semantic 候选 K（默认 24 会让 rank>24 永远进不了 RRF）。
 * 仅当 keyword pool 完全空时启用；cos 本就全量，扩 limit 只多取尾部。
 */
export const HYBRID_SEMANTIC_NEIGHBOR_LIMIT_EXPANDED = 100

/** 过低余弦视为噪声，不进入融合。 */
export const HYBRID_MIN_COSINE_SIMILARITY = 0.28

/**
 * 单桥接第二证据（`strongSemantic`）：余弦 ≥ 本门槛才可声明。
 * 标定依据：假 cognate / NEG 弱近邻约 0.15–0.35；正例视频约 0.70–0.72；取中间偏严 0.48。
 */
export const HYBRID_STRONG_SEMANTIC_MIN_COSINE = 0.48

/**
 * 零字面纯语义交付（仅 `need_a_clue`）：须更高余弦。
 * 标定依据（2026-12-20 扩样基线 90 条）：正例 pure-semantic 最低约 0.6103；
 * 错卡约 0.5592/0.5824。取 0.60（挡住错卡、保住正例）。强语义门槛 0.48 不变。
 */
export const HYBRID_PURE_SEMANTIC_DELIVERY_MIN_COSINE = 0.6

/**
 * 升维相对排序交付绝对下限（仅 `ascend_widen`；不改 0.60/0.48）。
 * 依据：与语义近邻入池门槛同量级（0.28，见 {@link HYBRID_MIN_COSINE_SIMILARITY}），
 * 挡住噪声硬凑；宽类别升维实测期望 cos≈0.39–0.48 仍过。
 * 独立字面量（禁 `= HYBRID_MIN_…` 别名，避免 knip Duplicate exports）。
 */
export const ASCEND_RELATIVE_SEMANTIC_MIN_COSINE = 0.28

/**
 * 升维相对排序交付上限（≤首屏页尺寸；永不 top_pick）。
 */
export const ASCEND_RELATIVE_SEMANTIC_DELIVERY_LIMIT = 5

/**
 * 升维全表回填上限（按 cos 降序截断）。
 * 依据：交付上限 {@link ASCEND_RELATIVE_SEMANTIC_DELIVERY_LIMIT}=5 的 2 倍，
 * 给折叠/去重留余量；禁无上限全量灌 collapsed。
 */
export const ASCEND_RELATIVE_BACKFILL_LIMIT = ASCEND_RELATIVE_SEMANTIC_DELIVERY_LIMIT * 2

/**
 * corroborated 交付余弦下限：候选 cos **已知**且低于本值时不经 corroborated 交付
 *（content/bridge 票数不变；cos 缺失不拦截）。
 * 标定依据（2026-12-20 扩样）：corroborated 假命中约 0.3342–0.4369；
 * 已交付目标最低约 0.4801。取 0.45。XN-27 型 ≥0.54 语义近邻本批不治。
 */
export const HYBRID_CORROBORATED_DELIVERY_MIN_COSINE = 0.45

/** 无词面命中时，用余弦映射到 RecallMatch.score 的系数（0.4 → 20，可过 Top Pick 下限）。 */
export const HYBRID_SEMANTIC_SCORE_SCALE = 50

/**
 * 按 query 向量对已有 embedding 的条目排序，取过阈值的近邻。
 * 供 Hybrid 与关键词池并集；关键词为空时仍可单独成结果。
 */
export function rankIdsByCosineToQuery(
  queryVector: number[],
  candidates: { id: string; embedding: number[] }[],
  options?: { limit?: number; minSimilarity?: number }
): { id: string; similarity: number }[] {
  const limit = options?.limit ?? HYBRID_SEMANTIC_NEIGHBOR_LIMIT
  const minSimilarity = options?.minSimilarity ?? HYBRID_MIN_COSINE_SIMILARITY
  return candidates
    .map(candidate => ({
      id: candidate.id,
      similarity: cosineSimilarity(queryVector, candidate.embedding)
    }))
    .filter(entry => entry.similarity >= minSimilarity)
    .sort((left, right) => right.similarity - left.similarity)
    .slice(0, Math.max(0, limit))
}

/**
 * 类型硬门触发时：优先保留类型命中近邻，再填非类型，避免非视频占满 Top-K 挤出视频。
 * `preferItemIds` 空则退回普通截断。
 */
export function selectSemanticNeighborsForHybrid(input: {
  ranked: readonly { id: string; similarity: number }[]
  limit: number
  preferItemIds?: ReadonlySet<string>
}): { id: string; similarity: number }[] {
  const limit = Math.max(0, input.limit)
  if (limit === 0) {
    return []
  }
  const prefer = input.preferItemIds
  if (!prefer || prefer.size === 0) {
    return input.ranked.slice(0, limit).map(entry => ({ ...entry }))
  }
  const preferred = input.ranked.filter(entry => prefer.has(entry.id))
  const others = input.ranked.filter(entry => !prefer.has(entry.id))
  const selectedPreferred = preferred.slice(0, limit)
  const remaining = limit - selectedPreferred.length
  const selectedOthers = others.slice(0, Math.max(0, remaining))
  return [...selectedPreferred, ...selectedOthers]
    .sort((left, right) => right.similarity - left.similarity)
    .map(entry => ({ ...entry }))
}

/** 由余弦表生成强语义条目 id 集（单桥接第二证据）。 */
export function strongSemanticItemIdsFromSimilarity(
  similarityById: ReadonlyMap<string, number>,
  minCosine: number = HYBRID_STRONG_SEMANTIC_MIN_COSINE
): Set<string> {
  const ids = new Set<string>()
  for (const [id, similarity] of similarityById) {
    if (similarity >= minCosine) {
      ids.add(id)
    }
  }
  return ids
}

/** 语义-only 命中的词面分：四舍五入后的余弦 × 系数。 */
export function scoreFromCosineSimilarity(
  similarity: number,
  scale = HYBRID_SEMANTIC_SCORE_SCALE
): number {
  return Math.round(similarity * scale)
}

/**
 * 词面领先者保护：关键词 Top1 相对次名分差够大时，禁止融合结果把它挤出首位。
 * 避免「单共享词 + 强语义近邻」压过「多词附注 / 强词面」锚点。
 */
export const HYBRID_KEYWORD_LEADER_MARGIN = 18

/** 领先者至少达到 Top Pick 词面门槛才启用保护。 */
export const HYBRID_KEYWORD_LEADER_MIN_SCORE = 18

/**
 * 语义近邻位次保护（AG-OPT-03 Batch 3C）：
 * 等权 RRF 下长词面池常把语义 Top 压出首屏；对语义序 Top-N 保证融合位次不差于其语义名次。
 * 通用通道机制，非内容灰名单；不放宽佐证门 / minScore。
 */
export const HYBRID_SEMANTIC_LIFT_TOP_N = 5

export function preferKeywordLeaderInHybridFusion<T extends { id: string; score: number }>(
  fusedOrdered: readonly T[],
  keywordOrdered: readonly T[],
  options?: { margin?: number; minLeaderScore?: number }
): T[] {
  if (fusedOrdered.length === 0 || keywordOrdered.length === 0) {
    return [...fusedOrdered]
  }

  const margin = options?.margin ?? HYBRID_KEYWORD_LEADER_MARGIN
  const minLeaderScore = options?.minLeaderScore ?? HYBRID_KEYWORD_LEADER_MIN_SCORE
  const leader = keywordOrdered[0]!
  const runnerUp = keywordOrdered[1]
  const leadMargin = runnerUp ? leader.score - runnerUp.score : leader.score

  if (leader.score < minLeaderScore || leadMargin < margin) {
    return [...fusedOrdered]
  }

  const leaderIndex = fusedOrdered.findIndex(entry => entry.id === leader.id)
  if (leaderIndex <= 0) {
    return [...fusedOrdered]
  }

  const next = [...fusedOrdered]
  const [moved] = next.splice(leaderIndex, 1)
  if (!moved) {
    return [...fusedOrdered]
  }
  const head = next[0]
  const guarded = {
    ...moved,
    score: head ? Math.max(moved.score, head.score + 1) : moved.score
  }
  return [guarded, ...next]
}

/**
 * 语义 Top-N 位次抬升：若融合序差于语义名次，则插回语义名次对应位。
 * `reservedHeadId`：词面领先者已占首位时，语义抬升不得把它挤出 index 0。
 */
export function liftSemanticTopInHybridFusion<T extends { id: string; score: number }>(
  fusedOrdered: readonly T[],
  semanticOrdered: readonly T[],
  options?: { topN?: number; reservedHeadId?: string }
): T[] {
  const topN = options?.topN ?? HYBRID_SEMANTIC_LIFT_TOP_N
  if (fusedOrdered.length === 0 || semanticOrdered.length === 0 || topN <= 0) {
    return [...fusedOrdered]
  }

  const next = [...fusedOrdered]
  const reservedHeadId = options?.reservedHeadId
  const limit = Math.min(topN, semanticOrdered.length)

  for (let semIdx = 0; semIdx < limit; semIdx += 1) {
    const target = semanticOrdered[semIdx]
    if (!target) continue
    const fusedIdx = next.findIndex(entry => entry.id === target.id)
    if (fusedIdx < 0) continue

    let dest = semIdx
    if (
      dest === 0 &&
      reservedHeadId &&
      next[0]?.id === reservedHeadId &&
      target.id !== reservedHeadId
    ) {
      dest = 1
    }
    if (fusedIdx <= dest) continue

    const [moved] = next.splice(fusedIdx, 1)
    if (!moved) continue
    next.splice(dest, 0, moved)

    const below = next[dest + 1]
    const above = dest > 0 ? next[dest - 1] : undefined
    let score = moved.score
    if (below) {
      score = Math.max(score, below.score + 1)
    }
    if (above && score >= above.score) {
      // 夹在上下之间：不越过上位，保持非增序供后续稳定排序
      score = Math.min(score, above.score)
    }
    next[dest] = { ...moved, score }
  }

  return next
}

/** 是否满足词面领先者保护门槛（供 fuse 端决定 reservedHead）。 */
export function isKeywordLeaderProtected(
  keywordOrdered: readonly { id: string; score: number }[],
  options?: { margin?: number; minLeaderScore?: number }
): string | null {
  if (keywordOrdered.length === 0) return null
  const margin = options?.margin ?? HYBRID_KEYWORD_LEADER_MARGIN
  const minLeaderScore = options?.minLeaderScore ?? HYBRID_KEYWORD_LEADER_MIN_SCORE
  const leader = keywordOrdered[0]!
  const runnerUp = keywordOrdered[1]
  const leadMargin = runnerUp ? leader.score - runnerUp.score : leader.score
  if (leader.score < minLeaderScore || leadMargin < margin) return null
  return leader.id
}

/**
 * 容量线索集：Recall 500 + P0 回响 200。
 * 计划由 seed 单独派生（跨阶梯同文本/同结构）；绑定时再解析各阶梯 targetId。
 * Ground truth 仅在本结构，禁止写入 MemoryItem 可见层。
 */

import type { MemoryItem } from '@/core/memory/memory-item'

import {
  CAPACITY_CLUE_QUOTA,
  CAPACITY_ECHO_QUOTA,
  CAPACITY_HARD_NEGATIVE_MIN_RATIO,
  CAPACITY_SEED
} from './constants'
import type { CapacityCorpus, CapacityHiddenItemMeta } from './corpus-generate'
import { sha256Hex } from './hash'
import { capacityRng } from './prng'
import {
  CAPACITY_ALL_CLUSTERS,
  CAPACITY_TOP5_CLUSTERS,
  clusterById,
  type CapacityCluster
} from './topic-clusters'

export type CapacityClueStratum =
  | 'exact' // 精确
  | 'semi_vague' // 半模糊
  | 'vague_associative' // 模糊联想
  | 'false_memory' // 错误记忆
  | 'negative' // 负例

export type CapacityRecallClue = {
  id: string
  stratum: CapacityClueStratum
  clue: string
  /** 正例 / 错误记忆源目标；负例为 null */
  targetId: string | null
  clusterId: string
  embeddingAnchor: string
  /** 负例是否同簇硬负 */
  hardNegative: boolean
  /** 绑定用：簇内序位（跨阶梯稳定） */
  clusterOrdinal: number
}

export type CapacityEchoCase = {
  id: string
  kind: 'anchored' | 'novel'
  selectedText: string
  expectedEchoId: string | null
  clusterId: string | null
  clusterOrdinal: number
}

export type CapacityCluePlan = {
  seed: number
  recall: Omit<CapacityRecallClue, 'targetId'>[]
  echo: Omit<CapacityEchoCase, 'expectedEchoId'>[]
  hash: string
}

export type CapacityClueSet = {
  seed: number
  ladderId: CapacityCorpus['ladderId']
  planHash: string
  recall: CapacityRecallClue[]
  echo: CapacityEchoCase[]
  /** 绑定后哈希（含 targetId；阶梯间可不同） */
  hash: string
}

function abstractClueText(
  stratum: CapacityClueStratum,
  cluster: CapacityCluster,
  aspect: string,
  lang: 'en' | 'zh',
  ordinal: number
): string {
  if (stratum === 'exact') {
    return lang === 'zh'
      ? `${cluster.zhLabel}：${aspect}（序 ${ordinal}）`
      : `${cluster.enLabel}: ${aspect} (ord ${ordinal})`
  }
  if (stratum === 'semi_vague') {
    const tok =
      lang === 'zh'
        ? cluster.zhTokens[ordinal % cluster.zhTokens.length]!
        : cluster.enTokens[ordinal % cluster.enTokens.length]!
    return lang === 'zh'
      ? `之前存的关于${tok}的那篇`
      : `that ${tok} note I saved about ${cluster.enLabel}`
  }
  if (stratum === 'vague_associative') {
    return lang === 'zh'
      ? `跟${cluster.zhLabel}有关的东西，不太记得标题`
      : `something related to ${cluster.enLabel}, fuzzy memory`
  }
  return lang === 'zh'
    ? `${cluster.zhLabel}里那个其实不存在的 ${aspect}-错记版`
    : `${cluster.enLabel} piece about ${aspect} (misremembered detail)`
}

/**
 * 仅由 seed 派生的冻结线索计划（跨阶梯复用）。
 */
export function generateCapacityCluePlan(seed: number = CAPACITY_SEED): CapacityCluePlan {
  const rng = capacityRng(seed, 'clue-plan-v1')
  const recall: CapacityCluePlan['recall'] = []
  const quotas: { stratum: CapacityClueStratum; n: number }[] = [
    { stratum: 'exact', n: CAPACITY_CLUE_QUOTA.exact },
    { stratum: 'semi_vague', n: CAPACITY_CLUE_QUOTA.semiVague },
    { stratum: 'vague_associative', n: CAPACITY_CLUE_QUOTA.vagueAssociative },
    { stratum: 'false_memory', n: CAPACITY_CLUE_QUOTA.falseMemory },
    { stratum: 'negative', n: CAPACITY_CLUE_QUOTA.negative }
  ]

  let clueSeq = 0
  for (const q of quotas) {
    if (q.stratum === 'negative') {
      const hardNeed = Math.ceil(q.n * CAPACITY_HARD_NEGATIVE_MIN_RATIO)
      for (let i = 0; i < q.n; i += 1) {
        const hard = i < hardNeed
        const cluster = CAPACITY_ALL_CLUSTERS[rng.nextInt(CAPACITY_ALL_CLUSTERS.length)]!
        const phantomAspect = `missing-${i}-${rng.nextInt(9999)}`
        const clue = hard
          ? `the ${cluster.enLabel} article about ${phantomAspect} that is not in vault`
          : `completely unrelated kayak mangrove ${phantomAspect}`
        recall.push({
          id: `cap-clue-${String(clueSeq++).padStart(4, '0')}`,
          stratum: 'negative',
          clue,
          clusterId: hard ? cluster.id : 'none',
          embeddingAnchor: hard
            ? `${cluster.embedAnchor}::${phantomAspect}`
            : `capacity-orthogonal::${phantomAspect}`,
          hardNegative: hard,
          clusterOrdinal: i
        })
      }
      continue
    }

    for (let i = 0; i < q.n; i += 1) {
      // 正例优先落在 Top5，制造语义拥挤压力
      const cluster =
        rng.next() < 0.7
          ? CAPACITY_TOP5_CLUSTERS[rng.nextInt(CAPACITY_TOP5_CLUSTERS.length)]!
          : CAPACITY_ALL_CLUSTERS[rng.nextInt(CAPACITY_ALL_CLUSTERS.length)]!
      const aspect = `aspect-${i % 8}-${cluster.enTokens[i % cluster.enTokens.length]!}`
      const lang: 'en' | 'zh' = rng.next() < 0.75 ? 'en' : 'zh'
      const ordinal = i
      recall.push({
        id: `cap-clue-${String(clueSeq++).padStart(4, '0')}`,
        stratum: q.stratum,
        clue: abstractClueText(q.stratum, cluster, aspect, lang, ordinal),
        clusterId: cluster.id,
        embeddingAnchor: `${cluster.embedAnchor}::${aspect}`,
        hardNegative: false,
        clusterOrdinal: ordinal
      })
    }
  }

  const echo: CapacityCluePlan['echo'] = []
  for (let i = 0; i < CAPACITY_ECHO_QUOTA.anchored; i += 1) {
    const cluster = CAPACITY_TOP5_CLUSTERS[i % CAPACITY_TOP5_CLUSTERS.length]!
    const tok = cluster.enTokens[i % cluster.enTokens.length]!
    echo.push({
      id: `cap-echo-a-${String(i).padStart(3, '0')}`,
      kind: 'anchored',
      selectedText: `New save related to ${cluster.enLabel} and ${tok} working notes focus aspect-${i % 8}`,
      clusterId: cluster.id,
      clusterOrdinal: i
    })
  }
  for (let i = 0; i < CAPACITY_ECHO_QUOTA.novel; i += 1) {
    echo.push({
      id: `cap-echo-n-${String(i).padStart(3, '0')}`,
      kind: 'novel',
      selectedText: `Brand new theme ${i}: deep sea kelp fermentation diary unrelated-${1000 + i}`,
      clusterId: null,
      clusterOrdinal: i
    })
  }

  const hash = sha256Hex([
    `seed=${seed}`,
    ...recall.map(
      c =>
        `${c.id}|${c.stratum}|${c.clusterId}|${c.hardNegative}|${c.clusterOrdinal}|${c.clue}|${c.embeddingAnchor}`
    ),
    ...echo.map(e => `${e.id}|${e.kind}|${e.clusterId ?? ''}|${e.clusterOrdinal}|${e.selectedText}`)
  ])

  return { seed, recall, echo, hash }
}

function resolveTargetId(
  hidden: readonly CapacityHiddenItemMeta[],
  clusterId: string,
  ordinal: number,
  preferExcerpt: boolean
): string | null {
  const pool = hidden.filter(h => {
    if (h.clusterId !== clusterId) return false
    if (preferExcerpt && h.kind !== 'text_excerpt') return false
    return h.ageDays > 7
  })
  const fallback = hidden.filter(h => h.clusterId === clusterId && h.ageDays > 7)
  const use = pool.length > 0 ? pool : fallback
  if (use.length === 0) return null
  return use[ordinal % use.length]!.itemId
}

/**
 * 将冻结计划绑到某阶梯语料（解析 targetId / expectedEchoId）。
 */
export function bindCapacityClueSet(
  plan: CapacityCluePlan,
  corpus: CapacityCorpus
): CapacityClueSet {
  const byId = new Map(corpus.items.map(it => [it.id, it]))
  const hiddenById = new Map(corpus.hidden.map(h => [h.itemId, h]))
  const recall: CapacityRecallClue[] = plan.recall.map(c => {
    if (c.stratum === 'negative') {
      return { ...c, targetId: null }
    }
    const targetId = resolveTargetId(corpus.hidden, c.clusterId, c.clusterOrdinal, false)
    // exact：拼条目标题增强词面；embeddingAnchor 改绑目标 aspect，保证 fake 余弦对齐
    let clue = c.clue
    let embeddingAnchor = c.embeddingAnchor
    if (targetId) {
      const meta = hiddenById.get(targetId)
      if (meta) embeddingAnchor = meta.embeddingAnchor
      if (c.stratum === 'exact') {
        const item = byId.get(targetId)
        const title = item?.clues.title
        if (title) clue = `${c.clue} :: ${title}`
      }
    }
    return { ...c, clue, targetId, embeddingAnchor }
  })

  const echo: CapacityEchoCase[] = plan.echo.map(e => {
    if (e.kind === 'novel' || !e.clusterId) {
      return { ...e, expectedEchoId: null }
    }
    const expectedEchoId = resolveTargetId(corpus.hidden, e.clusterId, e.clusterOrdinal, true)
    let selectedText = e.selectedText
    if (expectedEchoId) {
      const item = byId.get(expectedEchoId)
      if (item?.type === 'text_excerpt') {
        selectedText = `New save related to: ${item.payload.selectedText.slice(0, 160)}`
      }
    }
    return { ...e, selectedText, expectedEchoId }
  })

  const hash = sha256Hex([
    plan.hash,
    `ladder=${corpus.ladderId}`,
    ...recall.map(c => `${c.id}|${c.targetId ?? ''}|${c.clue}`),
    ...echo.map(e => `${e.id}|${e.expectedEchoId ?? ''}|${e.selectedText}`)
  ])

  return {
    seed: plan.seed,
    ladderId: corpus.ladderId,
    planHash: plan.hash,
    recall,
    echo,
    hash
  }
}

/** 便捷：plan + bind。 */
export function generateCapacityClueSet(corpus: CapacityCorpus): CapacityClueSet {
  return bindCapacityClueSet(generateCapacityCluePlan(corpus.seed), corpus)
}

export function assertClueSetQuotas(set: CapacityClueSet): void {
  const counts: Record<CapacityClueStratum, number> = {
    exact: 0,
    semi_vague: 0,
    vague_associative: 0,
    false_memory: 0,
    negative: 0
  }
  for (const c of set.recall) counts[c.stratum] += 1
  if (counts.exact !== CAPACITY_CLUE_QUOTA.exact) throw new Error('exact quota')
  if (counts.semi_vague !== CAPACITY_CLUE_QUOTA.semiVague) throw new Error('semi quota')
  if (counts.vague_associative !== CAPACITY_CLUE_QUOTA.vagueAssociative) {
    throw new Error('vague quota')
  }
  if (counts.false_memory !== CAPACITY_CLUE_QUOTA.falseMemory) throw new Error('fm quota')
  if (counts.negative !== CAPACITY_CLUE_QUOTA.negative) throw new Error('neg quota')
  const hard = set.recall.filter(c => c.stratum === 'negative' && c.hardNegative).length
  if (hard / CAPACITY_CLUE_QUOTA.negative < CAPACITY_HARD_NEGATIVE_MIN_RATIO - 1e-9) {
    throw new Error('hard negative ratio')
  }
  if (set.echo.filter(e => e.kind === 'anchored').length !== CAPACITY_ECHO_QUOTA.anchored) {
    throw new Error('echo anchored')
  }
  if (set.echo.filter(e => e.kind === 'novel').length !== CAPACITY_ECHO_QUOTA.novel) {
    throw new Error('echo novel')
  }
}

/** 正例绑定失败数（阶梯过小可能发生）。 */
export function countUnboundPositiveTargets(set: CapacityClueSet): number {
  return set.recall.filter(c => c.stratum !== 'negative' && !c.targetId).length
}

export const CAPACITY_CLUE_SEED = CAPACITY_SEED

// 保留 clusterById 引用供调试
void clusterById

/**
 * 容量合成语料生成器（确定性 seed）。
 * Ground truth / 簇 id / nearDup 元数据仅进 hidden 层，不进 MemoryItem 可见检索字段冒充。
 * 合成数据只作机制证据，≠ 真实用户分布。
 */

import {
  createBookmarkMemoryItem,
  createTextExcerptMemoryItem
} from '@/core/memory/create-memory-item'
import type { MemoryItem } from '@/core/memory/memory-item'

import {
  CAPACITY_BOOKMARK_DAY0_PULSE_RATE,
  CAPACITY_EMBEDDING_DIM,
  CAPACITY_EMBEDDING_MODEL,
  CAPACITY_EXCERPT_LEN,
  CAPACITY_LANG_SHARE,
  CAPACITY_LADDER,
  CAPACITY_MIN_OLD_RATIO,
  CAPACITY_NEAR_DUP_RATE,
  CAPACITY_NOTE_RATE,
  CAPACITY_NOW_MS,
  CAPACITY_OWNER_ID,
  CAPACITY_PROFILE_ID,
  CAPACITY_SEED,
  CAPACITY_SIMILAR_TITLE_DIFF_URL_RATE,
  CAPACITY_SPAN_DAYS,
  type CapacityLadderId
} from './constants'
import { capacityItemEmbedding } from './embeddings'
import { sha256Hex } from './hash'
import { capacityLog } from './progress'
import { capacityRng, sampleLogNormal, uuidFromSeed, zipfPick } from './prng'
import {
  assignClusterForIndex,
  type CapacityCluster,
  CAPACITY_ALL_CLUSTERS
} from './topic-clusters'

export type CapacityLang = 'en' | 'zh' | 'mixed'

export type CapacityHiddenItemMeta = {
  itemId: string
  clusterId: string
  lang: CapacityLang
  aspect: string
  embeddingAnchor: string
  nearDupOf: string | null
  nearDupKind: 'none' | 'paraphrase' | 'same_url_multi_excerpt' | 'similar_title_diff_url'
  ageDays: number
  kind: 'bookmark' | 'text_excerpt'
}

export type CapacityCorpus = {
  ladderId: CapacityLadderId
  seed: number
  nowMs: number
  items: MemoryItem[]
  hidden: CapacityHiddenItemMeta[]
  /** 可见层内容哈希（不含 embedding 全量，含指纹） */
  contentHash: string
  stats: {
    excerptCount: number
    bookmarkCount: number
    nearDupRate: number
    oldRatio: number
    langShares: Record<CapacityLang, number>
    clusterBucketShares: Record<string, number>
  }
}

const MU = Math.log(CAPACITY_EXCERPT_LEN.p50)
const SIGMA =
  (Math.log(CAPACITY_EXCERPT_LEN.p90) - Math.log(CAPACITY_EXCERPT_LEN.p50)) / 1.28155156554

function pickLang(rng: ReturnType<typeof capacityRng>): CapacityLang {
  const r = rng.next()
  if (r < CAPACITY_LANG_SHARE.en) return 'en'
  if (r < CAPACITY_LANG_SHARE.en + CAPACITY_LANG_SHARE.zh) return 'zh'
  return 'mixed'
}

function daysAgoForItem(
  rng: ReturnType<typeof capacityRng>,
  kind: 'bookmark' | 'text_excerpt',
  index: number,
  total: number
): number {
  // 书签 60% Day-0 脉冲：注入时带 1–5 年旧时间戳（相对 NOW）
  if (kind === 'bookmark' && rng.next() < CAPACITY_BOOKMARK_DAY0_PULSE_RATE) {
    const years = 1 + rng.nextInt(5)
    return Math.min(CAPACITY_SPAN_DAYS, Math.floor(years * 365 * (0.7 + rng.next() * 0.3)))
  }
  // 摘录稳态日增：按 index 比例铺满跨度，再加噪声
  const base = Math.floor((index / Math.max(1, total - 1)) * CAPACITY_SPAN_DAYS)
  const jitter = rng.nextInt(14) - 7
  return Math.min(CAPACITY_SPAN_DAYS, Math.max(0, base + jitter))
}

function padText(base: string, targetLen: number, filler: string): string {
  if (base.length >= targetLen) return base.slice(0, targetLen)
  const parts = [base]
  while (parts.join(' ').length < targetLen) {
    parts.push(filler)
  }
  return parts.join(' ').slice(0, targetLen)
}

function buildTitle(
  cluster: CapacityCluster,
  lang: CapacityLang,
  aspect: string,
  rng: ReturnType<typeof capacityRng>
): string {
  const enTok = rng.pick(cluster.enTokens)
  const zhTok = rng.pick(cluster.zhTokens)
  if (lang === 'en') return `${cluster.enLabel}: ${aspect} (${enTok})`
  if (lang === 'zh') return `${cluster.zhLabel}：${aspect}（${zhTok}）`
  return `${cluster.enLabel} / ${cluster.zhLabel} — ${aspect} · ${enTok}`
}

function buildExcerptBody(
  cluster: CapacityCluster,
  lang: CapacityLang,
  aspect: string,
  targetLen: number,
  rng: ReturnType<typeof capacityRng>
): string {
  const enTok = rng.pick(cluster.enTokens)
  const zhTok = rng.pick(cluster.zhTokens)
  const enCore = `Working notes on ${cluster.enLabel}. Focus: ${aspect}. Keywords: ${enTok}. ${cluster.embedAnchor}.`
  const zhCore = `关于${cluster.zhLabel}的工作笔记。焦点：${aspect}。关键词：${zhTok}。锚点 ${cluster.embedAnchor}。`
  if (lang === 'en') {
    return padText(enCore, targetLen, ` Detail on ${enTok} and ${aspect}.`)
  }
  if (lang === 'zh') {
    return padText(zhCore, targetLen, `补充说明：${zhTok}与${aspect}的实践细节。`)
  }
  return padText(`${enCore} ${zhCore}`, targetLen, ` Mixed note ${enTok}/${zhTok}.`)
}

function buildNote(
  cluster: CapacityCluster,
  lang: CapacityLang,
  rng: ReturnType<typeof capacityRng>
): string {
  if (lang === 'zh') return `以后找：${cluster.zhLabel}·${rng.pick(cluster.zhTokens)}`
  if (lang === 'en') return `look up later: ${cluster.enLabel} / ${rng.pick(cluster.enTokens)}`
  return `以后找 / later: ${cluster.zhLabel} · ${rng.pick(cluster.enTokens)}`
}

function isoDaysAgo(days: number): string {
  return new Date(CAPACITY_NOW_MS - days * 86400000).toISOString()
}

/**
 * 生成指定阶梯语料。同 seed + ladderId → 逐字段一致。
 */
export function generateCapacityCorpus(input: {
  ladderId: CapacityLadderId
  seed?: number
  /** 测试用：跳过 embedding 注入（仅结构断言） */
  skipEmbeddings?: boolean
}): CapacityCorpus {
  const seed = input.seed ?? CAPACITY_SEED
  const ladder = CAPACITY_LADDER[input.ladderId]
  const total = ladder.excerpts + ladder.bookmarks
  const clusterRng = capacityRng(seed, 'cluster-assign', input.ladderId)
  const items: MemoryItem[] = []
  const hidden: CapacityHiddenItemMeta[] = []

  // 预分配簇（按份额切段 + 桶内 Zipf）
  const plannedClusters: CapacityCluster[] = []
  for (let i = 0; i < total; i += 1) {
    plannedClusters.push(assignClusterForIndex(i, total, list => zipfPick(clusterRng, list, 1)))
  }

  // 近重复计划：约 12.5% 指向同簇更早条目
  const nearDupTargets = new Map<
    number,
    { src: number; kind: CapacityHiddenItemMeta['nearDupKind'] }
  >()
  const nearDupRng = capacityRng(seed, 'near-dup', input.ladderId)
  const nearDupBudget = Math.floor(total * CAPACITY_NEAR_DUP_RATE)
  let nearDupMade = 0
  while (nearDupMade < nearDupBudget) {
    const dst = 1 + nearDupRng.nextInt(total - 1)
    if (nearDupTargets.has(dst)) continue
    const src = nearDupRng.nextInt(dst)
    if (plannedClusters[src]!.id !== plannedClusters[dst]!.id) continue
    const kindRoll = nearDupRng.next()
    const kind: CapacityHiddenItemMeta['nearDupKind'] =
      kindRoll < 0.45
        ? 'paraphrase'
        : kindRoll < 0.75
          ? 'same_url_multi_excerpt'
          : 'similar_title_diff_url'
    nearDupTargets.set(dst, { src, kind })
    nearDupMade += 1
  }

  // 先生成书签再摘录：索引 0..bookmarks-1 书签，其余摘录（稳定）
  const bookmarkCount = ladder.bookmarks
  const similarTitleBudget = Math.floor(bookmarkCount * CAPACITY_SIMILAR_TITLE_DIFF_URL_RATE)
  let similarTitleMade = 0

  for (let i = 0; i < total; i += 1) {
    if ((i + 1) % 2000 === 0 || i + 1 === total) {
      capacityLog('语料条目进度', {
        ladderId: input.ladderId,
        done: i + 1,
        total,
        withEmb: !input.skipEmbeddings
      })
    }
    const kind: 'bookmark' | 'text_excerpt' = i < bookmarkCount ? 'bookmark' : 'text_excerpt'
    const itemRng = capacityRng(seed, 'item', input.ladderId, i)
    const cluster = plannedClusters[i]!
    const lang = pickLang(itemRng)
    const aspect = `aspect-${itemRng.nextInt(8)}-${cluster.enTokens[itemRng.nextInt(cluster.enTokens.length)]}`
    let ageDays = daysAgoForItem(itemRng, kind, i, total)
    // 强制 ≥85% 年龄 >7：对年轻条目按需抬到 8+（保留少量新物）
    // 先生成完再二次校正，见下

    const dup = nearDupTargets.get(i)
    let nearDupOf: string | null = null
    let nearDupKind: CapacityHiddenItemMeta['nearDupKind'] = 'none'
    let title = buildTitle(cluster, lang, aspect, itemRng)
    let urlHost = `https://cap-${cluster.id}.example`
    let urlPath = `/yiveno-cap/${input.ladderId}/${i}`
    let selectedText =
      kind === 'text_excerpt'
        ? buildExcerptBody(
            cluster,
            lang,
            aspect,
            Math.max(
              40,
              Math.min(CAPACITY_EXCERPT_LEN.p99, Math.round(sampleLogNormal(itemRng, MU, SIGMA)))
            ),
            itemRng
          )
        : null

    if (dup) {
      const srcMeta = hidden[dup.src]
      const srcItem = items[dup.src]
      if (srcMeta && srcItem) {
        nearDupOf = srcMeta.itemId
        nearDupKind = dup.kind
        ageDays = Math.max(ageDays, srcMeta.ageDays)
        if (dup.kind === 'paraphrase' && srcItem.type === 'text_excerpt') {
          selectedText = `${srcItem.payload.selectedText} (rewritten ${i})`
          title = `${srcItem.clues.title ?? title} · rewrite`
        } else if (dup.kind === 'same_url_multi_excerpt' && srcItem.type === 'text_excerpt') {
          urlPath = new URL(srcItem.payload.sourceUrl ?? `${urlHost}${urlPath}`).pathname
          urlHost = new URL(srcItem.payload.sourceUrl ?? urlHost).origin
          selectedText = buildExcerptBody(cluster, lang, `${aspect}-seg`, 280, itemRng)
        } else if (dup.kind === 'similar_title_diff_url') {
          title = `${srcItem.clues.title ?? title}`
          urlPath = `/yiveno-cap/${input.ladderId}/alt-${i}`
          if (kind === 'bookmark') similarTitleMade += 1
        }
      }
    } else if (
      kind === 'bookmark' &&
      similarTitleMade < similarTitleBudget &&
      i > 0 &&
      itemRng.next() < 0.02
    ) {
      const src = items[itemRng.nextInt(i)]!
      title = `${src.clues.title ?? title}`
      urlPath = `/yiveno-cap/${input.ladderId}/sim-${i}`
      nearDupKind = 'similar_title_diff_url'
      nearDupOf = src.id
      similarTitleMade += 1
    }

    const at = isoDaysAgo(ageDays)
    const itemId = uuidFromSeed(`cap:${seed}:${input.ladderId}:${i}`)
    const embeddingAnchor = `${cluster.embedAnchor}::${aspect}`
    const embedding = input.skipEmbeddings
      ? undefined
      : capacityItemEmbedding(cluster.embedAnchor, aspect)
    const note = itemRng.next() < CAPACITY_NOTE_RATE ? buildNote(cluster, lang, itemRng) : undefined

    let item: MemoryItem
    if (kind === 'bookmark') {
      const raw = createBookmarkMemoryItem({
        ownerId: CAPACITY_OWNER_ID,
        sourceLocalProfileId: CAPACITY_PROFILE_ID,
        payload: {
          url: `${urlHost}${urlPath}`,
          title,
          chromeCreatedAt: at
        },
        clues: {
          title,
          ...(note ? { note } : {}),
          ...(embedding
            ? {
                embedding,
                embeddingModel: CAPACITY_EMBEDDING_MODEL,
                embeddingDim: CAPACITY_EMBEDDING_DIM
              }
            : {})
        },
        now: () => at
      })
      item = { ...raw, id: itemId, createdAt: at, updatedAt: at }
    } else {
      const body = selectedText ?? buildExcerptBody(cluster, lang, aspect, 200, itemRng)
      const raw = createTextExcerptMemoryItem({
        ownerId: CAPACITY_OWNER_ID,
        sourceLocalProfileId: CAPACITY_PROFILE_ID,
        payload: {
          selectedText: body,
          pageTitle: title,
          sourceUrl: `${urlHost}${urlPath}`,
          origin: 'user'
        },
        clues: {
          title,
          textExcerpt: body,
          ...(note ? { note } : {}),
          ...(embedding
            ? {
                embedding,
                embeddingModel: CAPACITY_EMBEDDING_MODEL,
                embeddingDim: CAPACITY_EMBEDDING_DIM
              }
            : {})
        },
        now: () => at
      })
      item = { ...raw, id: itemId, createdAt: at, updatedAt: at }
    }

    items.push(item)
    hidden.push({
      itemId,
      clusterId: cluster.id,
      lang,
      aspect,
      embeddingAnchor,
      nearDupOf,
      nearDupKind,
      ageDays,
      kind
    })
  }

  // 校正年龄：若 oldRatio < 0.85，把最年轻的一批抬到 8–30 天
  let oldCount = hidden.filter(h => h.ageDays > 7).length
  if (oldCount / total < CAPACITY_MIN_OLD_RATIO) {
    const need = Math.ceil(CAPACITY_MIN_OLD_RATIO * total) - oldCount
    const youngIdx = hidden
      .map((h, idx) => ({ idx, age: h.ageDays }))
      .filter(row => row.age <= 7)
      .sort((a, b) => a.age - b.age)
    const bumpRng = capacityRng(seed, 'age-bump', input.ladderId)
    for (let k = 0; k < need && k < youngIdx.length; k += 1) {
      const idx = youngIdx[k]!.idx
      const newAge = 8 + bumpRng.nextInt(23)
      hidden[idx]!.ageDays = newAge
      const at = isoDaysAgo(newAge)
      const prev = items[idx]!
      items[idx] = { ...prev, createdAt: at, updatedAt: at }
      oldCount += 1
    }
  }

  const langShares: Record<CapacityLang, number> = { en: 0, zh: 0, mixed: 0 }
  const bucketShares: Record<string, number> = { top5: 0, mid15: 0, longTail: 0 }
  for (const h of hidden) {
    langShares[h.lang] += 1
    const bucket = CAPACITY_ALL_CLUSTERS.find(c => c.id === h.clusterId)?.bucket ?? 'longTail'
    bucketShares[bucket] = (bucketShares[bucket] ?? 0) + 1
  }
  for (const key of Object.keys(langShares) as CapacityLang[]) {
    langShares[key] = langShares[key]! / total
  }
  for (const key of Object.keys(bucketShares)) {
    bucketShares[key] = bucketShares[key]! / total
  }

  // 内容哈希不含向量全量（向量由 cluster+aspect 确定性派生）；同 seed 有/无 skipEmbeddings 哈希一致
  const contentHash = sha256Hex(
    hidden.map(h => {
      const item = items.find(it => it.id === h.itemId)!
      const text =
        item.type === 'text_excerpt' ? item.payload.selectedText : (item.clues.title ?? '')
      return [
        h.itemId,
        h.kind,
        h.clusterId,
        h.lang,
        h.aspect,
        h.embeddingAnchor,
        h.ageDays,
        h.nearDupKind,
        h.nearDupOf ?? '',
        item.clues.title ?? '',
        text.slice(0, 120)
      ].join('|')
    })
  )

  return {
    ladderId: input.ladderId,
    seed,
    nowMs: CAPACITY_NOW_MS,
    items,
    hidden,
    contentHash,
    stats: {
      excerptCount: ladder.excerpts,
      bookmarkCount: ladder.bookmarks,
      nearDupRate: hidden.filter(h => h.nearDupKind !== 'none').length / total,
      oldRatio: hidden.filter(h => h.ageDays > 7).length / total,
      langShares,
      clusterBucketShares: bucketShares
    }
  }
}

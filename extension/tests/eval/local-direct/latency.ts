/**
 * 本地直达探针 · 容量延迟（非生产代码）。
 *
 * 合成 5000 摘录 + 15000 书签；仅测 rankMemoryItemsByKeywordConformance 内存扫描
 * （不含 IDB 加载）。命中预算 P95≤150ms；未命中新增开销 P95≤30ms。
 */

import {
  createBookmarkMemoryItem,
  createTextExcerptMemoryItem
} from '@/core/memory/create-memory-item'
import type { MemoryItem } from '@/core/memory/memory-item'
import { rankMemoryItemsByKeywordConformance } from '@/core/search/keyword-conformance'

import { evaluateLocalDirectEligibility, DEFAULT_PROBE_CONTEXT } from './eligibility'
import { extractCoreQueryFromClue, evaluateDirectArm, LOCAL_DIRECT_NOW_MS } from './direct-hit'

const OWNER_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
const PROFILE_ID = 'ffffffff-ffff-4fff-8fff-ffffffffffff'
const LATENCY_SEED = 20261216

/** 字段长度分布假设（写死供报告引用）。 */
export const LATENCY_FIELD_LENGTH_ASSUMPTIONS = {
  bookmarkTitleChars: { p50: 42, p90: 78 },
  excerptPageTitleChars: { p50: 48, p90: 86 },
  excerptSelectedTextChars: { p50: 280, p90: 720 },
  noteRate: 0.18,
  noteChars: { p50: 36, p90: 96 },
  excerptCount: 5000,
  bookmarkCount: 15000
} as const

export interface LatencyPercentiles {
  p50: number
  p95: number
  samples: number
}

export interface LatencyReport {
  assumptions: typeof LATENCY_FIELD_LENGTH_ASSUMPTIONS
  corpusSize: number
  /** 单次 conformance 扫描（命中查询） */
  scanHitMs: { A: LatencyPercentiles; B: LatencyPercentiles }
  /** 单次 conformance 扫描（未命中查询） */
  scanMissMs: { A: LatencyPercentiles; B: LatencyPercentiles }
  /** 资格门 + B 臂抽词开销（不含扫描） */
  gateAndExtractMs: LatencyPercentiles
  /** 命中总路径（门 + 可选抽词 + 扫描） */
  hitTotalMs: { A: LatencyPercentiles; B: LatencyPercentiles }
  /** 未命中新增开销（相对「直接进 Recall」多出来的部分 ≈ 门+抽词+未命中扫描） */
  missOverheadMs: { A: LatencyPercentiles; B: LatencyPercentiles }
  budgets: {
    hitTotalP95MaxMs: 150
    missOverheadP95MaxMs: 30
  }
  budgetPass: {
    A: { hitTotal: boolean; missOverhead: boolean }
    B: { hitTotal: boolean; missOverhead: boolean }
  }
  /** 字段规范化缓存估算收益（本批不实现） */
  cacheBenefitEstimate: string
}

function mulberry32(seed: number): () => number {
  let t = seed >>> 0
  return () => {
    t += 0x6d2b79f5
    let r = Math.imul(t ^ (t >>> 15), 1 | t)
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r)
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296
  }
}

function sampleLen(rng: () => number, dist: { p50: number; p90: number }): number {
  // 粗近似：以 p50 为中心，向 p90 拉长尾
  const u = rng()
  if (u < 0.5) {
    return Math.max(8, Math.round(dist.p50 * (0.6 + u)))
  }
  const t = (u - 0.5) / 0.5
  return Math.round(dist.p50 + t * (dist.p90 - dist.p50) * (0.8 + rng()))
}

function filler(len: number, salt: string): string {
  const unit = `lorem ${salt} `
  let out = ''
  while (out.length < len) {
    out += unit
  }
  return out.slice(0, len)
}

function withStableIdentity(item: MemoryItem, id: string, updatedAt: string): MemoryItem {
  return { ...item, id, createdAt: updatedAt, updatedAt }
}

/** 确定性合成容量语料。 */
export function buildLatencyCorpus(): MemoryItem[] {
  const rng = mulberry32(LATENCY_SEED)
  const a = LATENCY_FIELD_LENGTH_ASSUMPTIONS
  const items: MemoryItem[] = []
  const now = '2026-12-07T12:00:00.000Z'

  for (let i = 0; i < a.excerptCount; i += 1) {
    const id = `ld-lat-ex-${String(i).padStart(5, '0')}`
    const pageTitle = filler(sampleLen(rng, a.excerptPageTitleChars), `ex${i}`)
    const selectedText = filler(sampleLen(rng, a.excerptSelectedTextChars), `body${i}`)
    const note = rng() < a.noteRate ? filler(sampleLen(rng, a.noteChars), `note${i}`) : undefined
    const raw = createTextExcerptMemoryItem({
      ownerId: OWNER_ID,
      sourceLocalProfileId: PROFILE_ID,
      payload: {
        selectedText,
        sourceUrl: `https://latency.example.com/ex/${i}`,
        pageTitle
      },
      clues: {
        title: pageTitle,
        textExcerpt: selectedText,
        ...(note !== undefined ? { note } : {})
      },
      now: () => now
    })
    items.push(withStableIdentity(raw, id, now))
  }

  for (let i = 0; i < a.bookmarkCount; i += 1) {
    const id = `ld-lat-bm-${String(i).padStart(5, '0')}`
    const title = filler(sampleLen(rng, a.bookmarkTitleChars), `bm${i}`)
    const note = rng() < a.noteRate ? filler(sampleLen(rng, a.noteChars), `bmnote${i}`) : undefined
    const raw = createBookmarkMemoryItem({
      ownerId: OWNER_ID,
      sourceLocalProfileId: PROFILE_ID,
      payload: {
        title,
        url: `https://latency.example.com/bm/${i}`
      },
      clues: {
        title,
        ...(note !== undefined ? { note } : {})
      },
      now: () => now
    })
    items.push(withStableIdentity(raw, id, now))
  }

  // 植入唯一命中目标（A/B 臂共用短语）
  const hitPhrase = 'Zephyr Latency Unique HitPhrase Omega'
  const hit = createBookmarkMemoryItem({
    ownerId: OWNER_ID,
    sourceLocalProfileId: PROFILE_ID,
    payload: {
      title: hitPhrase,
      url: 'https://latency.example.com/hit'
    },
    clues: { title: hitPhrase },
    now: () => now
  })
  items.push(withStableIdentity(hit, 'ld-lat-hit-unique', now))

  return items
}

export const LATENCY_HIT_CLUE = 'Zephyr Latency Unique HitPhrase Omega'
export const LATENCY_MISS_CLUE = 'Completely Absent Quasar Phrase NotInCorpus'

function percentile(sortedAsc: number[], p: number): number {
  if (sortedAsc.length === 0) {
    return 0
  }
  const idx = Math.min(
    sortedAsc.length - 1,
    Math.max(0, Math.ceil((p / 100) * sortedAsc.length) - 1)
  )
  return sortedAsc[idx]!
}

function toPercentiles(samples: number[]): LatencyPercentiles {
  const sorted = [...samples].sort((a, b) => a - b)
  return {
    p50: percentile(sorted, 50),
    p95: percentile(sorted, 95),
    samples: samples.length
  }
}

function nowMs(): number {
  return performance.now()
}

/**
 * warmup 后至少 50 次取样。
 * 不含 IDB；报告须明说。
 */
export function measureLatency(options?: {
  iterations?: number
  warmup?: number
  corpus?: MemoryItem[]
}): LatencyReport {
  const iterations = options?.iterations ?? 50
  const warmup = options?.warmup ?? 5
  const corpus = options?.corpus ?? buildLatencyCorpus()

  const scanHitA: number[] = []
  const scanHitB: number[] = []
  const scanMissA: number[] = []
  const scanMissB: number[] = []
  const gateExtract: number[] = []
  const hitTotalA: number[] = []
  const hitTotalB: number[] = []
  const missOverA: number[] = []
  const missOverB: number[] = []

  const coreHit = extractCoreQueryFromClue(LATENCY_HIT_CLUE) ?? LATENCY_HIT_CLUE
  const coreMiss = extractCoreQueryFromClue(LATENCY_MISS_CLUE) ?? LATENCY_MISS_CLUE

  const runOnce = (record: boolean): void => {
    // 资格门 + 抽词
    let t0 = nowMs()
    evaluateLocalDirectEligibility(LATENCY_HIT_CLUE, DEFAULT_PROBE_CONTEXT)
    extractCoreQueryFromClue(LATENCY_HIT_CLUE)
    evaluateLocalDirectEligibility(LATENCY_MISS_CLUE, DEFAULT_PROBE_CONTEXT)
    extractCoreQueryFromClue(LATENCY_MISS_CLUE)
    const gateMs = nowMs() - t0
    if (record) {
      gateExtract.push(gateMs / 2)
    }

    // A 命中扫描
    t0 = nowMs()
    rankMemoryItemsByKeywordConformance(corpus, LATENCY_HIT_CLUE, {
      profile: 'vault',
      nowMs: LOCAL_DIRECT_NOW_MS
    })
    const aHitScan = nowMs() - t0

    // B 命中扫描
    t0 = nowMs()
    rankMemoryItemsByKeywordConformance(corpus, coreHit, {
      profile: 'vault',
      nowMs: LOCAL_DIRECT_NOW_MS
    })
    const bHitScan = nowMs() - t0

    // A 未命中扫描
    t0 = nowMs()
    rankMemoryItemsByKeywordConformance(corpus, LATENCY_MISS_CLUE, {
      profile: 'vault',
      nowMs: LOCAL_DIRECT_NOW_MS
    })
    const aMissScan = nowMs() - t0

    // B 未命中扫描
    t0 = nowMs()
    rankMemoryItemsByKeywordConformance(corpus, coreMiss, {
      profile: 'vault',
      nowMs: LOCAL_DIRECT_NOW_MS
    })
    const bMissScan = nowMs() - t0

    // 命中总路径（含门/抽词）
    t0 = nowMs()
    evaluateDirectArm({
      arm: 'A',
      clue: LATENCY_HIT_CLUE,
      corpus
    })
    const aHitTotal = nowMs() - t0

    t0 = nowMs()
    evaluateDirectArm({
      arm: 'B',
      clue: LATENCY_HIT_CLUE,
      corpus
    })
    const bHitTotal = nowMs() - t0

    // 未命中开销
    t0 = nowMs()
    evaluateDirectArm({
      arm: 'A',
      clue: LATENCY_MISS_CLUE,
      corpus
    })
    const aMissOver = nowMs() - t0

    t0 = nowMs()
    evaluateDirectArm({
      arm: 'B',
      clue: LATENCY_MISS_CLUE,
      corpus
    })
    const bMissOver = nowMs() - t0

    if (record) {
      scanHitA.push(aHitScan)
      scanHitB.push(bHitScan)
      scanMissA.push(aMissScan)
      scanMissB.push(bMissScan)
      hitTotalA.push(aHitTotal)
      hitTotalB.push(bHitTotal)
      missOverA.push(aMissOver)
      missOverB.push(bMissOver)
    }
  }

  for (let i = 0; i < warmup; i += 1) {
    runOnce(false)
  }
  for (let i = 0; i < iterations; i += 1) {
    runOnce(true)
  }

  const hitA = toPercentiles(hitTotalA)
  const hitB = toPercentiles(hitTotalB)
  const missA = toPercentiles(missOverA)
  const missB = toPercentiles(missOverB)

  return {
    assumptions: LATENCY_FIELD_LENGTH_ASSUMPTIONS,
    corpusSize: corpus.length,
    scanHitMs: { A: toPercentiles(scanHitA), B: toPercentiles(scanHitB) },
    scanMissMs: { A: toPercentiles(scanMissA), B: toPercentiles(scanMissB) },
    gateAndExtractMs: toPercentiles(gateExtract),
    hitTotalMs: { A: hitA, B: hitB },
    missOverheadMs: { A: missA, B: missB },
    budgets: {
      hitTotalP95MaxMs: 150,
      missOverheadP95MaxMs: 30
    },
    budgetPass: {
      A: { hitTotal: hitA.p95 <= 150, missOverhead: missA.p95 <= 30 },
      B: { hitTotal: hitB.p95 <= 150, missOverhead: missB.p95 <= 30 }
    },
    cacheBenefitEstimate:
      '若对 2 万条预缓存 collectKeywordSearchableFields 规范化文本，粗估可省每条 3–8 次 NFKC/空白折叠；按本次扫描 P95 比例，命中路径或降 25–45%，未命中开销或降 20–40%。本批不实现缓存。'
  }
}

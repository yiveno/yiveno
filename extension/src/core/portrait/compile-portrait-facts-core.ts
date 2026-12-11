/**
 * 画像夜间编译：行为 top3 / 命题推断 / 域名通道 → 统一裁决管线 → 交叉核查 / 重评。
 * 无 IO；application 层负责读写仓库。新证据禁止旁路直写 portrait_facts。
 */

import { rankBehaviorDomains } from '@/core/behavior/rank-behavior-domains'
import {
  adjudicatePortraitEvidenceBatch,
  type PortraitEvidenceCandidate
} from '@/core/portrait/adjudicate-portrait-evidence'
import { applyCredibilityEvent } from '@/core/recall/condition-credibility'
import {
  PORTRAIT_BEHAVIOR_INITIAL,
  PORTRAIT_INFERENCE_INITIAL,
  looksLikeSiteFact,
  normalizePortraitValue,
  portraitContestedSlots,
  reevaluatePortraitFact,
  resolvePortraitFactState,
  shouldEnterPortrait,
  type PortraitFactRecord,
  type PortraitFactSource
} from '@/core/portrait/portrait-facts'
import {
  applyExclusiveSlotContradictionInvalidation,
  applyPortraitTemporalEffects,
  isPortraitFactTemporallyActive
} from '@/core/portrait/portrait-temporal'
import { isPortraitFunctionalTopicAnchor } from '@/core/portrait/portrait-functional-terms'
import { isLowSignalPortraitInferenceTerm } from '@/core/portrait/portrait-inference-term-quality'
import {
  isPortraitInferenceSuppressed,
  type PortraitSuppressionRule
} from '@/core/portrait/portrait-suppression'
import { type PortraitTombstoneRecord } from '@/core/portrait/portrait-tombstone'
import type { BehaviorStatsRecord } from '@/infrastructure/indexeddb/behavior-stats-types'
import type { MemoryNoteRecord } from '@/infrastructure/indexeddb/memory-notes-types'

const MS_PER_DAY = 86_400_000
const CROSS_CHECK_WINDOW_DAYS = 90
const BEHAVIOR_TOP_N = 3
const BEHAVIOR_TOP10_FOR_CROSS = 10

export type CompilePortraitFactsInput = {
  ownerId: string
  existing: readonly PortraitFactRecord[]
  behaviorRows: readonly BehaviorStatsRecord[]
  notes: readonly MemoryNoteRecord[]
  nowMs: number
  nowIso: string
  /** @deprecated 旧抑制；tombstones 优先。迁移期双读。 */
  suppressions?: readonly PortraitSuppressionRule[]
  /** 墓碑：被抑制主题不生成（复活只走亲写提炼清墓碑） */
  tombstones?: readonly PortraitTombstoneRecord[]
  /** 亲写全文（矛盾检测；编译默认空串） */
  preferenceText?: string
}

export type CompilePortraitFactsResult = {
  /** 待 upsert 的全量下一态行（含新建与更新） */
  upserts: PortraitFactRecord[]
  /** 计数：进画像 / 出画像 / 新建 / 更新 */
  stats: {
    in: number
    out: number
    created: number
    updated: number
    behaviorCandidates: number
    inferenceCandidates: number
    crossBoosted: number
    crossContradicted: number
    adjudicationSkipped: number
  }
  /** 裁决审计日志（application 可再打） */
  adjudicationLogs: Awaited<ReturnType<typeof adjudicatePortraitEvidenceBatch>>['logs']
}

function emptyStats(): CompilePortraitFactsResult['stats'] {
  return {
    in: 0,
    out: 0,
    created: 0,
    updated: 0,
    behaviorCandidates: 0,
    inferenceCandidates: 0,
    crossBoosted: 0,
    crossContradicted: 0,
    adjudicationSkipped: 0
  }
}

/**
 * 收集行为 / 推断 / 域名通道候选（尚未裁决）。
 */
function collectCompileCandidates(
  input: CompilePortraitFactsInput,
  stats: CompilePortraitFactsResult['stats']
): PortraitEvidenceCandidate[] {
  const candidates: PortraitEvidenceCandidate[] = []
  const suppressions = input.suppressions ?? []
  const seen = new Set<string>()

  const ranked = rankBehaviorDomains(input.behaviorRows, 'favorite', input.nowMs, BEHAVIOR_TOP_N)
  stats.behaviorCandidates = ranked.length
  for (const row of ranked) {
    const value = normalizePortraitValue(row.domain)
    if (!value) {
      continue
    }
    // 旧抑制仍挡（墓碑由裁决管线处理）
    if (isPortraitInferenceSuppressed(suppressions, input.ownerId, value, 'behavior')) {
      continue
    }
    const dedupe = `behavior:${value}`
    if (seen.has(dedupe)) {
      continue
    }
    seen.add(dedupe)
    const source: PortraitFactSource = {
      type: 'behavior',
      ref: `behavior:${row.domain}`,
      score: PORTRAIT_BEHAVIOR_INITIAL,
      observedAt: input.nowIso
    }
    candidates.push({
      ownerId: input.ownerId,
      slot: 'contentTerm',
      value,
      source,
      initialCredibility: PORTRAIT_BEHAVIOR_INITIAL,
      channel: 'behavior'
    })
  }

  for (const note of input.notes) {
    const noteCandidates: { value: string; channel: 'inference' | 'domain' }[] = []
    for (const term of note.topicAnchor) {
      const t = normalizePortraitValue(term)
      if (
        t &&
        !isPortraitFunctionalTopicAnchor(t) &&
        !isPortraitFunctionalTopicAnchor(term) &&
        !isLowSignalPortraitInferenceTerm(t) &&
        !isLowSignalPortraitInferenceTerm(term)
      ) {
        noteCandidates.push({ value: t, channel: 'inference' })
      }
    }
    const text = note.text.trim()
    const domainMatch = text.match(/\b([a-z0-9][a-z0-9.-]*\.[a-z]{2,})\b/i)
    if (domainMatch?.[1] && looksLikeSiteFact(domainMatch[1])) {
      noteCandidates.push({
        value: normalizePortraitValue(domainMatch[1]),
        channel: 'domain'
      })
    }
    for (const item of noteCandidates) {
      const dedupe = `${item.channel}:${item.value}`
      if (seen.has(dedupe)) {
        continue
      }
      seen.add(dedupe)
      if (isPortraitInferenceSuppressed(suppressions, input.ownerId, item.value, 'inference')) {
        continue
      }
      const source: PortraitFactSource = {
        type: 'inference',
        ref: `note:${note.id}`,
        score: PORTRAIT_INFERENCE_INITIAL,
        observedAt: input.nowIso
      }
      candidates.push({
        ownerId: input.ownerId,
        slot: 'contentTerm',
        value: item.value,
        source,
        initialCredibility: PORTRAIT_INFERENCE_INITIAL,
        channel: item.channel
      })
      stats.inferenceCandidates += 1
    }
  }

  return candidates
}

/**
 * 陈述来源站点事实 ↔ behavior_stats 交叉核查（v1 仅站点类）。
 * 90 天衰减进 top10 → +0.15；零访问 → -0.10。
 */
function applyBehaviorCrossCheck(
  map: Map<string, PortraitFactRecord>,
  input: CompilePortraitFactsInput,
  stats: CompilePortraitFactsResult['stats']
): void {
  const ranked = rankBehaviorDomains(
    input.behaviorRows,
    'favorite',
    input.nowMs,
    BEHAVIOR_TOP10_FOR_CROSS
  )
  const topDomains = new Set(ranked.map(r => normalizePortraitValue(r.domain)))
  const windowStart = input.nowMs - CROSS_CHECK_WINDOW_DAYS * MS_PER_DAY
  const visitedInWindow = new Set<string>()
  for (const row of input.behaviorRows) {
    if (row.lastVisitTime >= windowStart) {
      visitedInWindow.add(normalizePortraitValue(row.domain))
    }
  }

  for (const [id, fact] of map) {
    if (fact.state === 'invalid' || !isPortraitFactTemporallyActive(fact, input.nowMs)) {
      continue
    }
    if (!looksLikeSiteFact(fact.value)) {
      continue
    }
    const hasStatement = fact.sources.some(s => s.type === 'statement')
    if (!hasStatement) {
      continue
    }
    const domain = normalizePortraitValue(fact.value)
    const inTop10 = topDomains.has(domain)
    const visited = visitedInWindow.has(domain)
    if (inTop10 && visited) {
      const credibility = applyCredibilityEvent(fact.credibility, 'crossTypeCorroboration')
      const next = {
        ...fact,
        credibility,
        updatedAt: input.nowIso,
        state: resolvePortraitFactState(credibility)
      }
      next.inPortrait = shouldEnterPortrait(next)
      map.set(id, next)
      stats.crossBoosted += 1
      stats.updated += 1
    } else if (!visited) {
      const credibility = applyCredibilityEvent(fact.credibility, 'contradiction')
      const next = {
        ...fact,
        credibility,
        updatedAt: input.nowIso,
        state: resolvePortraitFactState(credibility)
      }
      next.inPortrait = shouldEnterPortrait(next)
      map.set(id, next)
      stats.crossContradicted += 1
      stats.updated += 1
    }
  }
}

/**
 * 编译主路径：候选 → 裁决管线 → 交叉核查 → 重评。
 * async：裁决接口可注入语义归并，但编译路径**永不**注入（接口预留 · 无 LLM）。
 */
export async function compilePortraitFactsCore(
  input: CompilePortraitFactsInput
): Promise<CompilePortraitFactsResult> {
  const stats = emptyStats()
  const map = new Map<string, PortraitFactRecord>()
  for (const row of input.existing) {
    map.set(row.id, row)
  }
  const beforeIn = new Set([...map.values()].filter(f => f.inPortrait).map(f => f.id))

  const candidates = collectCompileCandidates(input, stats)
  const batch = await adjudicatePortraitEvidenceBatch({
    candidates,
    existing: [...map.values()],
    tombstones: input.tombstones ?? [],
    preferenceText: input.preferenceText ?? '',
    nowIso: input.nowIso
  })
  stats.adjudicationSkipped = batch.skipped.length
  stats.created += batch.created
  stats.updated += batch.merged

  for (const row of batch.upserts) {
    map.set(row.id, row)
  }

  applyBehaviorCrossCheck(map, input, stats)

  // 互斥槽明确胜者 → 旧推断标 validTo 失效（与 close-gap contested 区分）
  for (const row of applyExclusiveSlotContradictionInvalidation(
    [...map.values()],
    input.nowIso,
    input.nowMs
  )) {
    map.set(row.id, row)
  }

  const contested = portraitContestedSlots(
    [...map.values()].filter(f => isPortraitFactTemporallyActive(f, input.nowMs))
  )
  const upserts: PortraitFactRecord[] = []
  for (const fact of map.values()) {
    let next = reevaluatePortraitFact(fact, {
      hasCloseContradiction:
        isPortraitFactTemporallyActive(fact, input.nowMs) && contested.has(fact.slot),
      nowIso: input.nowIso
    })
    // 衰减 / 失效呈现与清单读取共用同一套（不依赖开设置页）
    next = applyPortraitTemporalEffects(next, input.nowMs, { nowIso: input.nowIso })
    upserts.push(next)
    map.set(next.id, next)
  }

  const afterIn = new Set(upserts.filter(f => f.inPortrait).map(f => f.id))
  for (const id of afterIn) {
    if (!beforeIn.has(id)) {
      stats.in += 1
    }
  }
  for (const id of beforeIn) {
    if (!afterIn.has(id)) {
      stats.out += 1
    }
  }

  return { upserts, stats, adjudicationLogs: batch.logs }
}

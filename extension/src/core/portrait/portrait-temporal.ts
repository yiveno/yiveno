/**
 * 画像双时间与衰减 / 失效（定版③ · 批 C）。
 * - validFrom / validTo：何时为真（世界时间轴）
 * - learnedAt：何时得知（系统获知时间）
 * - lastDecayAt：本证据窗口是否已降过一档（防清单重复读连降）
 * 亲写 / 导入 / 已确认永不衰减；推断按证据新鲜度降档不删行；
 * 矛盾新证据给旧推断标 validTo 失效（与 contested 有争议区分）。
 */

import { mapGetOrInsertComputed } from '@/core/common/map-get-or-insert-computed'
import { EXCLUSIVE_CONDITION_SLOTS, type ConditionSlot } from '@/core/recall/condition-credibility'
import {
  fillPortraitFactTemporalFields,
  resolvePortraitFactState,
  shouldEnterPortrait,
  type PortraitFactRecord,
  type PortraitFactSource
} from '@/core/portrait/portrait-facts'
import { resolvePortraitTrustTier } from '@/core/portrait/portrait-trust-tier'

export { fillPortraitFactTemporalFields } from '@/core/portrait/portrait-facts'

const MS_PER_DAY = 86_400_000

/**
 * 推断条目无新证据超过此天数则降一档（已佐证→未确认）。
 * **待狗食校准**——当前取 90 天作为推荐起点，非冻结产品承诺。
 */
export const PORTRAIT_INFERENCE_STALE_DECAY_DAYS = 90 as const

/** 已佐证降未确认时写入的分数上沿（&lt;0.6）。 */
const DECAY_UNCONFIRMED_SCORE_CAP = 0.59
/** 已核实（非用户确认）降已佐证时写入的分数上沿（&lt;0.8）。 */
const DECAY_CORROBORATED_SCORE_CAP = 0.79
/** 互斥槽明确胜负：分差大于此才标 validTo 失效（≤ 则走 contested）。 */
const EXCLUSIVE_INVALIDATION_GAP = 0.15

const USER_CONFIRMED_SOURCE_TYPES = new Set(['manual', 'imported'])

/** 给缺双时间字段的行补齐（幂等）；lastDecayAt 缺省 → null。 */
export function hydratePortraitFactTemporal(fact: PortraitFactRecord): PortraitFactRecord {
  const filled = fillPortraitFactTemporalFields(fact)
  const lastDecayAt = fact.lastDecayAt === undefined ? null : fact.lastDecayAt
  if (
    fact.validFrom === filled.validFrom &&
    fact.validTo === filled.validTo &&
    fact.learnedAt === filled.learnedAt &&
    fact.lastDecayAt === lastDecayAt
  ) {
    return fact
  }
  return { ...fact, ...filled, lastDecayAt }
}

/** 是否仍「为真」：validTo 为空或尚未到期；invalid 态亦视为失效。 */
export function isPortraitFactTemporallyActive(
  fact: PortraitFactRecord,
  nowMs: number = Date.now()
): boolean {
  if (fact.state === 'invalid') {
    return false
  }
  if (fact.validTo == null || fact.validTo === '') {
    return true
  }
  const end = Date.parse(fact.validTo)
  if (!Number.isFinite(end)) {
    return true
  }
  return end > nowMs
}

/** 最新证据时间（ISO）；无来源则 learnedAt / createdAt。 */
export function latestPortraitEvidenceAt(fact: PortraitFactRecord): string {
  let latest: string | null = null
  for (const source of fact.sources) {
    if (!latest || source.observedAt > latest) {
      latest = source.observedAt
    }
  }
  return latest ?? fact.learnedAt ?? fact.createdAt
}

/**
 * 按证据源分数重算可信度（不受衰减封顶分锁死）。
 * 归并恢复档位用：sources[].score 仍是观察时快照。
 */
export function recalculatePortraitCredibilityFromSources(
  sources: readonly PortraitFactSource[],
  floor = 0
): number {
  let max = floor
  for (const source of sources) {
    if (source.score > max) {
      max = source.score
    }
  }
  return max
}

/** 亲写 / 导入 / 已确认 / 有争议 / 已失效 → 不衰减。 */
export function isPortraitFactDecayExempt(fact: PortraitFactRecord): boolean {
  if (fact.state === 'invalid' || fact.state === 'contested') {
    return true
  }
  if (fact.sources.some(s => USER_CONFIRMED_SOURCE_TYPES.has(s.type))) {
    return true
  }
  const tier = resolvePortraitTrustTier(fact)
  return tier === 'confirmed'
}

/**
 * 推断长期无新证据：已佐证→未确认（一档）；已核实且非用户确认→已佐证。
 * 同一证据窗口（latestEvidence ≤ lastDecayAt）只降一次，清单重复读不连降。
 * 不改 validFrom / learnedAt；不删行。
 */
export function applyPortraitInferenceDecay(
  fact: PortraitFactRecord,
  nowMs: number,
  staleDays: number = PORTRAIT_INFERENCE_STALE_DECAY_DAYS
): PortraitFactRecord {
  if (!isPortraitFactTemporallyActive(fact, nowMs)) {
    return { ...fact, inPortrait: false }
  }
  if (isPortraitFactDecayExempt(fact)) {
    return fact
  }
  const latestMs = Date.parse(latestPortraitEvidenceAt(fact))
  if (!Number.isFinite(latestMs)) {
    return fact
  }
  const ageDays = (nowMs - latestMs) / MS_PER_DAY
  if (ageDays < staleDays) {
    return fact
  }

  // 本证据窗口已降过一档 → 不再连降（重复 LIST / 同 tick 二次套用）
  if (fact.lastDecayAt != null && fact.lastDecayAt !== '') {
    const lastDecayMs = Date.parse(fact.lastDecayAt)
    if (Number.isFinite(lastDecayMs) && latestMs <= lastDecayMs) {
      return fact
    }
  }

  const nowIso = new Date(nowMs).toISOString()

  if (fact.state === 'corroborated' || (fact.credibility >= 0.6 && fact.credibility < 0.8)) {
    const credibility = Math.min(fact.credibility, DECAY_UNCONFIRMED_SCORE_CAP)
    const draft: PortraitFactRecord = {
      ...fact,
      credibility,
      state: 'unconfirmed',
      lastDecayAt: nowIso,
      inPortrait: false
    }
    draft.inPortrait = shouldEnterPortrait(draft)
    return draft
  }

  if (fact.state === 'verified' || fact.credibility >= 0.8) {
    const credibility = Math.min(fact.credibility, DECAY_CORROBORATED_SCORE_CAP)
    const draft: PortraitFactRecord = {
      ...fact,
      credibility,
      state: 'corroborated',
      lastDecayAt: nowIso,
      inPortrait: false
    }
    draft.inPortrait = shouldEnterPortrait(draft)
    return draft
  }

  return fact
}

/**
 * 新证据入档后恢复：按 sources 分数重算档位，并清 lastDecayAt。
 * 供归并路径调用，避免衰减封顶分永久锁死。
 */
export function restorePortraitFactAfterNewEvidence(
  fact: PortraitFactRecord,
  sources: readonly PortraitFactSource[],
  nowIso: string,
  options: { forceVerified?: boolean; keepContested?: boolean } = {}
): Pick<PortraitFactRecord, 'credibility' | 'state' | 'lastDecayAt' | 'validTo' | 'updatedAt'> {
  const credibility = recalculatePortraitCredibilityFromSources(sources, 0)
  let state = resolvePortraitFactState(credibility)
  if (options.forceVerified === true) {
    state = 'verified'
  } else if (options.keepContested === true && fact.state === 'contested') {
    state = 'contested'
  }
  return {
    credibility: options.forceVerified === true ? Math.max(credibility, 0.8) : credibility,
    state,
    lastDecayAt: null,
    validTo: null,
    updatedAt: nowIso
  }
}

/**
 * 矛盾证据使旧推断失效：写 validTo，出画像；历史行保留。
 * 与 contested（有争议、双时间仍开）区分——本函数不改成 contested。
 * 亲写 / 导入确认源不自动失效。
 */
export function invalidatePortraitFactByContradiction(
  fact: PortraitFactRecord,
  validToIso: string
): PortraitFactRecord {
  if (fact.state === 'invalid') {
    return fact
  }
  if (fact.sources.some(s => USER_CONFIRMED_SOURCE_TYPES.has(s.type))) {
    return fact
  }
  if (fact.validTo != null && fact.validTo !== '' && fact.validTo <= validToIso) {
    return { ...fact, inPortrait: false }
  }
  return {
    ...fact,
    validTo: validToIso,
    inPortrait: false,
    updatedAt: validToIso
  }
}

/**
 * 互斥槽：明确胜者（分差 &gt; 0.15）时，对其余活跃推断条目标 validTo。
 * 分差 ≤0.15 不在此失效（留给 contested 有争议路径）。
 */
export function applyExclusiveSlotContradictionInvalidation(
  facts: readonly PortraitFactRecord[],
  nowIso: string,
  nowMs: number = Date.parse(nowIso)
): PortraitFactRecord[] {
  const bySlot = new Map<ConditionSlot, PortraitFactRecord[]>()
  for (const fact of facts) {
    if (!EXCLUSIVE_CONDITION_SLOTS.has(fact.slot)) {
      continue
    }
    if (!isPortraitFactTemporallyActive(fact, nowMs)) {
      continue
    }
    mapGetOrInsertComputed(bySlot, fact.slot, () => []).push(fact)
  }

  const updates = new Map<string, PortraitFactRecord>()
  for (const rows of bySlot.values()) {
    if (rows.length < 2) {
      continue
    }
    const sorted = rows.toSorted((a, b) => b.credibility - a.credibility)
    const winner = sorted[0]!
    for (let i = 1; i < sorted.length; i += 1) {
      const loser = sorted[i]!
      if (loser.value === winner.value) {
        continue
      }
      const gap = winner.credibility - loser.credibility
      if (gap <= EXCLUSIVE_INVALIDATION_GAP) {
        continue
      }
      const next = invalidatePortraitFactByContradiction(loser, nowIso)
      if (next !== loser) {
        updates.set(next.id, next)
      }
    }
  }

  if (updates.size === 0) {
    return [...facts]
  }
  return facts.map(f => updates.get(f.id) ?? f)
}

/**
 * 编译 tick / 清单读取共用：补双时间 → 互斥失效 → 衰减降档。
 * 呈现与落库应走同一函数，避免只开设置页才更新。
 */
export function applyPortraitTemporalEffects(
  fact: PortraitFactRecord,
  nowMs: number,
  options: { nowIso?: string; staleDays?: number } = {}
): PortraitFactRecord {
  const hydrated = hydratePortraitFactTemporal(fact)
  if (!isPortraitFactTemporallyActive(hydrated, nowMs)) {
    return { ...hydrated, inPortrait: false }
  }
  return applyPortraitInferenceDecay(
    hydrated,
    nowMs,
    options.staleDays ?? PORTRAIT_INFERENCE_STALE_DECAY_DAYS
  )
}

/** 对列表逐条套用；可选再跑互斥槽失效。 */
export function applyPortraitTemporalEffectsToList(
  facts: readonly PortraitFactRecord[],
  nowMs: number,
  options: { nowIso?: string; applyExclusiveInvalidation?: boolean; staleDays?: number } = {}
): PortraitFactRecord[] {
  const nowIso = options.nowIso ?? new Date(nowMs).toISOString()
  let rows = facts.map(f =>
    applyPortraitTemporalEffects(f, nowMs, {
      nowIso,
      ...(options.staleDays !== undefined ? { staleDays: options.staleDays } : {})
    })
  )
  if (options.applyExclusiveInvalidation === true) {
    rows = applyExclusiveSlotContradictionInvalidation(rows, nowIso, nowMs)
    rows = rows.map(f =>
      applyPortraitTemporalEffects(f, nowMs, {
        nowIso,
        ...(options.staleDays !== undefined ? { staleDays: options.staleDays } : {})
      })
    )
  }
  return rows
}

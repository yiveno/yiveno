/**
 * 画像写入裁决管线（定版⑤）：新证据入画像前五步。
 * 墓碑 → 亲写矛盾（含否定句不得建正向芯片）→ 同主题归并 → 质量门槛 → 分级判定。
 * 确定性优先。
 *
 * **语义归并（接口预留 · 未生产落地）：** `semanticMerge` 仅供测试/未来注入；
 * 生产芯片写入与夜间编译**不**传入实现、**不**调 LLM、**不**计配额。
 * 未注入时相近未命中一律新建（与「失败降级」同语义）。禁止对外宣称语义归并已上线。
 */

import { isLowSignalPortraitInferenceTerm } from '@/core/portrait/portrait-inference-term-quality'
import { mergePortraitEvidenceSources } from '@/core/portrait/merge-portrait-evidence-sources'
import {
  PORTRAIT_APPROVE_SCORE,
  buildPortraitFactId,
  fillPortraitFactTemporalFields,
  normalizePortraitValue,
  resolvePortraitFactState,
  shouldEnterPortrait,
  type PortraitFactRecord,
  type PortraitFactSource,
  type PortraitFactState
} from '@/core/portrait/portrait-facts'
import { isPortraitFactTemporallyActive } from '@/core/portrait/portrait-temporal'
import {
  resolvePortraitTrustTier,
  type PortraitTrustTier
} from '@/core/portrait/portrait-trust-tier'
import {
  arePortraitThemesCloseForSemanticMerge,
  portraitThemeMergeKey,
  portraitThemesDeterministicallySame
} from '@/core/portrait/portrait-theme-normalize'
import {
  isPortraitThemeSuppressedByTombstone,
  type PortraitTombstoneRecord
} from '@/core/portrait/portrait-tombstone'
import {
  collectContestedUpdatesForDeniedTheme,
  parsePreferenceDenialPhrase,
  preferenceTextDeniesTheme
} from '@/core/portrait/portrait-user-write-contradiction'
import type { ConditionSlot } from '@/core/recall/condition-credibility'

/** 芯片 / 编译等生成通道（非 Backup 恢复 / 用户批准等旁路）。 */
export type PortraitEvidenceChannel =
  | 'preference_chip' // 自动提炼 / 导入芯片
  | 'behavior' // 行为聚合
  | 'inference' // 命题推断
  | 'domain' // 域名通道（命题正文抽域名等）

/** 单条待裁决证据。 */
export type PortraitEvidenceCandidate = {
  ownerId: string
  slot: ConditionSlot
  /** 展示用原文（可含大小写） */
  value: string
  source: PortraitFactSource
  /** 新建时初始可信度 */
  initialCredibility: number
  channel: PortraitEvidenceChannel
}

/** 可选 LLM 语义归并结果。 */
export type PortraitSemanticMergeResult =
  | { kind: 'merge'; targetFactId: string }
  | { kind: 'no_match' }
  | { kind: 'unavailable'; reason: 'quota' | 'error' | 'skipped' }

/**
 * 语义归并注入点（接口预留 · 未接线生产）。
 * 仅在确定性未命中且相近时由调用方可选传入；计配额由实现方负责。
 * 当前无生产调用方。
 */
export type PortraitSemanticMergeFn = (input: {
  candidateValue: string
  nearby: readonly PortraitFactRecord[]
}) => Promise<PortraitSemanticMergeResult>

export type AdjudicatePortraitEvidenceInput = {
  candidate: PortraitEvidenceCandidate
  existing: readonly PortraitFactRecord[]
  tombstones: readonly PortraitTombstoneRecord[]
  /** 亲写全文（墓碑复活门 + 矛盾检测） */
  preferenceText: string
  nowIso: string
  /**
   * 可选语义归并（接口预留 · 生产路径勿传）。
   * 缺省 = 不调 LLM，相近未命中则新建。
   */
  semanticMerge?: PortraitSemanticMergeFn
}

export type PortraitAdjudicationSkipReason =
  'tombstone' | 'quality' | 'user_write_contradiction' | 'empty_value'

export type PortraitAdjudicationDecision =
  | {
      action: 'skip'
      reason: PortraitAdjudicationSkipReason
      /** 亲写矛盾时可能附带需落库的 contested 行 */
      contestedUpdates?: PortraitFactRecord[]
      /** 墓碑仍拦截时的 presence 更新（如 clearedFromText） */
      tombstoneUpdate?: PortraitTombstoneRecord
      log: PortraitAdjudicationLog
    }
  | {
      action: 'upsert'
      record: PortraitFactRecord
      /** 是否新建（否则归并更新） */
      created: boolean
      mergeKind: 'none' | 'exact' | 'synonym' | 'llm'
      /** 复活成功时待清的墓碑 id */
      clearTombstoneId?: string
      /** 墓碑 presence 更新 */
      tombstoneUpdate?: PortraitTombstoneRecord
      trustTier: PortraitTrustTier | null
      log: PortraitAdjudicationLog
    }

export type PortraitAdjudicationLog = {
  channel: PortraitEvidenceChannel
  value: string
  mergeKey: string
  steps: string[]
  mergeKind: 'none' | 'exact' | 'synonym' | 'llm' | 'skipped'
  semanticMerge?: 'invoked' | 'unavailable' | 'no_match' | 'not_needed'
}

const USER_CONFIRMED = new Set(['manual', 'imported'])

function isUserConfirmedFact(fact: PortraitFactRecord): boolean {
  return fact.sources.some(s => USER_CONFIRMED.has(s.type))
}

function findByMergeKey(
  existing: readonly PortraitFactRecord[],
  ownerId: string,
  slot: ConditionSlot,
  mergeKey: string
): PortraitFactRecord | null {
  for (const row of existing) {
    if (row.ownerId !== ownerId || row.slot !== slot || row.state === 'invalid') {
      continue
    }
    // 已失效（validTo）不归并进旧行；同主题可新建或另议
    if (!isPortraitFactTemporallyActive(row)) {
      continue
    }
    if (portraitThemeMergeKey(row.value) === mergeKey) {
      return row
    }
  }
  return null
}

function findNearbyForSemantic(
  existing: readonly PortraitFactRecord[],
  ownerId: string,
  slot: ConditionSlot,
  candidateValue: string
): PortraitFactRecord[] {
  const out: PortraitFactRecord[] = []
  for (const row of existing) {
    if (row.ownerId !== ownerId || row.slot !== slot || row.state === 'invalid') {
      continue
    }
    if (!isPortraitFactTemporallyActive(row)) {
      continue
    }
    if (arePortraitThemesCloseForSemanticMerge(candidateValue, row.value)) {
      out.push(row)
    }
  }
  return out
}

function applyTier(record: PortraitFactRecord): {
  record: PortraitFactRecord
  trustTier: PortraitTrustTier | null
} {
  const state = resolvePortraitFactState(record.credibility, {
    invalid: record.state === 'invalid',
    hasCloseContradiction: record.state === 'contested'
  }) as PortraitFactState
  // 已标 contested 的保留；否则按分重算（invalid 除外）
  const nextState: PortraitFactState =
    record.state === 'contested' || record.state === 'invalid' ? record.state : state
  const draft = {
    ...record,
    state: nextState,
    inPortrait: false
  }
  draft.inPortrait = shouldEnterPortrait(draft)
  return { record: draft, trustTier: resolvePortraitTrustTier(draft) }
}

function mergeIntoExisting(
  prior: PortraitFactRecord,
  candidate: PortraitEvidenceCandidate,
  nowIso: string
): PortraitFactRecord {
  const sources = mergePortraitEvidenceSources(prior.sources, [candidate.source])
  const userConfirmed = isUserConfirmedFact(prior) || USER_CONFIRMED.has(candidate.source.type)
  // 亲写赢：用户确认源保持 verified / 高分；归并不压低
  let credibility = Math.max(prior.credibility, candidate.initialCredibility)
  let state: PortraitFactState = prior.state
  if (userConfirmed || USER_CONFIRMED.has(candidate.source.type)) {
    credibility = Math.max(credibility, PORTRAIT_APPROVE_SCORE)
    state = 'verified'
  } else if (prior.state === 'contested') {
    state = 'contested'
  } else {
    state = resolvePortraitFactState(credibility)
  }
  return {
    ...prior,
    // 亲写展示值优先
    value: isUserConfirmedFact(prior) ? prior.value : prior.value || candidate.value.slice(0, 200),
    credibility,
    state,
    sources,
    updatedAt: nowIso,
    // 新证据恢复衰减呈现：不清 validFrom/learnedAt；失效行不在此归并
    validTo: null,
    inPortrait: false
  }
}

/**
 * 对单条候选跑五步裁决（可含 await 语义归并）。
 */
export async function adjudicatePortraitEvidence(
  input: AdjudicatePortraitEvidenceInput
): Promise<PortraitAdjudicationDecision> {
  const { candidate, existing, tombstones, preferenceText, nowIso } = input
  const displayValue = candidate.value.trim().slice(0, 200)
  const normalized = normalizePortraitValue(displayValue)
  const mergeKey = portraitThemeMergeKey(displayValue)
  const steps: string[] = []
  const baseLog = (): PortraitAdjudicationLog => ({
    channel: candidate.channel,
    value: displayValue,
    mergeKey,
    steps: [...steps],
    mergeKind: 'skipped'
  })

  if (!normalized || !mergeKey) {
    steps.push('empty_value')
    return { action: 'skip', reason: 'empty_value', log: baseLog() }
  }

  // —— 1. 墓碑拦截（含复活门）——
  steps.push('tombstone_check')
  const factId = buildPortraitFactId(candidate.ownerId, candidate.slot, normalized)
  const tombstone =
    tombstones.find(t => t.id === factId) ??
    tombstones.find(
      t =>
        t.ownerId === candidate.ownerId &&
        t.slot === candidate.slot &&
        portraitThemesDeterministicallySame(t.value, normalized)
    ) ??
    null
  const gate = isPortraitThemeSuppressedByTombstone(tombstone, preferenceText)
  if (gate.nextTombstone) {
    steps.push('tombstone_cleared_from_text')
  }
  if (gate.suppressed) {
    steps.push('tombstone_blocked')
    return {
      action: 'skip',
      reason: 'tombstone',
      // 仍落 clearedFromText 等 presence 更新，供后续复活门
      ...(gate.nextTombstone ? { tombstoneUpdate: gate.nextTombstone } : {}),
      log: baseLog()
    }
  }
  const clearTombstoneId = tombstone != null && !gate.suppressed ? tombstone.id : undefined
  const tombstoneUpdate = gate.nextTombstone

  // —— 2. 亲写矛盾：标 contested，不生成对立正向断言 ——
  steps.push('user_write_contradiction_check')
  // 2a. 候选本身是否定句（如「不关注 React」）→ 不建正向芯片；同主题已有 → contested
  const denialPhrase = parsePreferenceDenialPhrase(displayValue)
  if (denialPhrase) {
    steps.push('user_write_denial_phrase')
    const contestedUpdates = collectContestedUpdatesForDeniedTheme({
      existing,
      ownerId: candidate.ownerId,
      slot: candidate.slot,
      themeRaw: denialPhrase.themeSurface,
      nowIso
    })
    return {
      action: 'skip',
      reason: 'user_write_contradiction',
      contestedUpdates,
      log: { ...baseLog(), mergeKind: 'skipped' }
    }
  }
  // 2b. 亲写全文否定该主题（含芯片通道：否定句不得落地为正向）
  if (preferenceTextDeniesTheme(preferenceText, displayValue)) {
    steps.push('user_write_denial')
    const contestedUpdates = collectContestedUpdatesForDeniedTheme({
      existing,
      ownerId: candidate.ownerId,
      slot: candidate.slot,
      themeRaw: displayValue,
      nowIso
    })
    return {
      action: 'skip',
      reason: 'user_write_contradiction',
      contestedUpdates,
      log: { ...baseLog(), mergeKind: 'skipped' }
    }
  }

  // —— 3. 同主题归并 ——
  steps.push('merge_check')
  let mergeTarget = findByMergeKey(existing, candidate.ownerId, candidate.slot, mergeKey)
  let mergeKind: 'none' | 'exact' | 'synonym' | 'llm' = 'none'
  let semanticMergeLog: PortraitAdjudicationLog['semanticMerge'] = 'not_needed'

  if (mergeTarget) {
    const exactId = buildPortraitFactId(candidate.ownerId, candidate.slot, mergeTarget.value)
    mergeKind =
      exactId === factId || normalizePortraitValue(mergeTarget.value) === normalized
        ? 'exact'
        : 'synonym'
    steps.push(`merge_${mergeKind}`)
  } else {
    const nearby = findNearbyForSemantic(existing, candidate.ownerId, candidate.slot, displayValue)
    if (nearby.length > 0 && input.semanticMerge) {
      steps.push('semantic_merge_invoke')
      semanticMergeLog = 'invoked'
      try {
        const result = await input.semanticMerge({
          candidateValue: displayValue,
          nearby
        })
        if (result.kind === 'merge') {
          const hit = existing.find(r => r.id === result.targetFactId) ?? null
          if (hit && hit.state !== 'invalid') {
            mergeTarget = hit
            mergeKind = 'llm'
            steps.push('merge_llm')
          } else {
            steps.push('semantic_merge_target_missing_fallback_create')
            semanticMergeLog = 'no_match'
          }
        } else if (result.kind === 'unavailable') {
          steps.push(`semantic_merge_unavailable_${result.reason}_fallback_create`)
          semanticMergeLog = 'unavailable'
        } else {
          steps.push('semantic_merge_no_match')
          semanticMergeLog = 'no_match'
        }
      } catch {
        steps.push('semantic_merge_error_fallback_create')
        semanticMergeLog = 'unavailable'
      }
    } else if (nearby.length > 0) {
      // 相近但无注入 → 视为降级新建（与失败同语义）
      steps.push('semantic_merge_skipped_no_fn_fallback_create')
      semanticMergeLog = 'unavailable'
    }
  }

  if (mergeTarget && mergeKind !== 'none') {
    const merged = mergeIntoExisting(mergeTarget, candidate, nowIso)
    const tiered = applyTier(merged)
    return {
      action: 'upsert',
      record: tiered.record,
      created: false,
      mergeKind,
      ...(clearTombstoneId ? { clearTombstoneId } : {}),
      ...(tombstoneUpdate ? { tombstoneUpdate } : {}),
      trustTier: tiered.trustTier,
      log: {
        channel: candidate.channel,
        value: displayValue,
        mergeKey,
        steps,
        mergeKind,
        semanticMerge: semanticMergeLog
      }
    }
  }

  // —— 4. 质量门槛（新建才拦；域名/行为/推断同门槛；亲写确认芯片不拦）——
  steps.push('quality_gate')
  const userConfirmedSource = USER_CONFIRMED.has(candidate.source.type)
  if (
    !userConfirmedSource &&
    (isLowSignalPortraitInferenceTerm(displayValue) || isLowSignalPortraitInferenceTerm(normalized))
  ) {
    steps.push('quality_blocked')
    return {
      action: 'skip',
      reason: 'quality',
      log: { ...baseLog(), steps: [...steps], semanticMerge: semanticMergeLog }
    }
  }

  // —— 5. 分级判定（写入 state / inPortrait / trustTier）——
  steps.push('tier_assign')
  const temporal = fillPortraitFactTemporalFields({
    createdAt: nowIso,
    sources: [candidate.source],
    learnedAt: nowIso,
    validFrom: nowIso,
    validTo: null
  })
  const draft: PortraitFactRecord = {
    id: factId,
    ownerId: candidate.ownerId,
    slot: candidate.slot,
    value: displayValue || normalized,
    credibility: candidate.initialCredibility,
    state: resolvePortraitFactState(candidate.initialCredibility),
    sources: [candidate.source],
    inPortrait: false,
    createdAt: nowIso,
    updatedAt: nowIso,
    ...temporal
  }
  if (USER_CONFIRMED.has(candidate.source.type)) {
    draft.credibility = Math.max(draft.credibility, PORTRAIT_APPROVE_SCORE)
    draft.state = 'verified'
  }
  const tiered = applyTier(draft)
  return {
    action: 'upsert',
    record: tiered.record,
    created: true,
    mergeKind: 'none',
    ...(clearTombstoneId ? { clearTombstoneId } : {}),
    ...(tombstoneUpdate ? { tombstoneUpdate } : {}),
    trustTier: tiered.trustTier,
    log: {
      channel: candidate.channel,
      value: displayValue,
      mergeKey,
      steps,
      mergeKind: 'none',
      semanticMerge: semanticMergeLog
    }
  }
}

/**
 * 批量裁决：顺序处理；后写候选可见前写 upsert（同批内归并）。
 */
export async function adjudicatePortraitEvidenceBatch(
  input: Omit<AdjudicatePortraitEvidenceInput, 'candidate'> & {
    candidates: readonly PortraitEvidenceCandidate[]
  }
): Promise<{
  upserts: PortraitFactRecord[]
  contestedUpdates: PortraitFactRecord[]
  clearTombstoneIds: string[]
  tombstoneUpdates: PortraitTombstoneRecord[]
  skipped: { reason: PortraitAdjudicationSkipReason; value: string }[]
  logs: PortraitAdjudicationLog[]
  created: number
  merged: number
}> {
  const working = new Map<string, PortraitFactRecord>()
  for (const row of input.existing) {
    working.set(row.id, row)
  }
  const upserts = new Map<string, PortraitFactRecord>()
  const contestedUpdates = new Map<string, PortraitFactRecord>()
  const clearTombstoneIds = new Set<string>()
  const tombstoneUpdates = new Map<string, PortraitTombstoneRecord>()
  const skipped: { reason: PortraitAdjudicationSkipReason; value: string }[] = []
  const logs: PortraitAdjudicationLog[] = []
  let created = 0
  let merged = 0

  for (const candidate of input.candidates) {
    const decision = await adjudicatePortraitEvidence({
      candidate,
      existing: [...working.values()],
      tombstones: input.tombstones,
      preferenceText: input.preferenceText,
      nowIso: input.nowIso,
      ...(input.semanticMerge ? { semanticMerge: input.semanticMerge } : {})
    })
    logs.push(decision.log)
    if (decision.action === 'skip') {
      skipped.push({ reason: decision.reason, value: candidate.value })
      for (const row of decision.contestedUpdates ?? []) {
        contestedUpdates.set(row.id, row)
        working.set(row.id, row)
        upserts.set(row.id, row)
      }
      if (decision.tombstoneUpdate) {
        tombstoneUpdates.set(decision.tombstoneUpdate.id, decision.tombstoneUpdate)
      }
      continue
    }
    if (decision.tombstoneUpdate) {
      tombstoneUpdates.set(decision.tombstoneUpdate.id, decision.tombstoneUpdate)
    }
    if (decision.clearTombstoneId) {
      clearTombstoneIds.add(decision.clearTombstoneId)
    }
    working.set(decision.record.id, decision.record)
    upserts.set(decision.record.id, decision.record)
    if (decision.created) {
      created += 1
    } else {
      merged += 1
    }
  }

  return {
    upserts: [...upserts.values()],
    contestedUpdates: [...contestedUpdates.values()],
    clearTombstoneIds: [...clearTombstoneIds],
    tombstoneUpdates: [...tombstoneUpdates.values()],
    skipped,
    logs,
    created,
    merged
  }
}

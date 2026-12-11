/**
 * B 层画像事实：确定性算术（编译门 / 晋升 / 批准忽略 / trait 汇总 / 措辞）。
 * 数值来自设计 §9；不改 A 层 condition-credibility 初值表。
 * 双时间 / 衰减 / 失效见 `portrait-temporal.ts`（批 C · 定版③）。
 */

import { z } from 'zod'

import {
  ConditionSlotSchema,
  ConditionSourceSchema,
  EXCLUSIVE_CONDITION_SLOTS,
  applyCredibilityEvent,
  clampCredibility,
  credibilityState,
  type ConditionSlot,
  type ConditionSource,
  type CredibilityState,
  type ScoredCondition
} from '@/core/recall/condition-credibility'

/** 画像离散态：复用四态 + decline 后的 invalid。 */
export type PortraitFactState = CredibilityState | 'invalid'

export const PortraitFactStateSchema = z.enum([
  'unconfirmed', // 未确认 <0.6
  'corroborated', // 已佐证 0.6–0.8
  'verified', // 已核实 ≥0.8
  'contested', // 有争议
  'invalid' // 用户忽略后失效
])

/** 单条观察来源。 */
export const PortraitFactSourceSchema = z.object({
  /** 来源类型（与 A 层 ConditionSource 同闭集） */
  type: ConditionSourceSchema,
  /** 可追溯引用（noteId / domain / session 等） */
  ref: z.string().min(1).max(400),
  /** 该次观察时的分数快照 */
  score: z.number().min(0).max(1),
  /** 观察时间 ISO */
  observedAt: z.string().datetime()
})

export type PortraitFactSource = z.infer<typeof PortraitFactSourceSchema>

/** 缺双时间字段时的填充种子（存量迁移 / 旧 Backup）。 */
export type PortraitFactTemporalSeed = {
  createdAt: string
  updatedAt?: string | undefined
  sources?: readonly PortraitFactSource[] | undefined
  state?: PortraitFactState | undefined
  validFrom?: string | null | undefined
  validTo?: string | null | undefined
  learnedAt?: string | null | undefined
}

/**
 * 从创建时间 / 最早证据填充双时间。
 * validTo：仅当已是 invalid 且缺字段时用 updatedAt/createdAt；否则 null。
 */
export function fillPortraitFactTemporalFields(seed: PortraitFactTemporalSeed): {
  validFrom: string
  validTo: string | null
  learnedAt: string
} {
  let earliestSource: string | null = null
  for (const source of seed.sources ?? []) {
    if (!earliestSource || source.observedAt < earliestSource) {
      earliestSource = source.observedAt
    }
  }
  const learnedAt =
    (typeof seed.learnedAt === 'string' && seed.learnedAt.length > 0 ? seed.learnedAt : null) ??
    earliestSource ??
    seed.createdAt
  const validFrom =
    (typeof seed.validFrom === 'string' && seed.validFrom.length > 0 ? seed.validFrom : null) ??
    learnedAt
  let validTo: string | null
  if (seed.validTo === null) {
    validTo = null
  } else if (typeof seed.validTo === 'string' && seed.validTo.length > 0) {
    validTo = seed.validTo
  } else if (seed.state === 'invalid') {
    validTo = seed.updatedAt ?? seed.createdAt
  } else {
    validTo = null
  }
  return { validFrom, validTo, learnedAt }
}

/** B 层画像事实行（永不物理删除）。存量缺双时间字段时 parse 侧填充。 */
const PortraitFactRecordFieldsSchema = z.object({
  /** 主键：`${ownerId}\\0${slot}\\0${normalizedValue}` */
  id: z.string().min(1),
  /** 账号归属 */
  ownerId: z.string().uuid(),
  /** 槽位（复用 ConditionSlot） */
  slot: ConditionSlotSchema,
  /** 槽内值 */
  value: z.string().min(1).max(200),
  /** 可信度分数 [0.2, 1.0] */
  credibility: z.number().min(0).max(1),
  /** 离散态（含 invalid） */
  state: PortraitFactStateSchema,
  /** 独立观察来源列表 */
  sources: z.array(PortraitFactSourceSchema).min(0).max(64),
  /** 是否已过编译门进入画像 */
  inPortrait: z.boolean(),
  /** 创建时间 ISO */
  createdAt: z.string().datetime(),
  /** 最近更新 ISO */
  updatedAt: z.string().datetime(),
  /**
   * 何时为真 · 起（世界时间轴）。
   * 存量可缺 → transform 用最早证据 / createdAt 填充。
   */
  validFrom: z.string().datetime().optional(),
  /**
   * 何时为真 · 止；null = 仍有效。
   * 矛盾失效写此字段，不删行；与 contested 有争议区分。
   */
  validTo: z.string().datetime().nullable().optional(),
  /**
   * 何时得知（系统获知）。
   * 存量可缺 → transform 用最早证据 / createdAt 填充。
   */
  learnedAt: z.string().datetime().optional(),
  /**
   * 最近一次衰减落档时间；null = 本证据窗口尚未衰减。
   * 用于同一证据窗口只降一档，清单重复读不连降。
   */
  lastDecayAt: z.string().datetime().nullable().optional()
})

export const PortraitFactRecordSchema = PortraitFactRecordFieldsSchema.transform(row => {
  const temporal = fillPortraitFactTemporalFields(row)
  return {
    ...row,
    validFrom: temporal.validFrom,
    validTo: temporal.validTo,
    learnedAt: temporal.learnedAt,
    lastDecayAt: row.lastDecayAt === undefined ? null : row.lastDecayAt
  }
})

export type PortraitFactRecord = z.output<typeof PortraitFactRecordSchema>

/** 编译门：进画像最低分。 */
export const PORTRAIT_ENTER_MIN_CREDIBILITY = 0.6
/** 行为来源进画像所需独立观察数。 */
export const PORTRAIT_BEHAVIOR_MIN_SOURCES = 1
/** 陈述 / 推断进画像所需独立来源类型数。 */
export const PORTRAIT_STATEMENT_MIN_SOURCE_TYPES = 2
/** 晋升：确认后初始分下限。 */
export const PORTRAIT_PROMOTE_FLOOR = 0.6
/** 晋升：确认后当轮分加成。 */
export const PORTRAIT_PROMOTE_CONFIRM_BONUS = 0.1
/** 批准后核实分。 */
export const PORTRAIT_APPROVE_SCORE = 0.8
/** 忽略后下限分。 */
export const PORTRAIT_DECLINE_SCORE = 0.2
/** trait 汇总：每个独立源 +0.05。 */
export const PORTRAIT_TRAIT_SOURCE_BONUS = 0.05
/** 行为事实初始分。 */
export const PORTRAIT_BEHAVIOR_INITIAL = 0.8
/** 推断事实初始分。 */
export const PORTRAIT_INFERENCE_INITIAL = 0.4

const SCORE_FLOOR = 0.2

/** 规范化槽内值（小写 trim）。 */
export function normalizePortraitValue(value: string): string {
  return value.trim().toLowerCase()
}

/** 主键。 */
export function buildPortraitFactId(ownerId: string, slot: ConditionSlot, value: string): string {
  return `${ownerId}\0${slot}\0${normalizePortraitValue(value)}`
}

/** 独立来源类型数（去重 type）。 */
export function countDistinctSourceTypes(sources: readonly PortraitFactSource[]): number {
  return new Set(sources.map(s => s.type)).size
}

/**
 * 编译门：进画像 ⇔ 非 invalid ∧ credibility≥0.6 ∧ 独立观察达标。
 * 行为 / 亲写确认（manual）/ 导入确认（imported）≥1 次观察即可；
 * 陈述/推断须 ≥2 个不同来源类型。
 */
export function shouldEnterPortrait(fact: {
  credibility: number
  state: PortraitFactState
  sources: readonly PortraitFactSource[]
}): boolean {
  if (fact.state === 'invalid') {
    return false
  }
  if (fact.credibility < PORTRAIT_ENTER_MIN_CREDIBILITY) {
    return false
  }
  if (fact.sources.length === 0) {
    return false
  }
  const singleSourceOk = fact.sources.filter(
    source => source.type === 'behavior' || source.type === 'manual' || source.type === 'imported'
  )
  if (singleSourceOk.length > 0) {
    return singleSourceOk.length >= PORTRAIT_BEHAVIOR_MIN_SOURCES
  }
  return countDistinctSourceTypes(fact.sources) >= PORTRAIT_STATEMENT_MIN_SOURCE_TYPES
}

/**
 * 解析离散态：invalid 优先；否则走 credibilityState。
 * hasCloseContradiction 由调用方按同槽多值判断。
 */
export function resolvePortraitFactState(
  credibility: number,
  options: { invalid?: boolean; hasCloseContradiction?: boolean } = {}
): PortraitFactState {
  if (options.invalid === true) {
    return 'invalid'
  }
  return credibilityState(credibility, options.hasCloseContradiction === true)
}

/**
 * owner 桶 remap 时同槽同值冲突合并：invalid 优先；sources 按 type+ref 取并集。
 * 目标行的 id / ownerId 由调用方写入（本函数不改键）。
 */
export function mergePortraitFactsForOwnerRemap(
  targetOwnerId: string,
  existing: PortraitFactRecord,
  incoming: PortraitFactRecord
): PortraitFactRecord {
  const sourceKey = (s: PortraitFactSource): string => `${s.type}\0${s.ref}`
  const sourceMap = new Map<string, PortraitFactSource>()
  for (const source of [...existing.sources, ...incoming.sources]) {
    const key = sourceKey(source)
    const prev = sourceMap.get(key)
    if (!prev || source.observedAt > prev.observedAt) {
      sourceMap.set(key, source)
    }
  }
  const sources = [...sourceMap.values()].slice(0, 64)
  const eitherInvalid = existing.state === 'invalid' || incoming.state === 'invalid'
  const credibility = eitherInvalid
    ? Math.min(existing.credibility, incoming.credibility, PORTRAIT_DECLINE_SCORE)
    : Math.max(existing.credibility, incoming.credibility)
  const state = resolvePortraitFactState(credibility, { invalid: eitherInvalid })
  const value = existing.value
  const createdAt =
    existing.createdAt <= incoming.createdAt ? existing.createdAt : incoming.createdAt
  const updatedAt =
    existing.updatedAt >= incoming.updatedAt ? existing.updatedAt : incoming.updatedAt
  const learnedAt =
    existing.learnedAt <= incoming.learnedAt ? existing.learnedAt : incoming.learnedAt
  const validFrom =
    existing.validFrom <= incoming.validFrom ? existing.validFrom : incoming.validFrom
  const validTo = eitherInvalid
    ? (existing.validTo ??
      incoming.validTo ??
      (existing.state === 'invalid' ? existing.updatedAt : incoming.updatedAt))
    : existing.validTo != null && incoming.validTo != null
      ? existing.validTo >= incoming.validTo
        ? existing.validTo
        : incoming.validTo
      : (existing.validTo ?? incoming.validTo)
  // 任一侧已清衰减标记 → null；否则保留较新的一次衰减戳
  const lastDecayAt =
    existing.lastDecayAt == null || incoming.lastDecayAt == null
      ? null
      : existing.lastDecayAt >= incoming.lastDecayAt
        ? existing.lastDecayAt
        : incoming.lastDecayAt
  const mergedBase = {
    id: buildPortraitFactId(targetOwnerId, existing.slot, value),
    ownerId: targetOwnerId,
    slot: existing.slot,
    value,
    credibility,
    state,
    sources,
    createdAt,
    updatedAt,
    validFrom,
    validTo,
    learnedAt,
    lastDecayAt
  }
  return {
    ...mergedBase,
    inPortrait: shouldEnterPortrait(mergedBase)
  }
}

/**
 * trait 读时汇总：max(源分数) + 每个独立源类型 × 0.05（钳制到 [0.2, 1]）。
 * 不落库。
 */
export function aggregateTraitScore(facts: readonly PortraitFactRecord[]): number {
  const active = facts.filter(f => f.state !== 'invalid')
  if (active.length === 0) {
    return SCORE_FLOOR
  }
  const maxScore = Math.max(...active.map(f => f.credibility))
  const typeSet = new Set<ConditionSource>()
  for (const fact of active) {
    for (const source of fact.sources) {
      typeSet.add(source.type)
    }
  }
  return clampCredibility(maxScore + typeSet.size * PORTRAIT_TRAIT_SOURCE_BONUS)
}

/** 晋升初始分：max(0.6, 确认后当轮分 + 0.1)。 */
export function computePromoteInitialScore(confirmedCredibility: number): number {
  return clampCredibility(
    Math.max(PORTRAIT_PROMOTE_FLOOR, confirmedCredibility + PORTRAIT_PROMOTE_CONFIRM_BONUS)
  )
}

/**
 * 确认晋升：无同行 → 新行；有同行 → 追加确认来源 + 跨类佐证 +0.15。
 * 返回下一行快照（调用方负责落库）。
 */
export function promoteConditionToPortraitFact(input: {
  existing: PortraitFactRecord | null
  ownerId: string
  condition: ScoredCondition
  nowIso: string
  sourceRef: string
}): PortraitFactRecord {
  const value = normalizePortraitValue(input.condition.value)
  const slot = input.condition.slot
  const id = buildPortraitFactId(input.ownerId, slot, value)

  if (!input.existing) {
    // 确认即跨类佐证：陈述 + 打开确认（行为）→ 两源类型，分过 0.6 门即可进画像
    const credibility = computePromoteInitialScore(input.condition.credibility)
    const sources: PortraitFactSource[] = [
      {
        type: input.condition.source === 'inference' ? 'inference' : 'statement',
        ref: input.sourceRef,
        score: input.condition.credibility,
        observedAt: input.nowIso
      },
      {
        type: 'behavior',
        ref: `open_confirm:${input.sourceRef}`,
        score: credibility,
        observedAt: input.nowIso
      }
    ]
    const temporal = fillPortraitFactTemporalFields({
      createdAt: input.nowIso,
      sources,
      learnedAt: input.nowIso,
      validFrom: input.nowIso,
      validTo: null
    })
    const draft = {
      id,
      ownerId: input.ownerId,
      slot,
      value,
      credibility,
      state: resolvePortraitFactState(credibility),
      sources,
      inPortrait: false,
      createdAt: input.nowIso,
      updatedAt: input.nowIso,
      lastDecayAt: null,
      ...temporal
    }
    return {
      ...draft,
      inPortrait: shouldEnterPortrait(draft)
    }
  }

  // 从证据快照起算再加跨类佐证，避免衰减封顶分锁死恢复
  const baseFromSources = Math.max(
    input.existing.credibility,
    ...input.existing.sources.map(s => s.score),
    input.condition.credibility
  )
  const nextCredibility = applyCredibilityEvent(baseFromSources, 'crossTypeCorroboration')
  const sources: PortraitFactSource[] = [
    ...input.existing.sources,
    {
      type: 'behavior',
      ref: `open_confirm:${input.sourceRef}`,
      score: nextCredibility,
      observedAt: input.nowIso
    }
  ]
  const draft = {
    ...input.existing,
    credibility: nextCredibility,
    sources,
    updatedAt: input.nowIso,
    state: resolvePortraitFactState(nextCredibility) as PortraitFactState,
    lastDecayAt: null,
    validTo: null
  }
  return {
    ...draft,
    inPortrait: shouldEnterPortrait(draft),
    state: draft.state
  }
}

/** 对已有事实施矛盾（dismiss）。 */
export function applyPortraitContradiction(
  fact: PortraitFactRecord,
  nowIso: string
): PortraitFactRecord {
  if (fact.state === 'invalid') {
    return fact
  }
  const credibility = applyCredibilityEvent(fact.credibility, 'contradiction')
  const draft = {
    ...fact,
    credibility,
    updatedAt: nowIso,
    state: resolvePortraitFactState(credibility)
  }
  return {
    ...draft,
    inPortrait: shouldEnterPortrait(draft)
  }
}

/** 用户批准推断项 → 0.8 已核实 + 进画像。 */
export function applyPortraitApprove(
  fact: PortraitFactRecord,
  nowIso: string,
  sourceRef = 'user_approve'
): PortraitFactRecord {
  const credibility = clampCredibility(PORTRAIT_APPROVE_SCORE)
  const sources: PortraitFactSource[] = [
    ...fact.sources,
    {
      type: 'statement',
      ref: sourceRef,
      score: credibility,
      observedAt: nowIso
    }
  ]
  const draft = {
    ...fact,
    credibility,
    sources,
    updatedAt: nowIso,
    state: 'verified' as const,
    inPortrait: true
  }
  return draft
}

/** 用户忽略 → invalid、分 0.2、出画像；行保留；补 validTo（何时不再为真）。 */
export function applyPortraitDecline(fact: PortraitFactRecord, nowIso: string): PortraitFactRecord {
  return {
    ...fact,
    credibility: PORTRAIT_DECLINE_SCORE,
    state: 'invalid',
    inPortrait: false,
    updatedAt: nowIso,
    validTo: fact.validTo ?? nowIso
  }
}

/**
 * 重评 inPortrait / state（编译时对已有行）。
 * invalid 行不改。
 */
export function reevaluatePortraitFact(
  fact: PortraitFactRecord,
  options: { hasCloseContradiction?: boolean; nowIso: string } = {
    nowIso: new Date().toISOString()
  }
): PortraitFactRecord {
  if (fact.state === 'invalid') {
    return { ...fact, inPortrait: false }
  }
  const state = resolvePortraitFactState(fact.credibility, {
    ...(options.hasCloseContradiction !== undefined
      ? { hasCloseContradiction: options.hasCloseContradiction }
      : {})
  })
  const draft = { ...fact, state, updatedAt: options.nowIso }
  return {
    ...draft,
    inPortrait: shouldEnterPortrait(draft)
  }
}

/** 站点类事实启发式：值像域名（含点且无空格）。 */
export function looksLikeSiteFact(value: string): boolean {
  const v = normalizePortraitValue(value)
  if (!v || v.includes(' ') || !v.includes('.')) {
    return false
  }
  // 粗过滤：至少一段.tld
  return /^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/i.test(v)
}

/**
 * 互斥槽同槽分差 ≤0.15 且不同 value → contested。
 * 多值槽（contentTerm / objectType）永不因并存计入。
 */
export function portraitContestedSlots(facts: readonly PortraitFactRecord[]): Set<string> {
  const bySlot = new Map<string, PortraitFactRecord[]>()
  for (const fact of facts) {
    if (fact.state === 'invalid') {
      continue
    }
    // validTo 已失效不参与「有争议」；与失效语义分开
    if (fact.validTo != null && fact.validTo !== '') {
      continue
    }
    if (!EXCLUSIVE_CONDITION_SLOTS.has(fact.slot)) {
      continue
    }
    const list = bySlot.get(fact.slot) ?? []
    list.push(fact)
    bySlot.set(fact.slot, list)
  }
  const contested = new Set<string>()
  for (const [slot, rows] of bySlot) {
    if (rows.length < 2) {
      continue
    }
    for (let i = 0; i < rows.length; i += 1) {
      for (let j = i + 1; j < rows.length; j += 1) {
        const left = rows[i]!
        const right = rows[j]!
        if (left.value === right.value) {
          continue
        }
        if (Math.abs(left.credibility - right.credibility) <= 0.15) {
          contested.add(slot)
        }
      }
    }
  }
  return contested
}

/**
 * §9.7 回答措辞档。
 * inferred = 纯推断来源，不得写成用户陈述；优先于 paraphrase/juxtapose。
 * contested → juxtapose；其余按分数。
 */
export type PortraitWordingKind =
  | 'paraphrase' // <0.6 未确认：你提过喜欢 X
  | 'hedged' // 0.6–0.8：你好像喜欢 X
  | 'direct' // ≥0.8：你喜欢 X
  | 'juxtapose' // 有争议：并列
  | 'inferred' // 纯推断来源：我猜你可能关注 X

export function portraitWordingKind(
  credibility: number,
  state: PortraitFactState,
  sourceTypes: readonly string[] = []
): PortraitWordingKind {
  if (state === 'invalid') {
    return 'paraphrase'
  }
  // 纯推断：不得写成用户陈述 / 假行为冲突
  if (sourceTypes.length > 0 && sourceTypes.every(type => type === 'inference')) {
    return 'inferred'
  }
  if (state === 'contested') {
    return 'juxtapose'
  }
  if (credibility >= 0.8) {
    return 'direct'
  }
  if (credibility >= 0.6) {
    return 'hedged'
  }
  return 'paraphrase'
}

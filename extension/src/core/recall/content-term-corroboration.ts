/**
 * 内容佐证门（Normative · 2026-09-11）：
 * `contentTerms` 非空时，邻域候选须对至少一个内容词有库内词面佐证；
 * 禁止仅靠弱 embedding / RRF / outcome 对交卷。
 * 佐证与 Filter 同源：剥掉弱偏好残留后再判。
 */

import type { MemoryItem } from '@/core/memory/memory-item'
import type { ParsedRecallClue, RecallObjectType } from '@/core/recall/parse-recall-clue-types'
import type { NoteMatchSet } from '@/core/recall/note-match'
import type { RecallMatch } from '@/core/recall/recall-result'
import {
  collectFilterIndexFields,
  compactRecallText,
  expandRecallHostClueVariants,
  extractOrthographicAcronyms,
  latinInflectionVariants,
  looksLikeRecallHostClue,
  normalizeRecallText,
  stripRecallHostWwwPrefix
} from '@/core/recall/keyword-filter'
import { RECALL_ORTHOGRAPHIC_ACRONYM_MAX_LEN } from '@/core/recall/keyword-filter-weights'
import { timeConfidenceForRelativeLabel } from '@/core/recall/parse-recall-clue'
import { promoteClueSurfaceBridgeTermsToContent } from '@/core/recall/understand/ground-llm-parse-slots'

/**
 * 弱偏好/发令残留：可进 contentTerms，但不得当 Filter 词面，也不得单独撑过佐证门。
 * 检索/佐证统一经 {@link retrievalContentTerms}；展示侧用 {@link effectiveContentTermsForRecall}。
 * 调用方从此处 import，避免多文件 re-export 让 reviewer 误判为「同源多路径」。
 *
 * 注意：情绪词/状态词（如 bored、tired）常是真实主题词（如标题 The joy of being bored），
 * 不得进本表。助手发令类由 `shouldSkipRecallAsZeroAnchor` + `ASSISTANT_IMPERATIVE_SURFACES`
 * 按通用规则拦截，不得靠剥掉某个具体词误伤内容找回。
 */
const WEAK_PREFERENCE_RESIDUAL_TERMS = new Set([
  'play',
  'put',
  'like',
  'love',
  'want',
  'some',
  'from',
  'feel',
  'please',
  'me',
  'pick',
  'something',
  'fun',
  'for',
  'recommend',
  'suggest',
  'good',
  'should',
  'tonight',
  'watch',
  'watching'
])

/**
 * 展示/理解回声用内容词：仅 `contentTerms`，剥掉弱偏好残留。
 * **不含** `bridgeTerms`（跨语言桥接仅检索用，禁止进 UI「理解成」）。
 * Filter / 佐证门请用 {@link retrievalContentTerms}，禁止调用方自行拼接 bridgeTerms。
 */
export function effectiveContentTermsForRecall(parsed: ParsedRecallClue): string[] {
  return parsed.contentTerms.filter(term => {
    const normalized = normalizeRecallText(term)
    if (!normalized) {
      return false
    }
    return !WEAK_PREFERENCE_RESIDUAL_TERMS.has(normalized)
  })
}

/**
 * 检索/Filter 词集：`contentTerms ∪ bridgeTerms`（剥弱残留、去重、归一化）。
 * 用于倒排 / keyword Filter / topic 派生等**检索**面。
 * **交付硬佐证**须用 {@link corroborationTermsFromParsed} 分计 content / bridge，
 * 禁止把本函数结果整表当 contentTerms 喂给佐证门（单桥接假命中）。
 * UI 展示继续用 {@link effectiveContentTermsForRecall} / 原始 contentTerms。
 */
export function retrievalContentTerms(parsed: ParsedRecallClue): string[] {
  return normalizeContentTermsForCorroboration([
    ...parsed.contentTerms,
    ...(parsed.bridgeTerms ?? [])
  ])
}

/**
 * 佐证门用词集：content 与 bridge **分计**（均剥弱残留）。
 * 线索原文已出现的 bridge 先升 content（见 {@link promoteClueSurfaceBridgeTermsToContent}），
 * 再分计；未升的桥接词单独命中字段不构成主题佐证，须第二独立证据（见 {@link itemCorroboratesContentTerms}）。
 */
export function corroborationTermsFromParsed(parsed: ParsedRecallClue): {
  contentTerms: string[]
  bridgeTerms: string[]
} {
  const promoted = promoteClueSurfaceBridgeTermsToContent(
    parsed.raw,
    parsed.contentTerms,
    parsed.bridgeTerms ?? []
  )
  return {
    contentTerms: normalizeContentTermsForCorroboration(promoted.contentTerms),
    bridgeTerms: normalizeContentTermsForCorroboration(promoted.bridgeTerms)
  }
}

/** 内容佐证可选参：桥接分计 + 强语义第二证据 + 类型命中。 */
export type ContentTermCorroborationOptions = {
  /**
   * 跨语言桥接词（与 contentTerms 分计）。
   * 单独命中标题/URL/正文子串或词干 **不**构成主题佐证。
   */
  bridgeTerms?: readonly string[]
  /**
   * 强语义分已过既有门槛时，可作为「单桥接」的第二独立证据。
   * 仅调用方显式声明；禁止把普通 embedding 弱近邻自动当成强语义。
   */
  strongSemantic?: boolean
  /**
   * 按条目声明强语义（Hybrid 按余弦门槛生成）。
   * 与 {@link strongSemantic} 任一成立即可；禁止对整池一刀切冒充。
   */
  strongSemanticItemIds?: ReadonlySet<string>
  /**
   * 线索解析出的明确类型约束（`ParsedRecallClue.objectTypes`）。
   * 空 / 未传 → 类型命中为假；不得把无约束当命中。
   */
  objectTypes?: readonly RecallObjectType[]
  /**
   * 既有类型判定（交付路径传 `memoryItemMatchesObjectType`）。
   * 有 `objectTypes` 时须传；未传 → 类型命中为假。
   */
  matchesObjectType?: (item: MemoryItem, objectType: RecallObjectType) => boolean
}

/** 该条目是否具备强语义第二证据声明。 */
function itemHasStrongSemanticDeclaration(
  itemId: string,
  options?: ContentTermCorroborationOptions
): boolean {
  return options?.strongSemantic === true || options?.strongSemanticItemIds?.has(itemId) === true
}

/**
 * 类型命中：线索有明确类型约束，且本条目与约束一致（既有判定函数）。
 * 无约束 / 无判定函数 → 假。
 */
function itemHasObjectTypeMatch(
  item: MemoryItem,
  options?: ContentTermCorroborationOptions
): boolean {
  const types = options?.objectTypes
  if (!types || types.length === 0) {
    return false
  }
  const matches = options?.matchesObjectType
  if (!matches) {
    return false
  }
  return types.some(type => matches(item, type))
}

/**
 * 组装佐证 options 的类型约束段（有明确 objectTypes 时才写入）。
 * 调用方传入既有 `memoryItemMatchesObjectType`，禁止平行类型体系。
 */
export function withObjectTypeCorroborationOptions(
  objectTypes: readonly RecallObjectType[] | undefined,
  matchesObjectType: (item: MemoryItem, objectType: RecallObjectType) => boolean
): Pick<ContentTermCorroborationOptions, 'objectTypes' | 'matchesObjectType'> | undefined {
  if (!objectTypes || objectTypes.length === 0) {
    return undefined
  }
  return { objectTypes, matchesObjectType }
}

/** 与 orchestrate.resolveEffectiveTimeConfidence 对齐（避免循环依赖）。 */
function effectiveTimeConfidenceForReopen(parsed: ParsedRecallClue): 'high' | 'low' | undefined {
  const hasRecentSaved = Boolean(parsed.behaviorHints?.includes('recently_saved'))
  if (!parsed.timeRange && !hasRecentSaved) {
    return undefined
  }
  if (parsed.timeConfidence) {
    return parsed.timeConfidence
  }
  if (parsed.timeRange) {
    if (hasRecentSaved && parsed.timeRange.label === 'recent') {
      return 'high'
    }
    return timeConfidenceForRelativeLabel(parsed.timeRange.label)
  }
  // 无显式 timeRange、仅刚存 → 合成 recent 按 high（ADR-011）
  if (hasRecentSaved) {
    return 'high'
  }
  return undefined
}

/** 归一化后可用于佐证的 contentTerms（去空、去重、剥弱残留）。 */
export function normalizeContentTermsForCorroboration(
  contentTerms: readonly string[] | undefined
): string[] {
  if (!contentTerms || contentTerms.length === 0) {
    return []
  }
  const seen = new Set<string>()
  const out: string[] = []
  for (const term of contentTerms) {
    const normalized = normalizeRecallText(term)
    if (!normalized || seen.has(normalized)) {
      continue
    }
    if (WEAK_PREFERENCE_RESIDUAL_TERMS.has(normalized)) {
      continue
    }
    seen.add(normalized)
    out.push(normalized)
  }
  return out
}

/**
 * 单字段是否词面命中 contentTerm（与 keyword-filter exact 路径对齐：
 * 包含、compact、拉丁屈折、host www 变体、形态缩写；无同义词表 / 民间缩写词典）。
 */
export function fieldCorroboratesTerm(originalField: string, term: string): boolean {
  const fieldText = normalizeRecallText(originalField)
  const compactField = compactRecallText(originalField)
  const compactTerm = compactRecallText(term)
  if (!fieldText || !term) {
    return false
  }
  if (fieldText.includes(term) || compactField.includes(term)) {
    return true
  }
  if (compactTerm.length >= 2 && compactField.includes(compactTerm)) {
    return true
  }
  for (const variant of latinInflectionVariants(term)) {
    if (variant === term) {
      continue
    }
    if (fieldText.includes(variant) || compactField.includes(compactRecallText(variant))) {
      return true
    }
  }
  if (looksLikeRecallHostClue(compactTerm)) {
    for (const hostVariant of expandRecallHostClueVariants(term)) {
      const compactVariant = compactRecallText(hostVariant)
      if (compactField.includes(compactVariant) || fieldText.includes(hostVariant)) {
        return true
      }
    }
    const tokenHost = stripRecallHostWwwPrefix(compactTerm.split('/')[0] ?? compactTerm)
    const fieldHost = stripRecallHostWwwPrefix(compactField.split('/')[0] ?? compactField)
    if (tokenHost.length >= 4 && fieldHost.includes(tokenHost)) {
      return true
    }
  }
  // 形态缩写（与 keyword-filter.shortLatinTokenHitsField 对齐；传原文保留大小写边界）
  if (
    term.length >= 2 &&
    term.length <= RECALL_ORTHOGRAPHIC_ACRONYM_MAX_LEN &&
    /^[a-z][a-z0-9]*$/i.test(term)
  ) {
    const needle = term.toLowerCase()
    if (
      extractOrthographicAcronyms(originalField).some(
        acronym => acronym === needle || acronym.startsWith(needle)
      )
    ) {
      return true
    }
  }
  return false
}

/** url / domain 字段：禁止用 URL path 子串假佐证（如 research ⊂ research_and_citation）。 */
const URL_OR_DOMAIN_FIELDS = new Set(['url', 'domain'])

/**
 * 从 url 或 domain 字段抽出 host（小写、去 www）。
 * path / query 一律丢掉，避免 path 词面冒充内容佐证。
 */
function hostFromUrlOrDomainField(text: string): string {
  const trimmed = text.trim()
  if (!trimmed) {
    return ''
  }
  try {
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) {
      return stripRecallHostWwwPrefix(new URL(trimmed).hostname.toLowerCase())
    }
  } catch {
    // 非绝对 URL：按裸 host / domain 处理
  }
  const bareHost = trimmed.split('/')[0]?.split('?')[0] ?? ''
  return stripRecallHostWwwPrefix(normalizeRecallText(bareHost))
}

/**
 * url/domain 是否允许用该 term 佐证：
 * - host 形态线索（example.com）→ 走既有 fieldCorroboratesTerm
 * - 品牌短词（slack）→ 仅对齐 host 标签（slack.com），不对齐 path
 */
function urlOrDomainFieldCorroboratesTerm(fieldText: string, term: string): boolean {
  if (looksLikeRecallHostClue(term)) {
    return fieldCorroboratesTerm(fieldText, term)
  }
  const host = hostFromUrlOrDomainField(fieldText)
  if (!host || !term) {
    return false
  }
  return host.split('.').some(label => label === term)
}

/**
 * 单索引字段是否可作 contentTerm 佐证（url/domain 受限，防 path 假命中）。
 */
export function indexFieldCorroboratesTerm(
  fieldName: string,
  fieldText: string,
  term: string
): boolean {
  if (URL_OR_DOMAIN_FIELDS.has(fieldName)) {
    return urlOrDomainFieldCorroboratesTerm(fieldText, term)
  }
  return fieldCorroboratesTerm(fieldText, term)
}

/**
 * 摘录正文类字段：书签无对等长正文，**长**正文单独命中不得抬成确定卡（交付同标准）。
 * 短正文（≤ {@link STRONG_CORROBORATION_BODY_MAX_CHARS}）与书签标题同权，可撑 `top_pick`。
 * 检索/入池佐证仍认全部正文字段；`top_pick` 须看 {@link itemHasStrongDeliveryCorroboration}。
 */
export const BODY_CORROBORATION_FIELDS = new Set(['textExcerpt', 'excerptContext'])

/** 正文按「标题尺度」计强佐证的长度上限（字符；超出则仅弱佐证）。 */
export const STRONG_CORROBORATION_BODY_MAX_CHARS = 160

/** 该索引字段是否可计为强佐证紧凑字段（长正文排除）。 */
function isStrongCorroborationField(fieldName: string, fieldText: string): boolean {
  if (!BODY_CORROBORATION_FIELDS.has(fieldName)) {
    return true
  }
  return fieldText.trim().length <= STRONG_CORROBORATION_BODY_MAX_CHARS
}

/** 单条候选的 content / bridge 票数与是否过佐证门（只读；不改门规则）。 */
export type ContentTermCorroborationCounts = {
  /** 命中索引字段的有效 content 词数 */
  contentHitCount: number
  /** 命中非正文紧凑字段的有效 content 词数（title/note/url…） */
  compactContentHitCount: number
  /** 命中索引字段的有效 bridge 词数 */
  bridgeHitCount: number
  /** 是否具备强语义第二证据声明 */
  strongSemantic: boolean
  /** 是否过佐证门（与 {@link itemCorroboratesContentTerms} 同口径） */
  corroborated: boolean
}

/** 条目字段是否命中某一佐证词（url/domain 受限）；可选仅计强佐证紧凑字段。 */
function itemFieldsHitTerm(
  item: MemoryItem,
  term: string,
  options?: { compactOnly?: boolean }
): boolean {
  const fields = collectFilterIndexFields(item)
  return fields.some(field => {
    if (options?.compactOnly && !isStrongCorroborationField(field.field, field.text)) {
      return false
    }
    return indexFieldCorroboratesTerm(field.field, field.text, term)
  })
}

/**
 * 分计 content / bridge 票数并判定是否过佐证门。
 * 规则与 {@link itemCorroboratesContentTerms} 同一实现；本函数仅多返回票数供 DEV 观测。
 */
export function countItemContentTermCorroboration(
  item: MemoryItem,
  contentTerms: readonly string[] | undefined,
  noteMatches?: NoteMatchSet,
  options?: ContentTermCorroborationOptions
): ContentTermCorroborationCounts {
  const content = normalizeContentTermsForCorroboration(contentTerms)
  const bridge = normalizeContentTermsForCorroboration(options?.bridgeTerms)
  const strongSemantic = itemHasStrongSemanticDeclaration(item.id, options)
  if (content.length === 0 && bridge.length === 0) {
    return {
      contentHitCount: 0,
      compactContentHitCount: 0,
      bridgeHitCount: 0,
      strongSemantic,
      corroborated: true
    }
  }
  if (noteMatches?.has(item.id)) {
    return {
      contentHitCount: 0,
      compactContentHitCount: 0,
      bridgeHitCount: 0,
      strongSemantic,
      corroborated: true
    }
  }
  const contentHitCount = content.filter(term => itemFieldsHitTerm(item, term)).length
  const compactContentHitCount = content.filter(term =>
    itemFieldsHitTerm(item, term, { compactOnly: true })
  ).length
  if (contentHitCount >= 1) {
    return {
      contentHitCount,
      compactContentHitCount,
      bridgeHitCount: bridge.filter(term => itemFieldsHitTerm(item, term)).length,
      strongSemantic,
      corroborated: true
    }
  }
  const bridgeHitCount = bridge.filter(term => itemFieldsHitTerm(item, term)).length
  if (bridgeHitCount >= 2) {
    return {
      contentHitCount,
      compactContentHitCount,
      bridgeHitCount,
      strongSemantic,
      corroborated: true
    }
  }
  if (bridgeHitCount >= 1 && strongSemantic) {
    return {
      contentHitCount,
      compactContentHitCount,
      bridgeHitCount,
      strongSemantic,
      corroborated: true
    }
  }
  // 第四条：单桥接 + 类型命中（线索有明确类型约束且条目一致）
  if (bridgeHitCount >= 1 && itemHasObjectTypeMatch(item, options)) {
    return {
      contentHitCount,
      compactContentHitCount,
      bridgeHitCount,
      strongSemantic,
      corroborated: true
    }
  }
  return {
    contentHitCount,
    compactContentHitCount,
    bridgeHitCount,
    strongSemantic,
    corroborated: false
  }
}

/**
 * 是否具备抬 `top_pick` 的强佐证（摘录/书签同标准）。
 * 弱佐证（仅正文撞词、或仅 bridge+类型）可入池标猜测，不得确定卡。
 */
export function itemHasStrongDeliveryCorroboration(
  item: MemoryItem,
  contentTerms: readonly string[] | undefined,
  noteMatches?: NoteMatchSet,
  options?: ContentTermCorroborationOptions
): boolean {
  const content = normalizeContentTermsForCorroboration(contentTerms)
  const bridge = normalizeContentTermsForCorroboration(options?.bridgeTerms)
  if (content.length === 0 && bridge.length === 0) {
    // 无词面约束时不靠本函数挡 top_pick（由分数门等负责）
    return true
  }
  if (noteMatches?.has(item.id)) {
    return true
  }
  const counts = countItemContentTermCorroboration(item, content, noteMatches, options)
  if (!counts.corroborated) {
    return false
  }
  // 紧凑字段 content，或 ≥2 个 content（多词共现，含长正文）→ 强
  if (counts.compactContentHitCount >= 1 || counts.contentHitCount >= 2) {
    return true
  }
  // 双桥接 / 桥接+强语义：独立第二证据，可确定
  if (counts.bridgeHitCount >= 2) {
    return true
  }
  if (counts.bridgeHitCount >= 1 && counts.strongSemantic) {
    return true
  }
  // 仅长正文单 content、或仅 bridge+类型 → 弱佐证
  return false
}

/**
 * 条目索引字段是否对 content / bridge 有足够词面佐证，或有命题锚（设计稿 §2.1 选 A）。
 * noteMatches 有该源 id 即通过（第 0 条 + 七条件已在构建集时验过，此处只查集）。
 * **url/domain 不吃 path 子串**（NEG-05：bridge「research」撞 owl.purdue path）。
 *
 * 桥接分计（Normative · 2026-12-18；类型命中路径 2026-12-19）：
 * - 任一 **content** 词命中字段 → 通过（同语言词面）
 * - 仅 **bridge** 命中：须 ≥2 个独立桥接词命中，或 1 个桥接 + `strongSemantic`，
 *   或 1 个桥接 + 类型命中（线索有明确 `objectTypes` 且条目匹配）
 * - 单桥接撞标题子串且无第二证据（如黑洞→blackout）→ **不**通过
 */
export function itemCorroboratesContentTerms(
  item: MemoryItem,
  contentTerms: readonly string[] | undefined,
  noteMatches?: NoteMatchSet,
  options?: ContentTermCorroborationOptions
): boolean {
  return countItemContentTermCorroboration(item, contentTerms, noteMatches, options).corroborated
}

/**
 * 状态文 / 归因：只保留真实出现在邻域卡片索引字段中的 contentTerms。
 * 不过包含校验的词不得写入「对上了…这类措辞」。
 */
export function filterContentTermsAppearingOnMatches(
  terms: readonly string[],
  matches: readonly RecallMatch[]
): string[] {
  if (terms.length === 0 || matches.length === 0) {
    return []
  }
  const out: string[] = []
  const seen = new Set<string>()
  for (const raw of terms) {
    const term = normalizeRecallText(raw)
    if (!term || seen.has(term)) {
      continue
    }
    const appears = matches.some(match => {
      const fields = collectFilterIndexFields(match.item)
      return fields.some(field => indexFieldCorroboratesTerm(field.field, field.text, term))
    })
    if (!appears) {
      continue
    }
    seen.add(term)
    out.push(raw.trim() || term)
  }
  return out
}

/**
 * 有有效 content / bridge 词时只保留有佐证的命中；两边皆空则原样返回。
 */
export function filterMatchesByContentTermCorroboration(
  matches: RecallMatch[],
  contentTerms: readonly string[] | undefined,
  noteMatches?: NoteMatchSet,
  options?: ContentTermCorroborationOptions
): RecallMatch[] {
  const content = normalizeContentTermsForCorroboration(contentTerms)
  const bridge = normalizeContentTermsForCorroboration(options?.bridgeTerms)
  if (content.length === 0 && bridge.length === 0) {
    return matches
  }
  return matches.filter(match =>
    itemCorroboratesContentTerms(match.item, content, noteMatches, {
      ...(bridge.length > 0 ? { bridgeTerms: bridge } : {}),
      ...(options?.strongSemantic === true ? { strongSemantic: true } : {}),
      ...(options?.strongSemanticItemIds && options.strongSemanticItemIds.size > 0
        ? { strongSemanticItemIds: options.strongSemanticItemIds }
        : {}),
      ...(options?.objectTypes && options.objectTypes.length > 0
        ? { objectTypes: options.objectTypes }
        : {}),
      ...(options?.matchesObjectType ? { matchesObjectType: options.matchesObjectType } : {})
    })
  )
}

/**
 * Hybrid-mode 软佐证 penalty（实验三修复 · 2026-09-20）：
 * Hybrid 路径已有 embedding 独立验证，不应被 understanding 层的 contentTerms 错误 hard-filter。
 * 改为：未佐证项 score 扣 penalty，候选项降序排序，但保留命中。
 * penalty 大小：参照 `RECALL_ORCHESTRATION_*` 加成（3–12），取中段 8 避免压过 keyword hit。
 * 保证 score ∈ [1, +∞)：避免和 filterKeywordMatchesBeforeCollapse 的 minScore 冲突。
 *
 * @param matches 已打分候选（含 matchedFields 标记 embedding/title 等）
 * @param contentTerms understanding 层解析的 contentTerms
 * @returns 已应用佐证 penalty 的候选（未佐证得分降；佐证项原样）
 */
export const HYBRID_CORROBORATION_SOFT_PENALTY = 8

export function softPenalizeMatchesByContentTermCorroboration(
  matches: RecallMatch[],
  contentTerms: readonly string[] | undefined,
  noteMatches?: NoteMatchSet,
  options?: ContentTermCorroborationOptions
): RecallMatch[] {
  const content = normalizeContentTermsForCorroboration(contentTerms)
  const bridge = normalizeContentTermsForCorroboration(options?.bridgeTerms)
  if ((content.length === 0 && bridge.length === 0) || matches.length === 0) {
    return matches
  }
  const corroborationOpts: ContentTermCorroborationOptions = {
    ...(bridge.length > 0 ? { bridgeTerms: bridge } : {}),
    ...(options?.strongSemantic === true ? { strongSemantic: true } : {}),
    ...(options?.strongSemanticItemIds && options.strongSemanticItemIds.size > 0
      ? { strongSemanticItemIds: options.strongSemanticItemIds }
      : {}),
    ...(options?.objectTypes && options.objectTypes.length > 0
      ? { objectTypes: options.objectTypes }
      : {}),
    ...(options?.matchesObjectType ? { matchesObjectType: options.matchesObjectType } : {})
  }
  return matches.map(match => {
    if (itemCorroboratesContentTerms(match.item, content, noteMatches, corroborationOpts)) {
      return match
    }
    const penalizedScore = Math.max(1, match.score - HYBRID_CORROBORATION_SOFT_PENALTY)
    return {
      ...match,
      score: penalizedScore
    }
  })
}

/**
 * high 时间硬筛（含刚存合成）+ 非空有效 contentTerms + 佐证后 0 条 → 应尝试一次时间 soft 回退。
 */
export function shouldAttemptTimeSoftReopen(
  parsed: ParsedRecallClue,
  corroboratedCount: number
): boolean {
  if (corroboratedCount > 0) {
    return false
  }
  if (retrievalContentTerms(parsed).length === 0) {
    return false
  }
  const hasTimeConstraint =
    Boolean(parsed.timeRange) || Boolean(parsed.behaviorHints?.includes('recently_saved'))
  if (!hasTimeConstraint) {
    return false
  }
  return effectiveTimeConfidenceForReopen(parsed) === 'high'
}

/**
 * 构造时间 soft 回退用的 Parsed：保留槽位，强制 timeConfidence=low（不硬切窗外）。
 * 无显式 timeRange 的刚存也可 soft（confidence 降为 low）。
 */
export function parsedClueForTimeSoftReopen(parsed: ParsedRecallClue): ParsedRecallClue {
  return {
    ...parsed,
    timeConfidence: 'low'
  }
}

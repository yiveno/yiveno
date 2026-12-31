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
  asciiWordBoundaryContains,
  collectFilterIndexFields,
  compactRecallText,
  expandRecallHostClueVariants,
  extractOrthographicAcronyms,
  isShortAsciiAlnumToken,
  latinInflectionVariants,
  looksLikeRecallHostClue,
  normalizeRecallText,
  splitHyphenUnderscoreVariants,
  stripRecallHostWwwPrefix,
  tokenAllowsCompactSubstring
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
  'watching',
  'watched',
  'view',
  'viewed',
  'saw',
  'read',
  'saved',
  'save',
  'collected',
  'collect',
  'stored',
  'store',
  // 个人金库意图动词：不进硬过滤 / 佐证门（类型·时间·作者仍硬约束）
  '看',
  '看过',
  '看看',
  '收藏',
  '收藏过',
  '存',
  '存过',
  '读',
  '读过'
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
    parsed.bridgeTerms ?? [],
    {
      // 只透传已消费 objectTypes；佐证判定公式一行不动
      ...(parsed.objectTypes && parsed.objectTypes.length > 0
        ? { consumedObjectTypes: parsed.objectTypes }
        : {})
    }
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
  /**
   * 词面文档频（归一化 term → df）；与 {@link corpusDocumentCount} 一起走单调 IDF。
   * 须含 content + bridge（见 {@link buildContentTermDocumentFrequency}）。未传则相对长度退化。
   */
  termDocumentFrequency?: ReadonlyMap<string, number>
  /** 语料文档数（倒排/邻域池规模）；与 termDocumentFrequency 成对。 */
  corpusDocumentCount?: number
  /**
   * 用户显式指向附注（noteHint）；absent=0 时允许 content 强出口仅靠 note 类字段（附注找回）。
   */
  noteHint?: boolean
}

/**
 * 单调递减 IDF：`log((nDoc+1)/(df+1))`。
 * 高 df → 低分；**禁止**再复用半池切割公式 `scoreNarrowExampleDocFreq`。
 */
export function contentTermIdf(df: number, nDoc: number): number {
  if (nDoc <= 0) {
    return 0
  }
  const safeDf = Math.max(0, df)
  return Math.log((nDoc + 1) / (safeDf + 1))
}

/** 高 df 泛词硬阈值：语料够大且覆盖率 ≥ 此值 → 区分性分为 0。 */
export const CONTENT_TERM_HIGH_DF_COVERAGE_MAX = 0.25

/** 启用高 df 硬阈值的最小语料规模。 */
export const CONTENT_TERM_HIGH_DF_MIN_CORPUS = 8

/** 低覆盖率词豁免同桶 0.75 相对截断：df/nDoc ≤ 此值且 score&gt;0 仍进区分核（纠错十五）。 */
export const CONTENT_TERM_LOW_DF_COVERAGE_EXEMPT = 0.1

/** 从 df 表取词面文档频（缺键视为 0）。 */
function dfOfTerm(term: string, dfMap: ReadonlyMap<string, number> | undefined): number {
  if (!dfMap) {
    return 0
  }
  const normalized = normalizeRecallText(term)
  if (dfMap.has(normalized)) {
    return dfMap.get(normalized) as number
  }
  return dfMap.get(term) ?? 0
}

/** 词面主脚本：相对长度只在同脚本内比较，避免英/中双语 content 互杀（漫威 vs marvel）。 */
function contentTermPrimaryScript(term: string): 'latin' | 'cjk' | 'other' {
  if (/[\u4e00-\u9fff]/.test(term)) {
    return 'cjk'
  }
  if (/^[a-z0-9][a-z0-9_-]*$/i.test(term)) {
    return 'latin'
  }
  return 'other'
}

/**
 * 单词区分性分（越高越像主题核心词）。
 * **有 df 且 nDoc ≥ {@link CONTENT_TERM_HIGH_DF_MIN_CORPUS}：** 单调 IDF {@link contentTermIdf}；
 * 覆盖率 ≥ {@link CONTENT_TERM_HIGH_DF_COVERAGE_MAX} 硬置 0。df=0 本函数返回 0，
 * 由 {@link selectDistinctiveContentTerms} 抬到 idf(1) 作缺席核心基线。
 * **语料过小 / 无 df：** 拉丁等权 1；CJK 同脚本相对长度（非闭集词表）。
 */
export function scoreContentTermDistinctiveness(
  term: string,
  allTerms: readonly string[],
  options?: {
    termDocumentFrequency?: ReadonlyMap<string, number>
    corpusDocumentCount?: number
  }
): number {
  const normalized = normalizeRecallText(term)
  if (!normalized) {
    return 0
  }
  const nDoc = options?.corpusDocumentCount
  const dfMap = options?.termDocumentFrequency
  // 与 selectDistinctiveContentTerms 同口径：语料够大才走 IDF
  if (nDoc != null && nDoc >= CONTENT_TERM_HIGH_DF_MIN_CORPUS && dfMap) {
    const df = dfOfTerm(normalized, dfMap)
    if (df <= 0) {
      return 0
    }
    if (df / nDoc >= CONTENT_TERM_HIGH_DF_COVERAGE_MAX) {
      return 0
    }
    return contentTermIdf(df, nDoc)
  }
  const script = contentTermPrimaryScript(normalized)
  if (script === 'latin') {
    return 1
  }
  const sameScript = allTerms
    .map(t => normalizeRecallText(t))
    .filter(t => t && contentTermPrimaryScript(t) === script)
  const maxLen = Math.max(1, ...sameScript.map(t => t.length || 0))
  return normalized.length / maxLen
}

/**
 * 从 content/bridge 词集选出区分性主题词（核心词）。
 * 同脚本内：低于该脚本 max×0.75 的短/泛词不进核心集；跨脚本互不降权。
 * **df 路径**仅当 nDoc ≥ {@link CONTENT_TERM_HIGH_DF_MIN_CORPUS}；过小退回相对长度。
 * **df=0 语义：** 全员缺席 → 空核；存在缺席词时：
 * - 缺席核仍进核（idf(1) 基线），供覆盖率 / 缺席侧门；
 * - **在库词**按「在库 max×0.75」过门，不得被缺席 idf(1) 抬门误杀真稀缺命中
 *   （例：clue 含 extension 但 path 不吃词面 → df=0，不得切掉 chrome/migration）。
 * 高覆盖率泛词仍由 {@link scoreContentTermDistinctiveness} 硬置 0。
 */
export function selectDistinctiveContentTerms(
  contentTerms: readonly string[],
  options?: {
    termDocumentFrequency?: ReadonlyMap<string, number>
    corpusDocumentCount?: number
  }
): string[] {
  const normalized = normalizeContentTermsForCorroboration(contentTerms)
  if (normalized.length === 0) {
    return []
  }
  const nDoc = options?.corpusDocumentCount
  const dfMap = options?.termDocumentFrequency
  // 语料过小：IDF 无统计意义（全覆盖词 idf→0 会误杀真核）→ 退回相对长度
  const useDf = nDoc != null && nDoc >= CONTENT_TERM_HIGH_DF_MIN_CORPUS && dfMap != null

  if (useDf) {
    const dfs = normalized.map(term => dfOfTerm(term, dfMap))
    if (dfs.every(df => df <= 0)) {
      return []
    }
    const hasAbsent = dfs.some(df => df <= 0)
    const idfAtOne = contentTermIdf(1, nDoc)
    const scored = normalized.map((term, index) => {
      const df = dfs[index]!
      const score = df <= 0 ? idfAtOne : scoreContentTermDistinctiveness(term, normalized, options)
      return { term, script: contentTermPrimaryScript(term), score, df }
    })
    const distinctive: string[] = []
    for (const script of ['latin', 'cjk', 'other'] as const) {
      const bucket = scored.filter(row => row.script === script)
      if (bucket.length === 0) {
        continue
      }
      if (hasAbsent && bucket.some(row => row.df <= 0)) {
        // 缺席核：一律进核（score=idf(1)）
        for (const row of bucket) {
          if (row.df <= 0 && row.score > 0) {
            distinctive.push(row.term)
          }
        }
        // 在库词：相对在库 max，不被缺席 idf(1) 抬门
        const present = bucket.filter(row => row.df > 0 && row.score > 0)
        if (present.length > 0) {
          const presentMax = Math.max(...present.map(row => row.score))
          const presentThreshold = presentMax * 0.75
          for (const row of present) {
            if (
              row.score >= presentThreshold ||
              (row.df > 0 && nDoc > 0 && row.df / nDoc <= CONTENT_TERM_LOW_DF_COVERAGE_EXEMPT)
            ) {
              distinctive.push(row.term)
            }
          }
        }
        continue
      }
      const bucketMax = Math.max(...bucket.map(row => row.score))
      if (bucketMax <= 0) {
        continue
      }
      const threshold = bucketMax * 0.75
      for (const row of bucket) {
        if (
          row.score >= threshold ||
          (row.df > 0 &&
            nDoc > 0 &&
            row.df / nDoc <= CONTENT_TERM_LOW_DF_COVERAGE_EXEMPT &&
            row.score > 0)
        ) {
          distinctive.push(row.term)
        }
      }
    }
    return distinctive
  }

  const scored = normalized.map(term => ({
    term,
    script: contentTermPrimaryScript(term),
    score: scoreContentTermDistinctiveness(term, normalized, options)
  }))
  const maxScore = Math.max(...scored.map(row => row.score))
  if (maxScore <= 0) {
    return []
  }
  const distinctive: string[] = []
  for (const script of ['latin', 'cjk', 'other'] as const) {
    const bucket = scored.filter(row => row.script === script)
    if (bucket.length === 0) {
      continue
    }
    const bucketMax = Math.max(...bucket.map(row => row.score))
    if (bucketMax <= 0) {
      continue
    }
    const threshold = bucketMax * 0.75
    for (const row of bucket) {
      if (row.score >= threshold) {
        distinctive.push(row.term)
      }
    }
  }
  return distinctive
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

/** 佐证侧字段命中（与 keyword-filter `fieldTextHitsNeedle` 同口径）。 */
function corroborationFieldHitsNeedle(
  fieldText: string,
  compactField: string,
  needle: string,
  compactNeedle: string
): boolean {
  if (isShortAsciiAlnumToken(needle)) {
    return asciiWordBoundaryContains(fieldText, needle)
  }
  if (fieldText.includes(needle)) {
    return true
  }
  if (
    tokenAllowsCompactSubstring(needle) &&
    compactNeedle.length >= 2 &&
    compactField.includes(compactNeedle)
  ) {
    return true
  }
  return false
}

/**
 * 单字段是否词面命中 contentTerm（与 keyword-filter exact 路径对齐：
 * 短词 ASCII 词边界、compact 仅空白/连字符/非 ASCII、拉丁屈折、host www 变体、形态缩写全等；
 * 无同义词表 / 民间缩写词典）。
 */
export function fieldCorroboratesTerm(originalField: string, term: string): boolean {
  const fieldText = normalizeRecallText(originalField)
  const compactField = compactRecallText(originalField)
  const compactTerm = compactRecallText(term)
  if (!fieldText || !term) {
    return false
  }
  if (corroborationFieldHitsNeedle(fieldText, compactField, term, compactTerm)) {
    return true
  }
  for (const variant of latinInflectionVariants(term)) {
    if (variant === term) {
      continue
    }
    if (
      corroborationFieldHitsNeedle(fieldText, compactField, variant, compactRecallText(variant))
    ) {
      return true
    }
  }
  // 连字符 / 下划线等价：react-native ≡ react native ≡ reactnative（与 Filter tokenize 同源）
  for (const variant of splitHyphenUnderscoreVariants(term)) {
    if (
      corroborationFieldHitsNeedle(fieldText, compactField, variant, compactRecallText(variant))
    ) {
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
  // 形态缩写：仅全等（取消 startsWith）；传原文保留 TitleCase 边界
  if (
    term.length >= 2 &&
    term.length <= RECALL_ORTHOGRAPHIC_ACRONYM_MAX_LEN &&
    /^[a-z][a-z0-9]*$/i.test(term)
  ) {
    const needle = term.toLowerCase()
    if (extractOrthographicAcronyms(originalField).some(acronym => acronym === needle)) {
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

/**
 * 标题类字段（bridge 多核缺席时 ≥2 票须至少一票落此，禁纯 note 伴随凑门）。
 * 与 {@link collectFilterIndexFields} 字段名对齐。
 */
const TITLE_CLASS_CORROBORATION_FIELDS = new Set(['title', 'pageTitle', 'excerptTitle', 'summary'])

/** 单桥侧门计票：不含 summary，防 strength+plan 分字段凑门（纠错十五）。 */
const BRIDGE_SINGLE_EXIT_TITLE_FIELDS = new Set(['title', 'pageTitle', 'excerptTitle'])

/** 长正文区分核共现紧凑窗口上限（纠错十六）。 */
export const LONG_BODY_DISTINCTIVE_CO_OCCUR_MAX_WINDOW = 24

/**
 * 长正文（&gt; 强佐证长度上限）是否命中足够区分核的紧凑共现（纠错十七）。
 * 候选词仅 {@link selectDistinctiveContentTerms}；全员 df=0 空核 → false；
 * 滑动窗最大区分核命中数须 ≥ max(2, minContentHits)；通用词 alone 不构成旁路。
 */
export function longBodyExactMultiContentPhraseHit(
  item: MemoryItem,
  contentTerms: readonly string[],
  distinctivenessOptions?: {
    termDocumentFrequency?: ReadonlyMap<string, number>
    corpusDocumentCount?: number
  }
): boolean {
  const normalized = normalizeContentTermsForCorroboration(contentTerms)
  if (normalized.length === 0) {
    return false
  }
  const distinctive = selectDistinctiveContentTerms(normalized, distinctivenessOptions)
  // 全员 df=0 / 高 df 泛词空核：禁止长正文旁路
  if (distinctive.length === 0) {
    return false
  }
  const meta = computeDistinctiveContentMeta(normalized, distinctivenessOptions)
  const cjkAbsent = countCjkAbsentDistinctiveCoreTerms(normalized, distinctivenessOptions)
  const minHitsOpts =
    distinctivenessOptions?.termDocumentFrequency != null
      ? {
          contentTerms: normalized,
          termDocumentFrequency: distinctivenessOptions.termDocumentFrequency
        }
      : undefined
  const minContentHits = minDistinctiveCompactHitsForStrongDelivery(
    meta.distinctiveTotalCount,
    meta.absentDistinctiveCount,
    distinctivenessOptions?.corpusDocumentCount,
    cjkAbsent,
    minHitsOpts
  )
  const requiredHits = Math.max(2, minContentHits)
  const nuclei = distinctive.map(term => compactRecallText(term)).filter(piece => piece.length >= 2)
  if (nuclei.length < requiredHits) {
    return false
  }
  const fields = collectFilterIndexFields(item)
  for (const field of fields) {
    if (!BODY_CORROBORATION_FIELDS.has(field.field)) {
      continue
    }
    if (field.text.trim().length <= STRONG_CORROBORATION_BODY_MAX_CHARS) {
      continue
    }
    const compactHay = compactRecallText(field.text)
    if (!compactHay) {
      continue
    }
    let maxWindowDistinctiveHits = 0
    const maxWin = Math.min(LONG_BODY_DISTINCTIVE_CO_OCCUR_MAX_WINDOW, compactHay.length)
    for (let start = 0; start < compactHay.length; start += 1) {
      const haySlice = compactHay.slice(start, start + maxWin)
      if (haySlice.length < 4) {
        break
      }
      const hitIndices = new Set<number>()
      nuclei.forEach((nucleus, index) => {
        if (haySlice.includes(nucleus)) {
          hitIndices.add(index)
        }
      })
      if (hitIndices.size > maxWindowDistinctiveHits) {
        maxWindowDistinctiveHits = hitIndices.size
      }
      if (maxWindowDistinctiveHits >= requiredHits) {
        return true
      }
    }
  }
  return false
}

/** 候选级交付门结局（闭集 · DEV / 单测须断言分支名）。 */
export type DeliveryCorroborationGateOutcome =
  | 'pass_strong_content_compact'
  | 'pass_strong_content_title_coverage'
  | 'pass_strong_long_body_phrase'
  | 'pass_strong_bridge_dual_compact'
  | 'pass_strong_bridge_single_semantic'
  | 'pass_strong_bridge_all_absent_single'
  | 'pass_low_cos_content_title'
  | 'pass_low_cos_bridge_dual_title'
  | 'pass_low_cos_long_body'
  | 'pass_corroborated_pool_only'
  | 'pass_pure_semantic'
  | 'drop_not_corroborated'
  | 'drop_not_delivered'
  | 'drop_weak_content_compact'
  | 'drop_weak_content_note_only'
  | 'drop_weak_bridge_single'
  | 'drop_weak_bridge_absent_multi'
  | 'drop_low_cos_no_channel'

function countDistinctiveBridgeCompactHitsOnFieldSet(
  item: MemoryItem,
  bridgeTerms: readonly string[],
  fieldSet: ReadonlySet<string>,
  options?: {
    termDocumentFrequency?: ReadonlyMap<string, number>
    corpusDocumentCount?: number
  }
): number {
  const distinctiveBridge = selectDistinctiveContentTerms(bridgeTerms, options)
  return distinctiveBridge.filter(term => {
    const fields = collectFilterIndexFields(item)
    return fields.some(field => {
      if (!fieldSet.has(field.field)) {
        return false
      }
      return indexFieldCorroboratesTerm(field.field, field.text, term)
    })
  }).length
}

/** 区分性 content 紧凑命中是否至少落在一个标题类字段（纠错九 · 禁纯 note 撑强出口）。 */
export function distinctiveContentCompactHasTitleClassHit(
  item: MemoryItem,
  contentTerms: readonly string[],
  options?: {
    termDocumentFrequency?: ReadonlyMap<string, number>
    corpusDocumentCount?: number
  }
): boolean {
  const normalized = normalizeContentTermsForCorroboration(contentTerms)
  const distinctive = selectDistinctiveContentTerms(normalized, options)
  const terms = distinctive.length > 0 ? distinctive : normalized
  return terms.some(term => {
    const fields = collectFilterIndexFields(item)
    return fields.some(field => {
      if (!TITLE_CLASS_CORROBORATION_FIELDS.has(field.field)) {
        return false
      }
      return indexFieldCorroboratesTerm(field.field, field.text, term)
    })
  })
}

/** 单条候选的 content / bridge 票数与是否过佐证门（只读；不改门规则）。 */
export type ContentTermCorroborationCounts = {
  /** 命中索引字段的有效 content 词数 */
  contentHitCount: number
  /** 命中非正文紧凑字段的有效 content 词数（title/note/url…） */
  compactContentHitCount: number
  /** 命中紧凑字段的区分性主题词数（交付强佐证主路径） */
  distinctiveCompactHitCount: number
  /** 区分性主题词集大小 |D|（透传覆盖率门） */
  distinctiveTotalCount: number
  /**
   * useDf 下缺席核心词数（D 中 df=0；全员 df=0 时空核仍计归一化词数）。
   * absent≥1 且 |D|≥3 时 content 强出口须命中 ceil(|D|/2)。
   */
  absentDistinctiveCount: number
  /** 命中索引字段的有效 bridge 词数（入池口径） */
  bridgeHitCount: number
  /** 命中紧凑字段的区分性 bridge 词数（交付强出口） */
  distinctiveBridgeCompactHitCount: number
  /** 是否具备强语义第二证据声明 */
  strongSemantic: boolean
  /** 是否过佐证门（与 {@link itemCorroboratesContentTerms} 同口径） */
  corroborated: boolean
}

/**
 * 区分性主题词集元数据（|D| + 缺席核数）。
 * useDf 时 absent = D 中 df=0 词数；非 df 路径 absent=0（覆盖率门不触发）。
 * **全员 df=0：** `selectDistinctiveContentTerms` 返回空核时，absent 计为归一化词数
 * （禁止把「空核」误当成 absent=0 而废掉多核侧门 / 覆盖率门）。
 */
export function computeDistinctiveContentMeta(
  contentTerms: readonly string[],
  options?: {
    termDocumentFrequency?: ReadonlyMap<string, number>
    corpusDocumentCount?: number
  }
): {
  distinctive: string[]
  distinctiveTotalCount: number
  absentDistinctiveCount: number
} {
  const normalized = normalizeContentTermsForCorroboration(contentTerms)
  const distinctive = selectDistinctiveContentTerms(normalized, options)
  const nDoc = options?.corpusDocumentCount
  const dfMap = options?.termDocumentFrequency
  const useDf = nDoc != null && nDoc >= CONTENT_TERM_HIGH_DF_MIN_CORPUS && dfMap != null
  let absentDistinctiveCount = 0
  if (useDf) {
    if (
      distinctive.length === 0 &&
      normalized.length > 0 &&
      normalized.every(t => dfOfTerm(t, dfMap) <= 0)
    ) {
      // 全员缺席：空核；双语单脚本池仍按词数，混脚本取分桶 max（纠错八）
      const scriptsInPool = new Set(normalized.map(term => contentTermPrimaryScript(term)))
      if (scriptsInPool.size <= 1) {
        absentDistinctiveCount = normalized.length
      } else {
        const bucketTotals: Record<'latin' | 'cjk' | 'other', number> = {
          latin: 0,
          cjk: 0,
          other: 0
        }
        for (const term of normalized) {
          bucketTotals[contentTermPrimaryScript(term)] += 1
        }
        absentDistinctiveCount = Math.max(bucketTotals.latin, bucketTotals.cjk, bucketTotals.other)
      }
    } else {
      const scriptsInPool = new Set(normalized.map(term => contentTermPrimaryScript(term)))
      const bucketAbsent: Record<'latin' | 'cjk' | 'other', number> = {
        latin: 0,
        cjk: 0,
        other: 0
      }
      for (const term of distinctive) {
        if (dfOfTerm(term, dfMap) <= 0) {
          bucketAbsent[contentTermPrimaryScript(term)] += 1
        }
      }
      // 双语单概念不再叠双缺席；纯单脚本多核仍按词计数（纠错八 · X-07 / XN-27）
      if (scriptsInPool.size <= 1) {
        absentDistinctiveCount = bucketAbsent.latin + bucketAbsent.cjk + bucketAbsent.other
      } else {
        absentDistinctiveCount = Math.max(bucketAbsent.latin, bucketAbsent.cjk, bucketAbsent.other)
      }
    }
  }
  return {
    distinctive,
    distinctiveTotalCount: distinctive.length,
    absentDistinctiveCount
  }
}

/**
 * 覆盖率门最小语料规模（真机 nDoc≈100 量级）。
 * 过小语料（eval 金库数十条）易被 old/on/what 等噪声抬高 |D| 与 absent，误伤单核主题命中。
 */
export const CONTENT_TERM_COVERAGE_MIN_CORPUS = 30

/** CJK 缺席核心词数（|D| 内 df=0 且主脚本为 cjk；供小库 CJK 多核开门）。 */
export function countCjkAbsentDistinctiveCoreTerms(
  contentTerms: readonly string[],
  options?: {
    termDocumentFrequency?: ReadonlyMap<string, number>
    corpusDocumentCount?: number
  }
): number {
  const normalized = normalizeContentTermsForCorroboration(contentTerms)
  const distinctive = selectDistinctiveContentTerms(normalized, options)
  const nDoc = options?.corpusDocumentCount
  const dfMap = options?.termDocumentFrequency
  const useDf = nDoc != null && nDoc >= CONTENT_TERM_HIGH_DF_MIN_CORPUS && dfMap != null
  if (!useDf || normalized.length === 0) {
    return 0
  }
  const termsToScore =
    distinctive.length > 0
      ? distinctive
      : normalized.every(t => dfOfTerm(t, dfMap) <= 0)
        ? normalized
        : []
  let count = 0
  for (const term of termsToScore) {
    if (contentTermPrimaryScript(term) === 'cjk' && dfOfTerm(term, dfMap) <= 0) {
      count += 1
    }
  }
  return count
}

/**
 * 是否启用 content 覆盖率门 + needsTitleOnContent：
 * nDoc≥30，或 nDoc≥8 且 CJK 缺席核≥2 且 |D|≥3（纠错十 · 小库英文不抬高门槛）。
 */
export function shouldApplyContentCoverageStrongGate(
  corpusDocumentCount: number,
  distinctiveTotalCount: number,
  cjkAbsentDistinctiveCount: number
): boolean {
  if (distinctiveTotalCount < 3) {
    return false
  }
  if (corpusDocumentCount >= CONTENT_TERM_COVERAGE_MIN_CORPUS) {
    return true
  }
  return corpusDocumentCount >= CONTENT_TERM_HIGH_DF_MIN_CORPUS && cjkAbsentDistinctiveCount >= 2
}

/**
 * 区分核是否全员库内缺席（df=0）；空核时回退归一化词全员缺席。
 * 高 df 泛词不进核，故「计划」等在库时本函数为 false（XN-27 混合缺席仍关单桥）。
 */
export function allDistinctiveContentTermsAbsentInCorpus(
  contentTerms: readonly string[],
  options?: {
    termDocumentFrequency?: ReadonlyMap<string, number>
    corpusDocumentCount?: number
  }
): boolean {
  const normalized = normalizeContentTermsForCorroboration(contentTerms)
  const nDoc = options?.corpusDocumentCount
  const dfMap = options?.termDocumentFrequency
  const useDf = nDoc != null && nDoc >= CONTENT_TERM_HIGH_DF_MIN_CORPUS && dfMap != null
  if (!useDf || normalized.length === 0) {
    return false
  }
  const distinctive = selectDistinctiveContentTerms(normalized, options)
  const termsToCheck =
    distinctive.length > 0
      ? distinctive
      : normalized.every(term => dfOfTerm(term, dfMap) <= 0)
        ? normalized
        : []
  if (termsToCheck.length === 0) {
    return false
  }
  return termsToCheck.every(term => dfOfTerm(term, dfMap) <= 0)
}

/**
 * 词面是否高稀缺：df/nDoc≤0.10，或小库（nDoc&lt;30）且 0&lt;df≤2。
 * 零词表；换库成立。
 */
export function isScarceContentTermDf(df: number, nDoc: number): boolean {
  if (nDoc <= 0 || df <= 0) {
    return false
  }
  if (df / nDoc <= CONTENT_TERM_LOW_DF_COVERAGE_EXEMPT) {
    return true
  }
  return nDoc < CONTENT_TERM_COVERAGE_MIN_CORPUS && df <= 2
}

/**
 * 混脚本：零缺席且含高稀缺核的脚本桶（纠错十九 · S2）。
 * 有此桶时不得用另一桶 absent+1 抬 minHits；强出口须标题命中该桶核。
 */
export function findZeroAbsentScarceScriptBucket(
  contentTerms: readonly string[],
  options?: {
    termDocumentFrequency?: ReadonlyMap<string, number>
    corpusDocumentCount?: number
  }
): 'latin' | 'cjk' | 'other' | null {
  const nDoc = options?.corpusDocumentCount ?? 0
  const dfMap = options?.termDocumentFrequency
  if (!dfMap || nDoc < CONTENT_TERM_HIGH_DF_MIN_CORPUS) {
    return null
  }
  const normalized = normalizeContentTermsForCorroboration(contentTerms)
  const distinctive = selectDistinctiveContentTerms(normalized, options)
  const termsInPlay =
    distinctive.length > 0
      ? distinctive
      : normalized.every(term => dfOfTerm(term, dfMap) <= 0)
        ? normalized
        : distinctive
  if (termsInPlay.length === 0) {
    return null
  }
  for (const script of ['latin', 'cjk', 'other'] as const) {
    const bucket = termsInPlay.filter(term => contentTermPrimaryScript(term) === script)
    if (bucket.length === 0) {
      continue
    }
    const absent = bucket.filter(term => dfOfTerm(term, dfMap) <= 0).length
    if (absent > 0) {
      continue
    }
    const hasScarce = bucket.some(term => isScarceContentTermDf(dfOfTerm(term, dfMap), nDoc))
    if (hasScarce) {
      return script
    }
  }
  return null
}

/**
 * 混脚本：零缺席高稀缺桶 S，且其余非空脚本桶 100% 全缺席。
 * 供 mixedAbsence 不抬 minBridgeHits / 单桥侧门（零词表 · 零 host 特判）。
 */
export function findMixedScriptScarcePresentFullyAbsentOthers(
  contentTerms: readonly string[],
  options?: {
    termDocumentFrequency?: ReadonlyMap<string, number>
    corpusDocumentCount?: number
  }
): 'latin' | 'cjk' | 'other' | null {
  const nDoc = options?.corpusDocumentCount ?? 0
  const dfMap = options?.termDocumentFrequency
  if (!dfMap || nDoc < CONTENT_TERM_HIGH_DF_MIN_CORPUS) {
    return null
  }
  const scarceZero = findZeroAbsentScarceScriptBucket(contentTerms, options)
  if (scarceZero == null) {
    return null
  }
  const normalized = normalizeContentTermsForCorroboration(contentTerms)
  const distinctive = selectDistinctiveContentTerms(normalized, options)
  const termsInPlay =
    distinctive.length > 0
      ? distinctive
      : normalized.every(term => dfOfTerm(term, dfMap) <= 0)
        ? normalized
        : distinctive
  const scriptsInPool = new Set(termsInPlay.map(term => contentTermPrimaryScript(term)))
  if (scriptsInPool.size <= 1) {
    return null
  }
  for (const script of ['latin', 'cjk', 'other'] as const) {
    if (script === scarceZero) {
      continue
    }
    const bucket = termsInPlay.filter(term => contentTermPrimaryScript(term) === script)
    if (bucket.length === 0) {
      continue
    }
    if (!bucket.every(term => dfOfTerm(term, dfMap) <= 0)) {
      return null
    }
  }
  return scarceZero
}

/** domain/url 是否精确 host 标签命中 term（与品牌短词 path 禁令同口径；非 host 形态线索）。 */
function itemExactHostLabelHitsTerm(item: MemoryItem, term: string): boolean {
  const needle = normalizeRecallText(term)
  if (!needle) {
    return false
  }
  const fields = collectFilterIndexFields(item)
  return fields.some(field => {
    if (!URL_OR_DOMAIN_FIELDS.has(field.field)) {
      return false
    }
    const host = hostFromUrlOrDomainField(field.text)
    if (!host) {
      return false
    }
    return host.split('.').some(label => label === needle)
  })
}

/**
 * 候选紧凑字段或精确 host 标签是否命中零缺席高稀缺桶 S 核。
 */
export function candidateHitsScarceZeroAbsentBucketCompactOrHost(
  item: MemoryItem,
  contentTerms: readonly string[],
  script: 'latin' | 'cjk' | 'other',
  options?: {
    termDocumentFrequency?: ReadonlyMap<string, number>
    corpusDocumentCount?: number
  }
): boolean {
  const nDoc = options?.corpusDocumentCount ?? 0
  const dfMap = options?.termDocumentFrequency
  if (!dfMap || nDoc <= 0) {
    return false
  }
  const normalized = normalizeContentTermsForCorroboration(contentTerms)
  const distinctive = selectDistinctiveContentTerms(normalized, options)
  const terms = (distinctive.length > 0 ? distinctive : normalized).filter(
    term =>
      contentTermPrimaryScript(term) === script &&
      isScarceContentTermDf(dfOfTerm(term, dfMap), nDoc)
  )
  if (terms.length === 0) {
    return false
  }
  return terms.some(
    term =>
      itemFieldsHitTerm(item, term, { compactOnly: true }) || itemExactHostLabelHitsTerm(item, term)
  )
}

/**
 * 混脚本稀缺在库形态 + 候选命中 S → 不走 mixedAbsence 抬升 minBridgeHits。
 */
export function shouldSuppressMixedAbsenceBridgeElevation(
  item: MemoryItem,
  contentTerms: readonly string[],
  options?: {
    termDocumentFrequency?: ReadonlyMap<string, number>
    corpusDocumentCount?: number
  }
): boolean {
  const script = findMixedScriptScarcePresentFullyAbsentOthers(contentTerms, options)
  if (script == null) {
    return false
  }
  return candidateHitsScarceZeroAbsentBucketCompactOrHost(item, contentTerms, script, options)
}

/**
 * contentAbsent≥1 时 bridge 强/低 cos 出口计票（纠错 · host bridge）：
 * 仅严格标题字段（禁 summary/note）；标题桥≥1 时 hostBonus 封顶 +1；无标题桥恒 0。
 * hostBonus 候选：① 未计过的高稀缺 distinctiveBridge；② suppressMixedAbsenceElevation 时
 * 另允许 contentTerms 稀缺零缺席桶 S 内未计过的稀缺词精确 host 标签（零词表特判）。
 */
export function countDistinctiveBridgeCompactHitsWithHostBonus(
  item: MemoryItem,
  bridgeTerms: readonly string[],
  options?: {
    termDocumentFrequency?: ReadonlyMap<string, number>
    corpusDocumentCount?: number
    contentTerms?: readonly string[]
    suppressMixedAbsenceElevation?: boolean
  }
): number {
  const titleHits = countDistinctiveBridgeCompactHitsOnFieldSet(
    item,
    bridgeTerms,
    BRIDGE_SINGLE_EXIT_TITLE_FIELDS,
    options
  )
  if (titleHits === 0) {
    return 0
  }
  const nDoc = options?.corpusDocumentCount ?? 0
  const dfMap = options?.termDocumentFrequency
  if (!dfMap || nDoc <= 0) {
    return titleHits
  }
  const distinctiveBridge = selectDistinctiveContentTerms(bridgeTerms, options)
  const titleHitTerms = new Set(
    distinctiveBridge.filter(term => {
      const fields = collectFilterIndexFields(item)
      return fields.some(field => {
        if (!BRIDGE_SINGLE_EXIT_TITLE_FIELDS.has(field.field)) {
          return false
        }
        return indexFieldCorroboratesTerm(field.field, field.text, term)
      })
    })
  )
  const scarceHostBonusFrom = (terms: readonly string[]): boolean =>
    terms.some(term => {
      if (titleHitTerms.has(term)) {
        return false
      }
      if (!isScarceContentTermDf(dfOfTerm(term, dfMap), nDoc)) {
        return false
      }
      return itemExactHostLabelHitsTerm(item, term)
    })
  let hostBonus = scarceHostBonusFrom(distinctiveBridge) ? 1 : 0
  if (hostBonus === 0 && options?.suppressMixedAbsenceElevation === true && options.contentTerms) {
    const script = findZeroAbsentScarceScriptBucket(options.contentTerms, options)
    if (script != null) {
      const normalized = normalizeContentTermsForCorroboration(options.contentTerms)
      const distinctive = selectDistinctiveContentTerms(normalized, options)
      const scarceInS = (distinctive.length > 0 ? distinctive : normalized).filter(
        term =>
          contentTermPrimaryScript(term) === script &&
          isScarceContentTermDf(dfOfTerm(term, dfMap), nDoc)
      )
      if (scarceHostBonusFrom(scarceInS)) {
        hostBonus = 1
      }
    }
  }
  return titleHits + hostBonus
}

/** 标题类字段是否命中指定脚本桶内的高稀缺区分核。 */
function distinctiveScarceBucketHasTitleHit(
  item: MemoryItem,
  contentTerms: readonly string[],
  script: 'latin' | 'cjk' | 'other',
  options?: {
    termDocumentFrequency?: ReadonlyMap<string, number>
    corpusDocumentCount?: number
  }
): boolean {
  const nDoc = options?.corpusDocumentCount ?? 0
  const dfMap = options?.termDocumentFrequency
  if (!dfMap || nDoc <= 0) {
    return false
  }
  const normalized = normalizeContentTermsForCorroboration(contentTerms)
  const distinctive = selectDistinctiveContentTerms(normalized, options)
  const terms = (distinctive.length > 0 ? distinctive : normalized).filter(
    term =>
      contentTermPrimaryScript(term) === script &&
      isScarceContentTermDf(dfOfTerm(term, dfMap), nDoc)
  )
  if (terms.length === 0) {
    return false
  }
  return terms.some(term => {
    const fields = collectFilterIndexFields(item)
    return fields.some(field => {
      if (!BRIDGE_SINGLE_EXIT_TITLE_FIELDS.has(field.field)) {
        return false
      }
      return indexFieldCorroboratesTerm(field.field, field.text, term)
    })
  })
}

/**
 * 标题类严格字段上命中的区分 bridge 是否含高稀缺核（全缺席单桥侧门 · S1）。
 */
function distinctiveStrictTitleBridgeHasScarceHit(
  item: MemoryItem,
  bridgeTerms: readonly string[],
  options?: {
    termDocumentFrequency?: ReadonlyMap<string, number>
    corpusDocumentCount?: number
  }
): boolean {
  const nDoc = options?.corpusDocumentCount ?? 0
  const dfMap = options?.termDocumentFrequency
  if (!dfMap || nDoc <= 0) {
    return false
  }
  const distinctiveBridge = selectDistinctiveContentTerms(bridgeTerms, options)
  return distinctiveBridge.some(term => {
    if (!isScarceContentTermDf(dfOfTerm(term, dfMap), nDoc)) {
      return false
    }
    const fields = collectFilterIndexFields(item)
    return fields.some(field => {
      if (!BRIDGE_SINGLE_EXIT_TITLE_FIELDS.has(field.field)) {
        return false
      }
      return indexFieldCorroboratesTerm(field.field, field.text, term)
    })
  })
}

function minDistinctiveCompactHitsForBucket(
  bucketDistinctiveCount: number,
  bucketAbsentCount: number,
  _bucketInVaultDistinctiveCount: number,
  _singleScriptPool: boolean
): number {
  void _bucketInVaultDistinctiveCount
  void _singleScriptPool
  if (bucketAbsentCount === 0) {
    return 1
  }
  // 单脚本 / 分桶：absent+1 不封顶（纠错十九 · S2）
  if (bucketAbsentCount === 1) {
    return Math.ceil(bucketDistinctiveCount / 2)
  }
  return Math.max(Math.ceil(bucketDistinctiveCount / 2), bucketAbsentCount + 1)
}

/** content 强出口所需的区分性紧凑命中下限（覆盖率门）。 */
export function minDistinctiveCompactHitsForStrongDelivery(
  distinctiveTotalCount: number,
  absentDistinctiveCount: number,
  corpusDocumentCount?: number,
  cjkAbsentDistinctiveCount?: number,
  options?: {
    contentTerms?: readonly string[]
    termDocumentFrequency?: ReadonlyMap<string, number>
  }
): number {
  const nDoc = corpusDocumentCount ?? 0
  const cjkAbsent = cjkAbsentDistinctiveCount ?? 0
  if (
    !shouldApplyContentCoverageStrongGate(nDoc, distinctiveTotalCount, cjkAbsent) ||
    absentDistinctiveCount === 0
  ) {
    return 1
  }

  const dfMap = options?.termDocumentFrequency
  const contentTerms = options?.contentTerms
  const normalizedForBucket =
    contentTerms != null && dfMap != null ? normalizeContentTermsForCorroboration(contentTerms) : []
  const scriptsInPool =
    normalizedForBucket.length > 0
      ? new Set(normalizedForBucket.map(term => contentTermPrimaryScript(term)))
      : new Set<'latin' | 'cjk' | 'other'>()
  const useBucketMin =
    normalizedForBucket.length > 0 &&
    dfMap != null &&
    nDoc >= CONTENT_TERM_HIGH_DF_MIN_CORPUS &&
    scriptsInPool.size > 1

  if (useBucketMin) {
    const normalized = normalizedForBucket
    const distinctive = selectDistinctiveContentTerms(normalized, {
      termDocumentFrequency: dfMap,
      corpusDocumentCount: nDoc
    })
    const singleScript = false
    const termsInPlay =
      distinctive.length > 0
        ? distinctive
        : normalized.every(term => dfOfTerm(term, dfMap) <= 0)
          ? normalized
          : distinctive

    const bucketTerms = (script: 'latin' | 'cjk' | 'other') =>
      termsInPlay.filter(term => contentTermPrimaryScript(term) === script)

    const bucketHasInVaultDistinctive = (script: 'latin' | 'cjk' | 'other') => {
      const bucket = bucketTerms(script)
      return bucket.some(term => dfOfTerm(term, dfMap) > 0)
    }
    const hasQualifiedInVaultBucket = (['latin', 'cjk', 'other'] as const).some(script =>
      bucketHasInVaultDistinctive(script)
    )
    // 零缺席高稀缺桶在库：不取另一桶 absent+1 抬门槛（纠错十九 · S2）
    const scarceZeroAbsent = findZeroAbsentScarceScriptBucket(normalized, {
      termDocumentFrequency: dfMap,
      corpusDocumentCount: nDoc
    })
    if (scarceZeroAbsent != null) {
      return 1
    }

    let required = 1
    for (const script of ['latin', 'cjk', 'other'] as const) {
      const bucket = bucketTerms(script)
      if (bucket.length === 0) {
        continue
      }
      const bucketAbsent = bucket.filter(term => dfOfTerm(term, dfMap) <= 0).length
      const bucketInVault = bucket.filter(term => dfOfTerm(term, dfMap) > 0).length
      if (bucketAbsent === 0) {
        continue
      }
      const fullyAbsentBucket = bucketAbsent === bucket.length
      if (fullyAbsentBucket && hasQualifiedInVaultBucket) {
        continue
      }
      required = Math.max(
        required,
        minDistinctiveCompactHitsForBucket(bucket.length, bucketAbsent, bucketInVault, singleScript)
      )
    }
    return required
  }

  if (absentDistinctiveCount === 1) {
    return Math.ceil(distinctiveTotalCount / 2)
  }
  // 单脚本 absent+1 不封顶
  return Math.max(Math.ceil(distinctiveTotalCount / 2), absentDistinctiveCount + 1)
}

/**
 * bridge 强出口 / 低 cos 双桥通道紧凑命中下限（纠错十七 / 十八）。
 * 抬升仅混合缺席（contentAbsent≥2 且非全员缺席）：nDoc≥30∧|D_b|≥3∧absent_b≥2
 * → max(2, ceil(|D_b|/2), absent_b+1)。
 * 纯跨语言（allContentDistinctiveAbsent）或 absent_b≤1 → 维持 2。
 * 混脚本零缺席高稀缺桶 + 其余桶全缺席 + 候选命中 S（suppressMixedAbsenceElevation）→ 不抬，维持 2。
 * 仅依赖 df/nDoc/absent + content 缺席形态，零词表特判。
 */
export function minDistinctiveBridgeCompactHitsForStrongDelivery(
  bridgeTerms: readonly string[],
  options?: {
    termDocumentFrequency?: ReadonlyMap<string, number>
    corpusDocumentCount?: number
    contentAbsentDistinctiveCount?: number
    /** content 区分核全员缺席（纯跨语言）；为真时不抬 minBridgeHits */
    allContentDistinctiveAbsent?: boolean
    /**
     * 混脚本稀缺在库 + 其余桶全缺席 + 候选命中 S 核时为真：
     * 不走 mixedAbsence 抬升，minBridgeHits 维持 2。
     */
    suppressMixedAbsenceElevation?: boolean
  }
): number {
  // 纯跨语言：bridge 是唯一证据，不因跑偏词 absent_b≥2 抬门槛（纠错十八）
  if (options?.allContentDistinctiveAbsent === true) {
    return 2
  }
  const nDoc = options?.corpusDocumentCount ?? 0
  const meta = computeDistinctiveContentMeta(bridgeTerms, {
    ...(options?.termDocumentFrequency
      ? { termDocumentFrequency: options.termDocumentFrequency }
      : {}),
    ...(options?.corpusDocumentCount != null
      ? { corpusDocumentCount: options.corpusDocumentCount }
      : {})
  })
  if (meta.absentDistinctiveCount <= 1) {
    return 2
  }
  // 抬升只绑混合缺席：须显式 contentAbsent≥2 且 allContentDistinctiveAbsent===false
  const contentAbsent = options?.contentAbsentDistinctiveCount ?? 0
  const mixedAbsence = contentAbsent >= 2 && options?.allContentDistinctiveAbsent === false
  if (
    mixedAbsence &&
    options?.suppressMixedAbsenceElevation !== true &&
    nDoc >= CONTENT_TERM_COVERAGE_MIN_CORPUS &&
    meta.distinctiveTotalCount >= 3 &&
    meta.absentDistinctiveCount >= 2
  ) {
    return Math.max(2, Math.ceil(meta.distinctiveTotalCount / 2), meta.absentDistinctiveCount + 1)
  }
  return 2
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
 * 内容路径是否具备「区分性主题词」票：
 * - 选出的核心词集非空且条目命中其中至少一个 → 过
 * - 核心词集退化为全集（无 df 等权、无更高分可切）→ 任一 content 命中即可
 * - 空核（全员切割力 0 / 高 df 泛词）→ **不过**（交由 bridge / 纯语义 0.60）
 * - 核心词全部缺席、仅泛词词面命中 → **不过**
 */
function contentPathHasDistinctiveHit(
  item: MemoryItem,
  content: readonly string[],
  options?: ContentTermCorroborationOptions
): {
  contentHitCount: number
  compactContentHitCount: number
  distinctiveCompactHitCount: number
  distinctiveTotalCount: number
  absentDistinctiveCount: number
  distinctiveHit: boolean
} {
  const contentHitCount = content.filter(term => itemFieldsHitTerm(item, term)).length
  const compactContentHitCount = content.filter(term =>
    itemFieldsHitTerm(item, term, { compactOnly: true })
  ).length
  const distinctivenessOpts =
    options?.termDocumentFrequency && options.corpusDocumentCount != null
      ? {
          termDocumentFrequency: options.termDocumentFrequency,
          corpusDocumentCount: options.corpusDocumentCount
        }
      : undefined
  const meta = computeDistinctiveContentMeta(content, distinctivenessOpts)
  if (contentHitCount === 0) {
    return {
      contentHitCount,
      compactContentHitCount,
      distinctiveCompactHitCount: 0,
      distinctiveTotalCount: meta.distinctiveTotalCount,
      absentDistinctiveCount: meta.absentDistinctiveCount,
      distinctiveHit: false
    }
  }
  // 空核：全泛词 / 无切割力 → 内容路径不过
  if (meta.distinctive.length === 0) {
    return {
      contentHitCount,
      compactContentHitCount,
      distinctiveCompactHitCount: 0,
      distinctiveTotalCount: 0,
      absentDistinctiveCount: meta.absentDistinctiveCount,
      distinctiveHit: false
    }
  }
  const distinctiveCompactHitCount = meta.distinctive.filter(term =>
    itemFieldsHitTerm(item, term, { compactOnly: true })
  ).length
  // 退化全集：无更高区分词可切（无 df 等权）→ 任一 content 命中即过
  if (meta.distinctive.length === content.length) {
    return {
      contentHitCount,
      compactContentHitCount,
      distinctiveCompactHitCount,
      distinctiveTotalCount: meta.distinctiveTotalCount,
      absentDistinctiveCount: meta.absentDistinctiveCount,
      distinctiveHit: true
    }
  }
  const distinctiveHit = meta.distinctive.some(term => itemFieldsHitTerm(item, term))
  return {
    contentHitCount,
    compactContentHitCount,
    distinctiveCompactHitCount,
    distinctiveTotalCount: meta.distinctiveTotalCount,
    absentDistinctiveCount: meta.absentDistinctiveCount,
    distinctiveHit
  }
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
  const distinctivenessOpts =
    options?.termDocumentFrequency && options.corpusDocumentCount != null
      ? {
          termDocumentFrequency: options.termDocumentFrequency,
          corpusDocumentCount: options.corpusDocumentCount
        }
      : undefined
  const distinctiveBridge = selectDistinctiveContentTerms(bridge, distinctivenessOpts)
  const distinctiveBridgeCompactHitCount = distinctiveBridge.filter(term =>
    itemFieldsHitTerm(item, term, { compactOnly: true })
  ).length
  if (content.length === 0 && bridge.length === 0) {
    return {
      contentHitCount: 0,
      compactContentHitCount: 0,
      distinctiveCompactHitCount: 0,
      distinctiveTotalCount: 0,
      absentDistinctiveCount: 0,
      bridgeHitCount: 0,
      distinctiveBridgeCompactHitCount: 0,
      strongSemantic,
      corroborated: true
    }
  }
  if (noteMatches?.has(item.id)) {
    return {
      contentHitCount: 0,
      compactContentHitCount: 0,
      distinctiveCompactHitCount: 0,
      distinctiveTotalCount: 0,
      absentDistinctiveCount: 0,
      bridgeHitCount: 0,
      distinctiveBridgeCompactHitCount: 0,
      strongSemantic,
      corroborated: true
    }
  }
  const {
    contentHitCount,
    compactContentHitCount,
    distinctiveCompactHitCount,
    distinctiveTotalCount,
    absentDistinctiveCount,
    distinctiveHit
  } = contentPathHasDistinctiveHit(item, content, options)
  // 内容路径：须含至少一个区分性主题词命中（泛词 alone 不构成佐证票）
  if (contentHitCount >= 1 && distinctiveHit) {
    return {
      contentHitCount,
      compactContentHitCount,
      distinctiveCompactHitCount,
      distinctiveTotalCount,
      absentDistinctiveCount,
      bridgeHitCount: bridge.filter(term => itemFieldsHitTerm(item, term)).length,
      distinctiveBridgeCompactHitCount,
      strongSemantic,
      corroborated: true
    }
  }
  const bridgeHitCount = bridge.filter(term => itemFieldsHitTerm(item, term)).length
  if (bridgeHitCount >= 2) {
    return {
      contentHitCount,
      compactContentHitCount,
      distinctiveCompactHitCount,
      distinctiveTotalCount,
      absentDistinctiveCount,
      bridgeHitCount,
      distinctiveBridgeCompactHitCount,
      strongSemantic,
      corroborated: true
    }
  }
  if (bridgeHitCount >= 1 && strongSemantic) {
    return {
      contentHitCount,
      compactContentHitCount,
      distinctiveCompactHitCount,
      distinctiveTotalCount,
      absentDistinctiveCount,
      bridgeHitCount,
      distinctiveBridgeCompactHitCount,
      strongSemantic,
      corroborated: true
    }
  }
  // 第四条：单桥接 + 类型命中（线索有明确类型约束且条目一致）——可入池，交付仍看强佐证
  if (bridgeHitCount >= 1 && itemHasObjectTypeMatch(item, options)) {
    return {
      contentHitCount,
      compactContentHitCount,
      distinctiveCompactHitCount,
      distinctiveTotalCount,
      absentDistinctiveCount,
      bridgeHitCount,
      distinctiveBridgeCompactHitCount,
      strongSemantic,
      corroborated: true
    }
  }
  return {
    contentHitCount,
    compactContentHitCount,
    distinctiveCompactHitCount,
    distinctiveTotalCount,
    absentDistinctiveCount,
    bridgeHitCount,
    distinctiveBridgeCompactHitCount,
    strongSemantic,
    corroborated: false
  }
}

/**
 * 是否具备**交付出卡**的强佐证（摘录/书签同标准）。
 * 弱佐证（仅长正文单撞、仅 bridge+类型、核心词缺席的标题/附注泛词撞、泛词 alone、
 * 非区分性 bridge 紧凑撞、覆盖率不足的单核命中）可入检索池，**不得以任何档位出卡**。
 * 交付：区分性 content 紧凑覆盖率门（纠错十：nDoc≥30 或 小库 CJK 多核缺席）；或 bridge 按 content absent 分档强出口
 * （absent≥1：bridge 强出口紧凑计票仅标题类（禁 note 凑票）；absent&lt;2：紧凑≥2 或≥1+强语义；absent≥2：bridge 固定紧凑≥2）；
 * 覆盖率门开且 absent≥1 时 content 强出口禁纯 note；absent=0+noteHint 附注找回不变；其余交纯语义 ≥0.60。
 *
 * **noteMatches：** 生产开关关。入池仍可由 {@link countItemContentTermCorroboration}
 * 短路放行；**本函数不**因 noteMatches 无条件抬强出口——避免未来开启时缺席核/伴随词绕门。
 */
/**
 * corroborated 交付路径在 cos 已知且 &lt; {@link HYBRID_CORROBORATED_DELIVERY_MIN_COSINE} 时是否仍可交付（纠错十五收紧）。
 * 须先过 {@link minDistinctiveCompactHitsForStrongDelivery}；再满足其一：区分性 content 标题类、标题类 bridge≥2、长正文精确多词短语。
 */
export function resolveLowCosCorroboratedDeliveryGateOutcome(
  item: MemoryItem,
  contentTerms: readonly string[] | undefined,
  cosine: number,
  corroboratedMinCosine: number,
  options?: ContentTermCorroborationOptions
): { pass: boolean; gateOutcome: DeliveryCorroborationGateOutcome } {
  if (!Number.isFinite(cosine) || cosine >= corroboratedMinCosine) {
    return { pass: true, gateOutcome: 'pass_corroborated_pool_only' }
  }
  const content = normalizeContentTermsForCorroboration(contentTerms)
  const bridge = normalizeContentTermsForCorroboration(options?.bridgeTerms)
  if (content.length === 0 && bridge.length === 0) {
    return { pass: true, gateOutcome: 'pass_corroborated_pool_only' }
  }
  const distinctivenessOpts =
    options?.termDocumentFrequency && options.corpusDocumentCount != null
      ? {
          termDocumentFrequency: options.termDocumentFrequency,
          corpusDocumentCount: options.corpusDocumentCount
        }
      : undefined
  const counts = countItemContentTermCorroboration(item, content, undefined, options)
  if (!counts.corroborated) {
    return { pass: false, gateOutcome: 'drop_not_corroborated' }
  }
  const cjkAbsent = countCjkAbsentDistinctiveCoreTerms(content, distinctivenessOpts)
  const minHitsOpts =
    options?.termDocumentFrequency != null
      ? { contentTerms: content, termDocumentFrequency: options.termDocumentFrequency }
      : undefined
  const minContentHits = minDistinctiveCompactHitsForStrongDelivery(
    counts.distinctiveTotalCount,
    counts.absentDistinctiveCount,
    options?.corpusDocumentCount,
    cjkAbsent,
    minHitsOpts
  )
  const contentAbsent = counts.absentDistinctiveCount
  const allContentAbsent = allDistinctiveContentTermsAbsentInCorpus(content, distinctivenessOpts)
  const suppressMixedAbsenceElevation = shouldSuppressMixedAbsenceBridgeElevation(
    item,
    content,
    distinctivenessOpts
  )
  // contentAbsent≥1：bridge 强/低 cos 出口统一剔 summary/note；标题桥≥1 可 host 稀缺 +1
  const bridgeCompactTitle =
    contentAbsent >= 1
      ? countDistinctiveBridgeCompactHitsWithHostBonus(item, bridge, {
          ...distinctivenessOpts,
          contentTerms: content,
          suppressMixedAbsenceElevation
        })
      : counts.distinctiveBridgeCompactHitCount
  const minBridgeHits = minDistinctiveBridgeCompactHitsForStrongDelivery(bridge, {
    ...distinctivenessOpts,
    contentAbsentDistinctiveCount: contentAbsent,
    allContentDistinctiveAbsent: allContentAbsent,
    suppressMixedAbsenceElevation
  })
  const channelContentTitle =
    counts.distinctiveCompactHitCount >= minContentHits &&
    distinctiveContentCompactHasTitleClassHit(item, content, distinctivenessOpts)
  if (channelContentTitle) {
    return { pass: true, gateOutcome: 'pass_low_cos_content_title' }
  }
  if (bridgeCompactTitle >= minBridgeHits) {
    return { pass: true, gateOutcome: 'pass_low_cos_bridge_dual_title' }
  }
  if (longBodyExactMultiContentPhraseHit(item, content, distinctivenessOpts)) {
    return { pass: true, gateOutcome: 'pass_low_cos_long_body' }
  }
  return { pass: false, gateOutcome: 'drop_low_cos_no_channel' }
}

export function itemPassesCorroboratedLowCosineDeliveryExemption(
  item: MemoryItem,
  contentTerms: readonly string[] | undefined,
  cosine: number,
  corroboratedMinCosine: number,
  options?: ContentTermCorroborationOptions
): boolean {
  return resolveLowCosCorroboratedDeliveryGateOutcome(
    item,
    contentTerms,
    cosine,
    corroboratedMinCosine,
    options
  ).pass
}

export function resolveStrongDeliveryGateOutcome(
  item: MemoryItem,
  contentTerms: readonly string[] | undefined,
  noteMatches: NoteMatchSet | undefined,
  options?: ContentTermCorroborationOptions
): { pass: boolean; gateOutcome: DeliveryCorroborationGateOutcome } {
  const content = normalizeContentTermsForCorroboration(contentTerms)
  const bridge = normalizeContentTermsForCorroboration(options?.bridgeTerms)
  if (content.length === 0 && bridge.length === 0) {
    return { pass: true, gateOutcome: 'pass_strong_content_compact' }
  }
  void noteMatches
  const counts = countItemContentTermCorroboration(item, content, undefined, options)
  if (!counts.corroborated) {
    return { pass: false, gateOutcome: 'drop_not_corroborated' }
  }
  const distinctivenessOpts =
    options?.termDocumentFrequency && options.corpusDocumentCount != null
      ? {
          termDocumentFrequency: options.termDocumentFrequency,
          corpusDocumentCount: options.corpusDocumentCount
        }
      : undefined
  const cjkAbsent = countCjkAbsentDistinctiveCoreTerms(content, distinctivenessOpts)
  const minHitsOpts =
    options?.termDocumentFrequency != null
      ? { contentTerms: content, termDocumentFrequency: options.termDocumentFrequency }
      : undefined
  const minContentHits = minDistinctiveCompactHitsForStrongDelivery(
    counts.distinctiveTotalCount,
    counts.absentDistinctiveCount,
    options?.corpusDocumentCount,
    cjkAbsent,
    minHitsOpts
  )
  const contentAbsent = counts.absentDistinctiveCount
  const nDoc = options?.corpusDocumentCount ?? 0
  const allContentAbsent = allDistinctiveContentTermsAbsentInCorpus(content, distinctivenessOpts)
  const noteHint = options?.noteHint === true
  const scarceZeroAbsentScript = findZeroAbsentScarceScriptBucket(content, distinctivenessOpts)
  // content 紧凑子门失败时记录诊断码并 fall through → 长正文 / bridge 强出口（纠错二十）
  let contentFailOutcome: DeliveryCorroborationGateOutcome | undefined
  // content 紧凑路径：不因长正文篡改命中数 / 不跳过 needsTitleOnContent（纠错十七）
  if (counts.distinctiveCompactHitCount >= minContentHits) {
    // |D|=2 ∧ absent=1 ∧ nDoc≥30：须标题类且命中核 df/nDoc≤0.10；noteHint 豁免（S4）
    if (
      !noteHint &&
      nDoc >= CONTENT_TERM_COVERAGE_MIN_CORPUS &&
      counts.distinctiveTotalCount === 2 &&
      contentAbsent === 1
    ) {
      const titleScarce = distinctiveContentCompactHasScarceTitleHit(
        item,
        content,
        distinctivenessOpts
      )
      if (titleScarce) {
        return { pass: true, gateOutcome: 'pass_strong_content_title_coverage' }
      }
      contentFailOutcome = 'drop_weak_content_compact'
    } else {
      const needsTitleOnContent =
        shouldApplyContentCoverageStrongGate(nDoc, counts.distinctiveTotalCount, cjkAbsent) &&
        contentAbsent >= 1
      if (!needsTitleOnContent) {
        // 另桶有缺席 + 本桶零缺席高稀缺：不抬门时仍须标题命中稀缺核（S2）
        // contentAbsent=0 时无「另桶抬门」问题，域名/摘录紧凑命中照常过
        if (
          !noteHint &&
          contentAbsent >= 1 &&
          scarceZeroAbsentScript != null &&
          !distinctiveScarceBucketHasTitleHit(
            item,
            content,
            scarceZeroAbsentScript,
            distinctivenessOpts
          )
        ) {
          contentFailOutcome = 'drop_weak_content_compact'
        } else {
          return { pass: true, gateOutcome: 'pass_strong_content_compact' }
        }
      } else if (distinctiveContentCompactHasTitleClassHit(item, content, distinctivenessOpts)) {
        if (
          !noteHint &&
          scarceZeroAbsentScript != null &&
          !distinctiveScarceBucketHasTitleHit(
            item,
            content,
            scarceZeroAbsentScript,
            distinctivenessOpts
          )
        ) {
          contentFailOutcome = 'drop_weak_content_note_only'
        } else {
          return { pass: true, gateOutcome: 'pass_strong_content_title_coverage' }
        }
      } else if (contentAbsent >= 1) {
        contentFailOutcome = 'drop_weak_content_note_only'
      } else {
        contentFailOutcome = 'drop_weak_content_compact'
      }
    }
  }
  // 长正文独立分支：达标显式 pass_strong_long_body_phrase（消死代码）
  if (longBodyExactMultiContentPhraseHit(item, content, distinctivenessOpts)) {
    return { pass: true, gateOutcome: 'pass_strong_long_body_phrase' }
  }
  const suppressMixedAbsenceElevation = shouldSuppressMixedAbsenceBridgeElevation(
    item,
    content,
    distinctivenessOpts
  )
  // contentAbsent≥1：bridge 强出口统一剔 summary/note；标题桥≥1 可 host 稀缺 +1（含 S 桶对称）
  const bridgeCompact =
    contentAbsent >= 1
      ? countDistinctiveBridgeCompactHitsWithHostBonus(item, bridge, {
          ...distinctivenessOpts,
          contentTerms: content,
          suppressMixedAbsenceElevation
        })
      : counts.distinctiveBridgeCompactHitCount
  if (contentAbsent < 2) {
    if (bridgeCompact >= 2) {
      return { pass: true, gateOutcome: 'pass_strong_bridge_dual_compact' }
    }
    if (bridgeCompact >= 1 && counts.strongSemantic) {
      return { pass: true, gateOutcome: 'pass_strong_bridge_single_semantic' }
    }
    if (contentFailOutcome != null) {
      return { pass: false, gateOutcome: contentFailOutcome }
    }
    return { pass: false, gateOutcome: 'drop_weak_bridge_single' }
  }
  const minBridgeHits = minDistinctiveBridgeCompactHitsForStrongDelivery(bridge, {
    ...distinctivenessOpts,
    contentAbsentDistinctiveCount: contentAbsent,
    allContentDistinctiveAbsent: allContentAbsent,
    suppressMixedAbsenceElevation
  })
  if (bridgeCompact >= minBridgeHits) {
    return { pass: true, gateOutcome: 'pass_strong_bridge_dual_compact' }
  }
  const bridgeStrictTitle = countDistinctiveBridgeCompactHitsOnFieldSet(
    item,
    bridge,
    BRIDGE_SINGLE_EXIT_TITLE_FIELDS,
    distinctivenessOpts
  )
  // 全缺席单桥：absent≥2 + 稀缺桥标题 + 强语义（S1；零词表）
  if (
    contentAbsent >= 2 &&
    allContentAbsent &&
    bridgeStrictTitle >= 1 &&
    counts.strongSemantic &&
    distinctiveStrictTitleBridgeHasScarceHit(item, bridge, distinctivenessOpts)
  ) {
    return { pass: true, gateOutcome: 'pass_strong_bridge_all_absent_single' }
  }
  // 混脚本稀缺在库 + 其余桶全缺席 + 候选命中 S：单稀缺标题桥 + cos≥0.48（强语义）侧门
  if (
    contentAbsent >= 2 &&
    suppressMixedAbsenceElevation &&
    bridgeStrictTitle >= 1 &&
    counts.strongSemantic &&
    distinctiveStrictTitleBridgeHasScarceHit(item, bridge, distinctivenessOpts)
  ) {
    return { pass: true, gateOutcome: 'pass_strong_bridge_single_semantic' }
  }
  if (contentFailOutcome != null) {
    return { pass: false, gateOutcome: contentFailOutcome }
  }
  return { pass: false, gateOutcome: 'drop_weak_bridge_absent_multi' }
}

/** |D|=2 稀缺核：标题类命中且该核 df/nDoc≤0.10（或小库 df≤2）。 */
function distinctiveContentCompactHasScarceTitleHit(
  item: MemoryItem,
  contentTerms: readonly string[],
  options?: {
    termDocumentFrequency?: ReadonlyMap<string, number>
    corpusDocumentCount?: number
  }
): boolean {
  const nDoc = options?.corpusDocumentCount ?? 0
  const dfMap = options?.termDocumentFrequency
  if (!dfMap || nDoc <= 0) {
    return false
  }
  const normalized = normalizeContentTermsForCorroboration(contentTerms)
  const distinctive = selectDistinctiveContentTerms(normalized, options)
  const terms = distinctive.length > 0 ? distinctive : normalized
  return terms.some(term => {
    if (!isScarceContentTermDf(dfOfTerm(term, dfMap), nDoc)) {
      return false
    }
    const fields = collectFilterIndexFields(item)
    return fields.some(field => {
      if (!TITLE_CLASS_CORROBORATION_FIELDS.has(field.field)) {
        return false
      }
      return indexFieldCorroboratesTerm(field.field, field.text, term)
    })
  })
}

export function itemHasStrongDeliveryCorroboration(
  item: MemoryItem,
  contentTerms: readonly string[] | undefined,
  noteMatches?: NoteMatchSet,
  options?: ContentTermCorroborationOptions
): boolean {
  return resolveStrongDeliveryGateOutcome(item, contentTerms, noteMatches, options).pass
}

/**
 * 按全库条目统计 content∪bridge 词面文档频（归一化 term → 命中条目数）。
 * 供交付/佐证区分性（IDF）；bridge 必须进表，否则强出口旁路 df。
 */
export function buildContentTermDocumentFrequency(
  items: readonly MemoryItem[],
  contentTerms: readonly string[] | undefined,
  bridgeTerms?: readonly string[] | undefined
): {
  termDocumentFrequency: ReadonlyMap<string, number>
  corpusDocumentCount: number
} {
  const terms = normalizeContentTermsForCorroboration([
    ...(contentTerms ?? []),
    ...(bridgeTerms ?? [])
  ])
  const termDocumentFrequency = new Map<string, number>()
  for (const term of terms) {
    let df = 0
    for (const item of items) {
      if (itemFieldsHitTerm(item, term)) {
        df += 1
      }
    }
    termDocumentFrequency.set(term, df)
  }
  return {
    termDocumentFrequency,
    corpusDocumentCount: items.length
  }
}

/**
 * 条目索引字段是否对 content / bridge 有足够词面佐证，或有命题锚（设计稿 §2.1 选 A）。
 * noteMatches 有该源 id 即通过（第 0 条 + 七条件已在构建集时验过，此处只查集）。
 * **url/domain 不吃 path 子串**（NEG-05：bridge「research」撞 owl.purdue path）。
 *
 * 桥接分计（Normative · 2026-12-18；类型命中路径 2026-12-19；区分性主题词 2026-12-23）：
 * - **content** 路径：须命中至少一个区分性主题词（泛词 alone 不过）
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
  // 区分性：仅透传调用方显式 df；默认走同脚本相对长度（不拿小候选池 df 误伤拉丁探针）
  const distinctivenessOpts =
    options?.termDocumentFrequency && options.corpusDocumentCount != null
      ? {
          termDocumentFrequency: options.termDocumentFrequency,
          corpusDocumentCount: options.corpusDocumentCount
        }
      : {}
  return matches.filter(match =>
    itemCorroboratesContentTerms(match.item, content, noteMatches, {
      ...(bridge.length > 0 ? { bridgeTerms: bridge } : {}),
      ...distinctivenessOpts,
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
  const distinctivenessOpts =
    options?.termDocumentFrequency && options.corpusDocumentCount != null
      ? {
          termDocumentFrequency: options.termDocumentFrequency,
          corpusDocumentCount: options.corpusDocumentCount
        }
      : {}
  const corroborationOpts: ContentTermCorroborationOptions = {
    ...(bridge.length > 0 ? { bridgeTerms: bridge } : {}),
    ...distinctivenessOpts,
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
 * high 时间硬筛（含刚存合成）+ 佐证/邻域后 0 条 → 应尝试一次时间 soft 回退。
 * 有内容词，或 type-only（C2：前几天划的重点窗内无货）均可触发。
 */
export function shouldAttemptTimeSoftReopen(
  parsed: ParsedRecallClue,
  corroboratedCount: number
): boolean {
  if (corroboratedCount > 0) {
    return false
  }
  const hasContent = retrievalContentTerms(parsed).length > 0
  const hasType = Boolean(parsed.objectTypes && parsed.objectTypes.length > 0)
  if (!hasContent && !hasType) {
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

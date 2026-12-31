/**
 * content_term 概念粒度护栏（仅展示 / 排除入口）。
 *
 * 不变量：进入理解行 chip 的 content_term 须是概念粒度短语；
 * 整句 / 句式骨架不得以主题词身份展示或排除。
 *
 * 阈值依据（仓内测试 `contentTerms: [...]` 字面，约 251 条）：
 * - 长度 1–8 占绝大多数；合法拉丁长词可达 asynchronously(14)、yellowstone(11)
 * - CJK 合法概念多为 2–4 字（逻辑学 / 晨昏线）；≥9 且带指示/附注框的几乎全是整句残块
 * - 本函数不改检索词集（Filter / 佐证仍用原始 parsed.contentTerms）
 */

/** 拉丁单 token 上限（覆盖 asynchronously=14，留余量）。 */
export const CONTENT_TERM_CONCEPT_GRAIN_MAX_LATIN_CHARS = 24

/** 英文短语最多词数（允许 Intersection Observer 类概念短语）。 */
export const CONTENT_TERM_CONCEPT_GRAIN_MAX_LATIN_WORDS = 4

/**
 * 纯 CJK 概念字数上限。
 * 分布：合法主题多 ≤4；8 盖住稍长专名；超过且无骨架标记仍拒（整句残块）。
 */
export const CONTENT_TERM_CONCEPT_GRAIN_MAX_CJK_CHARS = 8

/** 混排总长软顶（含标点/空格；防超长骨架漏网）。 */
export const CONTENT_TERM_CONCEPT_GRAIN_MAX_MIXED_CHARS = 16

const CJK_CHAR_RE = /[\u3400-\u9fff]/

/**
 * 中文句式骨架表面（闭集产品框，非整内容灰名单）。
 * 命中 → 不得当主题 chip；与 filler/note 词典互补（词典未剥净时的展示兜底）。
 */
const CJK_SENTENCE_SKELETON_RE =
  /那篇|这篇|那首|这首|那部|这部|那张|这张|那条|这条|那本|这本|那些|这些|我加了|我写了|我记了|我存过|我看过|加了附注|写了附注|的那|的这|是不是|怎么样|为什么|为什|怎么|如何|帮我找/

/** 英文句式骨架：≥3 词且含常见虚词结构。 */
const LATIN_SKELETON_FUNCTION_RE =
  /\b(that|which|where|when|what|who|whom|whose|i|my|the|a|an|of|for|with|about|added|wrote)\b/

export type ContentTermConceptGrainReason =
  | 'empty' // 空串
  | 'too_long' // 超长
  | 'sentence_skeleton' // 句式骨架

export type ContentTermConceptGrainAssessment = {
  ok: boolean
  reason?: ContentTermConceptGrainReason
}

/** 判定单条 contentTerm 是否达到概念粒度（可展示 / 可排除）。 */
export function assessContentTermConceptGrain(term: string): ContentTermConceptGrainAssessment {
  const trimmed = term.trim()
  if (!trimmed) {
    return { ok: false, reason: 'empty' }
  }

  const hasCjk = CJK_CHAR_RE.test(trimmed)
  if (hasCjk) {
    if (CJK_SENTENCE_SKELETON_RE.test(trimmed) || /的.的/.test(trimmed)) {
      return { ok: false, reason: 'sentence_skeleton' }
    }
    const cjkCount = [...trimmed].filter(ch => CJK_CHAR_RE.test(ch)).length
    if (
      cjkCount > CONTENT_TERM_CONCEPT_GRAIN_MAX_CJK_CHARS ||
      trimmed.length > CONTENT_TERM_CONCEPT_GRAIN_MAX_MIXED_CHARS
    ) {
      return { ok: false, reason: 'too_long' }
    }
    return { ok: true }
  }

  const words = trimmed.split(/\s+/).filter(Boolean)
  if (words.length > CONTENT_TERM_CONCEPT_GRAIN_MAX_LATIN_WORDS) {
    return { ok: false, reason: 'too_long' }
  }
  if (words.some(word => word.length > CONTENT_TERM_CONCEPT_GRAIN_MAX_LATIN_CHARS)) {
    return { ok: false, reason: 'too_long' }
  }
  const lower = trimmed.toLowerCase()
  if (words.length >= 3 && LATIN_SKELETON_FUNCTION_RE.test(lower)) {
    return { ok: false, reason: 'sentence_skeleton' }
  }
  return { ok: true }
}

/** 是否可通过概念粒度护栏。 */
export function isConceptGrainContentTerm(term: string): boolean {
  return assessContentTermConceptGrain(term).ok
}

/**
 * 过滤展示/排除用内容词；保留顺序与原文。
 * @returns kept=过护栏；dropped=被拒（供归因 / 探针）
 */
export function filterConceptGrainContentTerms(terms: readonly string[]): {
  kept: string[]
  dropped: string[]
} {
  const kept: string[] = []
  const dropped: string[] = []
  for (const term of terms) {
    if (isConceptGrainContentTerm(term)) {
      kept.push(term)
    } else if (term.trim()) {
      dropped.push(term.trim())
    }
  }
  return { kept, dropped }
}

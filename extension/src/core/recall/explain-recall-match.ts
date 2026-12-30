/**
 * 召回命中解释：根据线索 token 与匹配字段生成可读原因。
 * 纯函数；文案经注入的 translate，无 Chrome / DOM 依赖。
 */
import type { MessageKey } from '@/core/i18n/message-keys'
import type { TranslateFn } from '@/core/i18n/translate'
import { getAliveNoteBodiesOverride } from '@/core/memory/alive-note-bodies-override'
import type { MemoryItem } from '@/core/memory/memory-item'
import { formatCluePlainForUserDisplay } from '@/core/recall/clue-plain-url'
import {
  collectFilterIndexFields,
  normalizeRecallText,
  tokenizeRecallClue
} from '@/core/recall/keyword-filter'
import type { RecallFieldTermHit } from '@/core/recall/recall-match-evidence'

const FIELD_LABEL_KEYS: Record<string, MessageKey> = {
  title: 'explain_field_title',
  textExcerpt: 'explain_field_text_excerpt',
  excerptContext: 'explain_field_excerpt_context',
  pageTitle: 'explain_field_page_title',
  /** 手动摘录派生标题：对外仍说「标题」，不说来源页。 */
  excerptTitle: 'explain_field_title',
  sourceLabel: 'explain_field_source_label',
  summary: 'explain_field_summary',
  domain: 'explain_field_domain',
  currentTabDomain: 'explain_field_current_tab_domain',
  url: 'explain_field_url',
  keywords: 'explain_field_keywords',
  tags: 'explain_field_tags',
  note: 'explain_field_note',
  memory_note: 'explain_field_memory_note',
  embedding: 'explain_field_embedding',
  hybridRrf: 'explain_field_hybrid_rrf',
  constraint_neighborhood: 'explain_field_constraint_neighborhood',
  behavior_preference: 'explain_field_behavior_preference',
  /** Outcome 正例对：曾确认相关，禁止透出 outcomePair 内部名。 */
  outcomePair: 'explain_field_outcome_pair',
  /** 空结果相关猜测：禁止透出 related_guess 内部名。 */
  related_guess: 'explain_field_related_guess'
}

const FIELD_SHORT_LABEL_KEYS: Record<string, MessageKey> = {
  title: 'explain_field_short_title',
  textExcerpt: 'explain_field_short_text_excerpt',
  excerptContext: 'explain_field_short_excerpt_context',
  pageTitle: 'explain_field_short_page_title',
  excerptTitle: 'explain_field_short_title',
  sourceLabel: 'explain_field_short_source_label',
  summary: 'explain_field_short_summary',
  domain: 'explain_field_short_domain',
  currentTabDomain: 'explain_field_short_current_tab_domain',
  url: 'explain_field_short_url',
  keywords: 'explain_field_short_keywords',
  tags: 'explain_field_short_tags',
  note: 'explain_field_short_note',
  memory_note: 'explain_field_short_memory_note',
  embedding: 'explain_field_short_embedding',
  hybridRrf: 'explain_field_short_hybrid_rrf',
  constraint_neighborhood: 'explain_field_short_constraint_neighborhood',
  behavior_preference: 'explain_field_short_behavior_preference',
  outcomePair: 'explain_field_short_outcome_pair',
  related_guess: 'explain_field_short_related_guess'
}

/** 与 keyword-filter 一致的字段权重，用于选择主因字段。 */
const FIELD_PRIORITY: Record<string, number> = {
  title: 24,
  textExcerpt: 18,
  excerptContext: 8,
  pageTitle: 20,
  excerptTitle: 20,
  sourceLabel: 20,
  summary: 16,
  domain: 14,
  currentTabDomain: 14,
  url: 10,
  keywords: 12,
  tags: 12,
  /** 命题命中：与虚拟字段权重 12 一致（Explain 优先级 = 评分权重）。 */
  memory_note: 12,
  note: 26,
  /** 语义近邻：弱于主文词面，但仍可作唯一主因。 */
  embedding: 15,
  /** 约束邻域（仅类型/时间/刚存）：专用解释，不作「正文含 token」。 */
  constraint_neighborhood: 22,
  /** 行为偏好排序：专用解释，不作「字段含 clue」。 */
  behavior_preference: 28,
  /** Outcome 正例对：弱于主文词面，可作次要来源。 */
  outcomePair: 14,
  /** 相关猜测：解释优先级低。 */
  related_guess: 8,
  /** RRF 标记字段：解释时不作主因。 */
  hybridRrf: 0
}

/**
 * 解释文案插值病态安全上限（非布局宽度）。
 * 卡片 reason 可见截断交给 `.recall-card-reason` line-clamp。
 */
const EXPLAIN_INTERPOLATION_SAFETY_MAX = 120

export interface RecallMatchExplanation {
  /** 主因。 */
  primary: string
  /** 次要字段说明；无则为 null。 */
  secondary: string | null
  /** 卡片灰字单行（主因；有次要时拼接）。 */
  reasonLine: string
}

/**
 * 字段键是否有用户面映射。
 * 未登记字段不得把 camelCase / snake_case 内部名透出到 Explain / Omnibox。
 */
export function hasRecallMatchFieldLabel(field: string): boolean {
  return Object.prototype.hasOwnProperty.call(FIELD_LABEL_KEYS, field)
}

/** 字段键 → 本地化长标签；未映射返回 null（禁止透出内部字段名）。 */
export function getRecallMatchFieldLabel(field: string, translate: TranslateFn): string | null {
  const key = FIELD_LABEL_KEYS[field]
  return key ? translate(key) : null
}

/** 字段键 → 本地化短标签；未映射返回 null。 */
export function getRecallMatchFieldShortLabel(
  field: string,
  translate: TranslateFn
): string | null {
  const key = FIELD_SHORT_LABEL_KEYS[field]
  return key ? translate(key) : null
}

/** 过滤掉无用户面映射的 matchedFields（防内部名泄露）。 */
export function filterExplainableMatchedFields(matchedFields: readonly string[]): string[] {
  return [...new Set(matchedFields.filter(hasRecallMatchFieldLabel))]
}

/**
 * 按权重选主因字段（matchedFields 顺序为辅）。
 * sole-corroboration 规则（设计稿 §8.1，独立于权重）：memory_note 在场且该条目无字面佐证时，
 * primary 强制为 memory_note——否则权重 12 会输给 embedding 15，Explain 会把「语义相关」写成主因，
 * 而实际上让它通过佐证门的是命题。
 */
export function pickPrimaryMatchedField(
  matchedFields: string[],
  options?: { soleNoteCorroboration?: boolean }
): string | null {
  if (matchedFields.length === 0) {
    return null
  }

  if (options?.soleNoteCorroboration && matchedFields.includes('memory_note')) {
    return 'memory_note'
  }

  let best = matchedFields[0]!
  let bestWeight = FIELD_PRIORITY[best] ?? 0

  for (const field of matchedFields) {
    const weight = FIELD_PRIORITY[field] ?? 0
    if (weight > bestWeight) {
      best = field
      bestWeight = weight
    }
  }

  return best
}

/**
 * 归一空白；仅在显式 maxLength / 安全上限时尾省略。
 * 禁止用本函数代替 CSS ellipsis 做布局宽度截断。
 */
export function truncateRecallExplainText(text: string, maxLength: number): string {
  const compact = text.replace(/\s+/g, ' ').trim()
  if (compact.length <= maxLength) {
    return compact
  }
  return `${compact.slice(0, Math.max(1, maxLength - 1))}…`
}

/**
 * 在主因字段的可检索文本中，找线索里命中的 token（优先更长）。
 * 引用词必须真实出现在声称字段；无 item / 字段无命中 → null（由 explain 降级为无引用归因）。
 * **禁止**回退线索整句或任意未校验 token（2026-12-18 造假归因修复）。
 */
export function findMatchedClueToken(input: {
  clue: string
  primaryField: string
  item?: MemoryItem
  /** 命题命中的 matchedTerms（primaryField 为 memory_note 时用）。 */
  noteMatchedTerms?: string[]
  /** 判定层透出的逐字段命中词（提供时优先直接消费，不再展示层反查）。 */
  fieldHits?: Record<string, RecallFieldTermHit[]>
}): string | null {
  const precomputed = input.fieldHits?.[input.primaryField]
  if (precomputed && precomputed.length > 0) {
    const best = [...precomputed].sort((a, b) => b.term.length - a.term.length)[0]
    if (best?.term.trim()) {
      return best.term.trim()
    }
  }

  const tokens = tokenizeRecallClue(input.clue)
  if (tokens.length === 0) {
    return null
  }

  // memory_note：token 取命题的 matchedTerms[0]。命题文本不在 collectFilterIndexFields 里，
  // 不加此分支会回退到线索首个 token，造成错误归因。无 matchedTerms 时返回 null（不编造）。
  if (input.primaryField === 'memory_note') {
    const term = input.noteMatchedTerms?.[0]?.trim()
    return term && term.length > 0 ? term : null
  }

  // 无条目无法做字段包含校验 → 禁止引用
  if (!input.item) {
    return null
  }

  const sortedTokens = [...tokens].sort((a, b) => b.length - a.length)
  const fieldTexts = collectFilterIndexFields(input.item)
    .filter(entry => entry.field === input.primaryField)
    .map(entry => normalizeRecallText(entry.text))
    .filter(text => text.length > 0)

  for (const token of sortedTokens) {
    if (fieldTexts.some(text => text.includes(token))) {
      return token
    }
  }

  return null
}

/** 生成命中解释。 */
export function explainRecallMatch(
  input: {
    clue: string
    matchedFields: string[]
    item?: MemoryItem
    /** 命题命中的 matchedTerms（primaryField 为 memory_note 时用）。 */
    noteMatchedTerms?: string[]
    /** 该匹配是否仅靠命题锚通过佐证门（sole-corroboration 规则用）。 */
    soleNoteCorroboration?: boolean
    /** 判定层透出的逐字段命中词（提供时优先直接消费，不再展示层反查）。 */
    fieldHits?: Record<string, RecallFieldTermHit[]>
  },
  translate: TranslateFn
): RecallMatchExplanation {
  // 先滤未映射内部字段，再选主因——禁止 reason 行透出 camelCase 名
  const uniqueFields = filterExplainableMatchedFields(input.matchedFields)
  const primaryField = pickPrimaryMatchedField(
    uniqueFields,
    input.soleNoteCorroboration === undefined
      ? undefined
      : { soleNoteCorroboration: input.soleNoteCorroboration }
  )

  if (!primaryField) {
    const related = translate('explain_content_related')
    return {
      primary: related,
      secondary: null,
      reasonLine: related
    }
  }

  // 约束邻域 / 行为偏好：专用解释，禁止写成「字段含 clue token」或漏出内部池名
  const primary =
    primaryField === 'constraint_neighborhood'
      ? translate('explain_reason_constraint_neighborhood')
      : primaryField === 'behavior_preference'
        ? translate('explain_reason_behavior_preference')
        : (() => {
            const fieldLabel = getRecallMatchFieldLabel(primaryField, translate)
            if (!fieldLabel) {
              return translate('explain_content_related')
            }
            const token = findMatchedClueToken({
              clue: input.clue,
              primaryField,
              ...optionalItem(input.item),
              ...(input.noteMatchedTerms ? { noteMatchedTerms: input.noteMatchedTerms } : {}),
              ...(input.fieldHits ? { fieldHits: input.fieldHits } : {})
            })
            // 时间轴覆盖命中：归因带节点创建日期（历史节点可区分；投影路径无日期）
            if (primaryField === 'note' && input.item) {
              const dated = formatDatedNoteExplain({
                item: input.item,
                token,
                translate
              })
              if (dated) return dated
            }
            return token
              ? translate('explain_reason_field_contains', [
                  fieldLabel,
                  // 可见面：token 内 URL 缩短；契约面 clue / Filter 字面不变
                  formatExplainInterpolationForDisplay(token)
                ])
              : translate('explain_reason_field_related', fieldLabel)
          })()

  // R1b：constraint_neighborhood 仅作主因时可述「符合此类型」；不作次要虚标
  const secondaryLabels = uniqueFields
    .filter(
      field =>
        field !== primaryField &&
        !(field === 'constraint_neighborhood' && primaryField !== 'constraint_neighborhood')
    )
    .map(field => getRecallMatchFieldLabel(field, translate))
    .filter((label): label is string => Boolean(label))
  const secondary =
    secondaryLabels.length > 0
      ? translate(
          'explain_secondary_also',
          secondaryLabels.join(translate('explain_list_separator'))
        )
      : null

  return {
    primary,
    secondary,
    reasonLine: secondary ? `${primary}${translate('explain_reason_joiner')}${secondary}` : primary
  }
}

/**
 * 解释插值可见文案：先 URL 缩短（可见面），再安全上限截断。
 * 不改 clue 契约字面。
 */
export function formatExplainInterpolationForDisplay(text: string): string {
  return truncateRecallExplainText(
    formatCluePlainForUserDisplay(text),
    EXPLAIN_INTERPOLATION_SAFETY_MAX
  )
}

/** 结果卡线索回显（可见面缩短 URL；布局省略交给宿主 CSS；此处仅安全上限）。 */
export function formatRecallClueEcho(clue: string, translate: TranslateFn): string {
  const trimmed = clue.trim()
  if (!trimmed) {
    return ''
  }
  return translate('explain_clue_echo', formatExplainInterpolationForDisplay(trimmed))
}

/**
 * 有库无命中时的「缩短后再试」线索。
 * 优先取首个空白前片段；否则取前 8 字；若已无法再缩短则返回 null。
 */
export function shortenClueForRetry(clue: string): string | null {
  const trimmed = clue.trim()
  if (!trimmed) {
    return null
  }

  const firstToken = trimmed.split(/[\s,，、；;|/]+/).find(part => part.length > 0)
  if (firstToken && firstToken.length < trimmed.length) {
    return firstToken
  }

  if (trimmed.length > 8) {
    return trimmed.slice(0, 8)
  }

  return null
}

function optionalItem(item: MemoryItem | undefined): { item: MemoryItem } | Record<string, never> {
  return item ? { item } : {}
}

/** 节点创建日可见文案（ISO 日；无效则 null）。core 不调 locale API。 */
export function formatNoteEntryCreatedAtForExplain(iso: string): string | null {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return null
  return iso.slice(0, 10)
}

/**
 * 命中时间轴节点时的带日期归因；无覆盖或找不到命中节点 → null（回退普通附注句）。
 */
export function formatDatedNoteExplain(input: {
  item: MemoryItem
  token: string | null
  translate: TranslateFn
}): string | null {
  const override = getAliveNoteBodiesOverride(input.item)
  if (override == null || override.length === 0) return null

  let hit = override[0]!
  if (input.token) {
    const normalizedToken = normalizeRecallText(input.token)
    const matched = override.find(entry =>
      normalizeRecallText(entry.body).includes(normalizedToken)
    )
    if (matched) hit = matched
  }

  const dateLabel = formatNoteEntryCreatedAtForExplain(hit.createdAt)
  if (!dateLabel) return null

  if (input.token) {
    return input.translate('explain_reason_dated_note_contains', [
      dateLabel,
      formatExplainInterpolationForDisplay(input.token)
    ])
  }
  return input.translate('explain_reason_dated_note_related', dateLabel)
}

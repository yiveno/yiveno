/**
 * 将「已有 clues ⊕ 规则 enrichment ⊕ LLM 提议」合并为可写回字段。
 * 优先级见 mergeMemoryClueEnrichment；不写 note / embedding。
 */

import type { MemoryClueEnrichment } from '@/core/memory/enrich-memory-clues'
import { mergeUniqueStrings } from '@/core/memory/enrich-memory-clues'
import type { MemoryEnrichmentProposal } from '@/core/memory/memory-enrichment-proposal'
import { RECALL_OBJECT_TYPE_CANONICAL_SURFACES } from '@/core/recall/parse-recall-clue-lexicon'

/** 闭集 objectType slug（LLM 互斥覆盖规则钉类型时用）。 */
const OBJECT_TYPE_TAG_SET = new Set(
  Object.keys(RECALL_OBJECT_TYPE_CANONICAL_SURFACES).map(key => key.toLowerCase())
)

/** 合并时可读的已有线索（不含 note；note 永不由 enrichment 改写）。 */
export type ExistingMemoryClueFields = {
  tags?: string[] | undefined
  keywords?: string[] | undefined
  entities?: string[] | undefined
  /** 已有摘要；非空则保留，LLM 不得覆盖 */
  summary?: string | undefined
}

export type MergeMemoryClueEnrichmentInput = {
  existing?: ExistingMemoryClueFields | undefined
  /** 规则层产物（enrichMemoryClues） */
  rule: MemoryClueEnrichment
  /** 已 Zod 校验的 LLM 提议；缺省 = 仅规则 */
  proposal?: MemoryEnrichmentProposal | null | undefined
}

/** 合并结果：可直接写入 clues 对应字段。 */
export type MergedMemoryClueEnrichment = {
  tags: string[]
  keywords: string[]
  entities: string[]
  /**
   * 仅当 existing.summary 为空且 proposal.summary 有值时给出；
   * undefined 表示调用方勿改 summary。
   */
  summary?: string | undefined
  /**
   * 透传 proposal.title；写回层再按 titleSource / 手动摘录门控决定是否落库。
   * undefined = 调用方勿改 title。
   */
  title?: string | undefined
}

/**
 * LLM proposal.tags 中的闭集 objectType slug：只允许与 proposal.objectType 一致。
 * 不一致或无 objectType 时丢弃类型 tag；自由主题 tag 不受影响。
 */
export function filterLlmProposalObjectTypeTags(
  tags: readonly string[] | undefined,
  objectType: string | undefined
): string[] {
  if (!tags || tags.length === 0) {
    return []
  }
  const allowed =
    objectType && OBJECT_TYPE_TAG_SET.has(objectType.trim().toLowerCase())
      ? objectType.trim().toLowerCase()
      : null
  return tags.filter(tag => {
    const key = tag.trim().toLowerCase()
    if (!key) {
      return false
    }
    if (!OBJECT_TYPE_TAG_SET.has(key)) {
      return true
    }
    if (key === 'bookmark') {
      return true
    }
    return allowed !== null && key === allowed
  })
}

/**
 * Merge 策略（Normative）：
 * 1. tags / keywords / entities：existing → rule → proposal 保序并集（大小写不敏感去重）
 * 2. proposal.objectType 追加进 tags；若 LLM 给出互斥 objectType → **覆盖**规则钉的其它闭集类型 tag（保留 bookmark）
 * 3. proposal.tags 内闭集类型 tag 须与 objectType 一致，否则落库前丢弃（R1b）
 * 4. summary：existing 非空则保留；否则采用 proposal.summary
 * 5. 永不产出 note / embedding（调用方勿把本结果写进这两项）
 */
export function mergeMemoryClueEnrichment(
  input: MergeMemoryClueEnrichmentInput
): MergedMemoryClueEnrichment {
  const proposal = input.proposal ?? null
  const llmObjectTypeRaw = proposal?.objectType?.trim()
  const filteredProposalTags = filterLlmProposalObjectTypeTags(proposal?.tags, llmObjectTypeRaw)
  const proposalTags = [...(llmObjectTypeRaw ? [llmObjectTypeRaw] : []), ...filteredProposalTags]

  let tags = mergeUniqueStrings(input.existing?.tags, input.rule.tags, proposalTags)
  const llmObjectType = llmObjectTypeRaw?.toLowerCase()
  if (llmObjectType && OBJECT_TYPE_TAG_SET.has(llmObjectType)) {
    // LLM 互斥 objectType 覆盖规则 song 等误钉（纠错七 · Lyria）
    tags = tags.filter(tag => {
      const key = tag.trim().toLowerCase()
      if (!OBJECT_TYPE_TAG_SET.has(key)) {
        return true
      }
      if (key === 'bookmark') {
        return true
      }
      return key === llmObjectType
    })
    if (!tags.some(tag => tag.trim().toLowerCase() === llmObjectType)) {
      tags = [...tags, proposal!.objectType!]
    }
  }
  const keywords = mergeUniqueStrings(
    input.existing?.keywords,
    input.rule.keywords,
    proposal?.keywords
  )
  const entities = mergeUniqueStrings(
    input.existing?.entities,
    input.rule.entities,
    proposal?.entities
  )

  const existingSummary = input.existing?.summary?.trim()
  const proposalSummary = proposal?.summary?.trim()
  const summary =
    existingSummary && existingSummary.length > 0
      ? undefined
      : proposalSummary && proposalSummary.length > 0
        ? proposalSummary
        : undefined

  const proposalTitle = proposal?.title?.trim()
  const title = proposalTitle && proposalTitle.length > 0 ? proposalTitle : undefined

  return {
    tags,
    keywords,
    entities,
    ...(summary !== undefined ? { summary } : {}),
    ...(title !== undefined ? { title } : {})
  }
}

/**
 * 将合并结果套到 MemoryItem.clues 形状（浅合并；不碰 note / embedding / 行为字段）。
 */
export function applyMergedEnrichmentToClues<
  T extends {
    tags?: string[] | undefined
    keywords?: string[] | undefined
    entities?: string[] | undefined
    summary?: string | undefined
  }
>(clues: T, merged: MergedMemoryClueEnrichment): T {
  return {
    ...clues,
    tags: merged.tags,
    keywords: merged.keywords,
    entities: merged.entities,
    ...(merged.summary !== undefined ? { summary: merged.summary } : {})
  }
}

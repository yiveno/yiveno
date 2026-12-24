/**
 * DEV：真机 Recall 探针（2026-10-07）。
 *
 * 仅 import.meta.env.DEV；不打包进生产构建。
 * 用于排查「为什么某条书签没召回」「输入 X 召回到了什么」类问题。
 *
 * 用法（SW 控制台）：
 *   await yiveno.recallProbe({ clue: 'unit', entry: 'omnibox' })
 *   await yiveno.inspectMemory({ needle: 'yivenoProbe' })
 *   await yiveno.listMemoryIndexStatus()
 *
 * 语义根因探针（只读；不触发 embed / posting rebuild / IDB 写）：
 *   await yiveno.inspectMemory({ needle: '拍拍手' })
 *   → matched[].hasEmbedding / embeddingDim / embeddingModel / indexDirty / tokenCount / tokenSample
 */

import { memoryItemService } from '@/application/memory/memory-item-service'
import { recallService } from '@/application/recall/recall-service'
import type { MemoryItem } from '@/core/memory/memory-item'
import { extractDocumentIndexTokens } from '@/core/recall/extract-document-index-tokens'
import { getCurrentOwnerId } from '@/infrastructure/identity/local-profile-service'
import { keywordIndexRepository } from '@/infrastructure/indexeddb/keyword-index-repository'

/** 语义根因：token 样例上限。 */
export const SEMANTIC_ROOT_CAUSE_TOKEN_SAMPLE_LIMIT = 20

/** 从条目取出可展示的 title / url（书签 vs 摘录 payload 字段不同）。 */
function displayFields(item: MemoryItem): { title: string | null; url: string | null } {
  if (item.type === 'bookmark') {
    return {
      title: item.clues.title ?? item.payload.title,
      url: item.payload.url
    }
  }
  return {
    title: item.clues.title ?? item.payload.pageTitle,
    url: item.payload.sourceUrl ?? ''
  }
}

/** 真机 Recall 探针：直接调 recallService，返回精简 RecallResult。 */
export async function recallProbe(input: {
  clue: string
  entry?: 'omnibox' | 'sidepanel'
}): Promise<unknown> {
  const { clue, entry = 'omnibox' } = input
  const result = await recallService.recallWithClue(clue, { entry })
  return {
    outcome: result.outcome,
    clue: result.clue,
    effectiveClue: result.effectiveClue,
    emptyKind: result.emptyKind ?? null,
    topPick: result.topPick
      ? {
          ...displayFields(result.topPick.item),
          score: result.topPick.score,
          matchedFields: result.topPick.matchedFields
        }
      : null,
    alsoPossible: result.alsoPossible.slice(0, 5).map(m => ({
      ...displayFields(m.item),
      score: m.score,
      matchedFields: m.matchedFields
    })),
    totalRankedCount: result.totalRankedCount,
    understandSource: result.understandSource ?? null,
    rerankStatus: result.rerankStatus ?? null,
    fitRerankVerdict: result.fitRerankVerdict ?? null,
    fitContext: result.parsed?.fitContext ?? null
  }
}

/**
 * 纯函数：从 MemoryItem + owner 倒排 meta 拼语义根因行（无 I/O、无副作用）。
 * token 来自 {@link extractDocumentIndexTokens}（文档侧只读推算，不扫 posting、不 rebuild）。
 */
export function buildSemanticRootCauseInspectFields(
  item: MemoryItem,
  indexMeta: { dirty: boolean } | null
): {
  hasEmbedding: boolean
  embeddingDim: number | null
  embeddingModel: string | null
  indexDirty: boolean | null
  tokenCount: number
  tokenSample: string[]
} {
  const embedding = item.clues.embedding
  const hasEmbedding = Array.isArray(embedding) && embedding.length > 0
  const tokens = extractDocumentIndexTokens(item)
  return {
    hasEmbedding,
    embeddingDim: hasEmbedding
      ? typeof item.clues.embeddingDim === 'number' && Number.isFinite(item.clues.embeddingDim)
        ? item.clues.embeddingDim
        : embedding!.length
      : null,
    embeddingModel:
      hasEmbedding &&
      typeof item.clues.embeddingModel === 'string' &&
      item.clues.embeddingModel.trim()
        ? item.clues.embeddingModel
        : null,
    indexDirty: indexMeta == null ? null : Boolean(indexMeta.dirty),
    tokenCount: tokens.length,
    tokenSample: tokens.slice(0, SEMANTIC_ROOT_CAUSE_TOKEN_SAMPLE_LIMIT)
  }
}

/** 真机 Memory 探针：按 url 片段 / title 片段查可搜索字段全量（只读）。 */
export async function inspectMemoryByUrlOrTitle(input: { needle: string }): Promise<{
  totalVault: number
  needle: string
  matched: Array<{
    id: string
    type: MemoryItem['type']
    cluesTitle: string | null
    payloadTitle: string | null
    url: string | null
    domain: string | null
    note: string | null
    summary: string | null
    textExcerpt: string | null
    keywords: string[]
    tags: string[]
    updatedAt: string
    hasEmbedding: boolean
    embeddingDim: number | null
    embeddingModel: string | null
    indexDirty: boolean | null
    tokenCount: number
    tokenSample: string[]
  }>
}> {
  const { needle } = input
  const needleLower = needle.toLowerCase()
  // 只读 list；不调度 embed / enrichment / posting rebuild
  const all = await memoryItemService.list({ limit: 5000 })
  const matches = all.filter((m: MemoryItem) => {
    const { title, url } = displayFields(m)
    return (
      (url?.toLowerCase().includes(needleLower) ?? false) ||
      (title?.toLowerCase().includes(needleLower) ?? false) ||
      (m.clues?.title?.toLowerCase().includes(needleLower) ?? false)
    )
  })
  // owner meta 只读；getMeta 不触发 rebuild
  let indexMeta: { dirty: boolean } | null = null
  try {
    const ownerId = await getCurrentOwnerId()
    const meta = await keywordIndexRepository.getMeta(ownerId)
    indexMeta = meta ? { dirty: meta.dirty } : null
  } catch {
    indexMeta = null
  }
  return {
    totalVault: all.length,
    needle,
    matched: matches.map((m: MemoryItem) => {
      const { title, url } = displayFields(m)
      const semantic = buildSemanticRootCauseInspectFields(m, indexMeta)
      return {
        id: m.id,
        type: m.type,
        cluesTitle: m.clues?.title ?? null,
        payloadTitle: title,
        url,
        domain: m.payload.domain ?? null,
        note: m.clues?.note ?? null,
        summary: m.clues?.summary ?? null,
        textExcerpt: m.clues?.textExcerpt
          ? m.clues.textExcerpt.slice(0, 80) + (m.clues.textExcerpt.length > 80 ? '…' : '')
          : null,
        keywords: m.clues?.keywords ?? [],
        tags: m.clues?.tags ?? [],
        updatedAt: m.updatedAt,
        ...semantic
      }
    })
  }
}

/** 倒排索引状态（owner × posting 数量）：验证是否同步。 */
export async function listMemoryIndexStatus(): Promise<unknown> {
  const all = await memoryItemService.list({ limit: 5000 })
  const byType: Record<string, number> = {}
  const byOwner: Record<string, number> = {}
  for (const m of all) {
    byType[m.type] = (byType[m.type] ?? 0) + 1
    const ownerId = m.ownerId
    byOwner[ownerId] = (byOwner[ownerId] ?? 0) + 1
  }
  return {
    totalItems: all.length,
    byType,
    byOwner: Object.fromEntries(Object.entries(byOwner).map(([k, v]) => [k.slice(0, 8) + '…', v]))
  }
}

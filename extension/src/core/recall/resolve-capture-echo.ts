/**
 * 保存时回响（On-Capture Echo）：从候选库挑 Top 1 旧存。
 * 纯函数；零 LLM / 零云端。复用 parseRecallClue contentTerms + 佐证门词面。
 */

import type { MemoryItem } from '@/core/memory/memory-item'
import { resolveMemoryItemSavedAtMs } from '@/core/memory/memory-item-saved-at'
import { isVaultSyntheticBookmarkItem } from '@/core/memory/vault-asset-union'
import { collectFilterIndexFields, normalizeRecallText } from '@/core/recall/keyword-filter'
import {
  fieldCorroboratesTerm,
  normalizeContentTermsForCorroboration
} from '@/core/recall/content-term-corroboration'
import { parseRecallClue } from '@/core/recall/parse-recall-clue'

/** 排除「近 7 天内」新存（与刚存本身一起压噪声）。 */
export const CAPTURE_ECHO_RECENT_EXCLUDE_MS = 7 * 24 * 60 * 60 * 1000

/** 内容词面命中下限（单虚词/单通用短词不够）。 */
export const CAPTURE_ECHO_MIN_TERM_HITS = 2

/**
 * 回响候选池查询最多带入的可用词项数。
 * Vault `allTermsHit` 要求查询每个词项都命中；词太多相关旧存进不了池。
 */
export const CAPTURE_ECHO_VAULT_QUERY_MAX_TERMS = 4

/**
 * 池查询侧「特异词」下限：过短拉丁词（如 when/in/the）易噪声。
 * 含非 ASCII 的词面（汉字块等）用 {@link CAPTURE_ECHO_VAULT_CJK_TERM_MIN_LEN}。
 */
export const CAPTURE_ECHO_VAULT_LATIN_TERM_MIN_LEN = 4

/** 非 ASCII 词面最短保留长度（单汉字过泛，至少 2）。 */
export const CAPTURE_ECHO_VAULT_CJK_TERM_MIN_LEN = 2

/**
 * 静默书签（无附注）须更严：至少 3 个可用词面命中，
 * 且仅当本轮无「带附注」或「主动摘录」候选时才出。
 */
export const CAPTURE_ECHO_SILENT_BOOKMARK_MIN_TERM_HITS = 3

/** 回响命中来源档（数字越小越优先）。 */
export type CaptureEchoTier =
  | 0 // 带附注（任意类型）
  | 1 // 主动划词/框选摘录（无附注也可）
  | 2 // 静默书签（无附注；强匹配）

/** 单条回响命中（只回 Top 1）。 */
export interface CaptureEchoHit {
  item: MemoryItem
  tier: CaptureEchoTier
  /** 可用词面命中数（附注全文命中时可为 0） */
  matchedTermCount: number
  /** 是否靠附注全文命中过门 */
  noteFullMatch: boolean
}

export interface ResolveCaptureEchoInput {
  /** 本次保存的选区正文 */
  selectedText: string
  /** 候选条目（已由 list/search 拉回） */
  candidates: readonly MemoryItem[]
  /** 刚存条目 id（有则优先按 id 排除） */
  excludeItemId?: string | null
  /** 冻结「现在」（测试可注入） */
  nowMs?: number
}

/** 是否算池查询侧的特异/可用词（优先长词：丢掉过短拉丁噪声）。 */
export function isCaptureEchoVaultQueryTerm(term: string): boolean {
  const trimmed = term.trim()
  if (!trimmed) {
    return false
  }
  const hasNonAscii = /[^\u0000-\u007f]/.test(trimmed)
  if (hasNonAscii) {
    return trimmed.length >= CAPTURE_ECHO_VAULT_CJK_TERM_MIN_LEN
  }
  return trimmed.length >= CAPTURE_ECHO_VAULT_LATIN_TERM_MIN_LEN
}

/**
 * 从选区抽出回响候选池用的 Vault 查询串（仅词项，不含原文整句）。
 *
 * 取法：
 * 1. `parseRecallClue` → `contentTerms`
 * 2. `normalizeContentTermsForCorroboration` 去虚词/弱残留并去重
 * 3. 优先长词与特异词：丢掉过短拉丁词（长度小于 4）与过短汉字块（长度小于 2）；
 *    按出现顺序取前 {@link CAPTURE_ECHO_VAULT_QUERY_MAX_TERMS} 个
 *    （不按全文最长噪声词排序，避免拖垮 allTermsHit）
 * 4. 滤短后不足 2 个 → 回退到未滤短的可用集再按出现顺序取前 N
 * 5. 仍不足 {@link CAPTURE_ECHO_MIN_TERM_HITS} → 返回 null（不查、不回响）
 *
 * 动机：`searchVaultItems` / `rankMemoryItemsByKeywordConformance` 要求
 * 查询每个可用词项都命中（allTermsHit）；长选区原文切出几十词时相关旧存几乎进不了池。
 */
export function buildCaptureEchoVaultQuery(
  selectedText: string,
  options?: { nowMs?: number }
): string | null {
  const trimmed = selectedText.trim()
  if (!trimmed) {
    return null
  }
  const parsed = parseRecallClue(trimmed, {
    ...(options?.nowMs !== undefined ? { nowMs: options.nowMs } : {})
  })
  const usable = normalizeContentTermsForCorroboration(parsed.contentTerms)
  if (usable.length < CAPTURE_ECHO_MIN_TERM_HITS) {
    return null
  }
  const specific = usable.filter(isCaptureEchoVaultQueryTerm)
  const source = specific.length >= CAPTURE_ECHO_MIN_TERM_HITS ? specific : usable
  const picked = source.slice(0, CAPTURE_ECHO_VAULT_QUERY_MAX_TERMS)
  if (picked.length < CAPTURE_ECHO_MIN_TERM_HITS) {
    return null
  }
  return picked.join(' ')
}

/**
 * 附注全文命中可用的选区下限（字符）。
 * 短于此时须另有 ≥ {@link CAPTURE_ECHO_MIN_TERM_HITS} 个可用词面，避免「诗」「poem」单字靠附注误过门。
 */
export const CAPTURE_ECHO_NOTE_FULL_MATCH_MIN_SELECTION_CHARS = 12

/**
 * 附注全文命中：归一化后选区出现在附注中，或短附注整段出现在选区中（≥4 字）。
 * 调用方须先用 {@link canUseCaptureEchoNoteFullMatch} 挡住单虚词。
 */
export function captureEchoNoteFullyMatches(note: string, selectedText: string): boolean {
  const normalizedNote = normalizeRecallText(note)
  const normalizedSelection = normalizeRecallText(selectedText)
  if (!normalizedNote || !normalizedSelection) {
    return false
  }
  if (normalizedNote.includes(normalizedSelection)) {
    return true
  }
  return normalizedSelection.includes(normalizedNote) && normalizedNote.length >= 4
}

/** 选区是否够格走附注全文命中（防单通用短词）。 */
export function canUseCaptureEchoNoteFullMatch(
  selectedText: string,
  contentTerms: readonly string[]
): boolean {
  const terms = normalizeContentTermsForCorroboration(contentTerms)
  if (terms.length >= CAPTURE_ECHO_MIN_TERM_HITS) {
    return true
  }
  return (
    normalizeRecallText(selectedText).length >= CAPTURE_ECHO_NOTE_FULL_MATCH_MIN_SELECTION_CHARS
  )
}

/** 统计条目索引字段上有多少个可用 contentTerm 词面命中。 */
export function countCaptureEchoTermHits(
  item: MemoryItem,
  contentTerms: readonly string[]
): number {
  const terms = normalizeContentTermsForCorroboration(contentTerms)
  if (terms.length === 0) {
    return 0
  }
  const fields = collectFilterIndexFields(item)
  let hits = 0
  for (const term of terms) {
    if (fields.some(field => fieldCorroboratesTerm(field.text, term))) {
      hits += 1
    }
  }
  return hits
}

function resolveEchoTier(item: MemoryItem): CaptureEchoTier {
  if (item.clues.note?.trim()) {
    return 0
  }
  if (item.type === 'text_excerpt') {
    return 1
  }
  return 2
}

function isEligibleForTier(
  tier: CaptureEchoTier,
  matchedTermCount: number,
  noteFullMatch: boolean
): boolean {
  if (noteFullMatch) {
    return true
  }
  if (tier === 2) {
    return matchedTermCount >= CAPTURE_ECHO_SILENT_BOOKMARK_MIN_TERM_HITS
  }
  return matchedTermCount >= CAPTURE_ECHO_MIN_TERM_HITS
}

function compareHits(a: CaptureEchoHit, b: CaptureEchoHit): number {
  if (a.tier !== b.tier) {
    return a.tier - b.tier
  }
  if (a.noteFullMatch !== b.noteFullMatch) {
    return a.noteFullMatch ? -1 : 1
  }
  if (a.matchedTermCount !== b.matchedTermCount) {
    return b.matchedTermCount - a.matchedTermCount
  }
  const aMs = resolveMemoryItemSavedAtMs(a.item) ?? 0
  const bMs = resolveMemoryItemSavedAtMs(b.item) ?? 0
  // 更旧的优先（跨度越大越「唤起」）
  return aMs - bMs
}

/**
 * 从候选中解析保存时回响 Top 1；无合格命中返回 null。
 */
export function resolveCaptureEcho(input: ResolveCaptureEchoInput): CaptureEchoHit | null {
  const selectedText = input.selectedText.trim()
  if (!selectedText) {
    return null
  }

  const nowMs = input.nowMs ?? Date.now()
  const excludeId = input.excludeItemId?.trim() || null
  const dedupeKey = selectedText
  const parsed = parseRecallClue(selectedText, { nowMs })
  const contentTerms = normalizeContentTermsForCorroboration(parsed.contentTerms)

  const scored: CaptureEchoHit[] = []

  for (const item of input.candidates) {
    if (excludeId && item.id === excludeId) {
      continue
    }
    // 合成书签伪条目永不入回响（缺 dateAdded 时曾用 epoch0 绕过 7 天窗）
    if (isVaultSyntheticBookmarkItem(item)) {
      continue
    }
    // 同选区正文去重键（刚存或历史重复摘录）
    if (item.type === 'text_excerpt' && item.payload.selectedText.trim() === dedupeKey) {
      continue
    }

    const savedAtMs = resolveMemoryItemSavedAtMs(item)
    if (savedAtMs == null) {
      continue
    }
    if (nowMs - savedAtMs < CAPTURE_ECHO_RECENT_EXCLUDE_MS) {
      continue
    }

    const note = item.clues.note?.trim() ?? ''
    const noteFullMatch =
      note.length > 0 &&
      canUseCaptureEchoNoteFullMatch(selectedText, contentTerms) &&
      captureEchoNoteFullyMatches(note, selectedText)
    const matchedTermCount = countCaptureEchoTermHits(item, contentTerms)
    const tier = resolveEchoTier(item)

    if (!isEligibleForTier(tier, matchedTermCount, noteFullMatch)) {
      continue
    }

    scored.push({
      item,
      tier,
      matchedTermCount,
      noteFullMatch
    })
  }

  if (scored.length === 0) {
    return null
  }

  scored.sort(compareHits)

  const best = scored[0]
  if (!best) {
    return null
  }

  // 静默书签仅在无附注档/摘录档时才出
  if (best.tier === 2) {
    const hasPreferred = scored.some(hit => hit.tier === 0 || hit.tier === 1)
    if (hasPreferred) {
      const preferred = scored.find(hit => hit.tier === 0 || hit.tier === 1)
      return preferred ?? null
    }
  }

  return best
}

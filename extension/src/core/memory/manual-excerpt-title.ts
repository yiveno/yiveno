/**
 * 摘录标题：待生成判定与 enrichment wantTitle 门控（纯函数）。
 * 手动录入与划词/右键/快捷键等页面选区路径分轨；书签不参与。
 */

import type { CaptureEntry } from '@/core/memory/capture-entry'
import type { MemoryItem } from '@/core/memory/memory-item'
import type { MemoryTitleSource } from '@/core/memory/clues'

/** 页面选区保存路径（非 manual / sync / import）。 */
const PAGE_SELECTION_CAPTURE_ENTRIES: ReadonlySet<CaptureEntry> = new Set([
  'selection_toolbar',
  'context_menu',
  'shortcut',
  'region_capture',
  'getting_started',
  'popup',
  'omnibox'
])

export function isPageSelectionCaptureEntry(entry: CaptureEntry | undefined): boolean {
  return entry != null && PAGE_SELECTION_CAPTURE_ENTRIES.has(entry)
}

/** 是否为 Vault 手动录入摘录。 */
export function isManualTextExcerpt(item: MemoryItem): boolean {
  return item.type === 'text_excerpt' && item.clues.captureEntry === 'manual'
}

/** 是否为页面选区摘录（划词浮层、右键、快捷键等）。 */
export function isPageSelectionTextExcerpt(item: MemoryItem): boolean {
  return item.type === 'text_excerpt' && isPageSelectionCaptureEntry(item.clues.captureEntry)
}

function isDerivedTitleSource(titleSource: MemoryTitleSource | undefined): boolean {
  return titleSource === undefined || titleSource === 'derived'
}

/**
 * 标题是否仍待异步生成（手动摘录）。
 * 旧数据缺省 titleSource：仅手动摘录按 derived 理解。
 */
export function isManualExcerptTitlePending(item: MemoryItem): boolean {
  if (!isManualTextExcerpt(item)) {
    return false
  }
  return isDerivedTitleSource(item.clues.titleSource)
}

/** 页面选区摘录标题是否仍待异步生成（derived / 缺省）。 */
export function isSelectionExcerptTitlePending(item: MemoryItem): boolean {
  if (!isPageSelectionTextExcerpt(item)) {
    return false
  }
  return isDerivedTitleSource(item.clues.titleSource)
}

/** 手动或页面选区：标题仍待 enrichment 命题。 */
export function isExcerptTitlePending(item: MemoryItem): boolean {
  return isManualExcerptTitlePending(item) || isSelectionExcerptTitlePending(item)
}

export type WantEnrichmentTitleOptions = {
  /** 划词自动标题开关；缺省 true（与 user-settings 默认一致）。 */
  selectionAutoTitleEnabled?: boolean
}

/** 是否应在 enrichment 请求里带 wantTitle。 */
export function shouldWantEnrichmentTitle(
  item: MemoryItem,
  options?: WantEnrichmentTitleOptions
): boolean {
  if (isManualExcerptTitlePending(item)) {
    return true
  }
  if (!isSelectionExcerptTitlePending(item)) {
    return false
  }
  return options?.selectionAutoTitleEnabled !== false
}

/** 展示面是否把 clues.title 当正式标题（Vault / Recall 卡）。 */
export function isFormalExcerptTitleSource(titleSource: MemoryTitleSource | undefined): boolean {
  return titleSource === 'llm' || titleSource === 'user'
}

/** 写回层：该条目是否允许 enrichment 提议标题落库。 */
export function canApplyEnrichmentProposalTitle(item: MemoryItem): boolean {
  if (item.clues.titleSource === 'user') {
    return false
  }
  if (isManualTextExcerpt(item)) {
    return isManualExcerptTitlePending(item)
  }
  if (isPageSelectionTextExcerpt(item)) {
    return isSelectionExcerptTitlePending(item)
  }
  return false
}

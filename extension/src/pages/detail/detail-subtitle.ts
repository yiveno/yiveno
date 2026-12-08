/**
 * Detail 页顶副标题：按摘录来源诚实呈现（ADR-026）。
 * 无原页手动录入不得暗示「打开原页」。
 */

import type { TextExcerptCaptureKind } from '@/core/memory/text-excerpt-source'

export type DetailSubtitleKey = 'detail_subtitle' | 'detail_subtitle_manual'

/**
 * 解析 Detail 副标题 i18n key。
 * @returns null = 不展示（条目未就绪）
 */
export function resolveDetailSubtitleKey(input: {
  ready: boolean
  kind: TextExcerptCaptureKind | null
  hasOpenableSource: boolean
}): DetailSubtitleKey | null {
  if (!input.ready || !input.kind) {
    return null
  }
  if (input.kind === 'manual' && !input.hasOpenableSource) {
    return 'detail_subtitle_manual'
  }
  return 'detail_subtitle'
}

/**
 * 是否预留「提炼」徽章槽位（异步解析期间防布局位移）。
 * 有 sourceUrl 且非 auto_extract 本条时可能出现徽章。
 */
export function shouldReserveExtractedBadgeSlot(input: {
  origin: string | undefined
  sourceUrl: string | undefined
}): boolean {
  const url = input.sourceUrl?.trim()
  if (!url) {
    return false
  }
  return input.origin !== 'auto_extract'
}

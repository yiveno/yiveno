/**
 * 详情页标题刻度导航：收集 / 归一化 / 挂载门（纯函数；不改存储）。
 */

import type { MdInline, MdProjectedBlock } from '@/pages/detail/excerpt-markdown/types'

/** 触发刻度导航的最少 ATX 标题数。 */
export const HEADING_SCALE_MIN_COUNT = 3 as const

/** 宽屏挂载阈值（px）；未満隐藏 + inert。 */
export const HEADING_SCALE_MIN_WIDTH_PX = 900 as const

/** 底边距避让 AppScrollJump（px）。 */
export const HEADING_SCALE_INSET_BOTTOM_PX = 132 as const

/** 刻度长短三档：0 最长（相对最浅）… 2 最短。 */
export type HeadingTickTier = 0 | 1 | 2

export type HeadingScaleItem = {
  idx: number
  level: 1 | 2 | 3 | 4 | 5 | 6
  text: string
  tickTier: HeadingTickTier
}

function inlinePlainText(nodes: readonly MdInline[]): string {
  return nodes
    .map(n => {
      if (n.type === 'text' || n.type === 'code') {
        return n.value
      }
      if (n.type === 'br') {
        return ' '
      }
      if (n.type === 'image_chip') {
        return n.alt || n.domain || ''
      }
      if ('children' in n) {
        return inlinePlainText(n.children)
      }
      return ''
    })
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * 按最小 level 归一到 3 档刻度：相对深度 0/1/≥2 → tier 0/1/2。
 */
export function resolveHeadingTickTier(levels: readonly number[]): HeadingTickTier[] {
  if (levels.length === 0) {
    return []
  }
  const minLevel = Math.min(...levels)
  return levels.map(level => {
    const relative = Math.max(0, level - minLevel)
    if (relative <= 0) {
      return 0
    }
    if (relative === 1) {
      return 1
    }
    return 2
  })
}

type CollectState = {
  levels: number[]
  texts: string[]
}

function mapProjectedBlocks(
  blocks: readonly MdProjectedBlock[],
  state: CollectState
): MdProjectedBlock[] {
  return blocks.map(block => {
    if (block.type === 'heading') {
      const idx = state.levels.length
      state.levels.push(block.level)
      state.texts.push(inlinePlainText(block.children))
      return { ...block, headingIdx: idx }
    }
    if (block.type === 'blockquote') {
      return { ...block, children: mapProjectedBlocks(block.children, state) }
    }
    if (block.type === 'ul' || block.type === 'ol') {
      const items = block.items.map(item => ({
        children: mapProjectedBlocks(item.children, state)
      }))
      return block.type === 'ul' ? { type: 'ul', items } : { type: 'ol', start: block.start, items }
    }
    return block
  })
}

/**
 * 为标题块写入 `headingIdx`，并产出刻度项。
 * 标题不足 `HEADING_SCALE_MIN_COUNT` 时仍标注索引（DOM 保真），但 items 为空（不挂导航）。
 */
export function annotateHeadingScale(blocks: readonly MdProjectedBlock[]): {
  blocks: MdProjectedBlock[]
  items: HeadingScaleItem[]
} {
  const state: CollectState = { levels: [], texts: [] }
  const annotated = mapProjectedBlocks(blocks, state)
  const tiers = resolveHeadingTickTier(state.levels)
  const allItems: HeadingScaleItem[] = state.levels.map((level, idx) => ({
    idx,
    level: level as 1 | 2 | 3 | 4 | 5 | 6,
    text: state.texts[idx] || `§${idx + 1}`,
    tickTier: tiers[idx] ?? 0
  }))

  return {
    blocks: annotated,
    items: allItems.length >= HEADING_SCALE_MIN_COUNT ? allItems : []
  }
}

/** 是否应挂载刻度导航（排版态 + 标题够数；书签/原文由调用方另判）。 */
export function shouldMountHeadingScale(input: {
  formatted: boolean
  headingCount: number
}): boolean {
  return input.formatted && input.headingCount >= HEADING_SCALE_MIN_COUNT
}

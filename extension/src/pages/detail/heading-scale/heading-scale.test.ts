import { describe, expect, it } from 'vitest'

import { parseMarkdown } from '@/pages/detail/excerpt-markdown/parse-markdown'
import { projectRemoteImages } from '@/pages/detail/excerpt-markdown/project-remote-images'
import {
  HEADING_SCALE_MIN_COUNT,
  annotateHeadingScale,
  resolveHeadingTickTier,
  shouldMountHeadingScale
} from '@/pages/detail/heading-scale/heading-scale'

describe('heading-scale', () => {
  it('标题 < 3 → items 空；仍写入 headingIdx', () => {
    const { blocks, items } = annotateHeadingScale(
      projectRemoteImages(parseMarkdown('# A\n\n## B\n\nbody'))
    )
    expect(items).toEqual([])
    const headings = blocks.filter(b => b.type === 'heading')
    expect(headings).toHaveLength(2)
    expect(headings[0]).toMatchObject({ headingIdx: 0 })
    expect(headings[1]).toMatchObject({ headingIdx: 1 })
  })

  it('标题 ≥ 3 → items 非空且 tick 按最小 level 归一三档', () => {
    const src = ['## A', '', '### B', '', '#### C', '', '##### D'].join('\n')
    const { items } = annotateHeadingScale(projectRemoteImages(parseMarkdown(src)))
    expect(items.length).toBeGreaterThanOrEqual(HEADING_SCALE_MIN_COUNT)
    expect(items.map(i => i.tickTier)).toEqual([0, 1, 2, 2])
    expect(items.map(i => i.text)).toEqual(['A', 'B', 'C', 'D'])
  })

  it('resolveHeadingTickTier：相对最小 level', () => {
    expect(resolveHeadingTickTier([1, 2, 3, 4])).toEqual([0, 1, 2, 2])
    expect(resolveHeadingTickTier([3, 3, 3])).toEqual([0, 0, 0])
  })

  it('shouldMountHeadingScale：仅 formatted 且够数', () => {
    expect(shouldMountHeadingScale({ formatted: true, headingCount: 3 })).toBe(true)
    expect(shouldMountHeadingScale({ formatted: true, headingCount: 2 })).toBe(false)
    expect(shouldMountHeadingScale({ formatted: false, headingCount: 5 })).toBe(false)
  })
})

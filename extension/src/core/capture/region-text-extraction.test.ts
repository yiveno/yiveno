import { describe, expect, it } from 'vitest'

import {
  collapseNodeWhitespace,
  extractRegionText,
  fragmentCenterInRegion,
  fragmentOverlapRatio,
  joinSelectedTextUnits,
  shouldIncludeImageAlt,
  shouldIncludeTextFragment
} from '@/core/capture/region-text-extraction'

describe('region-text-extraction 片段判定', () => {
  const region = { x: 0, y: 0, width: 100, height: 100 }

  it('重叠面积恰好 40% 命中', () => {
    // 片段 100×100，与框重叠 40×100 → 40%
    const fragment = { left: 60, top: 0, width: 100, height: 100 }
    expect(fragmentOverlapRatio(fragment, region)).toBeCloseTo(0.4, 5)
    expect(shouldIncludeTextFragment(fragment, region)).toBe(true)
  })

  it('重叠面积略低于 40% 且中心不在框内 → 不命中', () => {
    // 重叠 39×100 / 10000 = 0.39；中心 (110, 50) 在框外
    const fragment = { left: 61, top: 0, width: 100, height: 100 }
    expect(fragmentOverlapRatio(fragment, region)).toBeLessThan(0.4)
    expect(fragmentCenterInRegion(fragment, region)).toBe(false)
    expect(shouldIncludeTextFragment(fragment, region)).toBe(false)
  })

  it('中心落在框内即使重叠不足 40% 也命中', () => {
    // 大部分在框外、中心仍在框内 → 重叠约 32%
    const fragment = { left: 40, top: -150, width: 20, height: 310 }
    expect(fragmentOverlapRatio(fragment, region)).toBeLessThan(0.4)
    expect(fragmentCenterInRegion(fragment, region)).toBe(true)
    expect(shouldIncludeTextFragment(fragment, region)).toBe(true)
  })
})

describe('region-text-extraction 连接与阅读序', () => {
  it('同行空格连接、换行用换行符', () => {
    const joined = joinSelectedTextUnits([
      { text: 'Hello', top: 10, left: 0, lineHeight: 20, documentOrder: 0 },
      { text: 'world', top: 12, left: 40, lineHeight: 20, documentOrder: 1 },
      { text: 'Next', top: 40, left: 0, lineHeight: 20, documentOrder: 2 }
    ])
    expect(joined).toBe('Hello world\nNext')
  })

  it('按 top/left 阅读序排序', () => {
    const joined = joinSelectedTextUnits([
      { text: 'B', top: 10, left: 50, lineHeight: 16, documentOrder: 1 },
      { text: 'A', top: 10, left: 0, lineHeight: 16, documentOrder: 0 },
      { text: 'C', top: 40, left: 0, lineHeight: 16, documentOrder: 2 }
    ])
    expect(joined).toBe('A B\nC')
  })

  it('节点内空白折叠', () => {
    expect(collapseNodeWhitespace('  hello   \n  world  ')).toBe('hello world')
  })
})

describe('region-text-extraction extractRegionText', () => {
  it('空结果返回 null', () => {
    expect(
      extractRegionText({
        region: { x: 0, y: 0, width: 10, height: 10 },
        textNodes: [
          {
            documentOrder: 0,
            text: 'far away',
            fragments: [{ left: 500, top: 500, width: 40, height: 16 }]
          }
        ],
        documentTextNodes: [{ documentOrder: 0, text: 'far away' }]
      })
    ).toBeNull()
  })

  it('img alt 重叠 ≥50% 入选；不足则不入选', () => {
    const region = { x: 0, y: 0, width: 100, height: 100 }
    expect(shouldIncludeImageAlt({ left: 0, top: 0, width: 100, height: 100 }, region, 'cat')).toBe(
      true
    )
    // 重叠 40%
    expect(
      shouldIncludeImageAlt({ left: 60, top: 0, width: 100, height: 100 }, region, 'dog')
    ).toBe(false)

    const withAlt = extractRegionText({
      region,
      textNodes: [],
      documentTextNodes: [],
      images: [
        {
          alt: '  a cat  ',
          rect: { left: 0, top: 0, width: 100, height: 100 },
          imageUrl: 'https://cdn.example.com/cat.png'
        }
      ]
    })
    expect(withAlt?.selectedText).toBe('![a cat](https://cdn.example.com/cat.png)')

    const without = extractRegionText({
      region,
      textNodes: [],
      documentTextNodes: [],
      images: [
        {
          alt: 'dog',
          rect: { left: 60, top: 0, width: 100, height: 100 },
          imageUrl: 'https://cdn.example.com/dog.png'
        }
      ]
    })
    expect(without).toBeNull()
  })

  it('contextBefore/After 取最近邻非空文本节点', () => {
    const result = extractRegionText({
      region: { x: 0, y: 0, width: 200, height: 40 },
      textNodes: [
        {
          documentOrder: 1,
          text: 'middle',
          fragments: [{ left: 0, top: 0, width: 80, height: 16 }]
        }
      ],
      documentTextNodes: [
        { documentOrder: 0, text: 'before' },
        { documentOrder: 1, text: 'middle' },
        { documentOrder: 2, text: 'after' }
      ]
    })
    expect(result).toEqual({
      selectedText: 'middle',
      contextBefore: 'before',
      contextAfter: 'after'
    })
  })
})

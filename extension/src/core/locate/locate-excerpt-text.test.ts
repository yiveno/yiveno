import { describe, expect, it } from 'vitest'

import { locateExcerptInRawText } from '@/core/locate/locate-excerpt-text'

describe('locateExcerptInRawText', () => {
  it('命中：精确匹配并返回原始字符区间', () => {
    const raw = 'First sentence. Memory systems benefit from clear structure. Last sentence.'
    const match = locateExcerptInRawText(raw, {
      selectedText: 'Memory systems benefit from clear structure.'
    })

    expect(match).not.toBeNull()
    expect(raw.slice(match!.rawStart, match!.rawEnd)).toBe(
      'Memory systems benefit from clear structure.'
    )
    expect(match!.matchCount).toBe(1)
  })

  it('命中：忽略多余空白与换行，映射回原始下标', () => {
    const raw = 'Intro\n\n  Local-first\n\t  tools   keep  data   close.\nOutro'
    const match = locateExcerptInRawText(raw, {
      selectedText: 'Local-first tools keep data close.'
    })

    expect(match).not.toBeNull()
    expect(raw.slice(match!.rawStart, match!.rawEnd)).toBe(
      'Local-first\n\t  tools   keep  data   close.'
    )
  })

  it('未命中：原文已变化或不存在时返回 null', () => {
    const raw = 'This page has been completely rewritten after the user saved the excerpt.'
    const match = locateExcerptInRawText(raw, {
      selectedText: 'Original paragraph that no longer exists'
    })

    expect(match).toBeNull()
  })

  it('未命中：空划词返回 null', () => {
    expect(locateExcerptInRawText('Any content', { selectedText: '   \n\t ' })).toBeNull()
  })

  it('多命中：用 contextBefore + contextAfter 选最接近的一处', () => {
    const raw = [
      'Chapter 1: alpha beta gamma. The key insight is simplicity. End of chapter 1.',
      'Chapter 2: delta epsilon zeta. The key insight is simplicity. Follow up with Rust benchmarks.',
      'Chapter 3: theta iota kappa. The key insight is simplicity. Closing remarks.'
    ].join('\n')

    const match = locateExcerptInRawText(raw, {
      selectedText: 'The key insight is simplicity.',
      contextBefore: 'delta epsilon zeta.',
      contextAfter: 'Follow up with Rust benchmarks.'
    })

    expect(match).not.toBeNull()
    expect(match!.matchCount).toBe(3)
    expect(raw.slice(match!.rawStart, match!.rawEnd)).toBe('The key insight is simplicity.')
    expect(raw.slice(match!.rawEnd, match!.rawEnd + 32)).toContain(
      'Follow up with Rust benchmarks.'
    )
  })

  it('多命中：仅 contextBefore 也能消歧（中文场景）', () => {
    const raw =
      '第一段讲架构设计，核心原则是克制。第二段讲视觉细节，核心原则是克制。第三段讲测试策略，核心原则是克制。'
    const match = locateExcerptInRawText(raw, {
      selectedText: '核心原则是克制',
      contextBefore: '第二段讲视觉细节，'
    })

    expect(match).not.toBeNull()
    expect(match!.matchCount).toBe(3)
    expect(raw.slice(match!.rawStart - 9, match!.rawEnd)).toBe('第二段讲视觉细节，核心原则是克制')
  })
})

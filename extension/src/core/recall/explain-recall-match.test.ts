import { describe, expect, it } from 'vitest'

import {
  createBookmarkMemoryItem,
  createTextExcerptMemoryItem
} from '@/core/memory/create-memory-item'
import { testTranslateEn } from '@/core/i18n/test-translate-en'
import {
  explainRecallMatch,
  findMatchedClueToken,
  formatRecallClueEcho,
  getRecallMatchFieldLabel,
  getRecallMatchFieldShortLabel,
  pickPrimaryMatchedField,
  shortenClueForRetry,
  truncateRecallExplainText
} from '@/core/recall/explain-recall-match'

const baseContext = {
  ownerId: '11111111-1111-4111-8111-111111111111',
  sourceLocalProfileId: '22222222-2222-4222-8222-222222222222',
  now: () => '2026-07-22T06:00:00.000Z'
}

describe('explain-recall-match', () => {
  it('pickPrimaryMatchedField 按权重选主因', () => {
    expect(pickPrimaryMatchedField(['domain', 'title', 'url'])).toBe('title')
    expect(pickPrimaryMatchedField([])).toBeNull()
  })

  it('F9：行为偏好证据行不含 behavior_preference 字面量', () => {
    const explanation = explainRecallMatch(
      {
        clue: '我最常看的网站',
        matchedFields: ['behavior_preference']
      },
      testTranslateEn
    )
    expect(explanation.reasonLine).toBe('Ranked from your browsing activity')
    expect(explanation.reasonLine).not.toContain('behavior_preference')
    expect(explanation.primary).not.toContain('behavior_preference')
  })

  it('explainRecallMatch 生成主因与次要字段', () => {
    const item = createBookmarkMemoryItem({
      ...baseContext,
      payload: { title: 'Retention analysis report', url: 'https://example.com/retention' }
    })

    const explanation = explainRecallMatch(
      {
        clue: 'retention',
        matchedFields: ['title', 'domain'],
        item
      },
      testTranslateEn
    )

    expect(explanation.primary).toBe('Found “retention” in title')
    expect(explanation.secondary).toBe('Also: domain')
    expect(explanation.reasonLine).toBe('Found “retention” in title; Also: domain')
  })

  it('解释插值可见面缩短 URL（契约 clue 仍可为完整 https）', () => {
    const item = createTextExcerptMemoryItem({
      ...baseContext,
      payload: {
        selectedText: '跟https://yiveno.com/terms/这个相关的 legal note',
        sourceUrl: 'https://yiveno.com/terms/',
        pageTitle: 'Terms'
      }
    })
    const clue = '跟https://yiveno.com/terms/这个相关的'
    const explanation = explainRecallMatch(
      { clue, matchedFields: ['textExcerpt'], item },
      testTranslateEn
    )
    expect(explanation.primary).toContain('yiveno.com/terms/')
    expect(explanation.primary).not.toContain('https://')
    expect(clue).toContain('https://')
  })

  it('摘录命中出处页名时解释为页名而非标题', () => {
    const item = createTextExcerptMemoryItem({
      ...baseContext,
      payload: {
        selectedText: 'The order still matters',
        sourceUrl: 'https://www.gushiwen.cn/x',
        pageTitle: 'Classical poetry archive'
      }
    })

    const explanation = explainRecallMatch(
      {
        clue: 'poetry',
        matchedFields: ['pageTitle'],
        item
      },
      testTranslateEn
    )

    expect(explanation.primary).toBe('Found “poetry” in page title')
    expect(explanation.primary).not.toBe('Found “poetry” in title')
  })

  it('手动摘录：派生标题命中解释为标题，非来源页', () => {
    const item = createTextExcerptMemoryItem({
      ...baseContext,
      captureEntry: 'manual',
      payload: {
        selectedText: 'Classical poetry lines I copied',
        pageTitle: '',
        sourceLabel: 'desk notebook'
      },
      clues: { title: 'Classical poetry lines I copied' }
    })

    const explanation = explainRecallMatch(
      {
        clue: 'poetry',
        matchedFields: ['excerptTitle'],
        item
      },
      testTranslateEn
    )

    expect(explanation.primary).toBe('Found “poetry” in title')
    expect(explanation.primary).not.toContain('page title')
  })

  it('手动摘录：仅来源说明命中时解释为 Source note', () => {
    const item = createTextExcerptMemoryItem({
      ...baseContext,
      captureEntry: 'manual',
      payload: {
        selectedText: 'Unrelated body text without the needle',
        pageTitle: '',
        sourceLabel: 'desk notebook poetry'
      },
      clues: { title: 'Unrelated body text without the needle' }
    })

    const explanation = explainRecallMatch(
      {
        clue: 'poetry',
        matchedFields: ['sourceLabel'],
        item
      },
      testTranslateEn
    )

    expect(explanation.primary).toBe('Found “poetry” in Source note')
  })

  it('无匹配字段时回退内容相关', () => {
    expect(explainRecallMatch({ clue: 'retention', matchedFields: [] }, testTranslateEn)).toEqual({
      primary: 'Related to your clue',
      secondary: null,
      reasonLine: 'Related to your clue'
    })
  })

  it('约束邻域不作「字段含 clue token」误导', () => {
    const explanation = explainRecallMatch(
      {
        clue: 'video',
        matchedFields: ['constraint_neighborhood', 'outcomePair']
      },
      testTranslateEn
    )
    expect(explanation.primary).toBe('Fits this type in your vault')
    expect(explanation.primary).not.toMatch(/containing/)
    expect(explanation.secondary).toContain('past confirmed find')
    expect(explanation.secondary).not.toContain('outcomePair')
    expect(getRecallMatchFieldShortLabel('constraint_neighborhood', testTranslateEn)).toBe('type')
  })

  it('未映射内部字段名不透出到 reason 行', () => {
    const explanation = explainRecallMatch(
      {
        clue: 'video',
        matchedFields: ['constraint_neighborhood', 'someInternalCamelCase', 'raw_snake_field']
      },
      testTranslateEn
    )
    expect(explanation.primary).toBe('Fits this type in your vault')
    expect(explanation.secondary).toBeNull()
    expect(explanation.reasonLine).not.toContain('someInternalCamelCase')
    expect(explanation.reasonLine).not.toContain('raw_snake_field')
    expect(getRecallMatchFieldLabel('someInternalCamelCase', testTranslateEn)).toBeNull()
  })

  it('outcomePair / related_guess 有中文语义映射', () => {
    expect(getRecallMatchFieldLabel('outcomePair', testTranslateEn)).toBe('past confirmed find')
    expect(getRecallMatchFieldShortLabel('outcomePair', testTranslateEn)).toBe('past find')
    expect(getRecallMatchFieldLabel('related_guess', testTranslateEn)).toBe('related guess')
    expect(getRecallMatchFieldShortLabel('related_guess', testTranslateEn)).toBe('guess')
  })

  it('findMatchedClueToken 在字段文本中找更长命中 token', () => {
    const item = createBookmarkMemoryItem({
      ...baseContext,
      payload: { title: 'Product retention analysis', url: 'https://example.com/x' }
    })

    expect(
      findMatchedClueToken({
        clue: 'product retention',
        primaryField: 'title',
        item
      })
    ).toBe('product retention')
  })

  it('formatRecallClueEcho 保留中长线索（布局省略交给 CSS）', () => {
    expect(formatRecallClueEcho('retention', testTranslateEn)).toBe('Based on "retention"')
    const mid = 'product retention analysis'
    expect(formatRecallClueEcho(mid, testTranslateEn)).toBe(`Based on "${mid}"`)
  })

  it('shortenClueForRetry 缩短线索', () => {
    expect(shortenClueForRetry('retention analysis report')).toBe('retention')
    expect(shortenClueForRetry('abcdefghij')).toBe('abcdefgh')
    expect(shortenClueForRetry('x')).toBeNull()
  })

  it('truncate 工具与短标签（显式 max，非默认布局截断）', () => {
    expect(truncateRecallExplainText('a b  c', 10)).toBe('a b c')
    expect(truncateRecallExplainText('a'.repeat(20), 10).endsWith('…')).toBe(true)
    expect(getRecallMatchFieldShortLabel('textExcerpt', testTranslateEn)).toBe('excerpt')
  })

  it('explain 主因引用完整命中 token（不固定 12 字截断）', () => {
    const item = createBookmarkMemoryItem({
      ...baseContext,
      payload: { title: 'Product retention analysis', url: 'https://example.com/x' }
    })
    const explanation = explainRecallMatch(
      {
        clue: 'product retention',
        matchedFields: ['title'],
        item
      },
      testTranslateEn
    )
    expect(explanation.primary).toContain('product retention')
    expect(explanation.primary).not.toMatch(/…/)
  })
})

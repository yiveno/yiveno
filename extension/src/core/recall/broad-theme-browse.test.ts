/**
 * 宽主题浏览：类型-only / 「关于 X 的东西」规范化探针。
 */
import { describe, expect, it } from 'vitest'

import {
  applyBroadThemeBrowseNormalization,
  isBroadThemeBrowseClue
} from '@/core/recall/broad-theme-browse'
import { parseRecallClue } from '@/core/recall/parse-recall-clue'
import { ParsedRecallClueSchema } from '@/core/recall/parse-recall-clue-types'

const NOW_MS = Date.parse('2026-12-14T00:00:00.000Z')

describe('isBroadThemeBrowseClue / applyBroadThemeBrowseNormalization', () => {
  it('类型-only（关于代码的东西类）→ 宽浏览：抬主题词、清 typeAnchor', () => {
    const parsed = ParsedRecallClueSchema.parse({
      raw: '关于代码的东西',
      contentTerms: [],
      objectTypes: ['code'],
      typeAnchor: 'code',
      confidence: 'low',
      intent: 'recall'
    })
    expect(isBroadThemeBrowseClue(parsed, '关于代码的东西')).toBe(true)
    const next = applyBroadThemeBrowseNormalization(parsed, '关于代码的东西')
    expect(next.typeAnchor).toBeUndefined()
    expect(next.contentTerms.length).toBeGreaterThan(0)
    expect(next.contentTerms.some(t => /code|代码/i.test(t))).toBe(true)
    expect(next.objectTypes).toEqual(['code'])
    expect(next.topic).toBeTruthy()
  })

  it('精确类型线索（状态词剥净后类型-only）→ 非宽浏览，保留 typeAnchor', () => {
    const parsed = parseRecallClue('帮我找一个缓解心情的歌', { nowMs: NOW_MS })
    expect(parsed.typeAnchor).toBe('song')
    expect(parsed.contentTerms).toEqual([])
    expect(isBroadThemeBrowseClue(parsed, '帮我找一个缓解心情的歌')).toBe(false)
    const next = applyBroadThemeBrowseNormalization(parsed, '帮我找一个缓解心情的歌')
    expect(next.typeAnchor).toBe('song')
  })

  it('裸找首歌 → 非宽浏览（走类型约束邻域）', () => {
    const parsed = parseRecallClue('找首歌', { nowMs: NOW_MS })
    expect(parsed.typeAnchor).toBe('song')
    expect(isBroadThemeBrowseClue(parsed, '找首歌')).toBe(false)
  })

  it('有时间硬窗 → 非宽浏览', () => {
    const parsed = parseRecallClue('code snippet yesterday', { nowMs: NOW_MS })
    expect(isBroadThemeBrowseClue(parsed, 'code snippet yesterday')).toBe(false)
  })
})

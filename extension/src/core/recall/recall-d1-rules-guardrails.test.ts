/**
 * recall-d1-rules-guardrails：规则护栏对偶单测（形态 / 状态时间 / 问句意图 / 中文排除）。
 */
import { describe, expect, it } from 'vitest'

import { parseRecallClue } from '@/core/recall/parse-recall-clue'
import { classifyRulesClueIntent } from '@/core/recall/understand/classify-rules-clue-intent'

const NOW_MS = Date.parse('2026-07-28T12:00:00.000Z')

function rulesParsed(clue: string) {
  return parseRecallClue(clue, { nowMs: NOW_MS })
}

describe('recall-d1 rules guardrails · 形态不确定', () => {
  it('视频还是文章来着 → 清空 objectTypes', () => {
    const parsed = rulesParsed('视频还是文章来着那个鸡胸肉')
    expect(parsed.objectTypes).toBeUndefined()
    expect(parsed.typeAnchor).toBeUndefined()
  })

  it('明确鸡胸肉视频 → 保留 video', () => {
    const parsed = rulesParsed('之前那个鸡胸肉视频')
    expect(parsed.objectTypes).toEqual(['video'])
  })
})

describe('recall-d1 rules guardrails · 状态时间', () => {
  it('今天心情找歌 → 不产 today 硬时间', () => {
    const parsed = rulesParsed('今天心情很差给我找首歌听')
    expect(parsed.timeRange).toBeUndefined()
    expect(parsed.timeConfidence).toBeUndefined()
    expect(parsed.objectTypes).toEqual(['song'])
  })

  it('今天存的歌 → 保留 today + high', () => {
    const parsed = rulesParsed('今天存的那首歌')
    expect(parsed.timeRange?.label).toBe('today')
    expect(parsed.timeConfidence).toBe('high')
    expect(parsed.objectTypes).toEqual(['song'])
  })
})

describe('recall-d1 rules guardrails · 规则问句意图', () => {
  it('库内 APA 指南在哪 → 不误拦', () => {
    const clue = '我存过的APA格式指南在哪？'
    const parsed = rulesParsed(clue)
    expect(classifyRulesClueIntent(clue, parsed)).toBeNull()
  })

  it('闰年世界知识问句 → question', () => {
    const clue = '闰年是怎么算的？'
    const parsed = rulesParsed(clue)
    expect(classifyRulesClueIntent(clue, parsed)?.intent).toBe('question')
  })
})

describe('recall-d1 rules guardrails · 中文高置信排除', () => {
  it('不要路由那个 → exclude 路由', () => {
    const parsed = rulesParsed('不要路由那个')
    expect(parsed.excludeContentTerms).toEqual(expect.arrayContaining(['路由']))
    expect(parsed.contentTerms).not.toEqual(expect.arrayContaining(['路由']))
  })

  it('不记得叫什么 → 不抽 exclude', () => {
    const parsed = rulesParsed('不记得叫什么了')
    expect(parsed.excludeContentTerms ?? []).toEqual([])
  })
})

describe('recall-d1 rules guardrails · 货币 note', () => {
  it('five pound note → contentTerms 无 note', () => {
    const parsed = rulesParsed('my five pound note essay')
    expect(parsed.contentTerms).not.toContain('note')
  })
})

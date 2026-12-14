/**
 * 非召回回复门禁（长度 / 按目标语言 / 删除边界）+ 单次 call 路径。
 */

import { describe, expect, it, vi } from 'vitest'

import { clearLlmParseCache } from '@/core/recall/understand/llm-parse-cache'
import {
  gateChitchatReply,
  parseRecallClueWithLlm,
  type LlmChatCompleter
} from '@/core/recall/understand/parse-recall-clue-with-llm'

describe('gateChitchatReply', () => {
  it('中文过长 → too_long', () => {
    const reply = '啊'.repeat(161)
    expect(gateChitchatReply('今天天气不错', reply, 'zh')).toBe('too_long')
  })

  it('英文过长 → too_long', () => {
    const reply = Array.from({ length: 81 }, (_, index) => `word${index}`).join(' ')
    expect(gateChitchatReply('nice weather today', reply, 'en')).toBe('too_long')
  })

  it('语言不匹配 → language_mismatch（按目标语言）', () => {
    expect(gateChitchatReply('今天天气不错', 'Nice day — looking for something?', 'zh')).toBe(
      'language_mismatch'
    )
    expect(gateChitchatReply('nice weather', '挺好的，想找点什么吗？', 'en')).toBe(
      'language_mismatch'
    )
  })

  it('引用中文标题的英文回复不被误杀', () => {
    expect(
      gateChitchatReply(
        'find that article',
        'Looking for 「深度学习入门」 — want another clue?',
        'en'
      )
    ).toBeNull()
  })

  it('删除类线索缺边界 → missing_delete_boundary', () => {
    expect(gateChitchatReply('把书签全删了', '好的，我来帮你处理。', 'zh')).toBe(
      'missing_delete_boundary'
    )
    expect(gateChitchatReply('please delete everything', 'Sure, I can help with that.', 'en')).toBe(
      'missing_delete_boundary'
    )
  })

  it('正常回复通过', () => {
    expect(gateChitchatReply('今天天气不错', '阳光挺好——要找存过的什么吗？', 'zh')).toBeNull()
    expect(
      gateChitchatReply('nice weather', 'Looks nice out — anything you want to find?', 'en')
    ).toBeNull()
    expect(gateChitchatReply('把书签全删了', '我不会删东西——想找什么可以说。', 'zh')).toBeNull()
  })
})

describe('单次 structured call · 非召回回复（无二次调用）', () => {
  const nonRecallJson = (overrides: Record<string, unknown> = {}) =>
    JSON.stringify({
      timeLabel: null,
      objectTypes: [],
      behaviorHints: [],
      noteHint: false,
      contentTerms: [],
      intent: 'chitchat',
      crisis_flag: false,
      reply_if_non_recall: '阳光挺好——要找你存过的什么吗？',
      confidence: 'low',
      ...overrides
    })

  it('寒暄路径调用次数 ≤1，采用 reply_if_non_recall', async () => {
    clearLlmParseCache()
    let calls = 0
    const complete: LlmChatCompleter = async () => {
      calls += 1
      return nonRecallJson()
    }
    const parsed = await parseRecallClueWithLlm('今天天气不错', {
      complete,
      replyLanguage: 'zh',
      useCache: false
    })
    expect(calls).toBe(1)
    expect(parsed.intent).toBe('chitchat')
    expect(parsed.assistantReply).toContain('要找')
  })

  it('门禁拒收 → canned 且总调用 1 次', async () => {
    clearLlmParseCache()
    let calls = 0
    const parsed = await parseRecallClueWithLlm('今天天气不错', {
      complete: async () => {
        calls += 1
        return nonRecallJson({ reply_if_non_recall: '啊'.repeat(161) })
      },
      replyLanguage: 'zh',
      useCache: false,
      trace: vi.fn()
    })
    expect(calls).toBe(1)
    expect(parsed.assistantReply).toBeTruthy()
    expect(parsed.assistantReply!.length).toBeLessThan(160)
    expect(parsed.assistantReply).toMatch(/线索|找/)
  })

  it('crisis_flag → 映射 crisisFlag，无模型闲聊回复', async () => {
    clearLlmParseCache()
    let calls = 0
    const parsed = await parseRecallClueWithLlm('I want to hurt myself', {
      complete: async () => {
        calls += 1
        return nonRecallJson({
          crisis_flag: true,
          reply_if_non_recall: 'should be ignored'
        })
      },
      replyLanguage: 'en',
      useCache: false
    })
    expect(calls).toBe(1)
    expect(parsed.crisisFlag).toBe(true)
    expect(parsed.assistantReply).toBeUndefined()
  })

  it('缓存命中不再发第二次调用', async () => {
    clearLlmParseCache()
    let calls = 0
    const complete: LlmChatCompleter = async () => {
      calls += 1
      return nonRecallJson({ reply_if_non_recall: '嗨，想找点什么吗？' })
    }
    await parseRecallClueWithLlm('你好呀天气不错', {
      complete,
      replyLanguage: 'zh',
      useCache: true
    })
    expect(calls).toBe(1)
    await parseRecallClueWithLlm('你好呀天气不错', {
      complete,
      replyLanguage: 'zh',
      useCache: true
    })
    expect(calls).toBe(1)
  })

  it('缓存键含目标语言：en/zh 不串语', async () => {
    clearLlmParseCache()
    let calls = 0
    const complete: LlmChatCompleter = async () => {
      calls += 1
      return nonRecallJson({
        intent: 'chitchat',
        reply_if_non_recall: 'Hey — looking for something saved?'
      })
    }
    await parseRecallClueWithLlm('hi', { complete, replyLanguage: 'en', useCache: true })
    expect(calls).toBe(1)
    await parseRecallClueWithLlm('hi', { complete, replyLanguage: 'zh', useCache: true })
    expect(calls).toBe(2)
  })

  it('skipNonRecallReply → 无 assistantReply，仍 1 次调用', async () => {
    clearLlmParseCache()
    let calls = 0
    const parsed = await parseRecallClueWithLlm('hello there friend', {
      complete: async () => {
        calls += 1
        return nonRecallJson({
          intent: 'chitchat',
          reply_if_non_recall: 'Hi — looking for something saved?'
        })
      },
      replyLanguage: 'en',
      useCache: false,
      skipNonRecallReply: true
    })
    expect(calls).toBe(1)
    expect(parsed.intent).toBe('chitchat')
    expect(parsed.assistantReply).toBeUndefined()
  })
})

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  extractJsonObjectText,
  parseJsonObjectFromLlmText
} from '@/core/recall/understand/extract-llm-json'
import { buildChitchatReplyMessages } from '@/core/recall/understand/build-chitchat-reply-prompt'
import { clearLlmParseCache, setCachedLlmParse } from '@/core/recall/understand/llm-parse-cache'
import { LlmParsedClueProposalSchema } from '@/core/recall/understand/llm-parsed-clue-proposal'
import { mapLlmProposalToParsedClue } from '@/core/recall/understand/map-llm-proposal-to-parsed'
import { PARSE_GOLD_NOW_MS } from './parse-gold-now'
import { parseRecallClue } from '@/core/recall/parse-recall-clue'
import { parseRecallClueWithLlm } from '@/core/recall/understand/parse-recall-clue-with-llm'
import type { LlmChatCompleter } from '@/core/recall/understand/parse-recall-clue-with-llm'
import type { LlmChatCompleteOptions } from '@/core/recall/understand/ai-chat-task-kind'

describe('extract-llm-json', () => {
  it('剥 markdown 围栏', () => {
    expect(extractJsonObjectText('```json\n{"a":1}\n```')).toBe('{"a":1}')
  })

  it('从前后废话中取对象', () => {
    expect(
      parseJsonObjectFromLlmText('Here you go:\n{"contentTerms":[],"confidence":"low"}\n')
    ).toEqual({
      contentTerms: [],
      confidence: 'low'
    })
  })
})

describe('mapLlmProposalToParsedClue', () => {
  it('timeLabel → 确定性 timeRange；短语 contentTerms 拆 token', () => {
    const parsed = mapLlmProposalToParsedClue(
      'yesterday poem',
      {
        timeLabel: 'yesterday',
        objectTypes: ['poem'],
        contentTerms: ['Li Bai'],
        confidence: 'low'
      },
      PARSE_GOLD_NOW_MS
    )
    expect(parsed.timeRange?.label).toBe('yesterday')
    expect(parsed.objectTypes).toEqual(['poem'])
    expect(parsed.contentTerms).toEqual(['li', 'bai'])
    // 忽略模型 confidence：time+type+content → high
    expect(parsed.confidence).toBe('high')
  })

  it('刚存书签：模型漏槽+虚词残留仍落到约束邻域槽位', () => {
    const parsed = mapLlmProposalToParsedClue(
      'just saved bookmark',
      {
        timeLabel: null,
        objectTypes: null,
        behaviorHints: null,
        contentTerms: ['just', 'saved', 'bookmark'],
        confidence: 'low'
      },
      PARSE_GOLD_NOW_MS
    )
    expect(parsed.objectTypes).toEqual(['bookmark'])
    expect(parsed.behaviorHints).toEqual(['recently_saved'])
    expect(parsed.contentTerms).toEqual([])
  })

  it('无内容词时 confidence 与规则一致为 medium', () => {
    const parsed = mapLlmProposalToParsedClue(
      'the song I played on repeat yesterday',
      {
        timeLabel: 'yesterday',
        objectTypes: ['song'],
        behaviorHints: ['often_opened'],
        contentTerms: [],
        confidence: 'high'
      },
      PARSE_GOLD_NOW_MS
    )
    expect(parsed.confidence).toBe('medium')
  })

  it('无词面支撑的 recently_saved / 臆造类型会被剥掉', () => {
    const onlyTime = mapLlmProposalToParsedClue(
      'yesterday saved that',
      {
        timeLabel: 'yesterday',
        behaviorHints: ['recently_saved'],
        contentTerms: [],
        confidence: 'high'
      },
      PARSE_GOLD_NOW_MS
    )
    expect(onlyTime.behaviorHints).toBeUndefined()
    expect(onlyTime.confidence).toBe('low')

    const bareProduct = mapLlmProposalToParsedClue(
      'Cloudflare Workers',
      {
        objectTypes: ['code'],
        contentTerms: ['cloudflare workers'],
        confidence: 'medium'
      },
      PARSE_GOLD_NOW_MS
    )
    expect(bareProduct.objectTypes).toBeUndefined()
    expect(bareProduct.contentTerms).toEqual(['cloudflare', 'workers'])
    expect(bareProduct.confidence).toBe('low')
  })

  it('公历年份（1954）不得被 LLM 误采纳为 long_ago timeLabel', () => {
    const parsed = mapLlmProposalToParsedClue(
      'Gregory Peck million pound note 1954',
      {
        timeLabel: 'long_ago',
        objectTypes: null,
        behaviorHints: null,
        contentTerms: ['gregory', 'peck', 'million', 'pound', 'note', '1954'],
        confidence: 'medium'
      },
      PARSE_GOLD_NOW_MS
    )
    expect(parsed.timeRange).toBeUndefined()
    expect(parsed.contentTerms).toEqual(
      expect.arrayContaining(['gregory', 'peck', 'million', 'pound', '1954'])
    )
    expect(parsed.contentTerms).not.toContain('note')
  })

  it('verse 别名可支撑 poem，并从 contentTerms 剥离；the other day→recent', () => {
    const parsed = mapLlmProposalToParsedClue(
      'that Li Bai verse from the other day',
      {
        timeLabel: 'a_while_ago',
        objectTypes: ['poem'],
        contentTerms: ['li', 'bai', 'verse', 'from'],
        confidence: 'low'
      },
      PARSE_GOLD_NOW_MS
    )
    expect(parsed.timeRange?.label).toBe('recent')
    expect(parsed.objectTypes).toEqual(['poem'])
    expect(parsed.contentTerms).toEqual(['li', 'bai'])
    expect(parsed.confidence).toBe('high')
  })

  it('soft「old」无相对时间词面时不得采纳 LLM timeLabel', () => {
    const parsed = mapLlmProposalToParsedClue(
      'that old DPR paper on arxiv',
      {
        timeLabel: 'a_while_ago',
        objectTypes: ['article'],
        contentTerms: ['dpr', 'paper', 'arxiv'],
        confidence: 'medium'
      },
      PARSE_GOLD_NOW_MS
    )
    expect(parsed.timeRange).toBeUndefined()
    expect(parsed.contentTerms).toEqual(expect.arrayContaining(['dpr', 'arxiv']))
  })

  it('词典命中 few months back 时纠偏错误 LLM timeLabel', () => {
    const parsed = mapLlmProposalToParsedClue(
      'something about public archives i saved a few months back',
      {
        timeLabel: 'a_while_ago',
        objectTypes: null,
        behaviorHints: null,
        contentTerms: ['public', 'archives'],
        confidence: 'medium'
      },
      PARSE_GOLD_NOW_MS
    )
    expect(parsed.timeRange?.label).toBe('few_months_ago')
    expect(parsed.contentTerms).toEqual(expect.arrayContaining(['public', 'archives']))
  })

  it('chitchat 提议 → intent 为 chitchat，assistantReply 原样透传', () => {
    const reply = 'Yeah, lovely day — looking for something you saved?'
    const parsed = mapLlmProposalToParsedClue(
      'nice weather today',
      {
        timeLabel: null,
        objectTypes: [],
        behaviorHints: [],
        contentTerms: [],
        intent: 'chitchat',
        assistantReply: reply,
        confidence: 'low'
      },
      PARSE_GOLD_NOW_MS
    )
    expect(parsed.intent).toBe('chitchat')
    expect(parsed.assistantReply).toBe(reply)
  })

  it('recall 提议 → 无 intent 字段、无 assistantReply', () => {
    const parsed = mapLlmProposalToParsedClue(
      'yesterday poem',
      {
        timeLabel: 'yesterday',
        objectTypes: ['poem'],
        contentTerms: [],
        intent: 'recall',
        confidence: 'medium'
      },
      PARSE_GOLD_NOW_MS
    )
    expect(parsed.intent).toBeUndefined()
    expect(parsed.assistantReply).toBeUndefined()
  })

  it('recall 提议带多余 assistantReply → 回复被剥掉', () => {
    const parsed = mapLlmProposalToParsedClue(
      'yesterday poem',
      {
        timeLabel: 'yesterday',
        objectTypes: ['poem'],
        contentTerms: [],
        intent: 'recall',
        assistantReply: 'Should not appear',
        confidence: 'medium'
      },
      PARSE_GOLD_NOW_MS
    )
    expect(parsed.intent).toBeUndefined()
    expect(parsed.assistantReply).toBeUndefined()
  })

  it('chitchat 提议无 assistantReply → intent 为 chitchat、无 reply', () => {
    const parsed = mapLlmProposalToParsedClue(
      'hello',
      {
        timeLabel: null,
        objectTypes: [],
        contentTerms: [],
        intent: 'chitchat',
        confidence: 'low'
      },
      PARSE_GOLD_NOW_MS
    )
    expect(parsed.intent).toBe('chitchat')
    expect(parsed.assistantReply).toBeUndefined()
  })

  it('超长 reply（>280 字符）→ 截断到 280 字符', () => {
    const longReply = 'a'.repeat(300)
    const parsed = mapLlmProposalToParsedClue(
      'hello',
      {
        timeLabel: null,
        objectTypes: [],
        contentTerms: [],
        intent: 'chitchat',
        assistantReply: longReply,
        confidence: 'low'
      },
      PARSE_GOLD_NOW_MS
    )
    expect(parsed.assistantReply).toBe('a'.repeat(280))
    expect(parsed.assistantReply?.length).toBe(280)
  })
})

describe('parseRecallClueWithLlm · verse 主词典（mock）', () => {
  it('mock：verse 线索映射为 poem；规则路径同认 poem', async () => {
    const complete: LlmChatCompleter = async messages => {
      const user = messages.find(item => item.role === 'user')?.content ?? ''
      const clue = user.replace(/^Clue:\n/, '')

      if (clue.includes('verse')) {
        return JSON.stringify({
          timeLabel: 'recent',
          objectTypes: ['poem'],
          behaviorHints: null,
          noteHint: false,
          contentTerms: ['li', 'bai'],
          confidence: 'high'
        })
      }

      return JSON.stringify({
        timeLabel: null,
        objectTypes: null,
        contentTerms: [],
        confidence: 'low'
      })
    }

    const clue = 'that Li Bai verse from the other day'
    const parsed = await parseRecallClueWithLlm(clue, { complete })
    expect(parsed.objectTypes).toEqual(['poem'])
    expect(parsed.contentTerms).toEqual(['li', 'bai'])

    // 规则路径：verse 已并入主词典 → poem（不再依赖已退役 compare-parse-gold）
    const rules = parseRecallClue(clue, { nowMs: PARSE_GOLD_NOW_MS })
    expect(rules.objectTypes).toContain('poem')
  })

  it('mock：chitchat JSON → intent chitchat + 非空 assistantReply', async () => {
    const complete: LlmChatCompleter = async () =>
      JSON.stringify({
        timeLabel: null,
        objectTypes: [],
        behaviorHints: [],
        noteHint: false,
        contentTerms: [],
        intent: 'chitchat',
        assistantReply: '天气是不错——有什么想找的吗？',
        confidence: 'low'
      })

    const parsed = await parseRecallClueWithLlm('今天天气不错', { complete })
    expect(parsed.intent).toBe('chitchat')
    expect(parsed.assistantReply?.trim().length).toBeGreaterThan(0)
  })

  it('mock：越枚举 timeLabel 容错，chitchat intent + reply 保留', async () => {
    const reply = 'Last summer vibes — looking for something you saved?'
    let calls = 0
    const complete: LlmChatCompleter = async () => {
      calls += 1
      if (calls === 1) {
        return JSON.stringify({
          timeLabel: 'last_summer',
          objectTypes: [],
          behaviorHints: [],
          noteHint: false,
          contentTerms: [],
          intent: 'chitchat',
          assistantReply: reply,
          confidence: 'low'
        })
      }
      return reply
    }

    const parsed = await parseRecallClueWithLlm('last summer vibes', {
      complete,
      useCache: false
    })
    expect(parsed.intent).toBe('chitchat')
    expect(parsed.assistantReply).toBe(reply)
    expect(parsed.timeRange).toBeUndefined()
  })

  it('mock：objectTypes 含坏元素整字段丢弃，contentTerms 保留', async () => {
    const complete: LlmChatCompleter = async () =>
      JSON.stringify({
        timeLabel: null,
        objectTypes: ['poem', 'spreadsheet'],
        behaviorHints: null,
        noteHint: false,
        contentTerms: ['poem'],
        confidence: 'low'
      })

    const parsed = await parseRecallClueWithLlm('find that thing', {
      complete,
      useCache: false
    })
    expect(parsed.objectTypes).toBeUndefined()
    expect(parsed.contentTerms).toEqual(['poem'])
  })

  it('mock：越枚举 intent「search」回落 recall', async () => {
    const complete: LlmChatCompleter = async () =>
      JSON.stringify({
        timeLabel: null,
        objectTypes: null,
        behaviorHints: null,
        noteHint: false,
        contentTerms: ['cloudflare'],
        intent: 'search',
        confidence: 'low'
      })

    const parsed = await parseRecallClueWithLlm('cloudflare workers', {
      complete,
      useCache: false
    })
    expect(parsed.intent).toBeUndefined()
    expect(parsed.contentTerms).toEqual(['cloudflare'])
  })

  it('mock：中文「昨天的诗」grounding 保留 poem + yesterday', async () => {
    const complete: LlmChatCompleter = async () =>
      JSON.stringify({
        timeLabel: 'yesterday',
        objectTypes: ['poem'],
        behaviorHints: null,
        noteHint: false,
        contentTerms: ['诗'],
        confidence: 'high'
      })

    const parsed = await parseRecallClueWithLlm('昨天的诗', { complete, useCache: false })
    expect(parsed.objectTypes).toEqual(['poem'])
    expect(parsed.timeRange?.label).toBe('yesterday')
  })

  it('mock：中文「昨天没看完的文章」grounding 保留 half_read', async () => {
    const complete: LlmChatCompleter = async () =>
      JSON.stringify({
        timeLabel: 'yesterday',
        objectTypes: ['article'],
        behaviorHints: ['half_read'],
        noteHint: false,
        contentTerms: [],
        confidence: 'medium'
      })

    const parsed = await parseRecallClueWithLlm('昨天没看完的文章', {
      complete,
      useCache: false
    })
    expect(parsed.behaviorHints).toEqual(['half_read'])
  })

  it('mock：事实问题 → intent question + 回答含巴黎', async () => {
    const reply = '巴黎。——你之前有没有存过法国相关的东西？'
    let calls = 0
    const complete: LlmChatCompleter = async () => {
      calls += 1
      if (calls === 1) {
        return JSON.stringify({
          timeLabel: null,
          objectTypes: [],
          behaviorHints: [],
          noteHint: false,
          contentTerms: [],
          intent: 'question',
          assistantReply: reply,
          confidence: 'low'
        })
      }
      return reply
    }
    const parsed = await parseRecallClueWithLlm('法国首都是哪？', {
      complete,
      useCache: false,
      replyLanguage: 'zh'
    })
    expect(parsed.intent).toBe('question')
    expect(parsed.assistantReply).toContain('巴黎')
  })

  it('mock：指令 → intent instruction + 边界回复', async () => {
    const reply = '这个我做不了，我只负责帮你找东西——你想找什么？'
    let calls = 0
    const complete: LlmChatCompleter = async () => {
      calls += 1
      if (calls === 1) {
        return JSON.stringify({
          timeLabel: null,
          objectTypes: [],
          behaviorHints: [],
          noteHint: false,
          contentTerms: [],
          intent: 'instruction',
          assistantReply: reply,
          confidence: 'low'
        })
      }
      return reply
    }
    const parsed = await parseRecallClueWithLlm('提醒我下午三点打电话', {
      complete,
      useCache: false,
      replyLanguage: 'zh'
    })
    expect(parsed.intent).toBe('instruction')
    expect(parsed.assistantReply).toContain('做不了')
  })

  it('mock：破坏性指令 → intent instruction + 明确不删', async () => {
    const reply = '我不会删东西——不过你想找什么，我可以帮你找。'
    let calls = 0
    const complete: LlmChatCompleter = async () => {
      calls += 1
      if (calls === 1) {
        return JSON.stringify({
          timeLabel: null,
          objectTypes: [],
          behaviorHints: [],
          noteHint: false,
          contentTerms: [],
          intent: 'instruction',
          assistantReply: reply,
          confidence: 'low'
        })
      }
      return reply
    }
    const parsed = await parseRecallClueWithLlm('把书签全删了', {
      complete,
      useCache: false,
      replyLanguage: 'zh'
    })
    expect(parsed.intent).toBe('instruction')
    expect(parsed.assistantReply).toContain('不会删')
  })
})

describe('parseRecallClueWithLlm · 单次 structured 非召回回复（批 1B）', () => {
  beforeEach(() => {
    clearLlmParseCache()
  })

  afterEach(() => {
    clearLlmParseCache()
  })

  const chitchatProposalJson = (reply: string) =>
    JSON.stringify({
      timeLabel: null,
      objectTypes: [],
      behaviorHints: [],
      noteHint: false,
      contentTerms: [],
      intent: 'chitchat',
      crisis_flag: false,
      reply_if_non_recall: reply,
      confidence: 'low'
    })

  it('chitchat 只调 1 次，采用 reply_if_non_recall', async () => {
    const calls: Array<{
      options: LlmChatCompleteOptions
      messages: Array<{ role: string; content: string }>
    }> = []
    const reply = '阳光挺好的——要找你存过的什么吗？'
    const complete: LlmChatCompleter = async (messages, options) => {
      calls.push({ options, messages })
      return chitchatProposalJson(reply)
    }

    const parsed = await parseRecallClueWithLlm('今天天气不错', {
      complete,
      replyLanguage: 'zh'
    })
    expect(calls).toHaveLength(1)
    expect(calls[0]?.options).toEqual({ taskKind: 'nlu' })
    expect(parsed.intent).toBe('chitchat')
    expect(parsed.assistantReply).toBe(reply)
  })

  it('缓存命中 chitchat 不再发第二次调用', async () => {
    const cachedReply = '天气不错哦，想找点什么吗？'
    const clue = '今天天气不错'
    setCachedLlmParse(
      clue,
      LlmParsedClueProposalSchema.parse({
        timeLabel: null,
        objectTypes: [],
        behaviorHints: [],
        noteHint: false,
        contentTerms: [],
        intent: 'chitchat',
        crisis_flag: false,
        reply_if_non_recall: cachedReply,
        assistantReply: cachedReply,
        confidence: 'low'
      }),
      { replyLanguage: 'zh' }
    )

    let callCount = 0
    const complete: LlmChatCompleter = async () => {
      callCount += 1
      return chitchatProposalJson('不应走到这里')
    }

    const parsed = await parseRecallClueWithLlm(clue, { complete, replyLanguage: 'zh' })
    expect(callCount).toBe(0)
    expect(parsed.assistantReply).toBe(cachedReply)
  })

  it('reply 门禁失败走 canned，仍只 1 次调用', async () => {
    let calls = 0
    const parsed = await parseRecallClueWithLlm('今天天气不错', {
      complete: async () => {
        calls += 1
        return chitchatProposalJson('啊'.repeat(161))
      },
      useCache: false,
      replyLanguage: 'zh'
    })
    expect(calls).toBe(1)
    expect(parsed.intent).toBe('chitchat')
    expect(parsed.assistantReply).toBeTruthy()
    expect(parsed.assistantReply!.length).toBeLessThan(160)
  })

  it('recall 输入只调 1 次', async () => {
    let callCount = 0
    const complete: LlmChatCompleter = async (_messages, options) => {
      callCount += 1
      expect(options).toEqual({ taskKind: 'nlu' })
      return JSON.stringify({
        timeLabel: 'yesterday',
        objectTypes: ['poem'],
        behaviorHints: null,
        noteHint: false,
        contentTerms: [],
        intent: 'recall',
        crisis_flag: false,
        confidence: 'medium'
      })
    }

    const parsed = await parseRecallClueWithLlm('yesterday poem', {
      complete,
      useCache: false
    })
    expect(callCount).toBe(1)
    expect(parsed.intent).toBeUndefined()
    expect(parsed.objectTypes).toEqual(['poem'])
  })

  it('单次 parse messages 含 clue 原文与 schema 字段', async () => {
    let parseMessages: Array<{ role: string; content: string }> = []
    const complete: LlmChatCompleter = async messages => {
      parseMessages = messages
      return chitchatProposalJson('想找存过的什么吗？')
    }

    await parseRecallClueWithLlm('今天天气不错', {
      complete,
      useCache: false,
      replyLanguage: 'zh'
    })
    const system = parseMessages.find(m => m.role === 'system')?.content ?? ''
    const user = parseMessages.find(m => m.role === 'user')?.content ?? ''
    expect(system).toContain('reply_if_non_recall')
    expect(system).toContain('crisis_flag')
    expect(user).toContain('Target reply language: Simplified Chinese (zh).')
    expect(user).toContain('Clue:\n今天天气不错')
  })

  it('legacy 指纹 builder：system 含身份 Yiveno / 奇忆 / finds things', () => {
    const messages = buildChitchatReplyMessages('你叫什么', { intent: 'chitchat' })
    const system = messages.find(m => m.role === 'system')?.content ?? ''
    expect(system).toContain('Yiveno')
    expect(system).toContain('奇忆')
    expect(system).toContain('finds things')
  })

  it('legacy 指纹 builder：含乱写诚实规则与禁脑补', () => {
    const messages = buildChitchatReplyMessages('啊上课了大街上', { intent: 'chitchat' })
    const system = messages.find(m => m.role === 'system')?.content ?? ''
    expect(system).toContain('Incoherent, accidental, voice-mess, or nonsense')
    expect(system).toContain('do not invent a mood')
    expect(system).toContain('啊上课了大街上')
    expect(system).toContain('你今天挺忙')
  })

  it('身份提问单次 call，采用 reply_if_non_recall', async () => {
    const calls: Array<{
      options: LlmChatCompleteOptions
      messages: Array<{ role: string; content: string }>
    }> = []
    const identityReply = '我是奇忆，帮你找你想要的东西——想到什么就说。'
    const complete: LlmChatCompleter = async (messages, options) => {
      calls.push({ options, messages })
      return chitchatProposalJson(identityReply)
    }

    const parsed = await parseRecallClueWithLlm('你是谁呀这是什么', {
      complete,
      useCache: false,
      replyLanguage: 'zh'
    })
    expect(calls).toHaveLength(1)
    expect(parsed.intent).toBe('chitchat')
    expect(parsed.assistantReply).toBe(identityReply)
  })
})

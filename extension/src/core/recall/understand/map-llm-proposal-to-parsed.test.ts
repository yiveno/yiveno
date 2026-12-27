/**
 * R7：objectTypeOther 出口（只进 contentTerms，永不进 objectTypes 硬筛）。
 * 放在 understand/ 而非 eval/，避免抬高 test:must（eval 目录地板）。
 */
import { describe, expect, it } from 'vitest'

import { PARSE_GOLD_NOW_MS } from '../../../../tests/eval/parse-gold-now'
import { normalizeRecallText } from '@/core/recall/keyword-filter'
import { parseRecallClue } from '@/core/recall/parse-recall-clue'
import { buildLlmParseClueMessages } from '@/core/recall/understand/build-llm-parse-prompt'
import { LlmParsedClueProposalSchema } from '@/core/recall/understand/llm-parsed-clue-proposal'
import { mapLlmProposalToParsedClue } from '@/core/recall/understand/map-llm-proposal-to-parsed'

describe('mapLlmProposalToParsedClue · R7 objectTypeOther', () => {
  it.each([
    {
      clue: '昨天听的那个播客',
      other: '播客',
      expectedTerm: '播客'
    },
    {
      clue: '上周保存的菜谱',
      other: '菜谱',
      expectedTerm: '菜谱'
    },
    {
      clue: '前几天看的地图',
      other: '地图',
      expectedTerm: '地图'
    },
    {
      clue: '那段聊天记录',
      other: '聊天记录',
      expectedTerm: '聊天记录'
    },
    {
      clue: 'the podcast I saved yesterday',
      other: 'podcast',
      expectedTerm: 'podcast'
    },
    {
      clue: 'the recipe from last week',
      other: 'recipe',
      expectedTerm: 'recipe'
    }
  ] as const)(
    '未知类型出口：$clue → objectTypeOther 进 contentTerms、objectTypes 空',
    ({ clue, other, expectedTerm }) => {
      const parsed = mapLlmProposalToParsedClue(
        clue,
        {
          timeLabel: null,
          objectTypes: null,
          objectTypeOther: other,
          contentTerms: [],
          confidence: 'low'
        },
        PARSE_GOLD_NOW_MS
      )
      expect(parsed.objectTypes).toBeUndefined()
      expect(parsed.objectTypeOther).toBe(other)
      expect(parsed.contentTerms).toContain(expectedTerm)
    }
  )

  it('已知类型不受影响：昨天的诗 / yesterday poem → objectTypes 正常、other 空', () => {
    const zh = mapLlmProposalToParsedClue(
      '昨天的诗',
      {
        timeLabel: 'yesterday',
        objectTypes: ['poem'],
        contentTerms: [],
        confidence: 'low'
      },
      PARSE_GOLD_NOW_MS
    )
    expect(zh.objectTypes).toEqual(['poem'])
    expect(zh.objectTypeOther).toBeUndefined()
    expect(zh.timeRange?.label).toBe('yesterday')

    const en = mapLlmProposalToParsedClue(
      'yesterday poem',
      {
        timeLabel: 'yesterday',
        objectTypes: ['poem'],
        contentTerms: [],
        confidence: 'low'
      },
      PARSE_GOLD_NOW_MS
    )
    expect(en.objectTypes).toEqual(['poem'])
    expect(en.objectTypeOther).toBeUndefined()
    expect(en.timeRange?.label).toBe('yesterday')
  })

  it.each([
    {
      clue: '去年夏天看到的那篇文章',
      timeTerms: ['去年夏天']
    },
    {
      clue: '2024年3月存的页面',
      timeTerms: ['2024年3月']
    },
    {
      clue: '世界杯期间看的视频',
      timeTerms: ['世界杯']
    }
  ])(
    '时间不硬套：$clue → timeLabel 留空时 timeRange 空、时间表达在 contentTerms',
    ({ clue, timeTerms }) => {
      // 时间出口 = prompt-only：模型按指示留空 timeLabel 时，不得捏造硬筛窗
      const honest = mapLlmProposalToParsedClue(
        clue,
        {
          timeLabel: null,
          objectTypes: null,
          contentTerms: [...timeTerms],
          confidence: 'low'
        },
        PARSE_GOLD_NOW_MS
      )
      expect(honest.timeRange).toBeUndefined()
      for (const term of timeTerms) {
        expect(honest.contentTerms).toContain(normalizeRecallText(term))
      }
    }
  )

  it('独立公历年份 token：模型瞎猜 long_ago 仍被 grounding 拒绝', () => {
    // 既有年份门只认独立四位数字 token；中文粘连「2024年…」不在本批修补范围
    const parsed = mapLlmProposalToParsedClue(
      'the page I saved in March 2024',
      {
        timeLabel: 'long_ago',
        objectTypes: null,
        contentTerms: ['march', '2024'],
        confidence: 'low'
      },
      PARSE_GOLD_NOW_MS
    )
    expect(parsed.timeRange).toBeUndefined()
    expect(parsed.contentTerms).toContain('2024')
  })

  it('组合：昨天听的播客 → yesterday + objectTypeOther=播客 共存', () => {
    const parsed = mapLlmProposalToParsedClue(
      '昨天听的播客',
      {
        timeLabel: 'yesterday',
        objectTypes: null,
        objectTypeOther: '播客',
        contentTerms: [],
        confidence: 'low'
      },
      PARSE_GOLD_NOW_MS
    )
    expect(parsed.timeRange?.label).toBe('yesterday')
    expect(parsed.objectTypes).toBeUndefined()
    expect(parsed.objectTypeOther).toBe('播客')
    expect(parsed.contentTerms).toContain('播客')
  })

  it('边界：objectTypeOther 超长 → 置空本字段不丢整单；与 objectTypes 可并存', () => {
    const overlong = '播客'.repeat(30) // >40
    const dropped = mapLlmProposalToParsedClue(
      '昨天听的那个播客',
      {
        timeLabel: 'yesterday',
        objectTypes: null,
        objectTypeOther: overlong,
        contentTerms: ['记忆'],
        confidence: 'low'
      },
      PARSE_GOLD_NOW_MS
    )
    expect(dropped.objectTypeOther).toBeUndefined()
    expect(dropped.timeRange?.label).toBe('yesterday')
    expect(dropped.contentTerms).toContain('记忆')
    expect(dropped.contentTerms.some(term => term.includes('播客'.repeat(2)))).toBe(false)

    // 模型既猜了枚举又填了 other：grounding 按词面取舍；other 仍进 contentTerms
    const both = mapLlmProposalToParsedClue(
      '昨天听的那个播客',
      {
        timeLabel: 'yesterday',
        objectTypes: ['video'],
        objectTypeOther: '播客',
        contentTerms: [],
        confidence: 'low'
      },
      PARSE_GOLD_NOW_MS
    )
    // 「播客」无 video 词面 → objectTypes 被 grounding 剥掉
    expect(both.objectTypes).toBeUndefined()
    expect(both.objectTypeOther).toBe('播客')
    expect(both.contentTerms).toContain('播客')
    expect(both.timeRange?.label).toBe('yesterday')
  })

  it('规则路径不产 objectTypeOther', () => {
    const rules = parseRecallClue('昨天听的那个播客', { nowMs: PARSE_GOLD_NOW_MS })
    expect(rules.objectTypeOther).toBeUndefined()
  })
})

describe('R7 · objectTypeOther schema / prompt 出口', () => {
  it('proposal schema：超长 / 非字符串 → 置空本字段，其余保留', () => {
    const overlong = LlmParsedClueProposalSchema.parse({
      timeLabel: 'yesterday',
      objectTypes: null,
      objectTypeOther: 'x'.repeat(41),
      contentTerms: ['keep'],
      confidence: 'low'
    })
    expect(overlong.objectTypeOther).toBeUndefined()
    expect(overlong.timeLabel).toBe('yesterday')
    expect(overlong.contentTerms).toEqual(['keep'])

    const badType = LlmParsedClueProposalSchema.parse({
      timeLabel: null,
      objectTypes: null,
      objectTypeOther: 12 as unknown as string,
      contentTerms: ['ok'],
      confidence: 'low'
    })
    expect(badType.objectTypeOther).toBeUndefined()
    expect(badType.contentTerms).toEqual(['ok'])
  })

  it('prompt 含对象类型与时间出口指示', () => {
    const system = buildLlmParseClueMessages('clue').find(m => m.role === 'system')?.content ?? ''
    expect(system).toContain('objectTypeOther')
    expect(system).toMatch(/do NOT guess the closest enum/i)
    expect(system).toMatch(/absolute date|season|event/i)
    expect(system).toMatch(/leave timeLabel null/i)
  })
})

describe('C1 · certainty 透传', () => {
  it('prompt 含 certainty / hedge / firm 说明', () => {
    const system = buildLlmParseClueMessages('clue').find(m => m.role === 'system')?.content ?? ''
    expect(system).toContain('certainty')
    expect(system).toMatch(/hedge/)
    expect(system).toMatch(/firm/)
    expect(system).toMatch(/I clearly remember|记得很清楚/)
  })

  it('map 透传 certainty；畸形槽位置空不丢整单', () => {
    const parsed = mapLlmProposalToParsedClue(
      'I clearly remember the poem about RAG',
      {
        timeLabel: null,
        objectTypes: ['poem'],
        contentTerms: ['rag'],
        confidence: 'low',
        certainty: {
          timeRange: 'firm',
          preferenceOperator: 'not-a-certainty' as unknown as 'hedge',
          contentTerms: { rag: 'firm', bad: 'nope' as unknown as 'hedge' },
          objectTypes: { poem: 'hedge' }
        }
      },
      PARSE_GOLD_NOW_MS
    )
    expect(parsed.objectTypes).toEqual(['poem'])
    expect(parsed.certainty?.contentTerms?.rag).toBe('firm')
    expect(parsed.certainty?.objectTypes?.poem).toBe('hedge')
    expect(parsed.certainty?.preferenceOperator).toBeUndefined()
    expect(parsed.certainty?.contentTerms?.bad).toBeUndefined()
  })

  it('proposal schema：malformed certainty 子字段置空，其余保留', () => {
    const proposal = LlmParsedClueProposalSchema.parse({
      timeLabel: 'yesterday',
      objectTypes: null,
      contentTerms: ['rag'],
      confidence: 'low',
      certainty: {
        timeRange: 'wat',
        contentTerms: { rag: 'firm' }
      }
    })
    expect(proposal.timeLabel).toBe('yesterday')
    expect(proposal.certainty?.timeRange).toBeUndefined()
    expect(proposal.certainty?.contentTerms?.rag).toBe('firm')
  })
})

describe('C2 · portraitQuery 透传', () => {
  it('prompt 含 portraitQuery / what do you know about me', () => {
    const system = buildLlmParseClueMessages('clue').find(m => m.role === 'system')?.content ?? ''
    expect(system).toContain('portraitQuery')
    expect(system).toMatch(/what do you know about me|你了解我多少/)
  })

  it('map 透传 portraitQuery=true；畸形置空', () => {
    const parsed = mapLlmProposalToParsedClue(
      'what do you know about me',
      {
        timeLabel: null,
        objectTypes: [],
        contentTerms: [],
        confidence: 'low',
        portraitQuery: true
      },
      PARSE_GOLD_NOW_MS
    )
    expect(parsed.portraitQuery).toBe(true)

    const dropped = LlmParsedClueProposalSchema.parse({
      contentTerms: [],
      portraitQuery: 'yes'
    })
    expect(dropped.portraitQuery).toBeUndefined()
  })
})

describe('bridgeTerms · 跨语言桥接（retrieval-only）', () => {
  it('prompt 含 bridgeTerms 跨语言 + 单主题同文种硬约束', () => {
    const system = buildLlmParseClueMessages('clue').find(m => m.role === 'system')?.content ?? ''
    expect(system).toContain('bridgeTerms')
    expect(system).toMatch(/cross-language|retrieval-only/i)
    expect(system).toMatch(/hyponym|related|narrower|subordinate|instance|work/i)
    // 硬约束：≥2 同文种标题向锚；跨语言不得占满/替代；禁只堆英文学科百科
    expect(system).toMatch(/at least 2|≥\s*2|MUST include at least 2/i)
    expect(system).toMatch(/SAME language as the clue|same language as the clue/i)
    expect(system).toMatch(/title[- ]facing|appear verbatim|same-language title/i)
    expect(system).toMatch(
      /MUST NOT fill every slot|must not fill every slot|MUST NOT replace|must not replace/i
    )
    expect(system).toMatch(/encyclopedia|encyclopedic|discipline/i)
    expect(system).toMatch(/Form OK|Form BAD|form example|BAD form/i)
    // 多词实体：优先同文种整词，禁止拆碎占满 12 槽
    expect(system).toMatch(/fragment|split.*entity|do NOT split|don't split/i)
    // 非拉丁复合概念 → 英文多词等价物每实词独立 token；专名不拆碎
    expect(system).toMatch(/EACH content word|each content word/i)
    expect(system).toMatch(/proper name|proper-name/i)
  })

  it('question 保留 content/bridge 供 Gate A+；chitchat/instruction 清空；指纹契约锚仍在', () => {
    const system = buildLlmParseClueMessages('clue').find(m => m.role === 'system')?.content ?? ''
    expect(
      system.startsWith(
        'You convert a user recall clue into a JSON object for a personal memory finder.'
      )
    ).toBe(true)
    expect(system).toContain('Output ONLY one JSON object. No markdown, no commentary.')
    expect(system).toContain('Do not invent memory ids or database operations. JSON proposal only.')
    expect(system).toMatch(/When intent is chitchat or instruction, leave the recall slots empty/)
    expect(system).toMatch(
      /When intent is question:[\s\S]*keep topical contentTerms and their bridgeTerms/
    )
    expect(system).toMatch(/Gate A\+/)
    expect(system).toMatch(/short-circuit when the vault probe misses|vault probe misses/)
    expect(system).not.toMatch(
      /When intent is chitchat, question, or instruction, leave the recall slots empty/
    )
  })

  it('question 映射保留双桥；世界问答仍标 question', () => {
    const withBridges = mapLlmProposalToParsedClue(
      '线性代数怎么入门',
      {
        intent: 'question',
        contentTerms: ['线性代数'],
        bridgeTerms: ['linear', 'algebra'],
        timeLabel: null,
        objectTypes: null,
        assistantReply: '可以从矩阵与向量空间开始。',
        confidence: 'high'
      },
      PARSE_GOLD_NOW_MS
    )
    expect(withBridges.intent).toBe('question')
    expect(withBridges.contentTerms).toEqual(expect.arrayContaining(['线性代数']))
    expect(withBridges.bridgeTerms).toEqual(expect.arrayContaining(['linear', 'algebra']))

    const world = mapLlmProposalToParsedClue(
      '谁写了红楼梦',
      {
        intent: 'question',
        contentTerms: ['红楼梦'],
        bridgeTerms: ['dream', 'red', 'chamber'],
        timeLabel: null,
        objectTypes: null,
        assistantReply: '曹雪芹。',
        confidence: 'high'
      },
      PARSE_GOLD_NOW_MS
    )
    expect(world.intent).toBe('question')
    expect(world.assistantReply).toContain('曹雪芹')
  })

  it('提取 bridgeTerms；与 contentTerms 去重', () => {
    const parsed = mapLlmProposalToParsedClue(
      '那个讲异步观察的接口',
      {
        timeLabel: null,
        objectTypes: null,
        contentTerms: ['异步', '观察', '接口'],
        bridgeTerms: ['asynchronous', 'observer', 'interface', '异步'],
        confidence: 'low'
      },
      PARSE_GOLD_NOW_MS
    )
    expect(parsed.contentTerms).toEqual(expect.arrayContaining(['异步', '观察', '接口']))
    expect(parsed.bridgeTerms).toEqual(
      expect.arrayContaining(['asynchronous', 'observer', 'interface'])
    )
    expect(parsed.bridgeTerms).not.toContain('异步')
  })

  it('与 excludeContentTerms 冲突时剔除（exclude 优先）', () => {
    const parsed = mapLlmProposalToParsedClue(
      '讲可见性的文档 不要 checklist',
      {
        timeLabel: null,
        objectTypes: null,
        contentTerms: ['可见性'],
        bridgeTerms: ['visibility', 'checklist'],
        excludeContentTerms: ['checklist'],
        confidence: 'low'
      },
      PARSE_GOLD_NOW_MS
    )
    expect(parsed.bridgeTerms).toEqual(['visibility'])
    expect(parsed.bridgeTerms).not.toContain('checklist')
  })

  it('上限截断为 12', () => {
    const many = Array.from({ length: 20 }, (_, i) => `bridge${i}`)
    const parsed = mapLlmProposalToParsedClue(
      'topic',
      {
        timeLabel: null,
        objectTypes: null,
        contentTerms: ['topic'],
        bridgeTerms: many,
        confidence: 'low'
      },
      PARSE_GOLD_NOW_MS
    )
    expect(parsed.bridgeTerms).toHaveLength(12)
  })

  it('缺省 / 空数组不写 bridgeTerms 字段', () => {
    const omitted = mapLlmProposalToParsedClue(
      'plain clue',
      {
        timeLabel: null,
        objectTypes: null,
        contentTerms: ['plain'],
        confidence: 'low'
      },
      PARSE_GOLD_NOW_MS
    )
    expect(omitted.bridgeTerms).toBeUndefined()

    const empty = mapLlmProposalToParsedClue(
      'plain clue',
      {
        timeLabel: null,
        objectTypes: null,
        contentTerms: ['plain'],
        bridgeTerms: [],
        confidence: 'low'
      },
      PARSE_GOLD_NOW_MS
    )
    expect(empty.bridgeTerms).toBeUndefined()
  })

  it('规则路径不产 bridgeTerms', () => {
    const rules = parseRecallClue('那个讲元素可见性的接口', { nowMs: PARSE_GOLD_NOW_MS })
    expect(rules.bridgeTerms).toBeUndefined()
  })

  it('hasContent / confidence 不因 bridgeTerms 抬高', () => {
    // bridge 不在线索原文 → 不升 content；仅跨语言桥接不得抬置信度
    const parsed = mapLlmProposalToParsedClue(
      '你好',
      {
        timeLabel: null,
        objectTypes: null,
        contentTerms: [],
        bridgeTerms: ['hello'],
        confidence: 'high'
      },
      PARSE_GOLD_NOW_MS
    )
    expect(parsed.contentTerms).toEqual([])
    expect(parsed.bridgeTerms).toEqual(['hello'])
    expect(parsed.confidence).toBe('low')
  })

  it('线索原文已出现的 bridge → 升 content（英文 content 翻转不整类空）', () => {
    const parsed = mapLlmProposalToParsedClue(
      '想看漫威电影',
      {
        timeLabel: null,
        objectTypes: ['video'],
        contentTerms: ['marvel'],
        bridgeTerms: ['漫威'],
        confidence: 'medium'
      },
      PARSE_GOLD_NOW_MS
    )
    expect(parsed.contentTerms).toEqual(expect.arrayContaining(['marvel', '漫威']))
    expect(parsed.bridgeTerms ?? []).not.toContain('漫威')
  })
})

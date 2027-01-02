/**
 * 对象类型过抽收敛 + 平台/渠道 terms 保留（Stage 1 夜跑 follow-up）。
 */
import { describe, expect, it } from 'vitest'

import { PARSE_GOLD_NOW_MS } from '../../../../tests/eval/parse-gold-now'
import {
  clueHasObjectTypeFormUncertainty,
  groundObjectTypes,
  preservePlatformChannelTerms,
  promoteClueSurfaceBridgeTermsToContent
} from '@/core/recall/understand/ground-llm-parse-slots'
import { parseRecallClue } from '@/core/recall/parse-recall-clue'
import { mapLlmProposalToParsedClue } from '@/core/recall/understand/map-llm-proposal-to-parsed'

describe('groundObjectTypes · 形式证据强弱', () => {
  it('弱证据：前端「页面」/「网页里的内容」不标 page', () => {
    expect(
      groundObjectTypes('之前看过一个解决前端页面性能问题的方案，让页面先显示大概的东西', ['page'])
    ).toBeUndefined()
    expect(
      groundObjectTypes('可以把网页里面重要的内容直接保存下来，不是简单的收藏网址', ['page'])
    ).toBeUndefined()
  })

  it('形式不确定：可能是视频也可能是文章 → 整槽留空，不堆叠', () => {
    const clue =
      '我之前看过一个东西，可能是视频也可能是文章，讲一个人每天只工作几个小时，背景音乐有点像电影配乐'
    expect(clueHasObjectTypeFormUncertainty(clue)).toBe(true)
    expect(groundObjectTypes(clue, ['video', 'article', 'song'])).toBeUndefined()
  })

  it('强证据：明确形式词仍正常标型', () => {
    expect(groundObjectTypes('之前那个鸡胸肉视频', ['video'])).toEqual(['video'])
    expect(groundObjectTypes('昨天存的那篇文章', undefined)).toEqual(['article'])
    expect(groundObjectTypes('上周听的那首歌曲', ['song'])).toEqual(['song'])
  })

  it('强 page：网站 / website 可标 page', () => {
    expect(groundObjectTypes('我常去的那个网站', ['page'])).toEqual(['page'])
    expect(groundObjectTypes('that website about caching', ['page'])).toEqual(['page'])
  })
})

describe('preservePlatformChannelTerms · 平台/渠道表面', () => {
  it.each([
    { clue: '我之前在公众号看到一个观点', term: '公众号' },
    { clue: '可能是在抖音也可能是小红书', terms: ['抖音', '小红书'] },
    { clue: 'B站上看的那个讲解', term: 'b站' },
    { clue: '知乎收藏的回答', term: '知乎' },
    { clue: 'saw it on YouTube last week', term: 'youtube' },
    { clue: 'douyin and xiaohongshu both had it', terms: ['douyin', 'xiaohongshu'] }
  ] as const)('clue 出现平台名 → 补进 terms：$clue', row => {
    const preserved = preservePlatformChannelTerms(row.clue, ['主题词'])
    expect(preserved).toContain('主题词')
    if ('term' in row) {
      expect(preserved).toContain(row.term)
    } else {
      for (const term of row.terms) {
        expect(preserved).toContain(term)
      }
    }
  })

  it('线索未出现的平台名不发明', () => {
    expect(preservePlatformChannelTerms('讲时间价值的观点', [])).toEqual([])
  })
})

describe('promoteClueSurfaceBridgeTermsToContent · 线索表面 bridge 升 content', () => {
  it('线索已写的中文 bridge → 升 content；未写的假 cognate 留 bridge', () => {
    const promoted = promoteClueSurfaceBridgeTermsToContent(
      '想看漫威电影',
      ['marvel'],
      ['漫威', 'blackout']
    )
    expect(promoted.contentTerms).toEqual(expect.arrayContaining(['marvel', '漫威']))
    expect(promoted.bridgeTerms).toEqual(['blackout'])
  })

  it('线索未出现的 bridge 不升', () => {
    const promoted = promoteClueSurfaceBridgeTermsToContent('讲黑洞的视频', ['黑洞'], ['blackout'])
    expect(promoted.contentTerms).toEqual(['黑洞'])
    expect(promoted.bridgeTerms).toEqual(['blackout'])
  })

  it('未消费 music/code 留 bridge 不升 content；已消费则丢弃', () => {
    const unconsumed = promoteClueSurfaceBridgeTermsToContent(
      'lyria generative tip',
      ['lyria'],
      ['music', 'code', 'waveform'],
      { consumedObjectTypes: [] }
    )
    expect(unconsumed.contentTerms).toEqual(['lyria'])
    expect(unconsumed.bridgeTerms).toEqual(expect.arrayContaining(['music', 'code', 'waveform']))
    expect(unconsumed.contentTerms).not.toContain('music')
    expect(unconsumed.contentTerms).not.toContain('code')

    const consumedSong = promoteClueSurfaceBridgeTermsToContent(
      'find that song',
      ['lyria'],
      ['music', 'waveform'],
      { consumedObjectTypes: ['song'] }
    )
    expect(consumedSong.bridgeTerms).not.toContain('music')
    expect(consumedSong.contentTerms).not.toContain('music')
    expect(consumedSong.bridgeTerms).toContain('waveform')
  })

  it('意图动词 filler 恒丢弃', () => {
    const promoted = promoteClueSurfaceBridgeTermsToContent(
      'watched that video',
      ['topic'],
      ['watched', 'saved', '看过', 'bridge'],
      { consumedObjectTypes: ['video'] }
    )
    expect(promoted.bridgeTerms).toEqual(['bridge'])
    expect(promoted.contentTerms).toEqual(['topic'])
  })
})

describe('groundObjectTypes · video 纪录片子体裁（clueOnly 仍落地）', () => {
  it('纪录片 / documentary 线索落地 video；条目侧 clueOnly 不钉 enrichment', () => {
    expect(groundObjectTypes('想看纪录片', undefined)).toEqual(['video'])
    expect(groundObjectTypes('a documentary I watched', ['video'])).toEqual(['video'])
    expect(groundObjectTypes('BBC documentaries about wildlife', undefined)).toEqual(['video'])
    const parsed = parseRecallClue('想看纪录片', { nowMs: PARSE_GOLD_NOW_MS })
    expect(parsed.typeAnchor).toBe('video')
    expect(parsed.objectTypes).toEqual(['video'])
  })
})

describe('groundObjectTypes · article 产品格式口语（clueOnly 仍落地）', () => {
  it('docs/tutorial/documentation/readme 线索落地 article；与规则路径同口径（1-102-3）', () => {
    expect(groundObjectTypes('我存的docs', undefined)).toEqual(['article'])
    expect(
      groundObjectTypes("any frontend framework docs, doesn't matter which", ['article'])
    ).toEqual(['article'])
    expect(groundObjectTypes('Vue composition API tutorial notes', undefined)).toEqual(['article'])
    expect(groundObjectTypes('component library documentation overview', ['article'])).toEqual([
      'article'
    ])
    expect(groundObjectTypes('project readme I saved', undefined)).toEqual(['article'])
    // code docs：code 优先，不伴随 article
    expect(groundObjectTypes('code docs I saved', ['code', 'article'])).toEqual(['code'])
  })
})

describe('groundObjectTypes · 媒体类型表面不降格内容词（1-102-4）', () => {
  it('线索侧命中词典媒体类型表面（含 clueOnly music/音乐/track）即落地 song，与规则路径同口径', () => {
    expect(groundObjectTypes('music I listened to', undefined)).toEqual(['song'])
    expect(groundObjectTypes('music I listened to', ['song'])).toEqual(['song'])
    expect(groundObjectTypes('background music track tip', ['song'])).toEqual(['song'])
    expect(groundObjectTypes('来点音乐', undefined)).toEqual(['song'])
  })

  it('显式找歌仍产 song 锚', () => {
    expect(groundObjectTypes('找一首缓解心情的歌', undefined)).toEqual(['song'])
    const parsed = mapLlmProposalToParsedClue(
      '找一首缓解心情的歌',
      {
        intent: 'recall',
        objectTypes: null,
        contentTerms: ['缓解', '心情'],
        timeLabel: null
      },
      PARSE_GOLD_NOW_MS
    )
    expect(parsed.objectTypes).toEqual(['song'])
    expect(parsed.typeAnchor).toBe('song')
  })

  it('纯约束来点音乐与 LLM music I listened to 同口径产 song 并剥离同类型表面/bridge', () => {
    const pure = parseRecallClue('来点音乐')
    expect(pure.objectTypes).toEqual(['song'])
    const mapped = mapLlmProposalToParsedClue(
      'music I listened to',
      {
        intent: 'recall',
        objectTypes: null,
        contentTerms: ['music'],
        bridgeTerms: ['歌曲', '音乐', '歌单'],
        timeLabel: null
      },
      PARSE_GOLD_NOW_MS
    )
    expect(mapped.objectTypes).toEqual(['song'])
    expect(mapped.typeAnchor).toBe('song')
    expect(mapped.contentTerms).toEqual([])
    expect(mapped.bridgeTerms ?? []).toEqual([])
  })
})

describe('mapLlmProposalToParsedClue · 平台补回与类型收敛', () => {
  it('模型漏抽公众号 → 仍进 contentTerms', () => {
    const parsed = mapLlmProposalToParsedClue(
      '我之前在公众号看到一个观点，意思是不要把自己的时间卖得太便宜',
      {
        timeLabel: 'a_while_ago',
        objectTypes: null,
        contentTerms: ['时间', '不可再生', '观点'],
        confidence: 'medium'
      },
      PARSE_GOLD_NOW_MS
    )
    expect(parsed.contentTerms).toContain('公众号')
  })

  it('抖音/小红书漏抽 → 补回；形式不明不标 type', () => {
    const clue = '可能是在抖音也可能是小红书，讲人为什么晚上总是想很多事情，具体形式不明'
    const parsed = mapLlmProposalToParsedClue(
      clue,
      {
        timeLabel: null,
        objectTypes: ['video', 'article'],
        contentTerms: ['晚上', '想', '事情'],
        confidence: 'low'
      },
      PARSE_GOLD_NOW_MS
    )
    expect(parsed.contentTerms).toEqual(expect.arrayContaining(['抖音', '小红书']))
    expect(parsed.objectTypes).toBeUndefined()
  })

  it('弱 page 提议被剥掉；强视频保留', () => {
    const weak = mapLlmProposalToParsedClue(
      '解决前端页面性能的那个方案',
      {
        timeLabel: null,
        objectTypes: ['page'],
        contentTerms: ['前端', '性能'],
        confidence: 'low'
      },
      PARSE_GOLD_NOW_MS
    )
    expect(weak.objectTypes).toBeUndefined()

    const strong = mapLlmProposalToParsedClue(
      '之前那个鸡胸肉视频',
      {
        timeLabel: 'a_while_ago',
        objectTypes: ['video'],
        contentTerms: ['鸡胸肉'],
        confidence: 'high'
      },
      PARSE_GOLD_NOW_MS
    )
    expect(strong.objectTypes).toEqual(['video'])
  })
})

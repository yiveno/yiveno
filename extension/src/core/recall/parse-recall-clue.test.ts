import { describe, expect, it } from 'vitest'

import {
  extractContentTerms,
  parseRecallClue,
  resolveRelativeTimeRange,
  timeConfidenceForRelativeLabel
} from '@/core/recall/parse-recall-clue'
import { preservePlatformChannelTerms } from '@/core/recall/understand/ground-llm-parse-slots'
import { hasRecallTopicAnchor, withRecallTopic } from '@/core/recall/recall-topic'

/** 固定时钟：2026-07-28 正午 UTC，便于断言时间窗。 */
const NOW_MS = Date.parse('2026-07-28T12:00:00.000Z')

describe('resolveRelativeTimeRange', () => {
  // 本批 T2：默认本地日界；下列断言钉 UTC 口径须显式注入 timeZone
  const UTC = { timeZone: 'UTC' } as const

  it('yesterday 落在 UTC 日历日闭区间', () => {
    expect(resolveRelativeTimeRange('yesterday', NOW_MS, UTC)).toEqual({
      from: '2026-07-27T00:00:00.000Z',
      to: '2026-07-27T23:59:59.999Z',
      label: 'yesterday'
    })
  })

  it('day before yesterday 落在前天', () => {
    expect(resolveRelativeTimeRange('day_before_yesterday', NOW_MS, UTC)).toEqual({
      from: '2026-07-26T00:00:00.000Z',
      to: '2026-07-26T23:59:59.999Z',
      label: 'day_before_yesterday'
    })
  })

  it('last_month 约 2–6 周滚动窗', () => {
    expect(resolveRelativeTimeRange('last_month', NOW_MS, UTC)).toEqual({
      from: '2026-05-29T00:00:00.000Z',
      to: '2026-07-13T23:59:59.999Z',
      label: 'last_month'
    })
  })

  it('few_months_ago 约 1.5–6 个月滚动窗', () => {
    expect(resolveRelativeTimeRange('few_months_ago', NOW_MS, UTC)).toEqual({
      from: '2026-01-29T00:00:00.000Z',
      to: '2026-06-12T23:59:59.999Z',
      label: 'few_months_ago'
    })
  })
})

describe('timeConfidenceForRelativeLabel', () => {
  it('日历级 label 为 high', () => {
    expect(timeConfidenceForRelativeLabel('yesterday')).toBe('high')
    expect(timeConfidenceForRelativeLabel('last_week')).toBe('high')
    expect(timeConfidenceForRelativeLabel('last_month')).toBe('high')
  })

  it('糊时间 label 为 low', () => {
    expect(timeConfidenceForRelativeLabel('a_while_ago')).toBe('low')
    expect(timeConfidenceForRelativeLabel('few_months_ago')).toBe('low')
    expect(timeConfidenceForRelativeLabel('long_ago')).toBe('low')
    expect(timeConfidenceForRelativeLabel('recent')).toBe('low')
  })
})

describe('extractContentTerms', () => {
  it('extracts mixed Latin tokens and path-like fragments', () => {
    expect(extractContentTerms('  Li Bai RAG docs/api ')).toEqual(['li', 'bai', 'rag', 'docs/api'])
  })

  it('提韩/俄/阿词（Unicode 字母）', () => {
    expect(extractContentTerms('어제 본 시')).toEqual(['어제', '본', '시'])
    expect(extractContentTerms('статья про космос').length).toBeGreaterThan(0)
    expect(extractContentTerms('مقال عن الفضاء').length).toBeGreaterThan(0)
  })

  it('提日文假名汉字整串（不再按 CJK 块错切）', () => {
    expect(extractContentTerms('昨日読んだ記事')).toEqual(['昨日読んだ記事'])
  })

  it('延续类含 +#&：C++ / C# / R&D；#tag 不起 token；路径/点/斜杠回归', () => {
    expect(extractContentTerms('C++')).toEqual(['c++'])
    expect(extractContentTerms('C#')).toEqual(['c#'])
    expect(extractContentTerms('R&D')).toEqual(['r&d'])
    expect(extractContentTerms('#tag')).toEqual(['tag'])
    expect(extractContentTerms('hello-world')).toEqual(['hello-world'])
    expect(extractContentTerms('react-native')).toEqual(['react-native'])
    expect(extractContentTerms('v2.0')).toEqual(['v2.0'])
    expect(extractContentTerms('a.b')).toEqual(['a.b'])
    expect(extractContentTerms('x/y')).toEqual(['x/y'])
  })

  it('Latin↔CJK 边界切分：APA格式指南 / Docker镜像 / OAuth回调；数字年不切', () => {
    expect(extractContentTerms('APA格式指南')).toEqual(['apa', '格式指南'])
    expect(extractContentTerms('Docker镜像')).toEqual(['docker', '镜像'])
    expect(extractContentTerms('OAuth回调')).toEqual(['oauth', '回调'])
    expect(extractContentTerms('2024年3月')).toEqual(['2024年3月'])
  })

  it('b站切分后由 preservePlatformChannelTerms 保回', () => {
    const peeled = extractContentTerms('b站教程')
    expect(peeled).toEqual(['b', '站教程'])
    expect(preservePlatformChannelTerms('b站教程', peeled)).toEqual(expect.arrayContaining(['b站']))
  })
})

describe('parseRecallClue', () => {
  it('空线索 → low + 无词', () => {
    expect(parseRecallClue('   ', { nowMs: NOW_MS })).toEqual({
      raw: '',
      contentTerms: [],
      confidence: 'low'
    })
  })

  it('yesterday + poem + Li Bai → high', () => {
    const parsed = parseRecallClue('i yesterday saved a poem about Li Bai', { nowMs: NOW_MS })
    expect(parsed.timeRange?.label).toBe('yesterday')
    expect(parsed.objectTypes).toEqual(['poem'])
    expect(parsed.contentTerms).toEqual(expect.arrayContaining(['li', 'bai']))
    expect(parsed.confidence).toBe('high')
  })

  it('day before yesterday + article + RAG → high', () => {
    const parsed = parseRecallClue('day before yesterday the article about RAG', { nowMs: NOW_MS })
    expect(parsed.timeRange?.label).toBe('day_before_yesterday')
    expect(parsed.objectTypes).toEqual(['article'])
    expect(parsed.contentTerms).toEqual(expect.arrayContaining(['rag']))
    expect(parsed.confidence).toBe('high')
  })

  it("a while ago + didn't finish reading + article → medium（无内容词）", () => {
    const parsed = parseRecallClue("the article I didn't finish reading a while ago", {
      nowMs: NOW_MS
    })
    expect(parsed.timeRange?.label).toBe('a_while_ago')
    expect(parsed.behaviorHints).toEqual(['half_read'])
    expect(parsed.objectTypes).toEqual(['article'])
    expect(parsed.contentTerms).toEqual([])
    expect(parsed.confidence).toBe('medium')
  })

  it('a few days ago / the other day → recent（含近几天，勿误入 a_while_ago）', () => {
    expect(
      parseRecallClue('the privacy article from a few days ago', { nowMs: NOW_MS }).timeRange?.label
    ).toBe('recent')
    expect(
      parseRecallClue('that poem from the other day', { nowMs: NOW_MS }).timeRange?.label
    ).toBe('recent')
  })

  it('a few months back / last month → month 级标签（勿并入 a_while_ago）', () => {
    expect(
      parseRecallClue('something about public archives i saved a few months back', {
        nowMs: NOW_MS
      }).timeRange?.label
    ).toBe('few_months_ago')
    expect(
      parseRecallClue('an article i saved last month about remote work', {
        nowMs: NOW_MS
      }).timeRange?.label
    ).toBe('last_month')
    expect(
      parseRecallClue('that page from a while back about caching', {
        nowMs: NOW_MS
      }).timeRange?.label
    ).toBe('few_months_ago')
  })

  it('some time ago / a long time ago → 闭集 label + low confidence', () => {
    const whileAgo = parseRecallClue('the excerpts i saved some time ago', { nowMs: NOW_MS })
    expect(whileAgo.timeRange?.label).toBe('a_while_ago')
    expect(whileAgo.timeConfidence).toBe('low')

    const longAgo = parseRecallClue('a bookmark from a long time ago', { nowMs: NOW_MS })
    expect(longAgo.timeRange?.label).toBe('long_ago')
    expect(longAgo.timeConfidence).toBe('low')

    const lastWeek = parseRecallClue('the bookmarks i saved last week', { nowMs: NOW_MS })
    expect(lastWeek.timeRange?.label).toBe('last_week')
    expect(lastWeek.timeConfidence).toBe('high')
  })

  it('left a note + page + deployment → high（弱 page 不撑类型硬门）', () => {
    const parsed = parseRecallClue('yesterday left a note about the deployment page', {
      nowMs: NOW_MS
    })
    expect(parsed.noteHint).toBe(true)
    // 弱「page」仅剥词，不进 objectTypes / typeAnchor（与 LLM grounding 同规）
    expect(parsed.objectTypes).toBeUndefined()
    expect(parsed.typeAnchor).toBeUndefined()
    expect(parsed.contentTerms).toEqual(expect.arrayContaining(['deployment']))
    expect(parsed.confidence).toBe('high')
  })

  it('中文附注+那篇+文章 → noteHint + 概念主题词（非整句残块）', () => {
    const parsed = parseRecallClue('我加了附注的那篇逻辑学文章', { nowMs: NOW_MS })
    expect(parsed.noteHint).toBe(true)
    expect(parsed.objectTypes).toEqual(['article'])
    expect(parsed.contentTerms).toEqual(['逻辑学'])
    expect(parsed.contentTerms.join('')).not.toContain('那篇')
    expect(parsed.contentTerms.join('')).not.toContain('附注')
  })

  it('本机碎词治理：疑问/行为句只留概念，不进为什/会移动/我看过', () => {
    const cases: Array<{ clue: string; expectTerms: string[]; forbid: string[] }> = [
      {
        clue: '晨昏线为什么会移动',
        expectTerms: ['晨昏线'],
        forbid: ['为什', '会移动', '移动', '为什么']
      },
      {
        clue: '我存过晨昏线为什么会移动',
        expectTerms: ['晨昏线'],
        forbid: ['我存过', '为什', '会移动']
      },
      {
        clue: '为什么晨昏线会移动',
        expectTerms: ['晨昏线'],
        forbid: ['为什', '会移动', '晨昏线会移动']
      },
      {
        clue: '我看过的那篇逻辑学文章',
        expectTerms: ['逻辑学'],
        forbid: ['我看过']
      },
      {
        clue: '怎么找晨昏线那篇文章',
        expectTerms: ['晨昏线'],
        forbid: ['找晨昏线', '怎么找']
      }
    ]
    for (const row of cases) {
      const parsed = parseRecallClue(row.clue, { nowMs: NOW_MS })
      expect(parsed.contentTerms, row.clue).toEqual(row.expectTerms)
      for (const bad of row.forbid) {
        expect(parsed.contentTerms.join('|'), `${row.clue} 禁 ${bad}`).not.toContain(bad)
      }
    }
  })

  it('本机碎词治理负例：专名/英文短语完整保留', () => {
    expect(parseRecallClue('晨昏线', { nowMs: NOW_MS }).contentTerms).toEqual(['晨昏线'])
    expect(parseRecallClue('逻辑学', { nowMs: NOW_MS }).contentTerms).toEqual(['逻辑学'])
    expect(parseRecallClue('Intersection Observer', { nowMs: NOW_MS }).contentTerms).toEqual([
      'intersection',
      'observer'
    ])
    expect(parseRecallClue('yellowstone', { nowMs: NOW_MS }).contentTerms).toEqual(['yellowstone'])
  })

  it('website 强表面 → page 类型锚', () => {
    const parsed = parseRecallClue('the website about deployment I saved yesterday', {
      nowMs: NOW_MS
    })
    expect(parsed.objectTypes).toEqual(['page'])
    expect(parsed.typeAnchor).toBe('page')
  })

  it('played on repeat + song + yesterday → medium', () => {
    const parsed = parseRecallClue('the song I played on repeat yesterday', { nowMs: NOW_MS })
    expect(parsed.timeRange?.label).toBe('yesterday')
    expect(parsed.behaviorHints).toEqual(['often_opened'])
    expect(parsed.objectTypes).toEqual(['song'])
    expect(parsed.confidence).toBe('medium')
  })

  it('the article I read last week → medium（时间+类型，read 为 filler）', () => {
    const parsed = parseRecallClue('the article I read last week', { nowMs: NOW_MS })
    expect(parsed.timeRange?.label).toBe('last_week')
    expect(parsed.objectTypes).toEqual(['article'])
    expect(parsed.contentTerms).toEqual([])
    expect(parsed.confidence).toBe('medium')
  })

  it('last week + code → high', () => {
    const parsed = parseRecallClue('last week saved code deployment', { nowMs: NOW_MS })
    expect(parsed.timeRange?.label).toBe('last_week')
    expect(parsed.objectTypes).toEqual(['code'])
    expect(parsed.contentTerms).toEqual(expect.arrayContaining(['deployment']))
    expect(parsed.confidence).toBe('high')
  })

  it('command type → medium', () => {
    const parsed = parseRecallClue('env sync command', { nowMs: NOW_MS })
    expect(parsed.objectTypes).toEqual(['command'])
    expect(parsed.contentTerms).toEqual(expect.arrayContaining(['env', 'sync']))
    expect(parsed.confidence).toBe('medium')
  })

  it('recently + just saved + password → medium', () => {
    const parsed = parseRecallClue('recently just saved password', { nowMs: NOW_MS })
    expect(parsed.timeRange?.label).toBe('recent')
    expect(parsed.objectTypes).toEqual(['password'])
    expect(parsed.behaviorHints).toEqual(['recently_saved'])
    expect(parsed.confidence).toBe('medium')
  })

  it('long ago + poem → medium', () => {
    const parsed = parseRecallClue('long ago a poem', { nowMs: NOW_MS })
    expect(parsed.timeRange?.label).toBe('long_ago')
    expect(parsed.objectTypes).toEqual(['poem'])
    expect(parsed.contentTerms).toEqual([])
    expect(parsed.confidence).toBe('medium')
  })

  it('yesterday + poem about Li Bai (english) → high', () => {
    const parsed = parseRecallClue('yesterday poem about Li Bai', { nowMs: NOW_MS })
    expect(parsed.timeRange?.label).toBe('yesterday')
    expect(parsed.objectTypes).toEqual(['poem'])
    expect(parsed.contentTerms).toEqual(expect.arrayContaining(['li', 'bai']))
    expect(parsed.confidence).toBe('high')
  })

  it('pure keywords → low', () => {
    const parsed = parseRecallClue('Cloudflare Workers', { nowMs: NOW_MS })
    expect(parsed.timeRange).toBeUndefined()
    expect(parsed.objectTypes).toBeUndefined()
    expect(parsed.contentTerms).toEqual(['cloudflare', 'workers'])
    expect(parsed.confidence).toBe('low')
  })

  it('only time anchor (no content terms) → low', () => {
    const parsed = parseRecallClue('yesterday saved that', { nowMs: NOW_MS })
    expect(parsed.timeRange?.label).toBe('yesterday')
    expect(parsed.contentTerms).toEqual([])
    expect(parsed.confidence).toBe('low')
  })

  it('only object type → low', () => {
    const parsed = parseRecallClue('poem', { nowMs: NOW_MS })
    expect(parsed.objectTypes).toEqual(['poem'])
    expect(parsed.contentTerms).toEqual([])
    expect(parsed.confidence).toBe('low')
  })

  it('just saved + article → medium', () => {
    const parsed = parseRecallClue('just saved article', { nowMs: NOW_MS })
    expect(parsed.behaviorHints).toEqual(['recently_saved'])
    expect(parsed.objectTypes).toEqual(['article'])
    expect(parsed.confidence).toBe('medium')
  })

  it('The recently collected bookmark → recent + bookmark，无 collected 内容词', () => {
    const parsed = parseRecallClue('The recently collected bookmark', { nowMs: NOW_MS })
    expect(parsed.timeRange?.label).toBe('recent')
    expect(parsed.objectTypes).toEqual(['bookmark'])
    expect(parsed.behaviorHints).toEqual(['recently_saved'])
    expect(parsed.contentTerms).toEqual([])
    expect(parsed.confidence).toBe('medium')
  })

  it('just saved bookmark / just bookmarked → 无虚词残留', () => {
    for (const clue of ['just saved bookmark', 'just bookmarked']) {
      const parsed = parseRecallClue(clue, { nowMs: NOW_MS })
      expect(parsed.objectTypes).toEqual(['bookmark'])
      expect(parsed.behaviorHints).toEqual(['recently_saved'])
      expect(parsed.contentTerms).toEqual([])
    }
  })

  it('half read + article → medium（兼容旧说法）', () => {
    const parsed = parseRecallClue('half read the article', { nowMs: NOW_MS })
    expect(parsed.behaviorHints).toEqual(['half_read'])
    expect(parsed.objectTypes).toEqual(['article'])
    expect(parsed.confidence).toBe('medium')
  })

  it("didn't finish reading + article → medium", () => {
    const parsed = parseRecallClue("the article I didn't finish reading", { nowMs: NOW_MS })
    expect(parsed.behaviorHints).toEqual(['half_read'])
    expect(parsed.objectTypes).toEqual(['article'])
    expect(parsed.confidence).toBe('medium')
  })

  it('quote type → medium', () => {
    const parsed = parseRecallClue('yesterday the quote', { nowMs: NOW_MS })
    expect(parsed.timeRange?.label).toBe('yesterday')
    expect(parsed.objectTypes).toEqual(['quote'])
    expect(parsed.contentTerms).toEqual([])
    expect(parsed.confidence).toBe('medium')
  })

  it('zero-anchor natural phrase stays low', () => {
    const parsed = parseRecallClue('i feel bored', { nowMs: NOW_MS })
    expect(parsed.timeRange).toBeUndefined()
    expect(parsed.objectTypes).toBeUndefined()
    expect(parsed.noteHint).toBeUndefined()
    expect(parsed.confidence).toBe('low')
    expect(parsed.contentTerms.length).toBeGreaterThan(0)
  })

  it('put a few songs i like → song type detected, still not high', () => {
    const parsed = parseRecallClue('put a few songs i like', { nowMs: NOW_MS })
    expect(parsed.objectTypes).toEqual(['song'])
    expect(parsed.contentTerms).toEqual(expect.arrayContaining(['like']))
    expect(parsed.confidence).toBe('medium')
  })

  it('long phrase detection priority: poetry → poem', () => {
    const parsed = parseRecallClue('poetry about Li Bai', { nowMs: NOW_MS })
    expect(parsed.objectTypes).toEqual(['poem'])
    expect(parsed.contentTerms).toEqual(expect.arrayContaining(['li', 'bai']))
  })

  it('wwii related video → video + wwii', () => {
    const parsed = parseRecallClue('wwii related video', { nowMs: NOW_MS })
    expect(parsed.objectTypes).toEqual(['video'])
    expect(parsed.contentTerms).toEqual(['wwii'])
    expect(parsed.confidence).toBe('medium')
  })

  it('wwii related video → video + wwii', () => {
    const parsed = parseRecallClue('wwii related video', { nowMs: NOW_MS })
    expect(parsed.objectTypes).toEqual(['video'])
    expect(parsed.contentTerms).toEqual(['wwii'])
    expect(parsed.confidence).toBe('medium')
  })

  it('movie synonyms map to video', () => {
    expect(parseRecallClue('the movie I watched yesterday', { nowMs: NOW_MS }).objectTypes).toEqual(
      ['video']
    )
    expect(parseRecallClue('the film I watched yesterday', { nowMs: NOW_MS }).objectTypes).toEqual([
      'video'
    ])
  })

  it('watched / videos 作 filler，检索回退 objectType', () => {
    const parsed = parseRecallClue('The video I watched yesterday', { nowMs: NOW_MS })
    expect(parsed.timeRange?.label).toBe('yesterday')
    expect(parsed.objectTypes).toEqual(['video'])
    expect(parsed.contentTerms).toEqual([])
  })

  it('中文「昨天的诗」→ yesterday + poem', () => {
    const parsed = parseRecallClue('昨天的诗', { nowMs: NOW_MS })
    expect(parsed.timeRange?.label).toBe('yesterday')
    expect(parsed.objectTypes).toContain('poem')
  })

  it('中文「昨天没看完的文章」→ half_read', () => {
    const parsed = parseRecallClue('昨天没看完的文章', { nowMs: NOW_MS })
    expect(parsed.behaviorHints).toContain('half_read')
  })
})

describe('parseRecallClue · 纯中文 how-to/疑问整句切分', () => {
  it.each([
    ['怎么设状态暂停通知', ['状态暂停通知'], '怎么设状态暂停通知'],
    ['黎曼猜想怎么解决', ['黎曼猜想'], '黎曼猜想怎么解决'],
    ['辩证法是诡辩吗', ['辩证法', '诡辩'], '辩证法是诡辩吗'],
    ['怎么写论文中心句', ['论文中心句'], '怎么写论文中心句']
  ] as const)('%s → 主题锚切分，整句不作单一 topic', (clue, expectedTerms, whole) => {
    const parsed = parseRecallClue(clue, { nowMs: NOW_MS })
    expect(parsed.contentTerms).not.toContain(whole)
    expect(parsed.contentTerms).not.toEqual([whole])
    for (const term of expectedTerms) {
      expect(parsed.contentTerms).toContain(term)
    }
  })

  it('对照不回退：逻辑学怎么思考 / 辩证法真的是诡辩吗 / Slack 中英混合', () => {
    const logic = parseRecallClue('逻辑学怎么思考', { nowMs: NOW_MS })
    expect(logic.contentTerms).toContain('逻辑学')
    expect(logic.contentTerms).not.toEqual(['逻辑学怎么思考'])

    const dialectic = parseRecallClue('辩证法真的是诡辩吗', { nowMs: NOW_MS })
    expect(dialectic.contentTerms).toEqual(expect.arrayContaining(['辩证法', '诡辩']))
    expect(dialectic.contentTerms).not.toContain('辩证法真的是诡辩吗')

    const slack = parseRecallClue('Slack怎么设状态暂停通知', { nowMs: NOW_MS })
    expect(slack.contentTerms).toEqual(expect.arrayContaining(['slack', '状态暂停通知']))
    expect(slack.contentTerms).not.toContain('slack怎么设状态暂停通知')
  })

  it('真 vague → 无主题锚（泛词可留 contentTerms 但不撑检索）', () => {
    expect(
      hasRecallTopicAnchor(withRecallTopic(parseRecallClue('那个东西', { nowMs: NOW_MS })))
    ).toBe(false)
    expect(
      hasRecallTopicAnchor(withRecallTopic(parseRecallClue('帮我找找', { nowMs: NOW_MS })))
    ).toBe(false)
  })
})

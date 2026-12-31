/**
 * 批次 recall-correction-typeonly：纠正泄漏 / type-only / 时间锚点 / Q11 判定表。
 * 夹具按冻结金库真实形态（无 code tag；歌曲 QQ 形态；电影标题形态；代码文档 Ant/MDN/Lucide）。
 */

import { describe, expect, it } from 'vitest'

import {
  createBookmarkMemoryItem,
  createTextExcerptMemoryItem
} from '@/core/memory/create-memory-item'
import type { MemoryItem } from '@/core/memory/memory-item'
import {
  applyRulesDialogCorrection,
  extractChineseCorrectionSlots
} from '@/core/recall/dialog-correction'
import { filterMatchesByExcludeObjectTypes } from '@/core/recall/exclude-object-types'
import {
  mergeRecallDialogTurn,
  mergeParsedRecallClues
} from '@/core/recall/merge-recall-dialog-turn'
import {
  memoryItemMatchesObjectType,
  memoryItemMatchesObjectTypeForHardGate,
  recallByKeywordWithParsedClue,
  recallMatchesByConstraintNeighborhood,
  shouldRecallByConstraintNeighborhood
} from '@/core/recall/orchestrate-keyword-recall'
import { parseRecallClue, resolveRelativeTimeRange } from '@/core/recall/parse-recall-clue'
import type { ParsedRecallClue, RecallObjectType } from '@/core/recall/parse-recall-clue-types'
import type { RecallMatch, RecallResult } from '@/core/recall/recall-result'
import { understandRecallClue } from '@/core/recall/understand/understand-recall-clue'

const OWNER = '11111111-1111-4111-8111-111111111111'
const PROFILE = '22222222-2222-4222-8222-222222222222'
/** T3 固定 reference now：2026-12-31 本地晚间（跨年边界）。 */
const NOW_LOCAL_CROSS_YEAR = Date.parse('2026-12-31T15:30:00.000Z')
const NOW_MS = NOW_LOCAL_CROSS_YEAR

function bookmark(input: {
  id: string
  title: string
  url: string
  tags?: string[]
  savedAt?: string
  summary?: string
}): MemoryItem {
  const savedAt = input.savedAt ?? '2026-12-28T10:00:00.000Z'
  const item = createBookmarkMemoryItem({
    ownerId: OWNER,
    sourceLocalProfileId: PROFILE,
    now: () => savedAt,
    payload: { title: input.title, url: input.url },
    ...(input.summary || input.tags
      ? {
          clues: {
            ...(input.summary ? { summary: input.summary } : {}),
            ...(input.tags ? { tags: input.tags } : {})
          }
        }
      : {})
  })
  item.id = input.id
  if (input.tags) {
    item.clues.tags = [...new Set([...input.tags, 'bookmark'])]
  }
  if (input.summary) {
    item.clues.summary = input.summary
  }
  return item
}

function excerpt(input: {
  id: string
  title: string
  text: string
  url?: string
  savedAt?: string
  tags?: string[]
}): MemoryItem {
  const savedAt = input.savedAt ?? '2026-12-28T10:00:00.000Z'
  const item = createTextExcerptMemoryItem({
    ownerId: OWNER,
    sourceLocalProfileId: PROFILE,
    now: () => savedAt,
    payload: {
      title: input.title,
      selectedText: input.text,
      sourceUrl: input.url ?? 'https://zoom.us/rec/share/demo',
      pageTitle: input.title
    },
    clues: {
      title: input.title,
      ...(input.tags ? { tags: input.tags } : {})
    }
  })
  item.id = input.id
  return item
}

/** 冻结金库形态夹具（无 code tag）。 */
function frozenVaultCorpus(): {
  songs: MemoryItem[]
  movies: MemoryItem[]
  pages: MemoryItem[]
  codeDocs: MemoryItem[]
  highlights: MemoryItem[]
  articles: MemoryItem[]
  all: MemoryItem[]
} {
  const songs = [
    bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaa001',
      title: '晴天 - 周杰伦',
      url: 'https://y.qq.com/n/ryqq/songDetail/001qingtian',
      tags: ['song'],
      savedAt: '2026-12-28T09:00:00.000Z'
    }),
    bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaa002',
      title: '稻香 - 周杰伦',
      url: 'https://y.qq.com/n/ryqq/songDetail/002daoxiang',
      tags: ['song'],
      savedAt: '2026-12-27T09:00:00.000Z'
    }),
    bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaa003',
      title: '夜曲 - 周杰伦',
      url: 'https://y.qq.com/n/ryqq/songDetail/003yequ',
      tags: ['song'],
      savedAt: '2026-12-26T09:00:00.000Z'
    }),
    bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaa004',
      title: '七里香 - 周杰伦',
      url: 'https://y.qq.com/n/ryqq/songDetail/004qilixiang',
      tags: ['song'],
      savedAt: '2026-12-25T09:00:00.000Z'
    }),
    bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaa005',
      title: '青花瓷 - 周杰伦',
      url: 'https://y.qq.com/n/ryqq/songDetail/005qinghuaci',
      tags: ['song'],
      savedAt: '2026-12-24T09:00:00.000Z'
    })
  ]
  const movies = [
    bookmark({
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbb001',
      title: '神奇四侠 电影',
      url: 'https://stream.example.org/v_fantastic4',
      tags: ['video'],
      savedAt: '2026-12-28T12:00:00.000Z'
    }),
    bookmark({
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbb002',
      title: '复仇者联盟4 终局之战 电影',
      url: 'https://stream.example.org/v_endgame',
      tags: ['video'],
      savedAt: '2026-12-27T12:00:00.000Z'
    })
  ]
  const pages = [
    bookmark({
      id: 'cccccccc-cccc-4ccc-8ccc-ccccccccc001',
      title: 'Example Domain',
      url: 'https://example.com/',
      tags: ['page'],
      savedAt: '2026-12-29T10:00:00.000Z'
    }),
    bookmark({
      id: 'cccccccc-cccc-4ccc-8ccc-ccccccccc002',
      title: 'Cat - Wikipedia',
      url: 'https://en.wikipedia.org/wiki/Cat',
      tags: ['page'],
      savedAt: '2026-12-28T10:00:00.000Z'
    })
  ]
  // 故意无 code tag——禁止夹具造金库不存在的 tag 冒充召回
  const codeDocs = [
    bookmark({
      id: 'dddddddd-dddd-4ddd-8ddd-ddddddddd001',
      title: 'Ant Design - Components - Button',
      url: 'https://ant.design/components/button',
      tags: ['article'],
      summary: 'Button component API reference for Ant Design',
      savedAt: '2026-12-29T11:00:00.000Z'
    }),
    bookmark({
      id: 'dddddddd-dddd-4ddd-8ddd-ddddddddd002',
      title: 'MDN Web Docs - Intersection Observer API',
      url: 'https://developer.mozilla.org/en-US/docs/Web/API/Intersection_Observer_API',
      tags: ['article'],
      summary: 'API documentation for Intersection Observer',
      savedAt: '2026-12-28T11:00:00.000Z'
    }),
    bookmark({
      id: 'dddddddd-dddd-4ddd-8ddd-ddddddddd003',
      title: 'Lucide Icons - Component reference',
      url: 'https://lucide.dev/icons/',
      tags: ['article'],
      summary: 'Icon components documentation',
      savedAt: '2026-12-27T11:00:00.000Z'
    })
  ]
  const highlights = [
    excerpt({
      id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeee001',
      title: 'Zoom cloud recording note',
      text: 'We discussed the cloud recording settings for the team standup meeting.',
      url: 'https://zoom.us/rec/share/demo-cloud',
      savedAt: '2026-12-28T14:00:00.000Z',
      tags: ['quote']
    }),
    excerpt({
      id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeee002',
      title: 'React concurrent note',
      text: 'React concurrent rendering notes from the highlight.',
      url: 'https://react.dev/learn',
      savedAt: '2026-12-20T14:00:00.000Z',
      tags: ['quote']
    })
  ]
  const articles = [
    bookmark({
      id: 'ffffffff-ffff-4fff-8fff-fffffffff001',
      title: 'How glaciers form — long essay',
      url: 'https://example.org/articles/glacier',
      tags: ['article'],
      savedAt: '2026-12-15T10:00:00.000Z'
    })
  ]
  return {
    songs,
    movies,
    pages,
    codeDocs,
    highlights,
    articles,
    all: [...songs, ...movies, ...pages, ...codeDocs, ...highlights, ...articles]
  }
}

function rankedPool(result: RecallResult): RecallMatch[] {
  return [...(result.topPick ? [result.topPick] : []), ...result.alsoPossible]
}

function rankedTitles(result: RecallResult): string[] {
  return rankedPool(result).map(
    match =>
      match.item.clues.title?.trim() ||
      String((match.item.payload as { title?: string }).title ?? '')
  )
}

function mergeTurn(
  accumulated: ParsedRecallClue | null,
  utterance: string,
  priorUtterances: string[] = [],
  priorConditions?: ReturnType<typeof mergeRecallDialogTurn>['conditions']
): ReturnType<typeof mergeRecallDialogTurn> {
  const currentParsed = applyRulesDialogCorrection(
    utterance,
    parseRecallClue(utterance, { nowMs: NOW_MS }),
    accumulated
  )
  return mergeRecallDialogTurn({
    accumulated,
    currentParsed,
    priorUserUtterances: priorUtterances,
    currentUtterance: utterance,
    ...(priorConditions ? { priorConditions } : {}),
    nowMs: NOW_MS
  })
}

describe('recall-correction-typeonly · Q11 判定表', () => {
  const vault = frozenVaultCorpus()

  it('★A1 资产类型纠正+内容保留：歌→电影，歌曲零出现、电影出现、时间槽保留', () => {
    const turn1 = mergeTurn(null, '前几天听过的歌')
    expect(turn1.merged.objectTypes).toEqual(expect.arrayContaining(['song']))
    expect(turn1.merged.timeRange?.label).toBe('recent')
    const timeFrom = turn1.merged.timeRange?.from
    const timeTo = turn1.merged.timeRange?.to

    const turn2 = mergeTurn(
      turn1.merged,
      '记错了，不是歌，是看的电影',
      ['前几天听过的歌'],
      turn1.conditions
    )
    expect(turn2.merged.excludeObjectTypes).toEqual(expect.arrayContaining(['song']))
    expect(turn2.merged.objectTypes).toEqual(expect.arrayContaining(['video']))
    expect(turn2.merged.objectTypes ?? []).not.toContain('song')
    expect(turn2.merged.timeRange?.from).toBe(timeFrom)
    expect(turn2.merged.timeRange?.to).toBe(timeTo)

    const result = recallByKeywordWithParsedClue(vault.all, '记错了，不是歌，是看的电影', {
      nowMs: NOW_MS,
      parsed: turn2.merged
    })
    const pool = rankedPool(result)
    expect(pool.length).toBeGreaterThan(0)
    expect(pool.every(match => !memoryItemMatchesObjectType(match.item, 'song'))).toBe(true)
    expect(pool.some(match => memoryItemMatchesObjectType(match.item, 'video'))).toBe(true)
    expect(
      rankedTitles(result).some(title => title.includes('神奇四侠') || title.includes('复仇者'))
    ).toBe(true)
  })

  it('★A2 条目否定不升级：不是这部/不是这个 不产整类 exclude', () => {
    const prior = mergeTurn(null, '前几天听过的歌').merged
    for (const utterance of ['不是这部', '不是这个', '不是这首']) {
      const corrected = applyRulesDialogCorrection(
        utterance,
        parseRecallClue(utterance, { nowMs: NOW_MS }),
        prior
      )
      expect(corrected.excludeObjectTypes ?? []).not.toContain('song')
      const merged = mergeParsedRecallClues(prior, corrected, `${prior.raw} ${utterance}`)
      expect(merged.excludeObjectTypes ?? []).not.toContain('song')
      expect(merged.objectTypes).toEqual(expect.arrayContaining(['song']))
    }
  })

  it('A3 体裁换值：教程→评测走内容纠正，不产 type exclude', () => {
    const turn1 = mergeTurn(null, '找教程')
    const turn2 = mergeTurn(turn1.merged, '不是教程是评测', ['找教程'], turn1.conditions)
    expect(turn2.merged.excludeObjectTypes ?? []).toEqual([])
    expect((turn2.merged.excludeContentTerms ?? []).map(t => t.toLowerCase())).toEqual(
      expect.arrayContaining(['教程'])
    )
    expect(turn2.merged.contentTerms.map(t => t.toLowerCase())).toEqual(
      expect.arrayContaining(['评测'])
    )
  })

  it('A4 划重点载体：我划的重点出 text_excerpt；不是书签是划重点 书签零出现', () => {
    const parsed = parseRecallClue('我划的重点', { nowMs: NOW_MS })
    expect(parsed.objectTypes).toEqual(expect.arrayContaining(['quote']))
    expect(parsed.contentTerms).toEqual([])
    expect(shouldRecallByConstraintNeighborhood(parsed)).toBe(true)

    const highlightResult = recallByKeywordWithParsedClue(vault.all, '我划的重点', {
      nowMs: NOW_MS,
      parsed
    })
    const highlightPool = rankedPool(highlightResult)
    expect(highlightPool.length).toBeGreaterThan(0)
    expect(highlightPool.every(match => match.item.type === 'text_excerpt')).toBe(true)

    const turn1 = mergeTurn(null, '我存的书签')
    const turn2 = mergeTurn(turn1.merged, '不是书签是划重点', ['我存的书签'], turn1.conditions)
    expect(turn2.merged.excludeObjectTypes).toEqual(expect.arrayContaining(['bookmark']))
    expect(turn2.merged.objectTypes).toEqual(expect.arrayContaining(['quote']))
    const switched = recallByKeywordWithParsedClue(vault.all, '不是书签是划重点', {
      nowMs: NOW_MS,
      parsed: turn2.merged
    })
    const switchedPool = rankedPool(switched)
    expect(switchedPool.length).toBeGreaterThan(0)
    expect(switchedPool.every(match => match.item.type !== 'bookmark')).toBe(true)
    expect(switchedPool.every(match => match.item.type === 'text_excerpt')).toBe(true)
  })

  it('★B1 残留跨轮：纠正后再追问无类型词，旧 song 不得复活', () => {
    const turn1 = mergeTurn(null, '前几天听过的歌')
    const turn2 = mergeTurn(
      turn1.merged,
      '记错了，不是歌，是看的电影',
      ['前几天听过的歌'],
      turn1.conditions
    )
    const turn3 = mergeTurn(
      turn2.merged,
      '再多给几个',
      ['前几天听过的歌', '记错了，不是歌，是看的电影'],
      turn2.conditions
    )
    expect(turn3.merged.excludeObjectTypes).toEqual(expect.arrayContaining(['song']))
    expect(turn3.merged.objectTypes ?? []).not.toContain('song')
    expect(turn3.merged.objectTypes).toEqual(expect.arrayContaining(['video']))

    const result = recallByKeywordWithParsedClue(vault.all, '再多给几个', {
      nowMs: NOW_MS,
      parsed: turn3.merged
    })
    const pool = rankedPool(result)
    expect(pool.every(match => !memoryItemMatchesObjectType(match.item, 'song'))).toBe(true)
  })

  it('B2 type 改回：song→video 后再还是歌吧，song 恢复、video exclude 解除', () => {
    const turn1 = mergeTurn(null, '前几天听过的歌')
    const turn2 = mergeTurn(
      turn1.merged,
      '记错了，不是歌，是看的电影',
      ['前几天听过的歌'],
      turn1.conditions
    )
    const turn3 = mergeTurn(
      turn2.merged,
      '还是歌吧',
      ['前几天听过的歌', '记错了，不是歌，是看的电影'],
      turn2.conditions
    )
    expect(turn3.merged.objectTypes).toEqual(expect.arrayContaining(['song']))
    expect(turn3.merged.excludeObjectTypes ?? []).not.toContain('song')
    expect(turn3.merged.excludeObjectTypes).toEqual(expect.arrayContaining(['video']))
    expect(turn3.merged.objectTypes ?? []).not.toContain('video')
  })

  it('B3 对冲式类型纠正：好像不是歌可能是电影 → song 降软不硬 exclude', () => {
    const turn1 = mergeTurn(null, '前几天听过的歌')
    const turn2 = mergeTurn(
      turn1.merged,
      '好像不是歌，可能是电影',
      ['前几天听过的歌'],
      turn1.conditions
    )
    expect(turn2.merged.excludeObjectTypes ?? []).not.toContain('song')
    expect(turn2.merged.objectTypes).toEqual(expect.arrayContaining(['video']))
    expect(turn2.merged.certainty?.objectTypes?.video).toBe('hedge')
  })

  it('★C1 type-only 有货不空：网页/重点/代码类无内容词出卡', () => {
    for (const clue of [
      '我存的网页',
      '存过的页面',
      '我划的重点',
      '前几天看的代码',
      '我存的代码文档',
      'code docs I saved'
    ]) {
      const parsed = parseRecallClue(clue, { nowMs: NOW_MS })
      expect(
        shouldRecallByConstraintNeighborhood(parsed) || (parsed.objectTypes?.length ?? 0) > 0
      ).toBe(true)
      const result = recallByKeywordWithParsedClue(vault.all, clue, { nowMs: NOW_MS, parsed })
      expect(rankedPool(result).length, clue).toBeGreaterThan(0)
    }
  })

  it('C2 type+time 放宽：昨天划的重点 窗内无货时 soft reopen 明示不静默空', () => {
    const onlyOldHighlight = excerpt({
      id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeee099',
      title: 'Old highlight far away',
      text: 'Ancient note outside yesterday window',
      savedAt: '2026-10-01T10:00:00.000Z'
    })
    // recent=low 不硬筛；昨天=high 才触发 soft reopen
    const clue = '昨天划的重点'
    const parsed = parseRecallClue(clue, { nowMs: NOW_MS })
    expect(parsed.timeConfidence).toBe('high')
    const result = recallByKeywordWithParsedClue([onlyOldHighlight], clue, {
      nowMs: NOW_MS,
      parsed
    })
    // soft reopen 后窗外有货应出卡；parsed 降为 low；禁止静默 missing_topic / 冒充窗内
    expect(result.emptyKind).not.toBe('missing_topic')
    expect(result.parsed?.timeConfidence).toBe('low')
    expect(rankedPool(result).length).toBeGreaterThan(0)
    expect(rankedPool(result).every(m => m.item.id === onlyOldHighlight.id)).toBe(true)
    expect(rankedPool(result).some(m => m.evidence?.time?.relaxed === true)).toBe(true)
  })

  it('C3 type-only 无货诚实空：我存的诗', () => {
    const parsed = parseRecallClue('我存的诗', { nowMs: NOW_MS })
    const result = recallByKeywordWithParsedClue(vault.all, '我存的诗', {
      nowMs: NOW_MS,
      parsed
    })
    expect(result.outcome).toBe('no_match')
    expect(result.emptyKind).toBe('constrained_none')
    expect(rankedPool(result)).toEqual([])
  })

  it('C4 type-only 后续收窄：我划的重点 → 里面讲 React 的，载体继承+内容收窄', () => {
    const turn1 = mergeTurn(null, '我划的重点')
    expect(turn1.merged.objectTypes).toEqual(expect.arrayContaining(['quote']))
    const turn2 = mergeTurn(turn1.merged, '里面讲 React 的', ['我划的重点'], turn1.conditions)
    expect(turn2.merged.objectTypes).toEqual(expect.arrayContaining(['quote']))
    expect(turn2.merged.contentTerms.map(t => t.toLowerCase())).toEqual(
      expect.arrayContaining(['react'])
    )
  })

  it('★D1 纠正到不存在类型不回退（中）：不是歌是播客 → 诚实空，歌曲零出现', () => {
    const turn1 = mergeTurn(null, '前几天听过的歌')
    const turn2 = mergeTurn(turn1.merged, '不是歌是播客', ['前几天听过的歌'], turn1.conditions)
    expect(turn2.merged.excludeObjectTypes).toEqual(expect.arrayContaining(['song']))
    expect(turn2.merged.objectTypes ?? []).not.toContain('song')
    const result = recallByKeywordWithParsedClue(vault.all, '不是歌是播客', {
      nowMs: NOW_MS,
      parsed: turn2.merged
    })
    const pool = rankedPool(result)
    expect(pool.every(match => !memoryItemMatchesObjectType(match.item, 'song'))).toBe(true)
    // 库无播客：不得回退 song 凑结果
    expect(pool.every(match => !vault.songs.some(song => song.id === match.item.id))).toBe(true)
  })

  it('D2 同 D1 英文：not songs but podcasts', () => {
    const turn1 = mergeTurn(null, 'songs I listened to a few days ago')
    const turn2 = mergeTurn(
      turn1.merged,
      'not songs but podcasts',
      ['songs I listened to a few days ago'],
      turn1.conditions
    )
    expect(turn2.merged.excludeObjectTypes).toEqual(expect.arrayContaining(['song']))
    expect(turn2.merged.objectTypes ?? []).not.toContain('song')
    const result = recallByKeywordWithParsedClue(vault.all, 'not songs but podcasts', {
      nowMs: NOW_MS,
      parsed: turn2.merged
    })
    expect(
      rankedPool(result).every(match => !memoryItemMatchesObjectType(match.item, 'song'))
    ).toBe(true)
  })
})

describe('recall-correction-typeonly · I1 LLM 成功路径确定性纠正', () => {
  it('LLM 提案不含 exclude 时，understand 成功路径仍落地 exclude+新类型', async () => {
    const prior = parseRecallClue('前几天听过的歌', { nowMs: NOW_MS })
    // mock：故意漏 exclude、甚至仍带 song
    const complete = async () =>
      JSON.stringify({
        intent: 'recall',
        timeLabel: 'recent',
        objectTypes: ['song'],
        contentTerms: [],
        excludeObjectTypes: [],
        excludeContentTerms: []
      })
    const understood = await understandRecallClue('记错了，不是歌，是看的电影', {
      nowMs: NOW_MS,
      complete,
      forceMode: 'semantic',
      skipNoiseGateway: true,
      accumulated: prior
    })
    expect(understood.source).toBe('llm')
    expect(understood.parsed.excludeObjectTypes).toEqual(expect.arrayContaining(['song']))
    expect(understood.parsed.objectTypes).toEqual(expect.arrayContaining(['video']))
    expect(understood.parsed.objectTypes ?? []).not.toContain('song')
  })
})

describe('recall-correction-typeonly · I2 排除出口', () => {
  it('约束邻域交付也硬滤 excludeObjectTypes（单一收口不漏）', () => {
    const vault = frozenVaultCorpus()
    const parsed: ParsedRecallClue = {
      raw: '再多给几个',
      contentTerms: [],
      confidence: 'medium',
      objectTypes: ['video'],
      typeAnchor: 'video',
      excludeObjectTypes: ['song'],
      timeRange: resolveRelativeTimeRange('recent', NOW_MS)
    }
    expect(shouldRecallByConstraintNeighborhood(parsed)).toBe(true)
    const neighborhood = recallMatchesByConstraintNeighborhood(vault.all, parsed, NOW_MS)
    const filtered = filterMatchesByExcludeObjectTypes(
      neighborhood,
      parsed.excludeObjectTypes,
      memoryItemMatchesObjectType
    )
    // 收口后：neighborhood 本身或交付路径必须已无 song
    const delivered = recallByKeywordWithParsedClue(vault.all, parsed.raw, {
      nowMs: NOW_MS,
      parsed
    })
    expect(rankedPool(delivered).every(m => !memoryItemMatchesObjectType(m.item, 'song'))).toBe(
      true
    )
    expect(filtered.every(m => !memoryItemMatchesObjectType(m.item, 'song'))).toBe(true)
  })
})

describe('recall-correction-typeonly · I3/I4 载体与 code 文档形态', () => {
  it('page/quote 按 item.type 载体判定；code 靠文档形态信号且无 code tag', () => {
    const vault = frozenVaultCorpus()
    const bareBookmark = bookmark({
      id: 'cccccccc-cccc-4ccc-8ccc-ccccccccc099',
      title: 'Plain bookmark page',
      url: 'https://example.org/plain',
      tags: [],
      savedAt: '2026-12-29T08:00:00.000Z'
    })
    expect(memoryItemMatchesObjectType(bareBookmark, 'page')).toBe(true)
    expect(memoryItemMatchesObjectType(bareBookmark, 'bookmark')).toBe(true)
    expect(memoryItemMatchesObjectType(vault.highlights[0]!, 'quote')).toBe(true)
    expect(vault.highlights[0]!.type).toBe('text_excerpt')

    for (const doc of vault.codeDocs) {
      expect(doc.clues.tags.includes('code')).toBe(false)
      expect(memoryItemMatchesObjectType(doc, 'code')).toBe(true)
      expect(memoryItemMatchesObjectTypeForHardGate(doc, 'code')).toBe(true)
    }
    // 反事实：普通文章/书签不得因 article 载体兜底冒充 code
    expect(memoryItemMatchesObjectTypeForHardGate(vault.articles[0]!, 'code')).toBe(false)
    expect(memoryItemMatchesObjectTypeForHardGate(vault.pages[0]!, 'code')).toBe(false)
  })

  it('负例：不要视频/别给我歌仍排除；song 硬门不回退 Lyria；article 不被 code 放宽污染', () => {
    const vault = frozenVaultCorpus()
    const lyria = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaa099',
      title: 'Lyria music generation tool',
      url: 'https://deepmind.google/technologies/lyria/',
      tags: ['page'],
      summary: 'Generate music with Lyria'
    })
    expect(memoryItemMatchesObjectType(lyria, 'song')).toBe(false)

    const noVideo = parseRecallClue('不要视频', { nowMs: NOW_MS })
    expect(noVideo.excludeObjectTypes).toEqual(expect.arrayContaining(['video']))
    const noSong = parseRecallClue('别给我歌', { nowMs: NOW_MS })
    expect(noSong.excludeObjectTypes).toEqual(expect.arrayContaining(['song']))

    const codeParsed = parseRecallClue('我存的代码文档', { nowMs: NOW_MS })
    const codeResult = recallByKeywordWithParsedClue(
      [...vault.codeDocs, ...vault.articles, ...vault.pages],
      '我存的代码文档',
      { nowMs: NOW_MS, parsed: codeParsed }
    )
    const pool = rankedPool(codeResult)
    expect(pool.some(m => m.item.id === vault.articles[0]!.id)).toBe(false)
    expect(pool.every(m => memoryItemMatchesObjectTypeForHardGate(m.item, 'code'))).toBe(true)
  })
})

describe('recall-correction-typeonly · T1/T2/T3 时间锚点', () => {
  it('T1 跨年不漂移：同 label 后续轮次保留首次绝对区间', () => {
    const turn1Now = Date.parse('2026-12-31T15:30:00.000Z')
    const turn1 = parseRecallClue('前几天听过的歌', { nowMs: turn1Now })
    const from1 = turn1.timeRange!.from
    const to1 = turn1.timeRange!.to

    const laterNow = Date.parse('2027-01-02T15:30:00.000Z')
    const turn2Raw = parseRecallClue('再多给几个', { nowMs: laterNow })
    // 本轮无新时间词；合并须保留 turn1 绝对窗，不得用 laterNow 重解析 recent
    const merged = mergeParsedRecallClues(turn1, turn2Raw, `${turn1.raw} 再多给几个`)
    expect(merged.timeRange?.from).toBe(from1)
    expect(merged.timeRange?.to).toBe(to1)

    // 若本轮 LLM 重吐同一 label 且用新 now 解析，merge 仍应钉死首次绝对区间
    const reResolved = {
      ...turn2Raw,
      timeRange: resolveRelativeTimeRange('recent', laterNow),
      timeConfidence: turn1.timeConfidence
    }
    const mergedKeep = mergeParsedRecallClues(turn1, reResolved, `${turn1.raw} 再多给几个`)
    expect(mergedKeep.timeRange?.from).toBe(from1)
    expect(mergedKeep.timeRange?.to).toBe(to1)
  })

  it('T2 日界用本地时区：本地晚间 UTC 已次日时，today 落本地日', () => {
    // 固定：本地 = UTC+8 时，2026-12-31 23:30 本地 = 2026-12-31T15:30:00.000Z
    // UTC 日界会把该时刻算成 12-31 UTC；若错误用次日 UTC 则窗偏一天
    const localEveningAsUtc = Date.parse('2026-12-31T15:30:00.000Z')
    const range = resolveRelativeTimeRange('today', localEveningAsUtc, {
      timeZone: 'Asia/Shanghai'
    })
    // Asia/Shanghai 当日 00:00 = 2026-12-30T16:00:00.000Z
    expect(range.from).toBe('2026-12-30T16:00:00.000Z')
    expect(range.label).toBe('today')
    // 对照：纯 UTC 日界会得到 2026-12-31T00:00:00.000Z——本地口径不得等于错误 UTC 次日
    const utcRange = resolveRelativeTimeRange('today', localEveningAsUtc, { timeZone: 'UTC' })
    expect(range.from).not.toBe(
      new Date(
        Date.UTC(
          new Date(localEveningAsUtc).getUTCFullYear(),
          new Date(localEveningAsUtc).getUTCMonth(),
          new Date(localEveningAsUtc).getUTCDate() + 1
        )
      ).toISOString()
    )
    expect(typeof utcRange.from).toBe('string')
  })

  it('T3 reference now 全链贯通：注入 nowMs 不被 Date.now 覆盖', () => {
    const fixed = Date.parse('2026-12-31T15:30:00.000Z')
    const parsed = parseRecallClue('前几天听过的歌', { nowMs: fixed })
    expect(parsed.timeRange?.to).toBe(new Date(fixed).toISOString())
    const merged = mergeRecallDialogTurn({
      accumulated: null,
      currentParsed: parsed,
      priorUserUtterances: [],
      currentUtterance: '前几天听过的歌',
      nowMs: fixed
    })
    expect(merged.merged.timeRange?.to).toBe(parsed.timeRange?.to)
    const vault = frozenVaultCorpus()
    const result = recallByKeywordWithParsedClue(vault.songs, '前几天听过的歌', {
      nowMs: fixed,
      parsed: merged.merged
    })
    expect(result.parsed?.timeRange?.to ?? merged.merged.timeRange?.to).toBe(
      new Date(fixed).toISOString()
    )
  })
})

describe('recall-correction-typeonly · 纠正槽抽取', () => {
  it('类型词 不是X是Y 产出 exclude/objectTypes；条目指示词不升级', () => {
    const typeSlots = extractChineseCorrectionSlots('不是歌是电影')
    expect(typeSlots.mode).toBe('not_x_is_y')
    expect(typeSlots.excludeObjectTypes).toEqual(
      expect.arrayContaining(['song' as RecallObjectType])
    )
    expect(typeSlots.objectTypes).toEqual(expect.arrayContaining(['video' as RecallObjectType]))

    const itemSlots = extractChineseCorrectionSlots('不是这部')
    expect(itemSlots.excludeObjectTypes ?? []).toEqual([])
    expect(itemSlots.mode === null || (itemSlots.excludeObjectTypes ?? []).length === 0).toBe(true)
  })
})

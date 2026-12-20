import { describe, expect, it } from 'vitest'

import {
  createBookmarkMemoryItem,
  createTextExcerptMemoryItem
} from '@/core/memory/create-memory-item'
import {
  extractDocumentIndexTokens,
  filterItemsByPostingLookup,
  pickPostingLookupTokens,
  sameTokenSet,
  unionPostingItemIds,
  selectPostingCandidateIds,
  diffTokenSets
} from '@/core/recall/extract-document-index-tokens'

const ownerId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const sourceLocalProfileId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

describe('extract-document-index-tokens', () => {
  it('摘录正文产生可查 token，且查询侧能对上', () => {
    const item = createTextExcerptMemoryItem({
      ownerId,
      sourceLocalProfileId,
      payload: {
        selectedText: 'empty-state tiers inside the retention analysis framework',
        sourceUrl: 'https://example.com/retention',
        pageTitle: 'Weekly notes',
        domain: 'example.com'
      }
    })
    const docTokens = new Set(extractDocumentIndexTokens(item))
    expect(docTokens.has('retention') || [...docTokens].some(t => t.includes('retention'))).toBe(
      true
    )
    const queryTokens = pickPostingLookupTokens('empty-state tiers')
    expect(queryTokens.length).toBeGreaterThan(0)
    expect(queryTokens.some(token => docTokens.has(token))).toBe(true)
  })

  it('软删条目不产出 token', () => {
    const item = createBookmarkMemoryItem({
      ownerId,
      sourceLocalProfileId,
      payload: {
        title: 'Cloudflare Workers',
        url: 'https://developers.cloudflare.com/workers/',
        domain: 'developers.cloudflare.com'
      }
    })
    const deleted = { ...item, deletedAt: '2026-08-11T00:00:00.000Z' }
    expect(extractDocumentIndexTokens(deleted)).toEqual([])
  })

  it('文档 token 含形态缩写 js；查询 js 直接查 posting（无别名扩写）', () => {
    const item = createBookmarkMemoryItem({
      ownerId,
      sourceLocalProfileId,
      payload: {
        title: '现代 JavaScript 教程',
        url: 'https://zh.javascript.info/',
        domain: 'zh.javascript.info'
      }
    })
    const tokens = new Set(extractDocumentIndexTokens(item))
    expect(tokens.has('javascript')).toBe(true)
    expect(tokens.has('js')).toBe(true)
    expect(pickPostingLookupTokens('js')).toEqual(['js'])
    expect(pickPostingLookupTokens('js').some(token => tokens.has(token))).toBe(true)
  })

  it('多词标题 React Native 写入 rn', () => {
    const item = createBookmarkMemoryItem({
      ownerId,
      sourceLocalProfileId,
      payload: {
        title: 'React Native docs',
        url: 'https://reactnative.dev/',
        domain: 'reactnative.dev'
      }
    })
    expect(extractDocumentIndexTokens(item)).toEqual(
      expect.arrayContaining(['rn', 'react', 'native'])
    )
  })

  it('长正文下 excerptTitle 标题词不被 400 上限饿死', () => {
    const longBody = Array.from({ length: 200 }, (_, i) => `fillerword${i}`).join(' ')
    const item = createTextExcerptMemoryItem({
      ownerId,
      sourceLocalProfileId,
      payload: {
        selectedText: longBody,
        pageTitle: '',
        sourceLabel: 'notes'
      },
      clues: {
        title: 'UniquePropositionMarker ultrasound imaging',
        titleSource: 'llm'
      },
      captureEntry: 'manual'
    })
    const tokens = new Set(extractDocumentIndexTokens(item))
    expect(tokens.has('uniquepropositionmarker') || tokens.has('ultrasound')).toBe(true)
    expect(tokens.size).toBeLessThanOrEqual(400)
  })

  it('unionPostingItemIds 保序去重', () => {
    expect(unionPostingItemIds([['a', 'b'], ['b', 'c'], ['a']])).toEqual(['a', 'b', 'c'])
  })

  it('selectPostingCandidateIds 超 cap 时优先稀有 posting 命中', () => {
    const common = Array.from({ length: 20 }, (_, index) => `common-${index}`)
    const rare = ['rare-hit', 'rare-other']
    // 若按 common 先 FIFO 截断，rare-hit 会被挤掉；稀有度加权应保留
    const selected = selectPostingCandidateIds([common, rare], 5)
    expect(selected).toContain('rare-hit')
    expect(selected).toContain('rare-other')
    expect(selected.length).toBe(5)
  })

  it('selectPostingCandidateIds 未超 cap 返回全量', () => {
    expect(selectPostingCandidateIds([['a'], ['b', 'a']], 10).sort()).toEqual(['a', 'b'])
  })

  it('sameTokenSet 忽略顺序', () => {
    expect(sameTokenSet(['a', 'b'], ['b', 'a'])).toBe(true)
    expect(sameTokenSet(['a'], ['a', 'b'])).toBe(false)
  })

  it('diffTokenSets 计算增删', () => {
    expect(diffTokenSets(['a', 'b'], ['b', 'c'])).toEqual({
      added: ['c'],
      removed: ['a']
    })
  })

  /**
   * AG-OPT-03 Batch 2：覆盖窗 600 + 全程滑窗；原 120 字后 24 字块中部 2-gram 须入索引。
   * 构造：120 填充 + 24 字块，中部「庚辛」既非块首也非块尾。
   */
  it('CJK 块内中部 2-gram 写入倒排（不再仅首尾）', () => {
    const prefix = '甲'.repeat(120)
    // 24 字块：首「一二」尾「寅卯」；中部「庚辛」既非首尾（旧 tokenize 24 块只会留首尾 2-gram）
    const block = '一二三四五六七八九十甲乙丙丁戊己庚辛壬癸子丑寅卯'
    const blockChars = Array.from(block)
    expect(blockChars).toHaveLength(24)
    expect(blockChars.slice(0, 2).join('')).toBe('一二')
    expect(blockChars.slice(-2).join('')).toBe('寅卯')
    expect(blockChars.slice(16, 18).join('')).toBe('庚辛')

    const item = createTextExcerptMemoryItem({
      ownerId,
      sourceLocalProfileId,
      payload: {
        selectedText: `${prefix}${block}`,
        sourceUrl: 'https://example.com/mid-block-bigram',
        pageTitle: 'mid block'
      }
    })
    const docTokens = new Set(extractDocumentIndexTokens(item))
    expect(docTokens.has('庚辛')).toBe(true)
  })

  it('长无空格 CJK 查询段：中部 2-gram 可查 posting', () => {
    const segment = '一二三四五六七八九十'
    const item = createTextExcerptMemoryItem({
      ownerId,
      sourceLocalProfileId,
      payload: {
        selectedText: `前言${segment}后记`,
        sourceUrl: 'https://example.com/long-cjk-query',
        pageTitle: 'long query'
      }
    })
    const docTokens = new Set(extractDocumentIndexTokens(item))
    const queryTokens = pickPostingLookupTokens(segment)
    expect(queryTokens).toContain('四五')
    expect(docTokens.has('四五')).toBe(true)
    expect(queryTokens.some(token => docTokens.has(token))).toBe(true)
  })

  it('400 token 上限下 title/note 不被长摘录饿死', () => {
    // 海量互异拉丁词塞满摘录；title/note 带独特标记词
    const fillerWords = Array.from({ length: 800 }, (_, index) => `fillword${index}`).join(' ')
    const item = createBookmarkMemoryItem({
      ownerId,
      sourceLocalProfileId,
      payload: {
        title: 'UniqueTitleMarkerXYZ',
        url: 'https://example.com/quota-starve',
        domain: 'example.com'
      },
      clues: {
        textExcerpt: fillerWords,
        summary: fillerWords,
        note: 'UniqueNoteMarkerABC'
      }
    })
    const tokens = extractDocumentIndexTokens(item)
    expect(tokens.length).toBeLessThanOrEqual(400)
    expect(tokens).toContain('uniquetitlemarkerxyz')
    expect(tokens).toContain('uniquenotemarkerabc')
  })

  it('filterItemsByPostingLookup：类型桥接词可入池且不靠精排多词覆盖', () => {
    const bridge = createBookmarkMemoryItem({
      ownerId,
      sourceLocalProfileId,
      payload: {
        title: 'Weekly digest',
        url: 'https://video.example/watch/abc',
        domain: 'video.example'
      }
    })
    const unrelated = createBookmarkMemoryItem({
      ownerId,
      sourceLocalProfileId,
      payload: {
        title: 'Unrelated note',
        url: 'https://example.com/other',
        domain: 'example.com'
      }
    })
    const hit = filterItemsByPostingLookup([bridge, unrelated], 'cooking tips video', 10)
    expect(hit.map(item => item.id)).toContain(bridge.id)
    expect(hit.map(item => item.id)).not.toContain(unrelated.id)
  })

  it('CJK 线索位于 compact 文本 120 字符之后时仍可召回', () => {
    const prefix = '甲'.repeat(120)
    const lateMarker = '珍稀兰花孢子'
    const item = createTextExcerptMemoryItem({
      ownerId,
      sourceLocalProfileId,
      payload: {
        selectedText: `${prefix}${lateMarker}`,
        sourceUrl: 'https://example.com/late-cjk-orchid',
        pageTitle: 'CJK late marker'
      }
    })
    const docTokens = new Set(extractDocumentIndexTokens(item))
    const queryTokens = pickPostingLookupTokens(lateMarker)
    expect(queryTokens.length).toBeGreaterThan(0)
    expect(queryTokens.some(token => docTokens.has(token))).toBe(true)
  })
})

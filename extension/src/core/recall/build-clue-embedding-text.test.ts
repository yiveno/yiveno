import { describe, expect, it } from 'vitest'

import { buildClueEmbeddingText } from '@/core/recall/build-clue-embedding-text'
import type { ParsedRecallClue } from '@/core/recall/parse-recall-clue-types'

describe('buildClueEmbeddingText', () => {
  it('有锚点词时只拼锚点 + movie 提示，不拼整句口语', () => {
    const parsed = {
      raw: 'the atomic bomb movie review I saved',
      contentTerms: ['atomic', 'bomb', 'review'],
      objectTypes: ['video'],
      confidence: 'medium'
    } as ParsedRecallClue
    expect(
      buildClueEmbeddingText({
        effectiveClue: 'the atomic bomb movie review I saved',
        parsed,
        rawClue: 'the atomic bomb movie review I saved'
      })
    ).toBe('atomic bomb movie')
  })

  it('非电影视频：objectTypes=video 但无线索电影词 → 拼 video 不硬拼 movie', () => {
    const parsed = {
      raw: '找个讲数学的视频看看',
      contentTerms: ['数学'],
      objectTypes: ['video'],
      confidence: 'high'
    } as ParsedRecallClue
    expect(
      buildClueEmbeddingText({
        effectiveClue: '找个讲数学的视频看看',
        parsed,
        rawClue: '找个讲数学的视频看看'
      })
    ).toBe('数学 video')
  })

  it('媒体 CJK 单主题仅并入 1 个拉丁 bridge', () => {
    const parsed = {
      raw: '漫威英雄电影',
      contentTerms: ['漫威', '英雄'],
      bridgeTerms: ['marvel', 'heroes', 'avengers'],
      objectTypes: ['video'],
      confidence: 'high'
    } as ParsedRecallClue
    expect(
      buildClueEmbeddingText({
        effectiveClue: '漫威英雄电影',
        parsed,
        rawClue: '漫威英雄电影'
      })
    ).toBe('漫威 英雄 marvel movie')
  })

  it('仅 CJK 锚点：cap=min(3,max(2,cjkCount))；两锚补 2 桥', () => {
    const parsed = {
      raw: '南极科考站生活',
      contentTerms: ['南极', '科考'],
      bridgeTerms: ['antarctica', 'station', 'life', 'polar'],
      confidence: 'high'
    } as ParsedRecallClue
    expect(
      buildClueEmbeddingText({
        effectiveClue: '南极科考站生活',
        parsed,
        rawClue: '南极科考站生活'
      })
    ).toBe('南极 科考 antarctica station')
  })

  it('单 CJK 锚补 2 桥', () => {
    const parsed = {
      raw: '南极',
      contentTerms: ['南极'],
      bridgeTerms: ['antarctica', 'polar', 'ice'],
      confidence: 'high'
    } as ParsedRecallClue
    expect(
      buildClueEmbeddingText({
        effectiveClue: '南极',
        parsed,
        rawClue: '南极'
      })
    ).toBe('南极 antarctica polar')
  })

  it('混脚本：有纯 CJK 锚也补桥；剔泛词与已出现词', () => {
    const parsed = {
      raw: '南极 antarctica review',
      contentTerms: ['南极', 'antarctica', 'review'],
      bridgeTerms: ['antarctica', 'polar', 'review', 'station'],
      confidence: 'high'
    } as ParsedRecallClue
    // review 泛词剔出 specific；antarctica 已出现；补 polar/station（≤cap 字典序）
    expect(
      buildClueEmbeddingText({
        effectiveClue: '南极 antarctica review',
        parsed,
        rawClue: '南极 antarctica review'
      })
    ).toBe('南极 antarctica polar station')
  })

  it('桥数≤cap 时字典序归一：顺序颠倒输出相等', () => {
    const base = {
      raw: '南极',
      contentTerms: ['南极'],
      confidence: 'high' as const
    }
    const forward = buildClueEmbeddingText({
      effectiveClue: '南极',
      parsed: { ...base, bridgeTerms: ['antarctica', 'polar'] } as ParsedRecallClue,
      rawClue: '南极'
    })
    const reverse = buildClueEmbeddingText({
      effectiveClue: '南极',
      parsed: { ...base, bridgeTerms: ['polar', 'antarctica'] } as ParsedRecallClue,
      rawClue: '南极'
    })
    expect(forward).toBe(reverse)
    expect(forward).toBe('南极 antarctica polar')
  })

  it('无 contentTerms 时退回 effectiveClue', () => {
    expect(
      buildClueEmbeddingText({
        effectiveClue: 'gregory peck million pound',
        rawClue: 'fallback'
      })
    ).toBe('gregory peck million pound')
  })
})

/**
 * 回响候选池查询：长选区原文 vs 意图词项对照（不改匹配阈值）。
 */
import { describe, expect, it } from 'vitest'

import { createTextExcerptMemoryItem } from '@/core/memory/create-memory-item'
import { buildCaptureEchoVaultQuery, resolveCaptureEcho } from '@/core/recall/resolve-capture-echo'
import {
  rankMemoryItemsByKeywordConformance,
  tokenizeKeywordQuery
} from '@/core/search/keyword-conformance'

const OWNER = '11111111-1111-4111-8111-111111111111'
const PROFILE = '22222222-2222-4222-8222-222222222222'
const NOW_MS = Date.parse('2026-12-07T12:00:00.000Z')
const OLD_ISO = '2026-09-01T12:00:00.000Z'

describe('buildCaptureEchoVaultQuery / 候选池', () => {
  it('可用词项不足 2 个 → null（不查）', () => {
    expect(buildCaptureEchoVaultQuery('poem', { nowMs: NOW_MS })).toBeNull()
    expect(buildCaptureEchoVaultQuery('诗', { nowMs: NOW_MS })).toBeNull()
  })

  it('英文长选区：原文直查 0 命中；词项查询进池且 resolve Top 1', () => {
    const relatedOld = createTextExcerptMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      now: () => OLD_ISO,
      payload: {
        selectedText: 'Cloudflare Workers quota limits and retries',
        sourceUrl: 'https://docs.example.com/workers-quota',
        pageTitle: 'Workers quota',
        domain: 'docs.example.com'
      },
      clues: { note: 'watch the Workers quota pit' }
    })

    // 主题词靠前 + 后半大量无关词：原文 allTermsHit 拒收；词项查询只取前几特异词
    const longSelection =
      'Cloudflare Workers quota limits matter a lot when deploying services in production ' +
      'carefully reviewing billing alerts unexpected spikes that exhaust the free tier and ' +
      'cause cascading failures across regions during peak traffic windows especially after ' +
      'shipping a new durable object migration for multi region failover scenarios'

    expect(longSelection.length).toBeGreaterThan(200)
    expect(tokenizeKeywordQuery(longSelection.slice(0, 200)).length).toBeGreaterThan(10)

    const rawPool = rankMemoryItemsByKeywordConformance([relatedOld], longSelection.slice(0, 200), {
      profile: 'vault'
    })
    expect(rawPool).toHaveLength(0)

    const termQuery = buildCaptureEchoVaultQuery(longSelection, { nowMs: NOW_MS })
    expect(termQuery).toBeTruthy()
    expect(termQuery).toBe('cloudflare workers quota limits')
    expect(tokenizeKeywordQuery(termQuery ?? '').length).toBeLessThanOrEqual(4)
    expect(tokenizeKeywordQuery(termQuery ?? '').length).toBeGreaterThanOrEqual(2)

    const termPool = rankMemoryItemsByKeywordConformance([relatedOld], termQuery!, {
      profile: 'vault'
    })
    expect(termPool.map(m => m.item.id)).toEqual([relatedOld.id])

    const hit = resolveCaptureEcho({
      selectedText: longSelection,
      candidates: termPool.map(m => m.item),
      nowMs: NOW_MS
    })
    expect(hit?.item.id).toBe(relatedOld.id)
  })

  it('中文长选区同类：原文直查 0 命中；词项查询进池且 resolve Top 1', () => {
    const relatedOld = createTextExcerptMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      now: () => OLD_ISO,
      payload: {
        selectedText: 'Cloudflare 配额 Workers 限流说明与重试',
        sourceUrl: 'https://docs.example.com/cn-quota',
        pageTitle: '配额说明',
        domain: 'docs.example.com'
      },
      clues: { note: '注意配额坑' }
    })

    // 主题词靠前（拉丁+汉字块）+ 后半无关长词拖垮原文 allTermsHit
    const longSelection =
      'Cloudflare 配额 Workers 限流 在生产部署时还要核对账单告警突发流量耗尽免费额度 ' +
      '以及跨区域级联失败 durable object 迁移窗口峰值流量 durable objects migration peak ' +
      'traffic billing alerts unexpected spikes cascading failures free tier exhaustion'

    expect(tokenizeKeywordQuery(longSelection).length).toBeGreaterThan(8)

    const rawPool = rankMemoryItemsByKeywordConformance([relatedOld], longSelection, {
      profile: 'vault'
    })
    expect(rawPool).toHaveLength(0)

    const termQuery = buildCaptureEchoVaultQuery(longSelection, { nowMs: NOW_MS })
    expect(termQuery).toBeTruthy()
    expect(tokenizeKeywordQuery(termQuery ?? '').length).toBeLessThanOrEqual(4)
    expect(tokenizeKeywordQuery(termQuery ?? '').length).toBeGreaterThanOrEqual(2)

    const termPool = rankMemoryItemsByKeywordConformance([relatedOld], termQuery!, {
      profile: 'vault'
    })
    expect(termPool.map(m => m.item.id)).toEqual([relatedOld.id])

    const hit = resolveCaptureEcho({
      selectedText: longSelection,
      candidates: termPool.map(m => m.item),
      nowMs: NOW_MS
    })
    expect(hit?.item.id).toBe(relatedOld.id)
  })
})

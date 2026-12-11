/**
 * 画像导出 D-a：Markdown 四档+失效、信封双时间/墓碑/否定、行为默认不含、敏感明示。
 */
import { describe, expect, it } from 'vitest'

import {
  buildPersonalizationExport,
  collectSensitivePersonalizationExportItems,
  PERSONALIZATION_EXPORT_MD,
  summarizeBehaviorDomainsForExport
} from '@/core/preferences/build-personalization-export'
import { PortraitFactRecordSchema, type PortraitFactRecord } from '@/core/portrait/portrait-facts'
import type { PortraitTombstoneRecord } from '@/core/portrait/portrait-tombstone'
import type { UserPreferenceRecord } from '@/core/preferences/user-preference'

const OWNER = '11111111-1111-4111-8111-111111111111'
const NOW = '2026-12-12T00:00:00.000Z'
const NOW_MS = Date.parse(NOW)
const PREF_ID = '22222222-2222-4222-8222-222222222222'

function fact(
  partial: Pick<PortraitFactRecord, 'id' | 'value' | 'state' | 'sources' | 'credibility'> &
    Partial<Pick<PortraitFactRecord, 'validTo' | 'validFrom' | 'learnedAt'>>
): PortraitFactRecord {
  return PortraitFactRecordSchema.parse({
    ownerId: OWNER,
    slot: 'contentTerm',
    inPortrait: partial.credibility >= 0.6,
    createdAt: NOW,
    updatedAt: NOW,
    validFrom: partial.validFrom ?? NOW,
    validTo: partial.validTo ?? null,
    learnedAt: partial.learnedAt ?? NOW,
    lastDecayAt: null,
    ...partial
  })
}

function preference(text: string): UserPreferenceRecord {
  return {
    id: PREF_ID,
    ownerId: OWNER,
    kind: 'statement',
    text,
    source: 'manual',
    createdAt: NOW,
    updatedAt: NOW
  }
}

const HANDWRITTEN = "I care about RAG.\nI don't like spam."

describe('buildPersonalizationExport', () => {
  const confirmed = fact({
    id: 'm',
    value: 'rag',
    state: 'corroborated',
    credibility: 0.7,
    sources: [{ type: 'manual', ref: 'preference:1', score: 0.7, observedAt: NOW }]
  })
  const corroborated = fact({
    id: 'c',
    value: 'github.com',
    state: 'corroborated',
    credibility: 0.8,
    sources: [{ type: 'behavior', ref: 'behavior:github.com', score: 0.8, observedAt: NOW }]
  })
  const contested = fact({
    id: 'k',
    value: 'spam',
    state: 'contested',
    credibility: 0.5,
    sources: [{ type: 'inference', ref: 'note:9', score: 0.5, observedAt: NOW }]
  })
  const unconfirmed = fact({
    id: 'u',
    value: 'embeddings',
    state: 'unconfirmed',
    credibility: 0.4,
    sources: [{ type: 'inference', ref: 'note:1', score: 0.4, observedAt: NOW }]
  })
  const expired = fact({
    id: 'x',
    value: 'gone',
    state: 'invalid',
    credibility: 0.2,
    validTo: NOW,
    sources: [{ type: 'inference', ref: 'note:2', score: 0.2, observedAt: NOW }]
  })
  const tombstone: PortraitTombstoneRecord = {
    id: `${OWNER}\0contentTerm\0old`,
    ownerId: OWNER,
    slot: 'contentTerm',
    value: 'old',
    preferenceTextVersion: 't1',
    themeInTextAtDelete: false,
    clearedFromText: false,
    deletedAt: NOW
  }

  it('Markdown 含亲写原文、四档与来源日期、已失效分区', () => {
    const payload = buildPersonalizationExport({
      preference: preference(HANDWRITTEN),
      facts: [confirmed, corroborated, contested, unconfirmed, expired],
      tombstones: [],
      nowMs: NOW_MS
    })
    expect(payload.markdown).toContain(HANDWRITTEN)
    expect(payload.markdown).toContain(PERSONALIZATION_EXPORT_MD.confirmed)
    expect(payload.markdown).toContain(PERSONALIZATION_EXPORT_MD.corroborated)
    expect(payload.markdown).toContain(PERSONALIZATION_EXPORT_MD.contested)
    expect(payload.markdown).toContain(PERSONALIZATION_EXPORT_MD.unconfirmed)
    expect(payload.markdown).toContain(PERSONALIZATION_EXPORT_MD.expired)
    expect(payload.markdown).toContain('manual@2026-12-12')
    expect(payload.markdown).toContain('**rag**')
    expect(payload.markdown).toContain('**github.com**')
    expect(payload.markdown).toContain('**spam**')
    expect(payload.markdown).toContain('**embeddings**')
    expect(payload.markdown).toContain('**gone**')
    expect(payload.markdown).toContain('validFrom 2026-12-12')
    expect(payload.markdown).not.toContain(PERSONALIZATION_EXPORT_MD.behavior)
  })

  it('JSON 载荷含双时间、tombstone、否定证据；行为默认不含', () => {
    const payload = buildPersonalizationExport({
      preference: preference(HANDWRITTEN),
      facts: [confirmed, expired],
      tombstones: [tombstone],
      nowMs: NOW_MS
    })
    expect(payload.behaviorDomainSummaries).toBeUndefined()
    expect(payload.portraitTombstones).toEqual([tombstone])
    expect(
      payload.portraitDenialEvidence.some(d => d.themeSurface.toLowerCase().includes('spam'))
    ).toBe(true)
    const rag = payload.portraitFacts.find(f => f.value === 'rag')
    expect(rag?.validFrom).toBe(NOW)
    expect(rag?.learnedAt).toBe(NOW)
    expect(rag?.validTo).toBeNull()
    const gone = payload.portraitFacts.find(f => f.value === 'gone')
    expect(gone?.validTo).toBe(NOW)
  })

  it('勾选行为只含域名级汇总、不含完整 URL', () => {
    const payload = buildPersonalizationExport({
      preference: preference('I like tea.'),
      facts: [],
      tombstones: [],
      behaviorRows: [
        {
          domain: 'github.com',
          visitCount: 3,
          lastVisitTime: NOW_MS,
          url: 'https://github.com/yiveno/yiveno/blob/main/README.md'
        }
      ],
      nowMs: NOW_MS
    })
    expect(payload.behaviorDomainSummaries).toEqual([
      { domain: 'github.com', visitCount: 3, lastVisitTime: NOW_MS }
    ])
    expect(JSON.stringify(payload.behaviorDomainSummaries)).not.toContain('https://')
    expect(JSON.stringify(payload.behaviorDomainSummaries)).not.toContain('/blob/')
    expect(payload.markdown).toContain(PERSONALIZATION_EXPORT_MD.behavior)
    expect(payload.markdown).toContain('**github.com**')
    expect(payload.markdown).not.toContain('README.md')
  })
})

describe('summarizeBehaviorDomainsForExport', () => {
  it('合并同域且输出键不含 url', () => {
    const rows = summarizeBehaviorDomainsForExport([
      {
        domain: 'a.com',
        visitCount: 1,
        lastVisitTime: 10,
        url: 'https://a.com/path'
      },
      { domain: 'a.com', visitCount: 4, lastVisitTime: 20, url: 'https://a.com/other' }
    ])
    expect(rows).toEqual([{ domain: 'a.com', visitCount: 4, lastVisitTime: 20 }])
    expect('url' in rows[0]!).toBe(false)
  })
})

describe('collectSensitivePersonalizationExportItems', () => {
  it('模板敏感块有条目 → 明示列表；占位「无」不算', () => {
    const withSensitive = `关注主题：
- RAG

常看信息源：
- 无

工作与研究方向：
- 无

其他偏好：
- 无

敏感信息：
- 家庭住址某某路`
    expect(collectSensitivePersonalizationExportItems(withSensitive)).toEqual(['家庭住址某某路'])

    const none = `关注主题：
- RAG

常看信息源：
- 无

工作与研究方向：
- 无

其他偏好：
- 无

敏感信息：
- 无`
    expect(collectSensitivePersonalizationExportItems(none)).toEqual([])
    expect(collectSensitivePersonalizationExportItems('just free text')).toEqual([])
  })
})

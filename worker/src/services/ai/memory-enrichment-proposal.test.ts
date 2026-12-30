import { describe, expect, test } from 'bun:test'

import {
  ENRICHMENT_OBJECT_TYPES,
  EnrichmentCompleteRequestSchema,
  parseEnrichmentProposalText,
  buildEnrichmentSystemPrompt,
  buildEnrichmentUserPrompt,
  filterEnrichmentProposal,
  MemoryEnrichmentProposalSchema
} from './memory-enrichment-proposal'

describe('memory-enrichment-proposal', () => {
  test('objectType 枚举 = parse canonical 10 类减 bookmark', () => {
    // 期望值显式列出（扩展 RecallObjectTypeSchema 减 bookmark）；勿从其它包隐式导入冒充。
    const canonicalMinusBookmark = [
      'poem',
      'article',
      'song',
      'video',
      'code',
      'command',
      'page',
      'password',
      'quote'
    ] as const
    expect([...ENRICHMENT_OBJECT_TYPES].sort()).toEqual([...canonicalMinusBookmark].sort())
    expect(ENRICHMENT_OBJECT_TYPES).not.toContain('bookmark')
  })

  test('解析围栏 JSON', () => {
    const proposal = parseEnrichmentProposalText(`\`\`\`json
{"objectType":"video","keywords":["wwii"],"entities":["Hitler"]}
\`\`\``)
    expect(proposal).toEqual({
      objectType: 'video',
      keywords: ['wwii'],
      entities: ['Hitler']
    })
  })

  test('拒绝 note 字段（strict）', () => {
    expect(parseEnrichmentProposalText(JSON.stringify({ keywords: ['a'], note: 'x' }))).toBeNull()
  })

  test('user prompt 含 rule hints 与定界不可信数据', () => {
    const prompt = buildEnrichmentUserPrompt(
      {
        title: 't',
        ruleHints: { tags: ['video'] }
      },
      { untrustedDataNonce: 'testnonce' }
    )
    expect(prompt).toContain('BEGIN_UNTRUSTED_DATA_testnonce')
    expect(prompt).toContain('"title":"t"')
    expect(prompt).toContain('rule_hints')
    expect(prompt).toContain('video')
  })

  test('含 CJK 的 token 丢弃；空字段变 undefined', () => {
    const filtered = filterEnrichmentProposal(
      {
        tags: ['history', '二战'],
        keywords: ['wwii', '战争'],
        entities: ['Hitler']
      },
      {
        title: 'WWII documentary about Hitler',
        text: 'A long look at wwii history.',
        url: 'https://example.com/wwii',
        domain: 'example.com'
      }
    )
    expect(filtered.tags).toEqual(['history'])
    expect(filtered.keywords).toEqual(['wwii'])
    expect(filtered.entities).toEqual(['Hitler'])
  })

  test('keywords/entities 未弱接地丢弃；tags 允许抽象', () => {
    const filtered = filterEnrichmentProposal(
      {
        tags: ['nostalgia'],
        keywords: ['wwii', 'unrelated-token'],
        entities: ['Hitler', 'MadeUpPerson']
      },
      {
        title: 'WWII documentary about Hitler',
        text: 'A long look at wwii history.',
        ruleHints: { keywords: ['wwii'], entities: ['Hitler'] }
      }
    )
    expect(filtered.tags).toEqual(['nostalgia'])
    expect(filtered.keywords).toEqual(['wwii'])
    expect(filtered.entities).toEqual(['Hitler'])
  })

  test('parse 带 context 时落地过滤', () => {
    const proposal = parseEnrichmentProposalText(
      JSON.stringify({
        objectType: 'video',
        tags: ['video', 'archive'],
        keywords: ['wwii', '幽灵词'],
        entities: ['Hitler', '虚构实体']
      }),
      {
        title: 'WWII film about Hitler',
        text: 'wwii archival footage'
      }
    )
    // R1b：闭集类型 tag 仅与 objectType 一致时保留；自由 tag archive 保留
    expect(proposal).toEqual({
      objectType: 'video',
      tags: ['video', 'archive'],
      keywords: ['wwii'],
      entities: ['Hitler']
    })
  })

  test('接受 title；截断 60；空串变 undefined', () => {
    const parsed = MemoryEnrichmentProposalSchema.safeParse({
      title: `  ${'x'.repeat(80)}  `,
      summary: 'hook'
    })
    expect(parsed.success).toBe(true)
    if (parsed.success) {
      expect(parsed.data.title).toBe('x'.repeat(60))
      expect(parsed.data.summary).toBe('hook')
    }
    const empty = MemoryEnrichmentProposalSchema.safeParse({ title: '   ' })
    expect(empty.success).toBe(true)
    if (empty.success) {
      expect(empty.data.title).toBeUndefined()
    }
  })

  test('wantTitle 缺省时旧请求体仍通过', () => {
    const parsed = EnrichmentCompleteRequestSchema.safeParse({
      title: 't',
      text: 'body'
    })
    expect(parsed.success).toBe(true)
    if (parsed.success) {
      expect(parsed.data.wantTitle).toBeUndefined()
    }
  })

  test('wantTitle 时 system prompt 含命题标题约束；不含时与现状一致', () => {
    const withTitle = buildEnrichmentSystemPrompt({ wantTitle: true })
    expect(withTitle).toContain('TITLE RULES')
    expect(withTitle).toContain('"title"')
    expect(withTitle).toContain('user_note')

    const without = buildEnrichmentSystemPrompt()
    expect(without).not.toContain('TITLE RULES')
    expect(without).toContain('"summary"')
    expect(without).toContain('objectType=song ONLY for a concrete track')
  })

  test('wantTitle 时 user prompt 要求产出 title', () => {
    const prompt = buildEnrichmentUserPrompt(
      { text: 'body', wantTitle: true },
      { untrustedDataNonce: 'n' }
    )
    expect(prompt).toContain('JSON key "title"')
  })

  test('filter 保留中文标题（不走 CJK 丢弃）', () => {
    const filtered = filterEnrichmentProposal(
      {
        title: 'B 超成像：从声波反射到二维组织图像',
        tags: ['imaging', '超声'],
        keywords: ['ultrasound']
      },
      {
        text: 'ultrasound imaging body',
        title: 'old'
      }
    )
    expect(filtered.title).toBe('B 超成像：从声波反射到二维组织图像')
    expect(filtered.tags).toEqual(['imaging'])
    expect(filtered.keywords).toEqual(['ultrasound'])
  })
})

import { describe, expect, it } from 'bun:test'

import {
  DREAMING_BATCH_MAX_SOURCES,
  DREAMING_PROPOSITION_TEXT_MAX_CHARS,
  DreamingCompileRequestSchema,
  buildDreamingCompileSystemPrompt,
  filterDreamingCompileResults,
  parseDreamingCompileText,
  type DreamingCompileSource
} from './dreaming-compile-proposal'

const SOURCE_ID = '22222222-2222-4222-8222-222222222222'

function makeSource(overrides: Partial<DreamingCompileSource> = {}): DreamingCompileSource {
  return {
    id: SOURCE_ID,
    type: 'text_excerpt',
    text: 'People organize information in personal libraries.',
    title: 'Personal Libraries Guide',
    note: 'saved for later recall',
    ...overrides
  }
}

describe('dreaming-compile-proposal', () => {
  it('batch 上限为 8', () => {
    expect(DREAMING_BATCH_MAX_SOURCES).toBe(8)
    const over = DreamingCompileRequestSchema.safeParse({
      sources: Array.from({ length: 9 }, (_, index) => ({
        id: `11111111-1111-4111-8111-${String(index).padStart(12, '0')}`,
        type: 'text_excerpt',
        text: 'hello world excerpt body'
      }))
    })
    expect(over.success).toBe(false)
  })

  it('无 sourceQuote 的命题在 parse 后仍可被上层滤掉；合法 JSON 可解析', () => {
    const raw = JSON.stringify({
      results: [
        {
          sourceId: SOURCE_ID,
          propositions: [
            {
              text: 'People organize information.',
              sourceQuote: 'organize information'
            }
          ]
        }
      ]
    })
    const parsed = parseDreamingCompileText(raw)
    expect(parsed).not.toBeNull()
    expect(parsed!.results[0]!.propositions[0]!.sourceQuote).toBe('organize information')
  })

  it('编造引用被丢弃 → status dropped', () => {
    const source = makeSource()
    const filtered = filterDreamingCompileResults(
      {
        results: [
          {
            sourceId: SOURCE_ID,
            propositions: [
              {
                text: 'Invented claim.',
                sourceQuote: 'this quote was never in the source'
              }
            ]
          }
        ]
      },
      [source],
      new Set([SOURCE_ID])
    )
    expect(filtered.results).toHaveLength(1)
    expect(filtered.results[0]!.status).toBe('dropped')
    expect(filtered.results[0]!.propositions).toHaveLength(0)
    expect(filtered.droppedQuoteCount).toBe(1)
  })

  it('逐字引用保留 → status ok', () => {
    const source = makeSource()
    const filtered = filterDreamingCompileResults(
      {
        results: [
          {
            sourceId: SOURCE_ID,
            propositions: [
              {
                text: 'People organize information.',
                sourceQuote: 'organize information'
              }
            ]
          }
        ]
      },
      [source],
      new Set([SOURCE_ID])
    )
    expect(filtered.results[0]!.status).toBe('ok')
    expect(filtered.results[0]!.propositions).toHaveLength(1)
    expect(filtered.droppedQuoteCount).toBe(0)
  })

  it('title 引用保留 → status ok', () => {
    const source = makeSource()
    const filtered = filterDreamingCompileResults(
      {
        results: [
          {
            sourceId: SOURCE_ID,
            propositions: [
              {
                text: 'About personal libraries.',
                sourceQuote: 'Personal Libraries'
              }
            ]
          }
        ]
      },
      [source],
      new Set([SOURCE_ID])
    )
    expect(filtered.results[0]!.status).toBe('ok')
    expect(filtered.results[0]!.propositions).toHaveLength(1)
    expect(filtered.droppedQuoteCount).toBe(0)
  })

  it('omitted：LLM 未返回该 source 时仍有一行且 status=omitted', () => {
    const source = makeSource()
    const filtered = filterDreamingCompileResults({ results: [] }, [source], new Set([SOURCE_ID]))
    expect(filtered.results).toHaveLength(1)
    expect(filtered.results[0]).toEqual({
      sourceId: SOURCE_ID,
      status: 'omitted',
      propositions: []
    })
    expect(filtered.droppedQuoteCount).toBe(0)
  })

  it('empty：LLM 返回行且 propositions 原本为 0', () => {
    const source = makeSource()
    const filtered = filterDreamingCompileResults(
      {
        results: [{ sourceId: SOURCE_ID, propositions: [] }]
      },
      [source],
      new Set([SOURCE_ID])
    )
    expect(filtered.results[0]!.status).toBe('empty')
    expect(filtered.results[0]!.propositions).toHaveLength(0)
    expect(filtered.droppedQuoteCount).toBe(0)
  })

  it('未知 sourceId 仍排除；请求 source 仍全覆盖为 omitted', () => {
    const source = makeSource()
    const unknownId = '33333333-3333-4333-8333-333333333333'
    const filtered = filterDreamingCompileResults(
      {
        results: [
          {
            sourceId: unknownId,
            propositions: [
              {
                text: 'Should not appear.',
                sourceQuote: 'organize information'
              }
            ]
          }
        ]
      },
      [source],
      new Set([SOURCE_ID])
    )
    expect(filtered.results).toHaveLength(1)
    expect(filtered.results[0]!.sourceId).toBe(SOURCE_ID)
    expect(filtered.results[0]!.status).toBe('omitted')
    expect(filtered.droppedQuoteCount).toBe(0)
  })

  it('单命题超长只丢该命题，同行其它命题保留', () => {
    const longText = 'x'.repeat(DREAMING_PROPOSITION_TEXT_MAX_CHARS + 1)
    const raw = JSON.stringify({
      results: [
        {
          sourceId: SOURCE_ID,
          propositions: [
            {
              text: longText,
              sourceQuote: 'organize information'
            },
            {
              text: 'People organize information.',
              sourceQuote: 'organize information'
            }
          ]
        }
      ]
    })
    const parsed = parseDreamingCompileText(raw)
    expect(parsed).not.toBeNull()
    expect(parsed!.results).toHaveLength(1)
    expect(parsed!.results[0]!.propositions).toHaveLength(1)
    expect(parsed!.results[0]!.propositions[0]!.text).toBe('People organize information.')
  })

  it('单行坏（非法 sourceId）只丢该行，其它行保留', () => {
    const otherId = '44444444-4444-4444-8444-444444444444'
    const raw = JSON.stringify({
      results: [
        {
          sourceId: 'not-a-uuid',
          propositions: [{ text: 'Bad row.', sourceQuote: 'organize' }]
        },
        {
          sourceId: otherId,
          propositions: [
            {
              text: 'Keep this row.',
              sourceQuote: 'organize information'
            }
          ]
        }
      ]
    })
    const parsed = parseDreamingCompileText(raw)
    expect(parsed).not.toBeNull()
    expect(parsed!.results).toHaveLength(1)
    expect(parsed!.results[0]!.sourceId).toBe(otherId)
  })

  it('截断 JSON 挽救出完整行', () => {
    const complete = JSON.stringify({
      results: [
        {
          sourceId: SOURCE_ID,
          propositions: [
            {
              text: 'People organize information.',
              sourceQuote: 'organize information'
            }
          ]
        }
      ]
    })
    // 再挂半截第二行，模拟 maxTokens 截断
    const truncated = `${complete.slice(0, -2)},{"sourceId":"55555555-5555-4555-8555-555555555555","propositions":[{"text":"cut`
    const parsed = parseDreamingCompileText(truncated)
    expect(parsed).not.toBeNull()
    expect(parsed!.results).toHaveLength(1)
    expect(parsed!.results[0]!.sourceId).toBe(SOURCE_ID)
    expect(parsed!.results[0]!.propositions).toHaveLength(1)
  })

  it('全坏返回 null', () => {
    expect(parseDreamingCompileText('not json at all')).toBeNull()
    expect(
      parseDreamingCompileText(
        JSON.stringify({
          results: [{ sourceId: 'bad', propositions: [{ text: 'x', sourceQuote: 'y' }] }]
        })
      )
    ).toBeNull()
  })

  it('围栏包裹可解析', () => {
    const body = JSON.stringify({
      results: [
        {
          sourceId: SOURCE_ID,
          propositions: [
            {
              text: 'People organize information.',
              sourceQuote: 'organize information'
            }
          ]
        }
      ]
    })
    const fenced = `\`\`\`json\n${body}\n\`\`\``
    const parsed = parseDreamingCompileText(fenced)
    expect(parsed).not.toBeNull()
    expect(parsed!.results[0]!.propositions).toHaveLength(1)
  })

  it('system prompt 含与 schema 对齐的长度约束', () => {
    const prompt = buildDreamingCompileSystemPrompt()
    expect(prompt).toContain(`text ≤${DREAMING_PROPOSITION_TEXT_MAX_CHARS}`)
    expect(prompt).toContain('sourceQuote ≤200')
    expect(prompt).toContain('topicAnchor at most 4')
  })
})

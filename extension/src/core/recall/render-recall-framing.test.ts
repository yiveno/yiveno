import { describe, expect, it } from 'vitest'

import { buildRecallFramingFacts } from '@/core/recall/build-recall-framing-facts'
import { createTextExcerptMemoryItem } from '@/core/memory/create-memory-item'
import { renderRecallFraming } from '@/core/recall/render-recall-framing'
import type { RecallFramingCandidateFacts } from '@/core/recall/recall-framing-facts'
import type { RecallMatch, RecallResult } from '@/core/recall/recall-result'
import { buildMemoryNoteId } from '@/core/dreaming/memory-notes-types'

const translate = (key: string, subs?: string | string[]) => {
  const table: Record<string, string> = {
    framing_list_sep: ', ',
    framing_p1_object_types: 'Looking for $1 in your vault.',
    framing_p1_time: 'Within $1,',
    framing_p1_time_soft: 'Around $1,',
    framing_time_few_months_ago: 'a few months ago',
    framing_time_last_week: 'last week',
    framing_time_a_while_ago: 'a while ago',
    framing_p2_constraint: 'These match the kind you pointed at.',
    framing_p2_literal: 'Ranked by the wording in what you saved.',
    framing_p2_hybrid: 'Wording and related meaning shaped this list.',
    framing_p2_memory_note: 'A restated note of what you saved shaped this list.',
    framing_p2_mixed: 'Type and wording both shaped this list.',
    framing_p4_weak: 'These might be related — nothing here is strong enough to pin down yet.',
    framing_p4_evidence_terms: 'Matched wording like “$1”.',
    framing_p4_evidence_type: 'Matched the $1 kind you named.',
    framing_p4_evidence_time: 'Matched the time you named ($1).',
    framing_p6_partial: '$1 related · showing $2–$3:',
    framing_object_video: 'video',
    framing_object_song: 'song',
    popup_reply_miss_missing_topic:
      "I don't know what to look for yet. What's this about? Tell me a topic or a name, and I'll look for it.",
    popup_followup_miss_constrained_empty_with_guess:
      'Nothing in your vault matches that time and type. If you might have the day wrong, here’s your most recent similar save — a guess, not the answer.',
    framing_guess_unconstrained: 'Nothing close enough turned up in your vault.',
    framing_guess_disclaimer: 'The item below is only a guess — not the answer.'
  }
  let text = table[key] ?? key
  const values = subs === undefined ? [] : Array.isArray(subs) ? subs : [subs]
  values.forEach((value, index) => {
    text = text.split(`$${index + 1}`).join(value)
  })
  return text
}

describe('renderRecallFraming', () => {
  it('按 P1→P6 拼接候选列表说明', () => {
    const facts: RecallFramingCandidateFacts = {
      kind: 'candidates',
      understood: {
        objectTypes: ['video'],
        contentTerms: [],
        behaviorHints: [],
        noteHint: false
      },
      retrievalPath: 'constraint_neighborhood',
      buckets: [],
      stance: 'weak_candidates',
      counts: { total: 12, shown: 5 },
      isWideNeighborhood: true
    }

    const text = renderRecallFraming(facts, translate)
    // 弱候选优先弱标注（纠错十九 · S4）；P1 仍可含类型
    expect(text).toContain('Looking for')
    expect(text).toContain(
      'These might be related — nothing here is strong enough to pin down yet.'
    )
    expect(text).toContain('12 related')
    expect(text).toContain('showing 1–5')
  })

  it('omitCounts 时不拼 P6（卡前计数承接）', () => {
    const facts: RecallFramingCandidateFacts = {
      kind: 'candidates',
      understood: {
        objectTypes: ['video'],
        contentTerms: [],
        behaviorHints: [],
        noteHint: false
      },
      retrievalPath: 'constraint_neighborhood',
      buckets: [],
      stance: 'weak_candidates',
      counts: { total: 12, shown: 5 },
      isWideNeighborhood: true
    }

    const text = renderRecallFraming(facts, translate, { omitCounts: true })
    expect(text).toContain(
      'These might be related — nothing here is strong enough to pin down yet.'
    )
    expect(text).not.toContain('12 related')
    expect(text).not.toContain('showing 1–5')
  })

  it('timeLabel 用日常英语，不露出 snake_case', () => {
    const facts: RecallFramingCandidateFacts = {
      kind: 'candidates',
      understood: {
        objectTypes: [],
        contentTerms: ['archives'],
        behaviorHints: [],
        noteHint: false,
        timeLabel: 'few_months_ago',
        timeConfidence: 'low'
      },
      retrievalPath: 'hybrid',
      buckets: [],
      stance: 'confident_neighborhood',
      counts: { total: 6, shown: 5 },
      isWideNeighborhood: false
    }

    const text = renderRecallFraming(facts, translate)
    expect(text).toContain('Around a few months ago,')
    expect(text).not.toContain('Within a few months ago,')
    expect(text).not.toContain('few_months_ago')
  })

  it('high 置信时间 Framing 仍用 Within', () => {
    const facts: RecallFramingCandidateFacts = {
      kind: 'candidates',
      understood: {
        objectTypes: [],
        contentTerms: [],
        behaviorHints: [],
        noteHint: false,
        timeLabel: 'last_week',
        timeConfidence: 'high'
      },
      retrievalPath: 'constraint_neighborhood',
      buckets: [],
      stance: 'confident_neighborhood',
      counts: { total: 4, shown: 4 },
      isWideNeighborhood: false
    }

    expect(renderRecallFraming(facts, translate)).toContain('Within last week,')
  })

  it('omitUnderstood 时跳过 P1，仍保留路径与计数', () => {
    const facts: RecallFramingCandidateFacts = {
      kind: 'candidates',
      understood: {
        objectTypes: ['video'],
        contentTerms: [],
        behaviorHints: [],
        noteHint: false
      },
      retrievalPath: 'constraint_neighborhood',
      buckets: [],
      stance: 'weak_candidates',
      counts: { total: 12, shown: 5 },
      isWideNeighborhood: true
    }

    const text = renderRecallFraming(facts, translate, { omitUnderstood: true })
    expect(text).not.toContain('Looking for')
    // 弱候选优先弱标注；P2 仍报路径（纠错十九 · S4）
    expect(text).toContain('These match the kind you pointed at.')
    expect(text).toContain(
      'These might be related — nothing here is strong enough to pin down yet.'
    )
    expect(text).not.toContain('Matched the video kind you named.')
    expect(text).not.toContain('good place to start')
    expect(text).not.toContain('不错的起点')
    expect(text).not.toMatch(/\d+%/)
    expect(text).toContain('12 related')
  })

  it('弱候选 framing：P2 路径 + P4 弱标注优先，无过度宣称（纠错十九 · S4）', () => {
    const facts: RecallFramingCandidateFacts = {
      kind: 'candidates',
      understood: {
        objectTypes: ['song'],
        contentTerms: ['mood'],
        behaviorHints: [],
        noteHint: false
      },
      retrievalPath: 'literal',
      buckets: [],
      stance: 'weak_candidates',
      stanceEvidenceTerms: ['mood'],
      counts: { total: 3, shown: 3 },
      isWideNeighborhood: false
    }
    const text = renderRecallFraming(facts, translate)
    expect(text).toContain('Ranked by the wording in what you saved.')
    expect(text).toMatch(/nothing here is strong enough/i)
    expect(text).not.toContain('Matched wording like “mood”')
    expect(text).not.toMatch(/good place to start/i)
    expect(text).not.toMatch(/found in/i)
    expect(text).not.toMatch(/\d+%/)
    expect(text).not.toContain('framing_p4_confident')
  })

  it('stanceEvidenceTerms 空：不声称对上 contentTerms 措辞，弱档降级', () => {
    const facts: RecallFramingCandidateFacts = {
      kind: 'candidates',
      understood: {
        objectTypes: [],
        contentTerms: ['南极', '科考站', '生活'],
        behaviorHints: [],
        noteHint: false
      },
      retrievalPath: 'hybrid',
      buckets: [],
      stance: 'weak_candidates',
      stanceEvidenceTerms: [],
      counts: { total: 1, shown: 1 },
      isWideNeighborhood: false
    }
    const text = renderRecallFraming(facts, translate, { omitUnderstood: true })
    expect(text).not.toMatch(/南极|科考站|生活/)
    expect(text).not.toMatch(/Matched wording/i)
    expect(text).toContain(
      'These might be related — nothing here is strong enough to pin down yet.'
    )
  })

  it('弱候选无槽位证据时仅 P4 用弱档句，P2 仍报路径', () => {
    const facts: RecallFramingCandidateFacts = {
      kind: 'candidates',
      understood: {
        objectTypes: [],
        contentTerms: [],
        behaviorHints: [],
        noteHint: false
      },
      retrievalPath: 'hybrid',
      buckets: [],
      stance: 'weak_candidates',
      counts: { total: 2, shown: 2 },
      isWideNeighborhood: false
    }
    const text = renderRecallFraming(facts, translate, { omitUnderstood: true })
    expect(text).toContain('Wording and related meaning shaped this list.')
    expect(text).toContain(
      'These might be related — nothing here is strong enough to pin down yet.'
    )
    expect(text.match(/might be related/gi)?.length ?? 0).toBe(1)
  })

  it('强邻域立场句由命中词证据生成，不写死不错的起点', () => {
    const facts: RecallFramingCandidateFacts = {
      kind: 'candidates',
      understood: {
        objectTypes: ['song'],
        contentTerms: ['calm'],
        behaviorHints: [],
        noteHint: false
      },
      retrievalPath: 'literal',
      buckets: [],
      stance: 'confident_neighborhood',
      counts: { total: 1, shown: 1 },
      isWideNeighborhood: false
    }
    const text = renderRecallFraming(facts, translate)
    expect(text).toContain('Matched wording like “calm”')
    expect(text).not.toMatch(/good place to start/i)
  })

  it('missing_topic 只问一问缺主题，不带猜测免责句', () => {
    const text = renderRecallFraming({ kind: 'missing_topic' }, translate)
    expect(text).toBe(
      "I don't know what to look for yet. What's this about? Tell me a topic or a name, and I'll look for it."
    )
    expect(text).not.toContain('only a guess')
  })

  it('constrained_none + guess 用 with-guess miss 文案，不重复 disclaimer', () => {
    const text = renderRecallFraming(
      {
        kind: 'guess',
        emptyKind: 'constrained_none',
        understood: {
          objectTypes: [],
          contentTerms: [],
          behaviorHints: [],
          noteHint: false
        }
      },
      translate,
      { omitUnderstood: true }
    )
    expect(text).toBe(
      'Nothing in your vault matches that time and type. If you might have the day wrong, here’s your most recent similar save — a guess, not the answer.'
    )
    expect(text).not.toContain('The item below is only a guess')
    expect(text.match(/a guess, not the answer/g)?.length ?? 0).toBe(1)
  })

  it('memory_note 路径渲染 framing_p2_memory_note 文案', () => {
    const localTranslate = (key: string, subs?: string | string[]) => {
      if (key === 'framing_p2_memory_note') {
        return 'A restated note of what you saved shaped this list.'
      }
      return translate(key, subs)
    }
    const facts: RecallFramingCandidateFacts = {
      kind: 'candidates',
      understood: {
        objectTypes: [],
        contentTerms: ['rottnest'],
        behaviorHints: [],
        noteHint: false
      },
      retrievalPath: 'memory_note',
      buckets: [],
      stance: 'confident_neighborhood',
      counts: { total: 1, shown: 1 },
      isWideNeighborhood: false
    }
    expect(renderRecallFraming(facts, localTranslate)).toContain(
      'A restated note of what you saved shaped this list.'
    )
  })

  it('hybrid > 0 且 memory_note > 0.15 → mixed', () => {
    const ownerId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    const profile = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
    const makeItem = (id: string) => {
      const item = createTextExcerptMemoryItem({
        ownerId,
        sourceLocalProfileId: profile,
        payload: {
          selectedText: `excerpt body ${id}`,
          sourceUrl: `https://example.com/${id}`,
          pageTitle: 'Page',
          domain: 'example.com'
        },
        captureEntry: 'context_menu'
      })
      return { ...item, id }
    }
    const noteMatch = (id: string): RecallMatch => ({
      item: makeItem(id),
      score: 24,
      matchedFields: ['memory_note'],
      noteProvenance: {
        noteId: buildMemoryNoteId(ownerId, id, 0),
        sourceMemoryItemId: id,
        matchedTerms: ['rottnest'],
        soleCorroboration: true,
        propositionText: 'Rottnest restated',
        topicAnchor: [],
        propositionIndex: 0,
        matchKind: 'literal'
      }
    })
    const embeddingMatch = (id: string): RecallMatch => ({
      item: makeItem(id),
      score: 20,
      matchedFields: ['embedding']
    })
    // 样本 5：memory_note×1 + embedding×1 → memoryNoteRatio 0.2、hybridRatio 0.2 → mixed
    const pool: RecallMatch[] = [
      noteMatch('11111111-1111-4111-8111-111111111201'),
      embeddingMatch('11111111-1111-4111-8111-111111111202'),
      embeddingMatch('11111111-1111-4111-8111-111111111203'),
      embeddingMatch('11111111-1111-4111-8111-111111111204'),
      embeddingMatch('11111111-1111-4111-8111-111111111205')
    ]
    const result: RecallResult = {
      outcome: 'top_pick',
      topPick: pool[0]!,
      alsoPossible: pool.slice(1),
      totalRankedCount: pool.length,
      clue: 'rottnest',
      parsed: {
        raw: 'rottnest',
        contentTerms: ['rottnest'],
        confidence: 'medium'
      }
    }
    const facts = buildRecallFramingFacts(result)
    expect(facts?.kind).toBe('candidates')
    if (facts?.kind === 'candidates') {
      expect(facts.retrievalPath).toBe('mixed')
    }
  })
})

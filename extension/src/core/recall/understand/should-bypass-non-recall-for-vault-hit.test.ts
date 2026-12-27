import { describe, expect, it } from 'vitest'

import { createBookmarkMemoryItem } from '@/core/memory/create-memory-item'
import {
  applyVaultHitNonRecallBypassToParsed,
  clueEligibleForVaultSemanticProbe,
  salvageCjkContentTokensFromClue,
  salvageLatinEntityTokensFromClue,
  shouldBypassNonRecallGateForVaultHit,
  shouldBypassNonRecallGateForVaultSemanticProbe
} from '@/core/recall/understand/should-bypass-non-recall-for-vault-hit'
import {
  HYBRID_CORROBORATED_DELIVERY_MIN_COSINE,
  HYBRID_PURE_SEMANTIC_DELIVERY_MIN_COSINE,
  HYBRID_STRONG_SEMANTIC_MIN_COSINE
} from '@/core/recall/hybrid-fusion'
import { hasRecallTopicAnchor, withRecallTopic } from '@/core/recall/recall-topic'
import type { ParsedRecallClue } from '@/core/recall/parse-recall-clue-types'

const baseContext = {
  ownerId: '11111111-1111-4111-8111-111111111111',
  sourceLocalProfileId: '22222222-2222-4222-8222-222222222222'
}

const SLACK_CLUE = 'Slack怎么设状态暂停通知'
/** E-05：中文疑问句 = 库内条目标题原词。 */
const DIALECTIC_CLUE = '辩证法真的是诡辩吗'
/** F1-02：纯中文 how-to（无线丁实体）。 */
const PURE_CN_HOWTO_CLUE = '怎么设状态暂停通知'

describe('shouldBypassNonRecallGateForVaultHit', () => {
  const slackHowTo = createBookmarkMemoryItem({
    ...baseContext,
    payload: {
      title: 'How to set a status and pause notifications',
      url: 'https://slack.com/help/articles/201527484-Set-a-status-and-pause-notifications',
      domain: 'slack.com',
      chromeBookmarkId: '1'
    }
  })

  it('how-to question + 库内强词面（Slack）→ 豁免（纠错十九 · S5）', () => {
    expect(
      shouldBypassNonRecallGateForVaultHit({
        intent: 'question',
        clue: SLACK_CLUE,
        items: [slackHowTo]
      })
    ).toBe(true)
  })

  it('微波炉 how-to 无库命中 / 红楼梦短路 → 不豁免', () => {
    expect(
      shouldBypassNonRecallGateForVaultHit({
        intent: 'question',
        clue: '微波炉怎么热牛奶',
        items: [slackHowTo]
      })
    ).toBe(false)
    expect(
      shouldBypassNonRecallGateForVaultHit({
        intent: 'question',
        clue: '谁写了红楼梦',
        items: [slackHowTo]
      })
    ).toBe(false)
  })

  it('question 但库空 / 无关库 → 不豁免', () => {
    expect(
      shouldBypassNonRecallGateForVaultHit({
        intent: 'question',
        clue: SLACK_CLUE,
        items: []
      })
    ).toBe(false)
    const other = createBookmarkMemoryItem({
      ...baseContext,
      payload: {
        title: 'APA Formatting and Style Guide',
        url: 'https://owl.purdue.edu/owl/research_and_citation/apa_style/apa_formatting_and_style_guide/general_format.html',
        domain: 'owl.purdue.edu',
        chromeBookmarkId: '2'
      }
    })
    expect(
      shouldBypassNonRecallGateForVaultHit({
        intent: 'question',
        clue: SLACK_CLUE,
        items: [other]
      })
    ).toBe(false)
  })

  it('chitchat / instruction / recall → 不豁免', () => {
    for (const intent of ['chitchat', 'instruction', 'recall', undefined] as const) {
      expect(
        shouldBypassNonRecallGateForVaultHit({
          intent,
          clue: SLACK_CLUE,
          items: [slackHowTo]
        }),
        String(intent)
      ).toBe(false)
    }
  })

  it('question 透传 bridgeTerms 双词探库命中英文标题 → 豁免', () => {
    const paper = createBookmarkMemoryItem({
      ...baseContext,
      payload: {
        title: 'Attention Is All You Need',
        url: 'https://arxiv.org/abs/1706.03762',
        domain: 'arxiv.org',
        chromeBookmarkId: 'paper-1'
      }
    })
    expect(
      shouldBypassNonRecallGateForVaultHit({
        intent: 'question',
        clue: '这篇论文核心句是什么',
        items: [paper],
        parsedContentTerms: [],
        // 双桥均在标题内（机制：≥2 bridge 强佐证）；不写死论文专名表
        parsedBridgeTerms: ['attention', 'need']
      })
    ).toBe(true)
  })
})

describe('shouldBypassNonRecallGateForVaultSemanticProbe', () => {
  const MODEL = '@cf/baai/bge-m3'

  function unit(at: number, dim = 4): number[] {
    const v = Array.from({ length: dim }, () => 0)
    v[at] = 1
    return v
  }

  it('how-to 线索才 eligible；微波炉/红楼梦形态不走语义探库 eligibility 仍可由词面短路', () => {
    expect(clueEligibleForVaultSemanticProbe('怎么设 Slack 状态')).toBe(true)
    expect(clueEligibleForVaultSemanticProbe('how to set status')).toBe(true)
    expect(clueEligibleForVaultSemanticProbe('微波炉怎么热牛奶')).toBe(true)
    expect(clueEligibleForVaultSemanticProbe('谁写了红楼梦')).toBe(false)
  })

  it('语义探库第 2–5 位目标 + strongSemantic → 豁免；异模 embedding 忽略', () => {
    const distractors = Array.from({ length: 4 }, (_, i) => {
      const item = createBookmarkMemoryItem({
        ...baseContext,
        payload: {
          title: `噪音 ${i}`,
          url: `https://noise.example/${i}`,
          domain: 'noise.example',
          chromeBookmarkId: `n${i}`
        }
      })
      return {
        ...item,
        clues: {
          ...item.clues,
          embedding: unit(0),
          embeddingModel: MODEL,
          embeddingDim: 4
        }
      }
    })
    const targetBase = createBookmarkMemoryItem({
      ...baseContext,
      payload: {
        title: 'Attention Is All You Need',
        url: 'https://arxiv.org/abs/1706.03762',
        domain: 'arxiv.org',
        chromeBookmarkId: 'tgt'
      }
    })
    const target = {
      ...targetBase,
      clues: {
        ...targetBase.clues,
        embedding: unit(1),
        embeddingModel: MODEL,
        embeddingDim: 4
      }
    }
    const wrongModel = {
      ...targetBase,
      id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      clues: {
        ...targetBase.clues,
        embedding: unit(1),
        embeddingModel: 'legacy-other-model',
        embeddingDim: 4
      }
    }
    const query = unit(1)
    // 目标 cos=1 ≥ 0.60 → 即使排在 Top5 内（与噪音正交 cos=0，目标为唯一高分）
    expect(
      shouldBypassNonRecallGateForVaultSemanticProbe({
        queryVector: query,
        items: [...distractors, target, wrongModel],
        contentTerms: ['attention'],
        bridgeTerms: ['transformer']
      })
    ).toBe(true)

    // 构造 cos 在 [0.45, 0.60) 且依赖 strongSemantic：用非单位正交混合
    const midVec = [0.5, Math.sqrt(0.75), 0, 0]
    const midTarget = {
      ...targetBase,
      id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
      clues: {
        ...targetBase.clues,
        embedding: midVec,
        embeddingModel: MODEL,
        embeddingDim: 4
      }
    }
    // query = [0,1,0,0]；mid cos = sqrt(0.75) ≈ 0.866 ≥ 0.60 — still pure path
    // 改用更低：embedding ≈ [0.9, 0.435, 0, 0] → cos≈0.435 不够；用 [0.8, 0.6, 0, 0] → cos=0.6 边界
    const bandVec = [Math.sqrt(1 - 0.5 ** 2), 0.5, 0, 0] // cos with [0,1,0,0] = 0.5
    expect(0.5).toBeGreaterThanOrEqual(HYBRID_CORROBORATED_DELIVERY_MIN_COSINE)
    expect(0.5).toBeLessThan(HYBRID_PURE_SEMANTIC_DELIVERY_MIN_COSINE)
    expect(0.5).toBeGreaterThanOrEqual(HYBRID_STRONG_SEMANTIC_MIN_COSINE) // 0.48 — 0.5 >= 0.48
    const bandTarget = {
      ...midTarget,
      clues: {
        ...midTarget.clues,
        embedding: bandVec
      }
    }
    const fillers = distractors.map((d, i) => ({
      ...d,
      id: `eeeeeeee-eeee-4eee-8eee-eeeeeeeeee0${i}`,
      clues: { ...d.clues, embedding: unit(2) }
    }))
    expect(
      shouldBypassNonRecallGateForVaultSemanticProbe({
        queryVector: query,
        items: [...fillers, bandTarget],
        contentTerms: ['attention', 'need'],
        bridgeTerms: [],
        strongSemanticItemIds: new Set([bandTarget.id])
      })
    ).toBe(true)
  })
})

describe('salvageLatinEntityTokensFromClue', () => {
  it('Slack how-to 中英混合 → 打捞 slack', () => {
    expect(salvageLatinEntityTokensFromClue(SLACK_CLUE)).toEqual(['slack'])
  })

  it('真 vague 无拉丁实体 → 空', () => {
    expect(salvageLatinEntityTokensFromClue('那个东西')).toEqual([])
    expect(salvageLatinEntityTokensFromClue('帮我找找')).toEqual([])
  })

  it('英文 how-to 虚词剔除，保留品牌与标题实词', () => {
    const tokens = salvageLatinEntityTokensFromClue(
      'How to set a status and pause notifications in Slack'
    )
    expect(tokens).toContain('slack')
    expect(tokens).toContain('status')
    expect(tokens).toContain('notifications')
    expect(tokens).not.toContain('how')
    expect(tokens).not.toContain('to')
    expect(tokens).not.toContain('a')
    expect(tokens).not.toContain('in')
  })

  it('纯中文标题原词 / how-to → 拉丁打捞仍空（由 CJK 打捞承接）', () => {
    expect(salvageLatinEntityTokensFromClue(DIALECTIC_CLUE)).toEqual([])
    expect(salvageLatinEntityTokensFromClue(PURE_CN_HOWTO_CLUE)).toEqual([])
  })
})

describe('salvageCjkContentTokensFromClue', () => {
  it('E-05 中文疑问句标题原词 → 打捞非泛词中文内容块', () => {
    const tokens = salvageCjkContentTokensFromClue(DIALECTIC_CLUE)
    expect(tokens.length).toBeGreaterThan(0)
    expect(tokens.some(term => term.includes('辩证法') || term.includes('诡辩'))).toBe(true)
  })

  it('F1-02 纯中文 how-to → 打捞切分后的中文主题锚（非整句）', () => {
    const tokens = salvageCjkContentTokensFromClue(PURE_CN_HOWTO_CLUE)
    expect(tokens).not.toContain(PURE_CN_HOWTO_CLUE)
    expect(tokens.length).toBeGreaterThan(0)
    expect(tokens.some(term => term.includes('状态') || term.includes('通知'))).toBe(true)
  })

  it('真 vague 正例 → 不打捞主题锚', () => {
    expect(salvageCjkContentTokensFromClue('那个东西')).toEqual([])
    expect(salvageCjkContentTokensFromClue('帮我找找')).toEqual([])
  })
})

describe('applyVaultHitNonRecallBypassToParsed', () => {
  function questionEmptySlots(clue: string): ParsedRecallClue {
    return {
      raw: clue,
      contentTerms: [],
      confidence: 'low',
      intent: 'question',
      assistantReply: 'In Slack, click your profile…'
    }
  }

  it('question 掏空槽 + Slack 线索 → 清非召回槽并补 slack 主题锚', () => {
    const patch = applyVaultHitNonRecallBypassToParsed(SLACK_CLUE, questionEmptySlots(SLACK_CLUE))
    expect(patch.parsed.intent).toBeUndefined()
    expect(patch.parsed.assistantReply).toBeUndefined()
    expect(patch.parsed.contentTerms).toContain('slack')
    expect(patch.topicTermsSalvaged).toBe(true)
    expect(patch.retrievalTermCount).toBeGreaterThan(0)
    expect(hasRecallTopicAnchor(withRecallTopic(patch.parsed))).toBe(true)
  })

  it('已有 contentTerms 时并入拉丁实体，不覆盖原词', () => {
    const patch = applyVaultHitNonRecallBypassToParsed(SLACK_CLUE, {
      raw: SLACK_CLUE,
      contentTerms: ['状态', '通知'],
      confidence: 'low',
      intent: 'question',
      assistantReply: '…'
    })
    expect(patch.parsed.contentTerms).toEqual(expect.arrayContaining(['状态', '通知', 'slack']))
  })

  it('真 vague 无实体 → 不伪造主题锚', () => {
    const clue = '那个东西'
    const patch = applyVaultHitNonRecallBypassToParsed(clue, questionEmptySlots(clue))
    expect(patch.parsed.contentTerms).toEqual([])
    expect(patch.topicTermsSalvaged).toBe(false)
    expect(hasRecallTopicAnchor(withRecallTopic(patch.parsed))).toBe(false)
  })

  it('E-05 标题原词掏空槽 → 打捞中文主题锚', () => {
    const patch = applyVaultHitNonRecallBypassToParsed(
      DIALECTIC_CLUE,
      questionEmptySlots(DIALECTIC_CLUE)
    )
    expect(patch.parsed.intent).toBeUndefined()
    expect(patch.topicTermsSalvaged).toBe(true)
    expect(patch.retrievalTermCount).toBeGreaterThan(0)
    expect(hasRecallTopicAnchor(withRecallTopic(patch.parsed))).toBe(true)
  })

  it('F1-02 纯中文 how-to 掏空槽 → 打捞中文主题锚', () => {
    const patch = applyVaultHitNonRecallBypassToParsed(
      PURE_CN_HOWTO_CLUE,
      questionEmptySlots(PURE_CN_HOWTO_CLUE)
    )
    expect(patch.topicTermsSalvaged).toBe(true)
    expect(hasRecallTopicAnchor(withRecallTopic(patch.parsed))).toBe(true)
  })
})

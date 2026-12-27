import { describe, expect, it } from 'vitest'

import { createBookmarkMemoryItem } from '@/core/memory/create-memory-item'
import {
  applyVaultHitNonRecallBypassToParsed,
  salvageCjkContentTokensFromClue,
  salvageLatinEntityTokensFromClue,
  shouldBypassNonRecallGateForVaultHit
} from '@/core/recall/understand/should-bypass-non-recall-for-vault-hit'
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

import { describe, expect, it } from 'vitest'

import { createBookmarkMemoryItem } from '@/core/memory/create-memory-item'
import {
  applyVaultHitNonRecallBypassToParsed,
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

  it('how-to question + 库内强词面（Slack 域名）→ 豁免', () => {
    expect(
      shouldBypassNonRecallGateForVaultHit({
        intent: 'question',
        clue: SLACK_CLUE,
        items: [slackHowTo]
      })
    ).toBe(true)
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
})

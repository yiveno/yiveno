import { describe, expect, it } from 'vitest'

import { createBookmarkMemoryItem } from '@/core/memory/create-memory-item'
import { shouldBypassNonRecallGateForVaultHit } from '@/core/recall/understand/should-bypass-non-recall-for-vault-hit'

const baseContext = {
  ownerId: '11111111-1111-4111-8111-111111111111',
  sourceLocalProfileId: '22222222-2222-4222-8222-222222222222'
}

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
        clue: 'Slack怎么设状态暂停通知',
        items: [slackHowTo]
      })
    ).toBe(true)
  })

  it('question 但库空 / 无关库 → 不豁免', () => {
    expect(
      shouldBypassNonRecallGateForVaultHit({
        intent: 'question',
        clue: 'Slack怎么设状态暂停通知',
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
        clue: 'Slack怎么设状态暂停通知',
        items: [other]
      })
    ).toBe(false)
  })

  it('chitchat / instruction / recall → 不豁免', () => {
    for (const intent of ['chitchat', 'instruction', 'recall', undefined] as const) {
      expect(
        shouldBypassNonRecallGateForVaultHit({
          intent,
          clue: 'Slack怎么设状态暂停通知',
          items: [slackHowTo]
        }),
        String(intent)
      ).toBe(false)
    }
  })
})

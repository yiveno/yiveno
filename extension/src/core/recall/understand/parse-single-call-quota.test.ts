/**
 * 任务二：非召回在线路径 LLM 调用 ≤1；召回路径不增加；L0 命中为 0。
 */
import { beforeEach, describe, expect, it } from 'vitest'

import { clearLlmParseCache } from '@/core/recall/understand/llm-parse-cache'
import {
  parseRecallClueWithLlm,
  type LlmChatCompleter
} from '@/core/recall/understand/parse-recall-clue-with-llm'

function proposal(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    timeLabel: null,
    objectTypes: [],
    behaviorHints: [],
    noteHint: false,
    contentTerms: [],
    bridgeTerms: [],
    excludeContentTerms: [],
    intent: 'chitchat',
    crisis_flag: false,
    reply_if_non_recall: 'Hey — looking for something you saved?',
    confidence: 'low',
    ...overrides
  })
}

describe('parseRecallClueWithLlm · 单次调用消二次扣额', () => {
  beforeEach(() => {
    clearLlmParseCache()
  })

  it.each([
    ['寒暄', 'nice weather today', { intent: 'chitchat' }],
    ['身份', 'who built this', { intent: 'chitchat' }],
    ['越界问题', 'how many days in a leap year', { intent: 'question' }],
    ['指令', 'remind me to water plants', { intent: 'instruction' }]
  ] as const)('%s 在线路径调用 ≤1', async (_label, clue, overrides) => {
    let calls = 0
    const complete: LlmChatCompleter = async () => {
      calls += 1
      return proposal({
        ...overrides,
        reply_if_non_recall:
          overrides.intent === 'instruction'
            ? "I can't do that — tell me what you saved to find."
            : 'Got it — anything you want to find?'
      })
    }
    const parsed = await parseRecallClueWithLlm(clue, { complete, useCache: false })
    expect(calls).toBe(1)
    expect(parsed.intent).not.toBe('recall')
    expect(parsed.assistantReply).toBeTruthy()
  })

  it('正常召回调用次数不增加（仍 1）', async () => {
    let calls = 0
    const complete: LlmChatCompleter = async () => {
      calls += 1
      return proposal({
        intent: 'recall',
        contentTerms: ['cloudflare', 'workers'],
        reply_if_non_recall: null,
        crisis_flag: false
      })
    }
    const parsed = await parseRecallClueWithLlm('cloudflare workers', {
      complete,
      useCache: false
    })
    expect(calls).toBe(1)
    expect(parsed.intent).toBeUndefined()
    expect(parsed.contentTerms.length).toBeGreaterThan(0)
  })
})

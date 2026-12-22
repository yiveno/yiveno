import { describe, expect, it } from 'vitest'

import {
  formatEchoCorrectAriaLabel,
  formatRecallExcludedEchoChips,
  formatRecallUnderstandingEchoChips,
  recallUnderstandingEchoSourceFromParsed
} from '@/core/recall/format-recall-understanding-echo'
import type { ParsedRecallClue } from '@/core/recall/parse-recall-clue-types'

const translate = (key: string, subs?: string | string[]) => {
  const table: Record<string, string> = {
    framing_object_video: 'video',
    framing_object_article: 'article',
    framing_time_yesterday: 'yesterday',
    framing_time_a_while_ago: 'a while ago',
    popup_recall_echo_time_soft: '~$1',
    popup_recall_echo_behavior_recently_saved: 'just saved',
    popup_recall_echo_note: 'note',
    popup_recall_echo_fit_context: 'for $1',
    popup_recall_echo_term: '$1',
    popup_recall_echo_undecomposed: 'topic not split'
  }
  let text = table[key] ?? key
  const values = subs === undefined ? [] : Array.isArray(subs) ? subs : [subs]
  values.forEach((value, index) => {
    text = text.split(`$${index + 1}`).join(value)
  })
  return text
}

describe('formatRecallUnderstandingEchoChips', () => {
  it('无槽位则空', () => {
    expect(
      formatRecallUnderstandingEchoChips(
        {
          objectTypes: [],
          contentTerms: [],
          behaviorHints: [],
          noteHint: false
        },
        translate
      )
    ).toEqual([])
  })

  it('按类型→时间→行为→附注→处境→内容词排序；low 时间加 ~；可纠字段正确', () => {
    const chips = formatRecallUnderstandingEchoChips(
      {
        objectTypes: ['video'],
        timeLabel: 'a_while_ago',
        timeConfidence: 'low',
        behaviorHints: ['recently_saved'],
        noteHint: true,
        fitContext: ['bad mood', 'comforting'],
        contentTerms: ['retention', 'deploy', 'extra', 'dropped']
      },
      translate
    )
    expect(chips.map(chip => chip.label)).toEqual([
      'video',
      '~a while ago',
      'just saved',
      'note',
      'for bad mood · comforting',
      'retention',
      'deploy',
      'extra'
    ])
    expect(chips.map(chip => chip.correctable)).toEqual([
      true,
      true,
      false,
      false,
      false,
      true,
      true,
      true
    ])
    expect(chips[0]?.objectType).toBe('video')
    expect(chips[1]?.timeLabel).toBe('a_while_ago')
    expect(chips[4]?.kind).toBe('fit_context')
    expect(chips[5]?.contentTerm).toBe('retention')
    expect(chips.map(chip => chip.label).join(' ')).not.toContain('a_while_ago')
  })

  it('high 时间不加 ~', () => {
    const chips = formatRecallUnderstandingEchoChips(
      {
        objectTypes: ['article'],
        timeLabel: 'yesterday',
        timeConfidence: 'high',
        contentTerms: [],
        behaviorHints: [],
        noteHint: false
      },
      translate
    )
    expect(chips.map(chip => chip.label)).toEqual(['article', 'yesterday'])
  })

  it('概念粒度护栏：整句骨架不进主题 chip；保留已拆槽位', () => {
    const chips = formatRecallUnderstandingEchoChips(
      {
        objectTypes: ['article'],
        contentTerms: ['我加了附注的那篇逻辑学', '逻辑学'],
        behaviorHints: [],
        noteHint: true
      },
      translate
    )
    expect(chips.map(chip => chip.kind)).toEqual(['object_type', 'note', 'content_term'])
    expect(chips.map(chip => chip.label)).toEqual(['article', 'note', '逻辑学'])
    expect(chips.find(chip => chip.kind === 'content_term')?.contentTerm).toBe('逻辑学')
  })

  it('近重复合并：逻辑+逻辑学 → 只出逻辑学；导论负例不吞', () => {
    const merged = formatRecallUnderstandingEchoChips(
      {
        objectTypes: [],
        contentTerms: ['逻辑', '逻辑学'],
        behaviorHints: [],
        noteHint: false
      },
      translate
    )
    expect(merged.map(chip => chip.contentTerm)).toEqual(['逻辑学'])

    const distinct = formatRecallUnderstandingEchoChips(
      {
        objectTypes: [],
        contentTerms: ['逻辑学', '逻辑学导论'],
        behaviorHints: [],
        noteHint: false
      },
      translate
    )
    expect(distinct.map(chip => chip.contentTerm)).toEqual(['逻辑学', '逻辑学导论'])
  })

  it('仅整句骨架且无其它槽 → undecomposed 归因芯片', () => {
    const chips = formatRecallUnderstandingEchoChips(
      {
        objectTypes: [],
        contentTerms: ['我加了附注的那篇逻辑学'],
        behaviorHints: [],
        noteHint: false
      },
      translate
    )
    expect(chips).toEqual([
      {
        id: 'undecomposed:content_terms',
        kind: 'undecomposed',
        label: 'topic not split',
        correctable: false
      }
    ])
  })
})

describe('formatEchoCorrectAriaLabel', () => {
  it('内容词芯片已有外层引号时 aria 恰好包一层', () => {
    const translateZh = (key: string, subs?: string | string[]) => {
      if (key !== 'popup_recall_echo_correct_aria') {
        return key
      }
      const value = Array.isArray(subs) ? (subs[0] ?? '') : (subs ?? '')
      return `改掉「${value}」`
    }
    // 模拟 popup_recall_echo_term 已包「」的 label
    expect(formatEchoCorrectAriaLabel('「换一个」', translateZh)).toBe('改掉「换一个」')
    expect(formatEchoCorrectAriaLabel('「ai」', translateZh)).toBe('改掉「ai」')
    // 无外层引号（类型芯片）仍包一层
    expect(formatEchoCorrectAriaLabel('页面', translateZh)).toBe('改掉「页面」')
  })
})

describe('formatRecallExcludedEchoChips', () => {
  it('空排除 → 空数组（调用方不挂载行）', () => {
    expect(formatRecallExcludedEchoChips(undefined, translate)).toEqual([])
    expect(formatRecallExcludedEchoChips([], translate)).toEqual([])
  })

  it('去重并生成可恢复芯片', () => {
    const chips = formatRecallExcludedEchoChips(['retention', ' Retention ', 'deploy'], translate)
    expect(chips.map(chip => chip.contentTerm)).toEqual(['retention', 'deploy'])
    expect(chips.map(chip => chip.label)).toEqual(['retention', 'deploy'])
    expect(chips[0]?.id).toBe('exclude_term:retention')
  })
})

describe('recallUnderstandingEchoSourceFromParsed', () => {
  it('从 Parsed 抽槽；空 parsed 返回 null', () => {
    expect(recallUnderstandingEchoSourceFromParsed(null)).toBeNull()
    const parsed: ParsedRecallClue = {
      raw: 'that video yesterday',
      objectTypes: ['video'],
      timeRange: {
        label: 'yesterday',
        from: '2026-01-01T00:00:00.000Z',
        to: '2026-01-02T00:00:00.000Z'
      },
      timeConfidence: 'high',
      contentTerms: [],
      confidence: 'high'
    }
    expect(recallUnderstandingEchoSourceFromParsed(parsed)).toEqual({
      objectTypes: ['video'],
      contentTerms: [],
      behaviorHints: [],
      noteHint: false,
      timeLabel: 'yesterday',
      timeConfidence: 'high'
    })
  })
})

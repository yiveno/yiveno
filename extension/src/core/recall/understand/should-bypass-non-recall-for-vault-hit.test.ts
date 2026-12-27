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

  /**
   * 语义 Top5 被无桥干扰占满时，词面 Top5 单桥目标须进 probePool（异域题材，零论文词表）。
   */
  describe('probePool = 语义TopK ∪ 词面候选（异域 how-to）', () => {
    const CONTENT = ['数据库', '查询优化'] as const
    const BRIDGE = ['relational', 'index', 'planner', 'scan', 'cost'] as const

    /** 单位向量上构造精确 cos（query=[1,0,… ]）。 */
    function vecAtCos(cos: number, dim = 4): number[] {
      const clamped = Math.max(-1, Math.min(1, cos))
      const v = Array.from({ length: dim }, () => 0)
      v[0] = clamped
      v[1] = Math.sqrt(Math.max(0, 1 - clamped * clamped))
      return v
    }

    function withEmbedding(
      item: ReturnType<typeof createBookmarkMemoryItem>,
      cos: number,
      model = MODEL
    ) {
      return {
        ...item,
        clues: {
          ...item.clues,
          embedding: vecAtCos(cos),
          embeddingModel: model,
          embeddingDim: 4
        }
      }
    }

    /**
     * 大库填充：模板浅拷贝改 id/title/url，避免 nDoc=5000 时反复 createBookmarkMemoryItem。
     * 填充标题不含 CONTENT/BRIDGE 词面（除 bridge 抬 df 模板外）。
     */
    function cloneFiller(
      template: ReturnType<typeof createBookmarkMemoryItem>,
      index: number,
      opts: { title: string; url: string; domain: string; cos: number; idPrefix: string }
    ) {
      return {
        ...template,
        // 仅作 Map 键唯一；探库不校验 UUID 形态
        id: `${opts.idPrefix}-${index}`,
        payload: {
          ...template.payload,
          title: opts.title,
          url: opts.url,
          domain: opts.domain,
          chromeBookmarkId: `${opts.domain}-${index}`
        },
        clues: {
          ...template.clues,
          embedding: vecAtCos(opts.cos),
          embeddingModel: MODEL,
          embeddingDim: 4
        }
      }
    }

    function buildCorpus(
      nDoc: number,
      opts: {
        targetCos: number
        targetModel?: string
        bridgeDf?: number
        contentPlanDf?: number
        targetNote?: string
        targetTitle?: string
        contentTerms?: readonly string[]
      }
    ) {
      const distractorCos = [0.59, 0.58, 0.57, 0.56, 0.55]
      const distractors = distractorCos.map((cos, i) => {
        const base = createBookmarkMemoryItem({
          ...baseContext,
          payload: {
            title: `Unrelated noise bookmark ${i}`,
            url: `https://noise.example/d${i}`,
            domain: 'noise.example',
            chromeBookmarkId: `d${i}`
          }
        })
        return withEmbedding(base, cos)
      })

      const targetBase = createBookmarkMemoryItem({
        ...baseContext,
        payload: {
          title: opts.targetTitle ?? 'How to tune a relational query',
          url: 'https://docs.example/tune-relational-query',
          domain: 'docs.example',
          chromeBookmarkId: 'tgt-rel'
        },
        ...(opts.targetNote ? { clues: { note: opts.targetNote } } : {})
      })
      const target = withEmbedding(targetBase, opts.targetCos, opts.targetModel ?? MODEL)

      // 填充模板各建一次；规模填充走 clone（nDoc=5000 不拖慢）
      const bridgeTemplate = createBookmarkMemoryItem({
        ...baseContext,
        payload: {
          title: 'Other relational notes',
          url: 'https://fill.example/rel',
          domain: 'fill.example',
          chromeBookmarkId: 'rel-fill'
        }
      })
      const planTemplate = createBookmarkMemoryItem({
        ...baseContext,
        payload: {
          title: '训练计划周记',
          url: 'https://gym.example/plan',
          domain: 'gym.example',
          chromeBookmarkId: 'plan'
        }
      })
      const padTemplate = createBookmarkMemoryItem({
        ...baseContext,
        payload: {
          title: 'Pad filler',
          url: 'https://pad.example/0',
          domain: 'pad.example',
          chromeBookmarkId: 'pad'
        }
      })

      const bridgeDf = opts.bridgeDf ?? 1
      const bridgeFillers: ReturnType<typeof withEmbedding>[] = []
      // 除目标外再铺 bridgeDf-1 条含 relational 的填充（负例 C：抬高 df；按 nDoc 比例）
      for (let i = 0; i < Math.max(0, bridgeDf - 1); i++) {
        bridgeFillers.push(
          cloneFiller(bridgeTemplate, i, {
            title: `Other relational notes ${i}`,
            url: `https://fill.example/rel-${i}`,
            domain: 'fill.example',
            cos: 0.2,
            idPrefix: 'bridge-fill'
          })
        )
      }

      const planDf = opts.contentPlanDf ?? 0
      const planFillers: ReturnType<typeof withEmbedding>[] = []
      for (let i = 0; i < planDf; i++) {
        planFillers.push(
          cloneFiller(planTemplate, i, {
            title: `训练计划周记 ${i}`,
            url: `https://gym.example/plan-${i}`,
            domain: 'gym.example',
            cos: 0.2,
            idPrefix: 'plan-fill'
          })
        )
      }

      const used = distractors.length + 1 + bridgeFillers.length + planFillers.length
      const padCount = Math.max(0, nDoc - used)
      const pads: ReturnType<typeof withEmbedding>[] = new Array(padCount)
      for (let i = 0; i < padCount; i++) {
        pads[i] = cloneFiller(padTemplate, i, {
          title: `Pad filler ${i}`,
          url: `https://pad.example/${i}`,
          domain: 'pad.example',
          cos: 0.1,
          idPrefix: 'pad-fill'
        })
      }

      const items = [...distractors, target, ...bridgeFillers, ...planFillers, ...pads]
      expect(items).toHaveLength(nDoc)
      return { items, target, contentTerms: opts.contentTerms ?? CONTENT }
    }

    for (const nDoc of [68, 5000] as const) {
      it(`nDoc=${nDoc}：词面候选并入后单桥稀缺 → true；无 lexical → false`, () => {
        const { items, target, contentTerms } = buildCorpus(nDoc, { targetCos: 0.52 })
        const query = vecAtCos(1)
        const common = {
          queryVector: query,
          items,
          contentTerms: [...contentTerms],
          bridgeTerms: [...BRIDGE]
        }
        // 修复前：仅语义 Top5，目标排第 6 → false
        expect(shouldBypassNonRecallGateForVaultSemanticProbe(common)).toBe(false)
        expect(
          shouldBypassNonRecallGateForVaultSemanticProbe({
            ...common,
            lexicalCandidateIds: new Set([target.id])
          })
        ).toBe(true)
      })

      it(`nDoc=${nDoc}：目标 cos=0.46（低于 0.48 强语义）→ false`, () => {
        const { items, target, contentTerms } = buildCorpus(nDoc, { targetCos: 0.46 })
        expect(
          shouldBypassNonRecallGateForVaultSemanticProbe({
            queryVector: vecAtCos(1),
            items,
            contentTerms: [...contentTerms],
            bridgeTerms: [...BRIDGE],
            lexicalCandidateIds: new Set([target.id])
          })
        ).toBe(false)
      })

      it(`nDoc=${nDoc}：负例B 内容词部分在库 + note 英词 → false`, () => {
        const { items, target } = buildCorpus(nDoc, {
          targetCos: 0.54,
          contentPlanDf: 1,
          targetNote: 'weekly plan checklist',
          targetTitle: 'Unrelated hobby bookmark',
          contentTerms: ['健身房', '力量训练', '计划']
        })
        expect(
          shouldBypassNonRecallGateForVaultSemanticProbe({
            queryVector: vecAtCos(1),
            items,
            contentTerms: ['健身房', '力量训练', '计划'],
            bridgeTerms: [...BRIDGE],
            lexicalCandidateIds: new Set([target.id])
          })
        ).toBe(false)
      })

      it(`nDoc=${nDoc}：负例C 单桥 df/nDoc 超过 0.10 → false`, () => {
        // 比例：df 须超过 0.10 * nDoc
        const minDfOver = Math.floor(0.1 * nDoc) + 1
        const { items, target, contentTerms } = buildCorpus(nDoc, {
          targetCos: 0.52,
          bridgeDf: minDfOver
        })
        expect(
          shouldBypassNonRecallGateForVaultSemanticProbe({
            queryVector: vecAtCos(1),
            items,
            contentTerms: [...contentTerms],
            bridgeTerms: [...BRIDGE],
            lexicalCandidateIds: new Set([target.id])
          })
        ).toBe(false)
      })
    }

    it('目标 embeddingModel=legacy → 不进 cosById，lexical 并集仍 false', () => {
      const { items, target, contentTerms } = buildCorpus(68, {
        targetCos: 0.52,
        targetModel: 'legacy'
      })
      expect(
        shouldBypassNonRecallGateForVaultSemanticProbe({
          queryVector: vecAtCos(1),
          items,
          contentTerms: [...contentTerms],
          bridgeTerms: [...BRIDGE],
          lexicalCandidateIds: new Set([target.id])
        })
      ).toBe(false)
    })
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

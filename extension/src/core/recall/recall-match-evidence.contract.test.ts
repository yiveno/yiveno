/**
 * Recall 卡片「对上行 + 差异行」契约测试：锁定判定层透出信号与全部真值红线。
 */
import { describe, expect, it } from 'vitest'

import { applyCurrentTabDomainBoost } from '@/application/recall/apply-recall-context'
import { testTranslateEn } from '@/core/i18n/test-translate-en'
import type { TranslateFn } from '@/core/i18n/translate'
import {
  createBookmarkMemoryItem,
  createTextExcerptMemoryItem
} from '@/core/memory/create-memory-item'
import { attachEvidenceToRecallResult } from '@/core/recall/attach-recall-match-evidence'
import { buildRecallCardProof } from '@/core/recall/build-recall-card-proof'
import { explainRecallMatch, getRecallMatchFieldLabel } from '@/core/recall/explain-recall-match'
import { filterMemoryItemsByKeyword, scoreMemoryItem } from '@/core/recall/keyword-filter'
import { recallByKeywordWithParsedClue } from '@/core/recall/orchestrate-keyword-recall'
import { resolveRelativeTimeRange } from '@/core/recall/parse-recall-clue'
import type { ParsedRecallClue } from '@/core/recall/parse-recall-clue-types'
import type { RecallMatch, RecallResult } from '@/core/recall/recall-result'

const baseContext = {
  ownerId: '11111111-1111-4111-8111-111111111111',
  sourceLocalProfileId: '22222222-2222-4222-8222-222222222222'
}

/** 轻量中文翻译桩（与 zh_CN/messages.json 模板逐字对齐）。 */
const ZH: Record<string, string> = {
  explain_field_title: '标题',
  explain_field_text_excerpt: '正文',
  explain_field_excerpt_context: '上下文',
  explain_field_page_title: '来源页',
  explain_field_source_label: '来源说明',
  explain_field_domain: '域名',
  explain_field_current_tab_domain: '当前标签页域名',
  explain_field_url: 'URL',
  explain_field_note: '批注',
  explain_field_memory_note: '转述',
  explain_field_embedding: '相关含义',
  explain_list_separator: '、',
  explain_reason_joiner: '；',
  explain_reason_field_related: '经由$1相关',
  explain_reason_constraint_neighborhood: '符合重点本中的此类型',
  explain_reason_behavior_preference: '按你的浏览习惯排的',
  framing_time_today: '今天',
  framing_time_yesterday: '昨天',
  framing_time_day_before_yesterday: '前天',
  framing_time_last_week: '上周',
  framing_time_recent: '最近',
  framing_time_a_while_ago: '一段时间前',
  framing_time_last_month: '上个月',
  framing_time_few_months_ago: '几个月前',
  framing_time_long_ago: '很久以前',
  recall_proof_match_line: '对上：$1',
  recall_proof_diff_line: '差异：$1',
  recall_proof_hit_kind_inflection: '词形',
  recall_proof_hit_kind_acronym: '缩写',
  recall_proof_hit_kind_fuzzy: '近似词',
  recall_proof_hit_kind_bridge: '桥接',
  recall_proof_term_with_kind: '$1（$2）',
  recall_proof_field_contains: '$1含「$2」',
  recall_proof_current_tab_domain: '来源与当前标签页同域（$1）',
  recall_proof_current_tab_domain_generic: '来源与当前标签页同域',
  recall_proof_time_saved_match: '$1保存',
  recall_proof_time_opened_match: '$1看过',
  recall_proof_time_diff: '存自$1（非$2）',
  recall_proof_age_today: '今天',
  recall_proof_age_yesterday: '昨天',
  recall_proof_age_day_before_yesterday: '前天',
  recall_proof_age_days_ago: '$1天前',
  recall_proof_age_week_one: '1周前',
  recall_proof_age_weeks_ago: '$1周前',
  recall_proof_age_month_one: '1个月前',
  recall_proof_age_months_ago: '$1个月前',
  recall_proof_age_year_one: '1年前',
  recall_proof_age_years_ago: '$1年前',
  recall_proof_title_missing: '标题未含「$1」',
  recall_proof_body_missing: '正文未含「$1」',
  recall_proof_source_host_diff: '来自$1（非$2）'
}

const testTranslateZh: TranslateFn = (key, substitutions) => {
  let text = ZH[key] ?? key
  const values =
    substitutions === undefined
      ? []
      : Array.isArray(substitutions)
        ? substitutions
        : [substitutions]
  values.forEach((value, index) => {
    text = text.split(`$${index + 1}`).join(value)
  })
  return text
}

describe('Recall 判定层单卡结构化证据契约', () => {
  it('① 透出逐字段命中词与 5 种匹配形态（exact / inflection / acronym / fuzzy / bridge）', () => {
    const bookmarkExactAcronym = createBookmarkMemoryItem({
      ...baseContext,
      now: () => '2026-10-01T00:00:00.000Z',
      payload: {
        title: 'JavaScript disagreed retention guide',
        url: 'https://www.zhihu.com/question/123'
      }
    })

    // exact + acronym（js → JavaScript）+ fuzzy（retenton → retention）
    const scored = scoreMemoryItem(bookmarkExactAcronym, 'js retenton')
    expect(scored.evidence?.fieldHits?.title).toEqual(
      expect.arrayContaining([
        { term: 'js', kind: 'acronym' },
        { term: 'retenton', kind: 'fuzzy' }
      ])
    )

    // inflection（disagree → disagreed? 反向：线索 disagreed 命中字段 disagree）
    const inflectionItem = createBookmarkMemoryItem({
      ...baseContext,
      now: () => '2026-10-01T00:00:00.000Z',
      payload: {
        title: 'Why engineers disagree on abstractions',
        url: 'https://example.com/disagree'
      }
    })
    const inflectionMatch = scoreMemoryItem(inflectionItem, 'disagreed')
    expect(inflectionMatch.evidence?.fieldHits?.title).toEqual(
      expect.arrayContaining([{ term: 'disagreed', kind: 'inflection' }])
    )

    // bridge：中文线索通过 bridgeTerms 命中域名 zhihu.com
    const bridgeMatches = filterMemoryItemsByKeyword([bookmarkExactAcronym], '知乎 zhihu', {
      bridgeTerms: ['zhihu']
    })
    expect(bridgeMatches[0]?.evidence?.fieldHits?.domain).toEqual(
      expect.arrayContaining([{ term: 'zhihu', kind: 'bridge' }])
    )

    const proofZh = buildRecallCardProof(bridgeMatches[0]!, testTranslateZh)
    expect(proofZh.matchLines.some(line => line.text === '对上：域名含「zhihu（桥接）」')).toBe(
      true
    )
  })

  it('① 展示层消费判定层 evidence，不依赖原句反查', () => {
    const item = createBookmarkMemoryItem({
      ...baseContext,
      now: () => '2026-10-01T00:00:00.000Z',
      payload: {
        title: 'JavaScript Runtime Deep Dive',
        url: 'https://example.com/js'
      }
    })
    const match = scoreMemoryItem(item, 'js')
    // 即使不传原句（或传无关句），explainRecallMatch 优先消费 fieldHits
    const explained = explainRecallMatch(
      {
        clue: '无关查询句',
        matchedFields: match.matchedFields,
        item,
        ...(match.evidence?.fieldHits ? { fieldHits: match.evidence.fieldHits } : {})
      },
      testTranslateEn
    )
    expect(explained.primary).toBe('Found “js” in title')
  })

  it('② 时间维：落窗区分 savedAt / lastOpenedAt，跨窗渲染「差异：存自3周前（非上周）」', () => {
    const nowMs = Date.parse('2026-10-28T12:00:00.000Z')
    const lastWeekRange = resolveRelativeTimeRange('last_week', nowMs)
    const parsedLastWeek: ParsedRecallClue = {
      raw: '上周保存的 SQLite',
      contentTerms: ['sqlite'],
      timeRange: lastWeekRange,
      timeConfidence: 'high',
      confidence: 'high'
    }

    // 1) savedAt 落上周（书签 chromeCreatedAt 在上周，即使 createdAt 是今天同步的）
    const savedLastWeek = createBookmarkMemoryItem({
      ...baseContext,
      now: () => '2026-10-28T10:00:00.000Z',
      payload: {
        title: 'SQLite WAL mode',
        url: 'https://sqlite.org/wal.html',
        chromeCreatedAt: '2026-10-23T08:00:00.000Z'
      }
    })
    // 2) 3 周前保存但上周打开 → matchedSource='lastOpenedAt'
    const openedLastWeek = createBookmarkMemoryItem({
      ...baseContext,
      now: () => '2026-10-05T08:00:00.000Z',
      payload: {
        title: 'SQLite index tips',
        url: 'https://sqlite.org/index.html',
        chromeCreatedAt: '2026-10-05T08:00:00.000Z'
      },
      clues: {
        lastOpenedAt: '2026-10-24T09:00:00.000Z'
      }
    })
    // 3) 3 周前保存且未上周打开（timeSoftReopen 回退保留）
    const threeWeeksAgo = createBookmarkMemoryItem({
      ...baseContext,
      now: () => '2026-10-06T08:00:00.000Z',
      payload: {
        title: 'SQLite locking',
        url: 'https://sqlite.org/locking.html',
        chromeCreatedAt: '2026-10-06T08:00:00.000Z'
      }
    })

    const rawResult: RecallResult = {
      outcome: 'need_a_clue',
      topPick: null,
      alsoPossible: [
        scoreMemoryItem(savedLastWeek, 'sqlite'),
        scoreMemoryItem(openedLastWeek, 'sqlite'),
        scoreMemoryItem(threeWeeksAgo, 'sqlite')
      ],
      totalRankedCount: 3,
      clue: parsedLastWeek.raw,
      parsed: parsedLastWeek
    }

    const withEvidence = attachEvidenceToRecallResult(rawResult, {
      parsed: parsedLastWeek,
      rawParsedBeforeReopen: parsedLastWeek,
      nowMs,
      timeSoftReopen: true
    })

    // 零排序改动验证
    expect(withEvidence.alsoPossible.map(m => m.item.id)).toEqual(
      rawResult.alsoPossible.map(m => m.item.id)
    )
    expect(withEvidence.alsoPossible.map(m => m.score)).toEqual(
      rawResult.alsoPossible.map(m => m.score)
    )

    const proof1 = buildRecallCardProof(withEvidence.alsoPossible[0]!, testTranslateZh, { nowMs })
    expect(withEvidence.alsoPossible[0]?.evidence?.time?.inRange).toBe(true)
    expect(withEvidence.alsoPossible[0]?.evidence?.time?.matchedSource).toBe('savedAt')
    expect(withEvidence.alsoPossible[0]?.evidence?.time?.savedAtIso).toBe(
      '2026-10-23T08:00:00.000Z'
    )
    expect(proof1.matchLines.some(line => line.text === '对上：上周保存')).toBe(true)
    expect(proof1.diffLines.some(line => line.dimension === 'time')).toBe(false)

    const proof2 = buildRecallCardProof(withEvidence.alsoPossible[1]!, testTranslateZh, { nowMs })
    expect(withEvidence.alsoPossible[1]?.evidence?.time?.inRange).toBe(true)
    expect(withEvidence.alsoPossible[1]?.evidence?.time?.matchedSource).toBe('lastOpenedAt')
    expect(proof2.matchLines.some(line => line.text === '对上：上周看过')).toBe(true)
    expect(proof2.diffLines.some(line => line.dimension === 'time')).toBe(false)

    const proof3 = buildRecallCardProof(withEvidence.alsoPossible[2]!, testTranslateZh, { nowMs })
    expect(withEvidence.alsoPossible[2]?.evidence?.time?.inRange).toBe(false)
    expect(proof3.diffLines.some(line => line.text === '差异：存自3周前（非上周）')).toBe(true)

    const proof3En = buildRecallCardProof(withEvidence.alsoPossible[2]!, testTranslateEn, { nowMs })
    expect(
      proof3En.diffLines.some(line => line.text === 'Diff: saved 3 weeks ago (not last week)')
    ).toBe(true)
  })

  it('② 红线：无相对时间槽（如绝对日期 2024年3月）绝不产出时间对上或差异行', () => {
    const nowMs = Date.parse('2026-10-28T12:00:00.000Z')
    const item = createBookmarkMemoryItem({
      ...baseContext,
      now: () => '2026-08-01T00:00:00.000Z',
      payload: {
        title: 'SQLite notes',
        url: 'https://sqlite.org/notes'
      }
    })
    const parsedNoTime: ParsedRecallClue = {
      raw: '2024年3月 sqlite',
      contentTerms: ['2024年3月', 'sqlite'],
      confidence: 'low'
    }
    const attached = attachEvidenceToRecallResult(
      {
        outcome: 'top_pick',
        topPick: scoreMemoryItem(item, 'sqlite'),
        alsoPossible: [],
        totalRankedCount: 1,
        clue: parsedNoTime.raw,
        parsed: parsedNoTime
      },
      { parsed: parsedNoTime, nowMs }
    )
    expect(attached.topPick?.evidence?.time).toBeUndefined()
    const proof = buildRecallCardProof(attached.topPick!, testTranslateZh, { nowMs })
    expect(proof.matchLines.some(line => line.dimension === 'time')).toBe(false)
    expect(proof.diffLines.some(line => line.dimension === 'time')).toBe(false)
  })

  it('③ 标题/正文词面缺失客观陈述，且书签绝无正文维、无正式标题摘录绝无标题缺失', () => {
    const nowMs = Date.parse('2026-10-28T12:00:00.000Z')
    const parsed: ParsedRecallClue = {
      raw: 'sqlite wal',
      contentTerms: ['sqlite', 'wal'],
      confidence: 'medium'
    }

    // 摘录有正式标题（含 sqlite，不含 wal）与正文（含 wal，不含 sqlite）
    const excerptWithTitle = createTextExcerptMemoryItem({
      ...baseContext,
      now: () => '2026-10-25T00:00:00.000Z',
      payload: {
        selectedText: 'Enabling WAL mode improves concurrent reads.',
        pageTitle: 'Database Docs',
        sourceUrl: 'https://docs.example.com/db',
        domain: 'docs.example.com'
      },
      clues: {
        title: 'SQLite Concurrency Guide',
        titleSource: 'user'
      }
    })
    // 无正式标题的摘录（titleSource 缺省）
    const excerptNoFormalTitle = createTextExcerptMemoryItem({
      ...baseContext,
      now: () => '2026-10-25T00:00:00.000Z',
      payload: {
        selectedText: 'SQLite WAL mode checklist.',
        pageTitle: 'Random page',
        sourceUrl: 'https://docs.example.com/db2',
        domain: 'docs.example.com'
      }
    })
    // 书签：标题只含 sqlite，不含 wal → 只报标题未含 wal，严禁报正文维
    const bookmark = createBookmarkMemoryItem({
      ...baseContext,
      now: () => '2026-10-25T00:00:00.000Z',
      payload: {
        title: 'SQLite official site',
        url: 'https://sqlite.org/'
      }
    })

    const attached = attachEvidenceToRecallResult(
      {
        outcome: 'need_a_clue',
        topPick: null,
        alsoPossible: [
          scoreMemoryItem(excerptWithTitle, 'sqlite wal'),
          scoreMemoryItem(excerptNoFormalTitle, 'sqlite wal'),
          scoreMemoryItem(bookmark, 'sqlite wal')
        ],
        totalRankedCount: 3,
        clue: 'sqlite wal',
        parsed
      },
      { parsed, nowMs }
    )

    const proofExWithTitle = buildRecallCardProof(attached.alsoPossible[0]!, testTranslateZh)
    expect(proofExWithTitle.diffLines).toEqual([
      { dimension: 'title', text: '差异：标题未含「wal」' },
      { dimension: 'body', text: '差异：正文未含「sqlite」' }
    ])

    const proofExNoTitle = buildRecallCardProof(attached.alsoPossible[1]!, testTranslateZh)
    expect(attached.alsoPossible[1]?.evidence?.gaps?.titleMissingTerms).toBeUndefined()
    expect(proofExNoTitle.diffLines).toEqual([])

    const proofBookmark = buildRecallCardProof(attached.alsoPossible[2]!, testTranslateZh)
    expect(attached.alsoPossible[2]?.evidence?.gaps?.bodyMissingTerms).toBeUndefined()
    expect(proofBookmark.matchLines.some(line => line.dimension === 'body')).toBe(false)
    expect(proofBookmark.diffLines).toEqual([{ dimension: 'title', text: '差异：标题未含「wal」' }])

    // 纵深防御：即使外部伪造了书签的 bodyMissingTerms 或 textExcerpt，渲染层依然拒出正文维
    const forgedBookmarkMatch: RecallMatch = {
      item: bookmark,
      score: 10,
      matchedFields: ['title', 'textExcerpt'],
      evidence: {
        fieldHits: {
          title: [{ term: 'sqlite', kind: 'exact' }],
          textExcerpt: [{ term: 'wal', kind: 'exact' }]
        },
        gaps: {
          bodyMissingTerms: ['wal']
        }
      }
    }
    const forgedProof = buildRecallCardProof(forgedBookmarkMatch, testTranslateZh)
    expect(forgedProof.matchLines.some(line => line.dimension === 'body')).toBe(false)
    expect(forgedProof.diffLines.some(line => line.dimension === 'body')).toBe(false)
  })

  it('④ currentTabDomain 纳入可解释输出；host 形态词显来源差异，普通平台词不编来源差异', () => {
    const itemJuejin = createBookmarkMemoryItem({
      ...baseContext,
      now: () => '2026-10-25T00:00:00.000Z',
      payload: {
        title: 'React Compiler Guide',
        url: 'https://juejin.cn/post/12345'
      }
    })

    // currentTabDomain 纳入 explain 与卡片对上行
    expect(getRecallMatchFieldLabel('currentTabDomain', testTranslateEn)).toBe('current tab domain')
    const boosted = applyCurrentTabDomainBoost([scoreMemoryItem(itemJuejin, 'react')], 'juejin.cn')
    expect(boosted[0]?.evidence?.currentTabDomain).toBe('juejin.cn')
    const boostedProof = buildRecallCardProof(boosted[0]!, testTranslateZh)
    expect(
      boostedProof.matchLines.some(line => line.text === '对上：来源与当前标签页同域（juejin.cn）')
    ).toBe(true)

    // 显式 host 形态词（github.com）与实际域名 juejin.cn 不一致 → 允许出来源差异
    const parsedWithHost: ParsedRecallClue = {
      raw: 'github.com react',
      contentTerms: ['github.com', 'react'],
      confidence: 'medium'
    }
    const hostAttached = attachEvidenceToRecallResult(
      {
        outcome: 'need_a_clue',
        topPick: null,
        alsoPossible: [scoreMemoryItem(itemJuejin, 'react')],
        totalRankedCount: 1,
        clue: parsedWithHost.raw,
        parsed: parsedWithHost
      },
      { parsed: parsedWithHost }
    )
    expect(hostAttached.alsoPossible[0]?.evidence?.gaps?.sourceHostMismatch).toEqual({
      expectedHost: 'github.com',
      actualDomain: 'juejin.cn'
    })
    const hostProof = buildRecallCardProof(hostAttached.alsoPossible[0]!, testTranslateZh)
    expect(
      hostProof.diffLines.some(line => line.text === '差异：来自juejin.cn（非github.com）')
    ).toBe(true)

    // 红线：中文/无 TLD 平台名（「知乎」/「github」）无来源槽 → 绝不产出 sourceHostMismatch
    const parsedWithPlatformWord: ParsedRecallClue = {
      raw: '知乎 github react',
      contentTerms: ['知乎', 'github', 'react'],
      confidence: 'medium'
    }
    const platformAttached = attachEvidenceToRecallResult(
      {
        outcome: 'need_a_clue',
        topPick: null,
        alsoPossible: [scoreMemoryItem(itemJuejin, 'react')],
        totalRankedCount: 1,
        clue: parsedWithPlatformWord.raw,
        parsed: parsedWithPlatformWord
      },
      { parsed: parsedWithPlatformWord }
    )
    expect(platformAttached.alsoPossible[0]?.evidence?.gaps?.sourceHostMismatch).toBeUndefined()
    const platformProof = buildRecallCardProof(platformAttached.alsoPossible[0]!, testTranslateZh)
    expect(platformProof.diffLines.some(line => line.dimension === 'source')).toBe(false)
  })

  it('⑤ 红线：outcomePair 正负未分绝不渲染，空维整行不显', () => {
    const bookmark = createBookmarkMemoryItem({
      ...baseContext,
      now: () => '2026-10-25T00:00:00.000Z',
      payload: {
        title: 'Docs',
        url: 'https://example.com/docs'
      }
    })
    const onlyOutcomePair: RecallMatch = {
      item: bookmark,
      score: 12,
      matchedFields: ['outcomePair']
    }
    const emptyProof = buildRecallCardProof(onlyOutcomePair, testTranslateZh)
    expect(emptyProof.matchLines).toEqual([])
    expect(emptyProof.diffLines).toEqual([])
    expect(emptyProof.summaryLine).toBe('')

    const withTitleAndOutcomePair: RecallMatch = {
      item: bookmark,
      score: 30,
      matchedFields: ['title', 'outcomePair'],
      evidence: {
        fieldHits: {
          title: [{ term: 'docs', kind: 'exact' }]
        }
      }
    }
    const mixedProof = buildRecallCardProof(withTitleAndOutcomePair, testTranslateZh)
    expect(mixedProof.matchLines).toEqual([{ dimension: 'title', text: '对上：标题含「docs」' }])
    expect(mixedProof.summaryLine).not.toContain('找对')
    expect(mixedProof.summaryLine).not.toContain('outcomePair')
  })

  it('⑥ 编排入口 recallByKeywordWithParsedClue 端到端透出时间差异（timeSoftReopen 保留原时间目标）', () => {
    const nowMs = Date.parse('2026-10-28T12:00:00.000Z')
    const oldBookmark = createBookmarkMemoryItem({
      ...baseContext,
      now: () => '2026-10-06T08:00:00.000Z',
      payload: {
        title: 'SQLite WAL tuning',
        url: 'https://sqlite.org/wal',
        chromeCreatedAt: '2026-10-06T08:00:00.000Z'
      }
    })
    const parsed: ParsedRecallClue = {
      raw: 'last week sqlite wal',
      contentTerms: ['sqlite', 'wal'],
      timeRange: resolveRelativeTimeRange('last_week', nowMs),
      timeConfidence: 'high',
      confidence: 'high'
    }
    const result = recallByKeywordWithParsedClue([oldBookmark], parsed.raw, {
      nowMs,
      parsed
    })
    const cardMatch = result.topPick ?? result.alsoPossible[0]
    expect(cardMatch).toBeTruthy()
    expect(cardMatch?.evidence?.time?.targetLabel).toBe('last_week')
    expect(cardMatch?.evidence?.time?.inRange).toBe(false)
    const proof = buildRecallCardProof(cardMatch!, testTranslateZh, { nowMs })
    expect(proof.diffLines).toContainEqual({
      dimension: 'time',
      text: '差异：存自3周前（非上周）'
    })
  })
})

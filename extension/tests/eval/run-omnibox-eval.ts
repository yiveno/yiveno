import { observeEvalFailure } from './eval-failure-observation'
import type { RecallEvalCaseResult } from './run-recall-eval'
import { judgeRecallEvalCase } from './run-recall-eval'
import { buildRecallEvalCorpus } from './recall-eval-corpus'
import { RECALL_EVAL_NOW_MS } from './recall-eval-now'
import type { OmniboxEvalCase } from './omnibox-eval-cases'
import { toRecallEvalMustCase } from './omnibox-eval-cases'
import type { MemoryItem } from '@/core/memory/memory-item'
import type { NoteMatchSet } from '@/core/recall/note-match'
import type { RecallMatch, RecallResult } from '@/core/recall/recall-result'
import {
  rankMemoryItemsByKeywordConformance,
  type KeywordConformanceMatch
} from '@/core/search/keyword-conformance'

/** Omnibox 单条 eval 结果（含检索线路标记）。 */
export interface OmniboxEvalCaseResult extends RecallEvalCaseResult {
  /** 固定为 keyword_conformance（全字符匹配；无 LLM / 无 Recall Filter）。 */
  understandSource: string
}

export interface OmniboxEvalReport {
  must: { total: number; passed: number; failed: OmniboxEvalCaseResult[] }
  cases: OmniboxEvalCaseResult[]
}

function emptyNoMatch(clue: string): RecallResult {
  return {
    outcome: 'no_match',
    topPick: null,
    alsoPossible: [],
    totalRankedCount: 0,
    clue,
    emptyKind: 'unconstrained'
  }
}

function toRecallMatch(match: KeywordConformanceMatch): RecallMatch {
  return {
    item: match.item,
    score: match.score,
    matchedFields: match.matchedFields
  }
}

function buildResultFromMatches(clue: string, matches: KeywordConformanceMatch[]): RecallResult {
  if (matches.length === 0) {
    return emptyNoMatch(clue)
  }
  const ranked = matches.map(toRecallMatch)
  return {
    outcome: 'top_pick',
    topPick: ranked[0]!,
    alsoPossible: ranked.slice(1),
    totalRankedCount: ranked.length,
    clue
  }
}

/**
 * 跑 Omnibox 全字符匹配轨 eval（与 Vault 同入选；omnibox 档可叠行为排序）：
 * - 不走 understandRecallClue / keyword-filter / Hybrid
 * - 单轮、无 context / framing
 * @param options.noteMatches 命题命中集；Omnibox 全字符匹配**忽略**（不变性测）
 */
export async function runOmniboxEval(
  cases: OmniboxEvalCase[],
  corpus: MemoryItem[] = buildRecallEvalCorpus(),
  options?: { noteMatches?: NoteMatchSet }
): Promise<OmniboxEvalReport> {
  const caseResults: OmniboxEvalCaseResult[] = []
  // noteMatches 故意不参与：全字符匹配与 Dreaming 命题剥离
  void options?.noteMatches

  for (const evalCase of cases) {
    const clue = evalCase.clue.trim()
    const matches = rankMemoryItemsByKeywordConformance(corpus, clue, {
      profile: 'omnibox',
      nowMs: RECALL_EVAL_NOW_MS
    })
    const result = buildResultFromMatches(clue, matches)

    const judged = judgeRecallEvalCase(toRecallEvalMustCase(evalCase), result)
    const expectation = evalCase.expectation
    const failureObservation = observeEvalFailure({
      passed: judged.passed,
      expectationKind: expectation.kind,
      ...(expectation.kind !== 'no_match' ? { expectedId: expectation.expectedId } : {}),
      result,
      goldInVault: true
    })
    caseResults.push({
      caseId: evalCase.id,
      gate: 'must',
      clue: evalCase.clue,
      passed: judged.passed,
      detail: judged.detail,
      result,
      failureObservation,
      understandSource: 'keyword_conformance'
    })
  }

  const passed = caseResults.filter(item => item.passed).length
  return {
    must: {
      total: caseResults.length,
      passed,
      failed: caseResults.filter(item => !item.passed)
    },
    cases: caseResults
  }
}

/** 门禁：Omnibox 正例必须走全字符匹配线路（非 LLM / 非 Recall Filter）。 */
export function assertOmniboxUnderstandSourceRules(
  cases: OmniboxEvalCase[],
  report: OmniboxEvalReport
): string[] {
  const byId = new Map(cases.map(item => [item.id, item]))
  const violations: string[] = []
  for (const item of report.cases) {
    const spec = byId.get(item.caseId)
    if (!spec || spec.clueClass === 'negative') {
      continue
    }
    if (item.understandSource !== 'keyword_conformance') {
      violations.push(`${item.caseId}: understandSource=${item.understandSource}`)
    }
  }
  return violations
}

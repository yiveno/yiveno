import { describe, expect, it } from 'vitest'

import { formatEvalFailureObservationLine } from './eval-failure-observation'
import { RECALL_EVAL_CASES } from './recall-eval-cases'
import { buildRecallEvalCorpus } from './recall-eval-corpus'
import { RECALL_EVAL_IDS } from './recall-eval-ids'
import { runRecallEval } from './run-recall-eval'

describe('recall-eval', () => {
  it('corpus 使用稳定 ID 且无重复', () => {
    const corpus = buildRecallEvalCorpus()
    const ids = corpus.map(item => item.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids).toEqual(expect.arrayContaining(Object.values(RECALL_EVAL_IDS)))
  })

  // 按 caseId 独立用例：禁止整套件一条失败指纹（增量假绿）
  const recallMustCases = RECALL_EVAL_CASES.filter(c => c.gate === 'must')
  it.each(recallMustCases)('must $id', evalCase => {
    const report = runRecallEval([evalCase])
    const row = report.cases[0]
    if (!row?.passed) {
      const obs = row?.failureObservation
      const obsLine =
        obs === undefined
          ? `${evalCase.id}: failureObservation missing`
          : formatEvalFailureObservationLine(evalCase.id, obs)
      throw new Error(
        `must ${evalCase.id} clue="${evalCase.clue}": ${row?.detail ?? 'no result'}\n  ${obsLine}`
      )
    }
    expect(row.passed).toBe(true)
  })

  it('R0：空库任意口语须诚实 no_match 且无 topPick', () => {
    const report = runRecallEval(
      [
        {
          id: 'r0-empty-vault-favorite-song',
          clue: 'the song I used to like most',
          clueClass: 'negative',
          gate: 'must',
          expectation: { kind: 'no_match' },
          note: '空库找不到是正确行为；随机甩一条才是致命'
        }
      ],
      []
    )
    expect(report.must.failed).toEqual([])
    expect(report.cases[0]?.result.topPick).toBeNull()
    expect(report.cases[0]?.result.alsoPossible).toEqual([])
  })

  it('R0 must 档位覆盖：A 命中 / B 追问 / 诚实空', () => {
    const byId = new Map(RECALL_EVAL_CASES.map(item => [item.id, item]))
    expect(byId.get('concrete-domain-github')?.expectation.kind).toBe('top1')
    expect(byId.get('need-a-clue-weak-title-fragment')?.expectation.kind).toBe('top1')
    expect(byId.get('r0-zero-anchor-assistant-command')?.expectation.kind).toBe('no_match')
    expect(byId.get('dialog-refine-time-after-type-b-note')?.dialogTurns?.length).toBe(2)
  })

  it('stretch 用例可汇报进度（不挡门禁）', () => {
    const report = runRecallEval(RECALL_EVAL_CASES)
    // 仅确保 runner 覆盖 stretch；通过率随优化上升，此处不强制 100%
    expect(report.stretch.total).toBeGreaterThan(0)
    expect(report.cases.filter(item => item.gate === 'stretch')).toHaveLength(report.stretch.total)

    const failedSummary = report.stretch.failed
      .map(item => `${item.caseId}: ${item.detail}`)
      .join('; ')
    // 便于本地看基线：当前关键词层对同义/错别字/真糊的覆盖
    console.info(
      `[recall-eval] stretch ${report.stretch.passed}/${report.stretch.total}` +
        (failedSummary ? ` | fail: ${failedSummary}` : '')
    )
    for (const item of report.stretch.failed) {
      console.info(
        `[recall-eval] stretch-obs ${formatEvalFailureObservationLine(item.caseId, item.failureObservation)}`
      )
    }
  })

  it('失败观察：通过用例为 not_applicable；根因策略恒 not_inferred', () => {
    const report = runRecallEval(RECALL_EVAL_CASES)
    for (const item of report.cases) {
      expect(item.failureObservation.rootCausePolicy).toBe('not_inferred')
      expect(item.failureObservation.inferredRootCause).toBeNull()
      if (item.passed) {
        expect(item.failureObservation.observedStage).toBe('not_applicable')
      }
    }
  })
})

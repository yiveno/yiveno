import { describe, expect, it } from 'vitest'

import {
  resolveChromeBookmarkImportDecision,
  resolveColdStartImportStepState
} from '@/core/memory/chrome-bookmark-import-decision'

describe('resolveChromeBookmarkImportDecision', () => {
  it('completed → completed（ingest 关亦同）', () => {
    expect(
      resolveChromeBookmarkImportDecision({
        syncEnabled: false,
        importStatus: 'completed',
        skipped: false
      })
    ).toBe('completed')
    expect(
      resolveChromeBookmarkImportDecision({
        syncEnabled: false,
        importStatus: 'completed',
        skipped: true
      })
    ).toBe('completed')
  })

  it('running → importing（ingest 关亦同）', () => {
    expect(
      resolveChromeBookmarkImportDecision({
        syncEnabled: false,
        importStatus: 'running',
        skipped: false
      })
    ).toBe('importing')
    expect(
      resolveChromeBookmarkImportDecision({
        syncEnabled: true,
        importStatus: 'running',
        skipped: true
      })
    ).toBe('importing')
  })

  it('failed 优先于 skipped', () => {
    expect(
      resolveChromeBookmarkImportDecision({
        syncEnabled: false,
        importStatus: 'failed',
        skipped: true
      })
    ).toBe('failed')
    expect(
      resolveChromeBookmarkImportDecision({
        syncEnabled: true,
        importStatus: 'failed',
        skipped: false
      })
    ).toBe('failed')
  })

  it('pending + ingest 开 → waiting', () => {
    expect(
      resolveChromeBookmarkImportDecision({
        syncEnabled: true,
        importStatus: 'pending',
        skipped: false
      })
    ).toBe('waiting')
  })

  it('null + ingest 开 → waiting（覆盖无落盘）', () => {
    expect(
      resolveChromeBookmarkImportDecision({
        syncEnabled: true,
        importStatus: null,
        skipped: true
      })
    ).toBe('waiting')
  })

  it('pending + ingest 关 + skipped → skipped', () => {
    expect(
      resolveChromeBookmarkImportDecision({
        syncEnabled: false,
        importStatus: 'pending',
        skipped: true
      })
    ).toBe('skipped')
  })

  it('无状态且未跳过 → not_chosen', () => {
    expect(
      resolveChromeBookmarkImportDecision({
        syncEnabled: false,
        importStatus: null,
        skipped: false
      })
    ).toBe('not_chosen')
    expect(
      resolveChromeBookmarkImportDecision({
        syncEnabled: false,
        skipped: false
      })
    ).toBe('not_chosen')
  })
})

describe('resolveColdStartImportStepState', () => {
  it('pipelineStage=import → active', () => {
    expect(
      resolveColdStartImportStepState({
        pipelineStage: 'import',
        importStatus: null
      })
    ).toBe('active')
    expect(
      resolveColdStartImportStepState({
        pipelineStage: 'import',
        importStatus: 'running'
      })
    ).toBe('active')
  })

  it('import 已完成且处于 rules/ai/done → done', () => {
    expect(
      resolveColdStartImportStepState({
        pipelineStage: 'rules',
        importStatus: 'completed'
      })
    ).toBe('done')
    expect(
      resolveColdStartImportStepState({
        pipelineStage: 'ai',
        importStatus: 'completed'
      })
    ).toBe('done')
    expect(
      resolveColdStartImportStepState({
        pipelineStage: 'done',
        importStatus: 'completed'
      })
    ).toBe('done')
  })

  it('idle / rules 未完成导入 / ai 未完成导入 → hidden', () => {
    expect(
      resolveColdStartImportStepState({
        pipelineStage: 'idle',
        importStatus: null
      })
    ).toBe('hidden')
    expect(
      resolveColdStartImportStepState({
        pipelineStage: 'rules',
        importStatus: null
      })
    ).toBe('hidden')
    expect(
      resolveColdStartImportStepState({
        pipelineStage: 'rules',
        importStatus: 'pending'
      })
    ).toBe('hidden')
    expect(
      resolveColdStartImportStepState({
        pipelineStage: 'ai',
        importStatus: 'running'
      })
    ).toBe('hidden')
    expect(
      resolveColdStartImportStepState({
        pipelineStage: 'done',
        importStatus: null
      })
    ).toBe('hidden')
  })
})

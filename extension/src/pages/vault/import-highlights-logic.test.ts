import { describe, expect, it } from 'vitest'

import type { ImportPreviewResult } from '@/application/import/import-types'
import {
  applyParseResultToAccumulator,
  canConfirmImportPreview,
  createEmptyParseAccumulator,
  formatImportPreviewSampleLine,
  IMPORT_HIGHLIGHTS_FILE_ACCEPT,
  IMPORT_HIGHLIGHTS_STAGE_HEIGHT,
  mergeImportReportWithParseSkipped,
  resolvePhaseAfterFiles
} from '@/pages/vault/import-highlights-logic'

describe('import-highlights-logic', () => {
  it('IMPORT_HIGHLIGHTS_FILE_ACCEPT：纯扩展名、无 MIME 斜杠', () => {
    expect(IMPORT_HIGHLIGHTS_FILE_ACCEPT).toBe('.zip,.md,.markdown,.txt,.csv,.json,.html,.htm')
    expect(IMPORT_HIGHLIGHTS_FILE_ACCEPT).not.toMatch(/\//u)
  })

  it('IMPORT_HIGHLIGHTS_STAGE_HEIGHT：四态固定舞台高度常量（顶栏+舞台+底栏三段全显）', () => {
    expect(IMPORT_HIGHLIGHTS_STAGE_HEIGHT).toBe('26rem')
  })

  it('多文件全读失败 → error', () => {
    const acc = createEmptyParseAccumulator()
    acc.fileReadErrors.push({ fileName: 'a.md', message: 'import_empty_input' })
    expect(resolvePhaseAfterFiles(acc, 1)).toEqual({
      phase: 'error',
      errorCode: 'all_files_unreadable'
    })
  })

  it('仅书签 HTML → bookmark_html', () => {
    const acc = createEmptyParseAccumulator()
    applyParseResultToAccumulator(acc, 'bm.html', {
      kind: 'bookmark_html',
      detectedFormat: 'bookmark_html',
      candidates: [],
      skipped: [],
      bookmarkCount: 12
    })
    expect(resolvePhaseAfterFiles(acc, 1)).toEqual({ phase: 'bookmark_html', bookmarkCount: 12 })
  })

  it('有候选 → preview', () => {
    const acc = createEmptyParseAccumulator()
    applyParseResultToAccumulator(acc, 'a.md', {
      kind: 'candidates',
      detectedFormat: 'markdown',
      candidates: [
        {
          text: 'hello',
          tags: [],
          originPath: 'a.md',
          dedupeKey: 'k'
        }
      ],
      skipped: []
    })
    expect(resolvePhaseAfterFiles(acc, 1)).toEqual({ phase: 'preview' })
  })

  it('单文件失败另一文件有候选 → preview（不整批拒绝）', () => {
    const acc = createEmptyParseAccumulator()
    acc.fileReadErrors.push({ fileName: 'bad.bin', message: 'fail' })
    applyParseResultToAccumulator(acc, 'ok.md', {
      kind: 'candidates',
      detectedFormat: 'markdown',
      candidates: [
        {
          text: 'x',
          tags: [],
          originPath: 'ok.md',
          dedupeKey: 'k2'
        }
      ],
      skipped: []
    })
    expect(resolvePhaseAfterFiles(acc, 2)).toEqual({ phase: 'preview' })
  })

  it('新增为零禁用确认', () => {
    const preview: ImportPreviewResult = {
      newCount: 0,
      duplicateCount: 1,
      withinBatchDuplicateCount: 0,
      sampleNewEntries: []
    }
    expect(canConfirmImportPreview(preview)).toBe(false)
    expect(canConfirmImportPreview({ ...preview, newCount: 2 })).toBe(true)
  })

  it('抽样行：无标题用正文首行', () => {
    expect(
      formatImportPreviewSampleLine({
        text: 'first line\nsecond',
        originPath: 'x.md'
      })
    ).toBe('first line')
  })

  it('完成态：parse skipped 并入失败计数与明细', () => {
    const merged = mergeImportReportWithParseSkipped(
      {
        batchId: 'b1',
        importedCount: 7,
        duplicateCount: 0,
        failedCount: 0,
        failures: [],
        noteOverflowCount: 0,
        notesMergedCount: 0
      },
      [
        { path: 'mixed.md#8', reason: 'empty' },
        { path: 'mixed.md#9', reason: 'too_large' }
      ]
    )
    expect(merged.importedCount).toBe(7)
    expect(merged.failedCount).toBe(2)
    expect(merged.failures).toEqual([
      { path: 'mixed.md#8', reason: 'empty' },
      { path: 'mixed.md#9', reason: 'too_large' }
    ])
  })
})

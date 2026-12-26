import { describe, expect, it, vi } from 'vitest'

import type {
  ImportPreviewResult,
  ImportReport,
  ImportUndoResult
} from '@/application/import/import-types'
import type { ImportCandidate, ImportParseResult } from '@/core/import/import-candidate'
import { useImportHighlights } from '@/pages/vault/use-import-highlights'

function makeFile(name: string): File {
  return new File(['body'], name, { type: 'text/plain' })
}

describe('useImportHighlights', () => {
  it('idle → preview → importing → done 全路径', async () => {
    const candidate: ImportCandidate = {
      text: 'a',
      tags: [],
      originPath: 'a.md',
      dedupeKey: 'k'
    }
    const parseResult: ImportParseResult = {
      kind: 'candidates',
      detectedFormat: 'markdown',
      candidates: [candidate],
      skipped: []
    }
    const preview: ImportPreviewResult = {
      newCount: 1,
      duplicateCount: 0,
      withinBatchDuplicateCount: 0,
      sampleNewEntries: [{ text: 'a', originPath: 'a.md' }]
    }
    const report: ImportReport = {
      batchId: 'batch-1',
      importedCount: 1,
      duplicateCount: 0,
      failedCount: 0,
      failures: [],
      noteOverflowCount: 0,
      notesMergedCount: 0
    }

    const deps = {
      parseFile: vi.fn(async () => parseResult),
      preview: vi.fn(async () => preview),
      commit: vi.fn(async (_c, _m, onProgress) => {
        onProgress?.(1, 1)
        return report
      }),
      undo: vi.fn(async () => ({
        deletedCount: 1,
        retainedEditedCount: 0,
        missingCount: 0,
        ownerMismatch: false
      })),
      readFileBytes: vi.fn(async () => new Uint8Array([1]))
    }

    const flow = useImportHighlights(deps)
    await flow.ingestFiles([makeFile('a.md')])
    expect(flow.phase.value).toBe('preview')
    expect(flow.canConfirm.value).toBe(true)

    await flow.confirmImport()
    expect(flow.phase.value).toBe('done')
    expect(flow.importReport.value?.batchId).toBe('batch-1')

    await flow.undoLastImport()
    expect(flow.undoPerformed.value).toBe(true)
    await flow.undoLastImport()
    expect(deps.undo).toHaveBeenCalledTimes(1)
  })

  it('bookmark_html 分支', async () => {
    const deps = {
      parseFile: vi.fn(async () => ({
        kind: 'bookmark_html' as const,
        detectedFormat: 'bookmark_html',
        candidates: [],
        skipped: [],
        bookmarkCount: 3
      })),
      preview: vi.fn(),
      commit: vi.fn(),
      undo: vi.fn(),
      readFileBytes: vi.fn(async () => new Uint8Array([1]))
    }
    const flow = useImportHighlights(deps)
    await flow.ingestFiles([makeFile('bookmarks.html')])
    expect(flow.phase.value).toBe('bookmark_html')
    expect(flow.bookmarkHtmlCount.value).toBe(3)
    expect(deps.preview).not.toHaveBeenCalled()
  })

  it('commit 失败 → error', async () => {
    const candidate: ImportCandidate = {
      text: 'a',
      tags: [],
      originPath: 'a.md',
      dedupeKey: 'k'
    }
    const deps = {
      parseFile: vi.fn(async () => ({
        kind: 'candidates' as const,
        detectedFormat: 'markdown',
        candidates: [candidate],
        skipped: []
      })),
      preview: vi.fn(async () => ({
        newCount: 1,
        duplicateCount: 0,
        withinBatchDuplicateCount: 0,
        sampleNewEntries: []
      })),
      commit: vi.fn(async () => {
        throw new Error('fail')
      }),
      undo: vi.fn(),
      readFileBytes: vi.fn(async () => new Uint8Array([1]))
    }
    const flow = useImportHighlights(deps)
    await flow.ingestFiles([makeFile('a.md')])
    await flow.confirmImport()
    expect(flow.phase.value).toBe('error')
  })

  it('undo ownerMismatch 结果可展示', async () => {
    const undoRes: ImportUndoResult = {
      deletedCount: 0,
      retainedEditedCount: 0,
      missingCount: 0,
      ownerMismatch: true
    }
    const deps = {
      parseFile: vi.fn(async () => ({
        kind: 'candidates' as const,
        detectedFormat: 'plain_text',
        candidates: [{ text: 'x', tags: [], originPath: 't.txt', dedupeKey: 'k' }],
        skipped: []
      })),
      preview: vi.fn(async () => ({
        newCount: 1,
        duplicateCount: 0,
        withinBatchDuplicateCount: 0,
        sampleNewEntries: []
      })),
      commit: vi.fn(async () => ({
        batchId: 'b',
        importedCount: 1,
        duplicateCount: 0,
        failedCount: 0,
        failures: [],
        noteOverflowCount: 0,
        notesMergedCount: 0
      })),
      undo: vi.fn(async () => undoRes),
      readFileBytes: vi.fn(async () => new Uint8Array([1]))
    }
    const flow = useImportHighlights(deps)
    await flow.ingestFiles([makeFile('t.txt')])
    await flow.confirmImport()
    await flow.undoLastImport()
    expect(flow.undoResult.value?.ownerMismatch).toBe(true)
  })

  it('parse 超时 → error（不无限 parsing）', async () => {
    const deps = {
      parseFile: vi.fn(() => new Promise<ImportParseResult>(() => {})),
      preview: vi.fn(),
      commit: vi.fn(),
      undo: vi.fn(),
      readFileBytes: vi.fn(async () => new Uint8Array([1])),
      ingestStepTimeoutMs: 40
    }
    const flow = useImportHighlights(deps)
    await flow.ingestFiles([makeFile('hang.zip')])
    expect(flow.phase.value).toBe('error')
    expect(flow.errorMessageKey.value).toBe('import_error_all_files_unreadable')
    expect(deps.preview).not.toHaveBeenCalled()
  })

  it('preview 超时 → error', async () => {
    const candidate: ImportCandidate = {
      text: 'a',
      tags: [],
      originPath: 'a.md',
      dedupeKey: 'k'
    }
    const deps = {
      parseFile: vi.fn(async () => ({
        kind: 'candidates' as const,
        detectedFormat: 'markdown',
        candidates: [candidate],
        skipped: []
      })),
      preview: vi.fn(() => new Promise<ImportPreviewResult>(() => {})),
      commit: vi.fn(),
      undo: vi.fn(),
      readFileBytes: vi.fn(async () => new Uint8Array([1])),
      ingestStepTimeoutMs: 40
    }
    const flow = useImportHighlights(deps)
    await flow.ingestFiles([makeFile('a.md')])
    expect(flow.phase.value).toBe('error')
    expect(flow.errorMessageKey.value).toBe('import_error_all_files_unreadable')
  })
})

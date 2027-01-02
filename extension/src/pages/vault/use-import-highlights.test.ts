import { describe, expect, it, vi } from 'vitest'

import type {
  ImportPreviewResult,
  ImportReport,
  ImportUndoResult
} from '@/application/import/import-types'
import type { ImportCandidate, ImportParseResult } from '@/core/import/import-candidate'
import { useImportHighlights, type ImportHighlightsDeps } from '@/pages/vault/use-import-highlights'

function makeFile(name: string): File {
  return new File(['body'], name, { type: 'text/plain' })
}

function baseDeps(overrides: Partial<ImportHighlightsDeps>): ImportHighlightsDeps {
  return {
    parseFile: vi.fn(),
    preview: vi.fn(),
    previewBackup: vi.fn(),
    commit: vi.fn(),
    commitBackup: vi.fn(),
    undo: vi.fn(),
    readFileBytes: vi.fn(async () => new Uint8Array([1])),
    ...overrides
  }
}

describe('useImportHighlights', () => {
  it('选文件后进入 preview 暂存，用户确认后落库 done；撤销中途生效', async () => {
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

    const deps = baseDeps({
      parseFile: vi.fn(async () => parseResult),
      preview: vi.fn(async () => preview),
      commit: vi.fn(async () => report),
      undo: vi.fn(async () => ({
        deletedCount: 1,
        retainedEditedCount: 0,
        missingCount: 0,
        ownerMismatch: false
      })),
      readFileBytes: vi.fn(async () => new Uint8Array([1]))
    })

    const flow = useImportHighlights(deps)
    await flow.ingestFiles([makeFile('a.md')])
    expect(flow.phase.value).toBe('preview')
    expect(flow.canConfirm.value).toBe(true)
    expect(flow.importFileLabel.value).toBe('a.md')
    expect(deps.preview).toHaveBeenCalledOnce()
    expect(deps.commit).not.toHaveBeenCalled()

    await flow.confirmImport()
    expect(flow.phase.value).toBe('done')
    expect(flow.importReport.value?.batchId).toBe('batch-1')
    expect(flow.importReport.value?.importedCount).toBe(1)
    expect(deps.commit).toHaveBeenCalledOnce()

    await flow.undoLastImport()
    expect(flow.undoPerformed.value).toBe(true)
    await flow.undoLastImport()
    expect(deps.undo).toHaveBeenCalledTimes(1)
  })

  it('完成态：parse empty/too_large 并入失败摞（7 新增 + 2 失败）', async () => {
    const candidates: ImportCandidate[] = Array.from({ length: 7 }, (_, i) => ({
      text: `body ${i + 1}`,
      tags: [],
      originPath: `mixed.md#${i + 1}`,
      dedupeKey: `k${i + 1}`,
      title: `正常${i + 1}`
    }))
    const deps = baseDeps({
      parseFile: vi.fn(async () => ({
        kind: 'candidates' as const,
        detectedFormat: 'markdown',
        candidates,
        skipped: [
          { path: 'mixed.md#8', reason: 'empty' as const },
          { path: 'mixed.md#9', reason: 'too_large' as const }
        ]
      })),
      preview: vi.fn(async () => ({
        newCount: 7,
        duplicateCount: 0,
        withinBatchDuplicateCount: 0,
        sampleNewEntries: candidates.slice(0, 1).map(c => ({
          text: c.text,
          originPath: c.originPath,
          title: c.title
        }))
      })),
      commit: vi.fn(async () => ({
        batchId: 'mixed-batch',
        importedCount: 7,
        duplicateCount: 0,
        failedCount: 0,
        failures: [],
        noteOverflowCount: 0,
        notesMergedCount: 0
      })),
      readFileBytes: vi.fn(async () => new Uint8Array([1]))
    })
    const flow = useImportHighlights(deps)
    await flow.ingestFiles([makeFile('mixed.md')])
    expect(flow.phase.value).toBe('preview')
    expect(flow.canConfirm.value).toBe(true)
    expect(deps.commit).not.toHaveBeenCalled()
    await flow.confirmImport()
    expect(flow.phase.value).toBe('done')
    expect(flow.importReport.value?.importedCount).toBe(7)
    expect(flow.importReport.value?.failedCount).toBe(2)
    expect(flow.importReport.value?.failures).toEqual([
      { path: 'mixed.md#8', reason: 'empty' },
      { path: 'mixed.md#9', reason: 'too_large' }
    ])
  })

  it('bookmark_html 分支', async () => {
    const deps = baseDeps({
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
    })
    const flow = useImportHighlights(deps)
    await flow.ingestFiles([makeFile('bookmarks.html')])
    expect(flow.phase.value).toBe('bookmark_html')
    expect(flow.bookmarkHtmlCount.value).toBe(3)
    expect(deps.preview).not.toHaveBeenCalled()
  })

  it('自家 Backup：先入 preview，确认后走 commitBackup；撤销中途生效', async () => {
    const content = '{"ownerId":"x","items":[]}'
    const deps = baseDeps({
      parseFile: vi.fn(async () => ({
        kind: 'local_memory_backup' as const,
        detectedFormat: 'local_memory_backup',
        candidates: [],
        skipped: [],
        backupContent: content
      })),
      preview: vi.fn(),
      previewBackup: vi.fn(async () => ({
        newCount: 2,
        duplicateCount: 1,
        withinBatchDuplicateCount: 0,
        unrecognizedCount: 1,
        sampleNewEntries: [{ text: 'a', originPath: 'backup#1' }]
      })),
      commit: vi.fn(),
      commitBackup: vi.fn(async () => ({
        batchId: 'backup-batch',
        importedCount: 2,
        duplicateCount: 0,
        failedCount: 1,
        failures: [{ path: 'b.json', reason: 'skipped:1' }],
        noteOverflowCount: 0,
        notesMergedCount: 0
      })),
      undo: vi.fn(async () => ({
        deletedCount: 2,
        retainedEditedCount: 0,
        missingCount: 0,
        ownerMismatch: false
      })),
      readFileBytes: vi.fn(async () => new Uint8Array([1]))
    })
    const flow = useImportHighlights(deps)
    await flow.ingestFiles([makeFile('backup.json')])
    expect(flow.phase.value).toBe('preview')
    expect(flow.canConfirm.value).toBe(true)
    expect(deps.previewBackup).toHaveBeenCalledWith(content)
    expect(deps.preview).not.toHaveBeenCalled()
    expect(deps.commitBackup).not.toHaveBeenCalled()

    await flow.confirmImport()
    expect(flow.phase.value).toBe('done')
    expect(deps.commitBackup).toHaveBeenCalledOnce()
    expect(deps.commit).not.toHaveBeenCalled()
    expect(flow.importReport.value?.importedCount).toBe(2)
    expect(flow.importReport.value?.failedCount).toBe(1)

    await flow.undoLastImport()
    expect(flow.undoPerformed.value).toBe(true)
    expect(deps.undo).toHaveBeenCalledWith('backup-batch', expect.any(Function))
  })

  it('同包二次导入：全已有 → 停封箱、不演拆箱、不落库', async () => {
    const content = '{"ownerId":"x","items":[]}'
    const deps = baseDeps({
      parseFile: vi.fn(async () => ({
        kind: 'local_memory_backup' as const,
        detectedFormat: 'local_memory_backup',
        candidates: [],
        skipped: [],
        backupContent: content
      })),
      previewBackup: vi.fn(async () => ({
        newCount: 0,
        duplicateCount: 3,
        withinBatchDuplicateCount: 0,
        unrecognizedCount: 0,
        sampleNewEntries: []
      })),
      commitBackup: vi.fn(),
      readFileBytes: vi.fn(async () => new Uint8Array([1]))
    })
    const flow = useImportHighlights(deps)
    await flow.ingestFiles([makeFile('backup.json')])
    expect(flow.phase.value).toBe('preview')
    expect(flow.canConfirm.value).toBe(false)
    expect(flow.preview.value?.duplicateCount).toBe(3)
    expect(deps.commitBackup).not.toHaveBeenCalled()
    await flow.confirmImport()
    expect(deps.commitBackup).not.toHaveBeenCalled()
  })

  it('md 全已有 → 停封箱、不落库', async () => {
    const candidate: ImportCandidate = {
      text: 'a',
      tags: [],
      originPath: 'a.md',
      dedupeKey: 'k'
    }
    const deps = baseDeps({
      parseFile: vi.fn(async () => ({
        kind: 'candidates' as const,
        detectedFormat: 'markdown',
        candidates: [candidate],
        skipped: []
      })),
      preview: vi.fn(async () => ({
        newCount: 0,
        duplicateCount: 1,
        withinBatchDuplicateCount: 0,
        sampleNewEntries: []
      })),
      commit: vi.fn(),
      readFileBytes: vi.fn(async () => new Uint8Array([1]))
    })
    const flow = useImportHighlights(deps)
    await flow.ingestFiles([makeFile('a.md')])
    expect(flow.phase.value).toBe('preview')
    expect(deps.commit).not.toHaveBeenCalled()
  })

  it('损坏 Backup → backup_error 明示（非误导 0 条预览）', async () => {
    const deps = baseDeps({
      parseFile: vi.fn(async () => ({
        kind: 'local_memory_backup_error' as const,
        detectedFormat: 'local_memory_backup',
        candidates: [],
        skipped: [],
        backupErrorCode: 'LOCAL_IMPORT_INVALID_FORMAT' as const
      })),
      preview: vi.fn(),
      commit: vi.fn(),
      undo: vi.fn(),
      readFileBytes: vi.fn(async () => new Uint8Array([1]))
    })
    const flow = useImportHighlights(deps)
    await flow.ingestFiles([makeFile('bad.json')])
    expect(flow.phase.value).toBe('backup_error')
    expect(flow.errorMessageKey.value).toBe('import_backup_error_invalid')
    expect(deps.preview).not.toHaveBeenCalled()
    expect(deps.previewBackup).not.toHaveBeenCalled()
  })

  it('commit 失败 → error', async () => {
    const candidate: ImportCandidate = {
      text: 'a',
      tags: [],
      originPath: 'a.md',
      dedupeKey: 'k'
    }
    const deps = baseDeps({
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
    })
    const flow = useImportHighlights(deps)
    await flow.ingestFiles([makeFile('a.md')])
    expect(flow.phase.value).toBe('preview')
    await flow.confirmImport()
    expect(flow.phase.value).toBe('error')
    expect(deps.commit).toHaveBeenCalledOnce()
  })

  it('undo ownerMismatch → 失败明示、不标 performed', async () => {
    const undoRes: ImportUndoResult = {
      deletedCount: 0,
      retainedEditedCount: 0,
      missingCount: 0,
      ownerMismatch: true
    }
    const deps = baseDeps({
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
    })
    const flow = useImportHighlights(deps)
    await flow.ingestFiles([makeFile('t.txt')])
    expect(flow.phase.value).toBe('preview')
    await flow.confirmImport()
    expect(flow.phase.value).toBe('done')
    await flow.undoLastImport()
    expect(flow.undoResult.value?.ownerMismatch).toBe(true)
    expect(flow.undoPerformed.value).toBe(false)
    expect(flow.undoFailed.value).toBe(true)
    expect(flow.undoErrorKey.value).toBe('import_undo_owner_mismatch')
  })

  it('undo 抛错 → undoFailed，不假装成功', async () => {
    const deps = baseDeps({
      parseFile: vi.fn(async () => ({
        kind: 'candidates' as const,
        detectedFormat: 'markdown',
        candidates: [{ text: 'a', tags: [], originPath: 'a.md', dedupeKey: 'k' }],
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
      undo: vi.fn(async () => {
        throw new Error('idb')
      }),
      readFileBytes: vi.fn(async () => new Uint8Array([1]))
    })
    const flow = useImportHighlights(deps)
    await flow.ingestFiles([makeFile('a.md')])
    await flow.confirmImport()
    await flow.undoLastImport()
    expect(flow.undoPerformed.value).toBe(false)
    expect(flow.undoFailed.value).toBe(true)
    expect(flow.undoErrorKey.value).toBe('import_undo_failed')
  })

  it('parse 超时 → error（不无限 parsing）', async () => {
    const deps = baseDeps({
      parseFile: vi.fn(() => new Promise<ImportParseResult>(() => {})),
      preview: vi.fn(),
      commit: vi.fn(),
      undo: vi.fn(),
      readFileBytes: vi.fn(async () => new Uint8Array([1])),
      ingestStepTimeoutMs: 40
    })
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
    const deps = baseDeps({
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
    })
    const flow = useImportHighlights(deps)
    await flow.ingestFiles([makeFile('a.md')])
    expect(flow.phase.value).toBe('error')
    expect(flow.errorMessageKey.value).toBe('import_error_all_files_unreadable')
  })

  it('导入中透传 onProgress 更新真实 done/total，并支持 cancelImport 中止信号', async () => {
    const candidates: ImportCandidate[] = Array.from({ length: 4 }, (_, i) => ({
      text: `item-${i}`,
      tags: [],
      originPath: `batch.md#${i}`,
      dedupeKey: `k-${i}`
    }))

    const state: {
      capturedSignal?: AbortSignal
      resolveCommit?: (report: ImportReport) => void
      progressCb?: (done: number, total: number) => void
    } = {}

    const deps = baseDeps({
      parseFile: vi.fn(async () => ({
        kind: 'candidates' as const,
        detectedFormat: 'markdown',
        candidates,
        skipped: []
      })),
      preview: vi.fn(async () => ({
        newCount: 4,
        duplicateCount: 0,
        withinBatchDuplicateCount: 0,
        sampleNewEntries: []
      })),
      commit: vi.fn((_c, meta, onProgress) => {
        state.capturedSignal = meta.signal
        state.progressCb = onProgress
        return new Promise<ImportReport>(resolve => {
          state.resolveCommit = resolve
        })
      }),
      readFileBytes: vi.fn(async () => new Uint8Array([1]))
    })

    const flow = useImportHighlights(deps)
    await flow.ingestFiles([makeFile('batch.md')])
    expect(flow.phase.value).toBe('preview')
    const confirmPromise = flow.confirmImport()

    await vi.waitFor(() => {
      expect(flow.phase.value).toBe('importing')
    })
    expect(flow.importProgress.value).toEqual({ done: 0, total: 4 })

    state.progressCb?.(2, 4)
    expect(flow.importProgress.value).toEqual({ done: 2, total: 4 })

    expect(state.capturedSignal?.aborted).toBe(false)
    flow.cancelImport()
    expect(flow.importCancelling.value).toBe(true)
    expect(state.capturedSignal?.aborted).toBe(true)

    state.resolveCommit?.({
      batchId: 'cancelled-batch',
      importedCount: 2,
      duplicateCount: 0,
      failedCount: 0,
      failures: [],
      noteOverflowCount: 0,
      notesMergedCount: 0,
      cancelled: true
    })

    await confirmPromise
    expect(flow.phase.value).toBe('done')
    expect(flow.importCancelling.value).toBe(false)
    expect(flow.importReport.value?.cancelled).toBe(true)
    expect(flow.importReport.value?.importedCount).toBe(2)
  })

  it('预览态放弃/关闭（resetToIdle）：丢弃暂存候选、零写库，后续 confirmImport 无效', async () => {
    const candidate: ImportCandidate = {
      text: 'staged highlight',
      title: 'Staged Title',
      tags: [],
      originPath: 'notes.md#1',
      dedupeKey: 'k-staged'
    }
    const deps = baseDeps({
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
        sampleNewEntries: [
          { title: 'Staged Title', text: 'staged highlight', originPath: 'notes.md#1' }
        ]
      })),
      commit: vi.fn(),
      commitBackup: vi.fn(),
      readFileBytes: vi.fn(async () => new Uint8Array([1]))
    })

    const flow = useImportHighlights(deps)
    await flow.ingestFiles([makeFile('notes.md')])
    expect(flow.phase.value).toBe('preview')
    expect(flow.canConfirm.value).toBe(true)
    expect(flow.importFileLabel.value).toBe('notes.md')

    flow.resetToIdle()
    expect(flow.phase.value).toBe('idle')
    expect(flow.preview.value).toBeNull()
    expect(flow.importFileLabel.value).toBe('')
    expect(flow.canConfirm.value).toBe(false)
    expect(deps.commit).not.toHaveBeenCalled()
    expect(deps.commitBackup).not.toHaveBeenCalled()

    await flow.confirmImport()
    expect(deps.commit).not.toHaveBeenCalled()
    expect(deps.commitBackup).not.toHaveBeenCalled()
  })

  it('端到端回归：预览三数与真实入库数一致、放弃后零新增、重复文件二次导入新增为 0', async () => {
    const { parseImportFile } = await import('@/core/import/sniff-and-parse')
    const { previewImport } = await import('@/application/import/import-preview')
    const { commitImport } = await import('@/application/import/import-commit')
    const { buildImportCandidateDedupeKey } =
      await import('@/application/import/import-candidate-dedupe')
    const { createTextExcerptMemoryItem } = await import('@/core/memory/create-memory-item')
    const { buildImportPreviewSummary } = await import('@/pages/vault/import-highlights-logic')

    const vault: ReturnType<typeof createTextExcerptMemoryItem>[] = [
      createTextExcerptMemoryItem({
        ownerId: 'o',
        sourceLocalProfileId: 'p',
        payload: { selectedText: 'already in vault', pageTitle: 'Existing' },
        captureEntry: 'import',
        clues: { title: 'Existing', titleSource: 'user' }
      })
    ]
    const vaultKeys = new Set([
      buildImportCandidateDedupeKey({ text: 'already in vault', sourceUrl: undefined })
    ])

    const markdownText = [
      '# Existing',
      'already in vault',
      '',
      '# First New',
      'brand new excerpt alpha',
      '',
      '# Dup In Batch',
      'brand new excerpt alpha',
      '',
      '# Second New',
      'brand new excerpt beta'
    ].join('\n')
    const rawBytes = new TextEncoder().encode(markdownText)

    const deps = baseDeps({
      parseFile: parseImportFile,
      preview: candidates =>
        previewImport(candidates, {
          listActiveTextExcerpts: async () => [...vault]
        }),
      commit: (candidates, meta, onProgress) =>
        commitImport(candidates, meta, onProgress, {
          getOwnerId: async () => 'o',
          createTextExcerpt: async input => {
            const key = buildImportCandidateDedupeKey({
              text: input.payload.selectedText,
              sourceUrl: input.payload.sourceUrl
            })
            if (vaultKeys.has(key)) {
              return { item: vault[0]!, duplicate: true, mediaRefCount: 0 }
            }
            vaultKeys.add(key)
            const created = createTextExcerptMemoryItem({
              ownerId: 'o',
              sourceLocalProfileId: 'p',
              payload: input.payload,
              captureEntry: 'import',
              ...(input.clues ? { clues: input.clues } : {})
            })
            vault.push(created)
            return { item: created, duplicate: false, mediaRefCount: 0 }
          },
          bumpVaultRevision: async () => vault.length,
          scheduleCloudSync: () => undefined,
          scheduleEmbeddingMaintenance: () => undefined,
          prependBatchRecord: async () => undefined,
          appendImportNoteEntry: async () => null,
          mergeImportNoteOnDuplicate: async () => ({ merged: false, noteEntryId: null })
        }),
      readFileBytes: async () => rawBytes
    })

    const flow = useImportHighlights(deps)

    // 1) 首次选文件 → 预览三数准确，放弃后库内零新增
    await flow.ingestFiles([makeFile('reading.md')])
    expect(flow.phase.value).toBe('preview')
    expect(flow.preview.value).not.toBeNull()
    const summary1 = buildImportPreviewSummary(flow.preview.value!, flow.parseAccumulator.value)
    expect(summary1.newCount).toBe(2)
    expect(summary1.vaultDuplicateCount).toBe(1)
    expect(summary1.withinBatchDuplicateCount).toBe(1)
    expect(summary1.samples).toEqual(['First New', 'Second New'])
    expect(vault).toHaveLength(1)

    flow.resetToIdle()
    expect(vault).toHaveLength(1)

    // 2) 重新选同一文件并确认 → 真实入库数与预览 newCount 严格一致
    await flow.ingestFiles([makeFile('reading.md')])
    expect(flow.preview.value?.newCount).toBe(2)
    await flow.confirmImport()
    expect(flow.phase.value).toBe('done')
    expect(flow.importReport.value?.importedCount).toBe(2)
    expect(vault).toHaveLength(3)

    // 3) 同一文件二次导入 → 新增为 0、不可确认、零写库
    flow.resetToIdle()
    await flow.ingestFiles([makeFile('reading.md')])
    expect(flow.phase.value).toBe('preview')
    const summary2 = buildImportPreviewSummary(flow.preview.value!, flow.parseAccumulator.value)
    expect(summary2.newCount).toBe(0)
    expect(summary2.vaultDuplicateCount).toBeGreaterThanOrEqual(3)
    expect(summary2.zeroNewReason).toBe('all_duplicate')
    expect(flow.canConfirm.value).toBe(false)
    await flow.confirmImport()
    expect(vault).toHaveLength(3)
  })

  it('撤销进行中透传真实 done/total 进度并锁定 busyLocked', async () => {
    const state: {
      resolveUndo?: (res: ImportUndoResult) => void
      onProgress?: (done: number, total: number) => void
    } = {}
    const deps = baseDeps({
      parseFile: vi.fn(async () => ({
        kind: 'candidates' as const,
        detectedFormat: 'markdown',
        candidates: [{ text: 'a', tags: [], originPath: 'a.md', dedupeKey: 'k' }],
        skipped: []
      })),
      preview: vi.fn(async () => ({
        newCount: 1,
        duplicateCount: 0,
        withinBatchDuplicateCount: 0,
        sampleNewEntries: []
      })),
      commit: vi.fn(async () => ({
        batchId: 'undo-progress-batch',
        importedCount: 300,
        duplicateCount: 0,
        failedCount: 0,
        failures: [],
        noteOverflowCount: 0,
        notesMergedCount: 0
      })),
      undo: vi.fn((_batchId, onProgress) => {
        state.onProgress = onProgress
        return new Promise<ImportUndoResult>(resolve => {
          state.resolveUndo = resolve
        })
      }),
      readFileBytes: vi.fn(async () => new Uint8Array([1]))
    })

    const flow = useImportHighlights(deps)
    await flow.ingestFiles([makeFile('a.md')])
    await flow.confirmImport()

    const undoPromise = flow.undoLastImport()
    expect(flow.undoInFlight.value).toBe(true)
    expect(flow.busyLocked.value).toBe(true)
    expect(flow.undoProgress.value).toEqual({ done: 0, total: 300 })

    state.onProgress?.(200, 300)
    expect(flow.undoProgress.value).toEqual({ done: 200, total: 300 })

    state.onProgress?.(300, 300)
    state.resolveUndo?.({
      deletedCount: 300,
      retainedEditedCount: 0,
      missingCount: 0,
      ownerMismatch: false
    })
    await undoPromise

    expect(flow.undoInFlight.value).toBe(false)
    expect(flow.busyLocked.value).toBe(false)
    expect(flow.undoPerformed.value).toBe(true)
  })
})

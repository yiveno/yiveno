import { computed, ref, shallowRef } from 'vue'

import { commitImport } from '@/application/import/import-commit'
import { previewImport } from '@/application/import/import-preview'
import type { MessageKey } from '@/core/i18n/message-keys'
import type {
  ImportPreviewResult,
  ImportReport,
  ImportUndoResult
} from '@/application/import/import-types'
import { parseImportFile } from '@/core/import/sniff-and-parse'
import type { ImportCandidate } from '@/core/import/import-candidate'
import {
  applyParseResultToAccumulator,
  canConfirmImportPreview,
  createEmptyParseAccumulator,
  formatDetectedFormatsLabel,
  resolvePhaseAfterFiles,
  type ImportHighlightsPhase,
  type ImportParseAccumulator
} from '@/pages/vault/import-highlights-logic'

/** 单文件 parse / 整批 preview 各自上限；超时进 error，避免 parsing spinner 无限转。 */
export const IMPORT_INGEST_STEP_TIMEOUT_MS = 15_000

export type ImportHighlightsDeps = {
  parseFile: typeof parseImportFile
  preview: typeof previewImport
  commit: typeof commitImport
  undo: (batchId: string) => Promise<ImportUndoResult>
  readFileBytes: (file: File) => Promise<Uint8Array>
  /** 测试可缩短；生产默认 15s。 */
  ingestStepTimeoutMs?: number
}

async function defaultReadFileBytes(file: File): Promise<Uint8Array> {
  const buffer = await file.arrayBuffer()
  return new Uint8Array(buffer)
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`import_timeout:${label}`))
    }, ms)
    promise.then(
      value => {
        clearTimeout(timer)
        resolve(value)
      },
      error => {
        clearTimeout(timer)
        reject(error)
      }
    )
  })
}

const defaultDeps: ImportHighlightsDeps = {
  parseFile: parseImportFile,
  preview: previewImport,
  commit: commitImport,
  undo: async batchId => {
    const { undoImportBatch } = await import('@/application/import/import-undo')
    return undoImportBatch(batchId)
  },
  readFileBytes: defaultReadFileBytes
}

export function useImportHighlights(deps: ImportHighlightsDeps = defaultDeps) {
  const phase = ref<ImportHighlightsPhase>('idle')
  const parsingFileName = ref('')
  const parseAccumulator = shallowRef<ImportParseAccumulator>(createEmptyParseAccumulator())
  const preview = shallowRef<ImportPreviewResult | null>(null)
  const importProgressDone = ref(0)
  const importProgressTotal = ref(0)
  const importReport = shallowRef<ImportReport | null>(null)
  const importFileLabel = ref('')
  const errorMessageKey = ref<MessageKey>('import_error_parse_failed')
  const bookmarkHtmlCount = ref(0)
  const undoResult = shallowRef<ImportUndoResult | null>(null)
  const undoPerformed = ref(false)
  const importCandidates = shallowRef<ImportCandidate[]>([])

  const canConfirm = computed(() => canConfirmImportPreview(preview.value))
  const importingLocked = computed(() => phase.value === 'importing')

  function resetToIdle(): void {
    phase.value = 'idle'
    parsingFileName.value = ''
    parseAccumulator.value = createEmptyParseAccumulator()
    preview.value = null
    importProgressDone.value = 0
    importProgressTotal.value = 0
    importReport.value = null
    importFileLabel.value = ''
    errorMessageKey.value = 'import_error_parse_failed'
    bookmarkHtmlCount.value = 0
    undoResult.value = null
    undoPerformed.value = false
    importCandidates.value = []
  }

  async function ingestFiles(files: readonly File[]): Promise<void> {
    if (files.length === 0 || importingLocked.value) {
      return
    }
    const stepTimeoutMs = deps.ingestStepTimeoutMs ?? IMPORT_INGEST_STEP_TIMEOUT_MS
    const acc = createEmptyParseAccumulator()
    importFileLabel.value = files.length === 1 ? files[0]!.name : files.map(f => f.name).join(', ')

    for (const file of files) {
      phase.value = 'parsing'
      parsingFileName.value = file.name
      try {
        const result = await withTimeout(
          (async () => {
            const bytes = await deps.readFileBytes(file)
            return deps.parseFile({ fileName: file.name, bytes })
          })(),
          stepTimeoutMs,
          `parse:${file.name}`
        )
        applyParseResultToAccumulator(acc, file.name, result)
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        acc.fileReadErrors.push({ fileName: file.name, message })
      }
    }

    parseAccumulator.value = acc
    const resolution = resolvePhaseAfterFiles(acc, files.length)
    if (resolution.phase === 'error') {
      phase.value = 'error'
      errorMessageKey.value = 'import_error_all_files_unreadable'
      return
    }
    if (resolution.phase === 'bookmark_html') {
      phase.value = 'bookmark_html'
      bookmarkHtmlCount.value = resolution.bookmarkCount
      return
    }

    importCandidates.value = [...acc.candidates]
    try {
      const previewResult = await withTimeout(
        deps.preview(acc.candidates),
        stepTimeoutMs,
        'preview'
      )
      preview.value = previewResult
      phase.value = 'preview'
    } catch {
      phase.value = 'error'
      errorMessageKey.value = 'import_error_all_files_unreadable'
    }
  }

  async function confirmImport(): Promise<void> {
    if (!canConfirm.value || importCandidates.value.length === 0) {
      return
    }
    phase.value = 'importing'
    importProgressDone.value = 0
    importProgressTotal.value = importCandidates.value.length
    try {
      const report = await deps.commit(
        importCandidates.value,
        { fileName: importFileLabel.value || 'import' },
        (done, total) => {
          importProgressDone.value = done
          importProgressTotal.value = total
        }
      )
      importReport.value = report
      phase.value = 'done'
    } catch {
      phase.value = 'error'
      errorMessageKey.value = 'import_error_commit_failed'
    }
  }

  async function undoLastImport(): Promise<void> {
    if (undoPerformed.value || phase.value !== 'done') {
      return
    }
    const batchId = importReport.value?.batchId
    if (!batchId) {
      return
    }
    undoPerformed.value = true
    const result = await deps.undo(batchId)
    undoResult.value = result
  }

  function cancelToIdle(): void {
    if (importingLocked.value) {
      return
    }
    resetToIdle()
  }

  const detectedFormatLabel = computed(() =>
    formatDetectedFormatsLabel(parseAccumulator.value.detectedFormats)
  )

  return {
    phase,
    parsingFileName,
    parseAccumulator,
    preview,
    importProgressDone,
    importProgressTotal,
    importReport,
    importFileLabel,
    errorMessageKey,
    bookmarkHtmlCount,
    undoResult,
    undoPerformed,
    canConfirm,
    importingLocked,
    detectedFormatLabel,
    resetToIdle,
    ingestFiles,
    confirmImport,
    undoLastImport,
    cancelToIdle
  }
}

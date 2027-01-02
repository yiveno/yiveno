import { computed, ref, shallowRef } from 'vue'

import { commitImport } from '@/application/import/import-commit'
import { commitLocalMemoryBackupImport } from '@/application/import/commit-local-memory-envelope-import'
import { previewImport } from '@/application/import/import-preview'
import { previewLocalMemoryBackup } from '@/application/import/preview-local-memory-envelope'
import type { MessageKey } from '@/core/i18n/message-keys'
import { t } from '@/infrastructure/i18n/t'
import type {
  ImportPreviewResult,
  ImportReport,
  ImportUndoResult
} from '@/application/import/import-types'
import type { LocalMemoryBackupImportParseErrorCode } from '@/core/import/import-candidate'
import { parseImportFile } from '@/core/import/sniff-and-parse'
import type { ImportCandidate } from '@/core/import/import-candidate'
import {
  applyParseResultToAccumulator,
  canConfirmImportPreview,
  createEmptyParseAccumulator,
  formatDetectedFormatsLabel,
  mergeImportReportWithParseSkipped,
  resolvePhaseAfterFiles,
  type ImportHighlightsPhase,
  type ImportParseAccumulator
} from '@/pages/vault/import-highlights-logic'

/** 单文件 parse / 整批 preview 各自上限；超时进 error，避免 parsing spinner 无限转。 */
export const IMPORT_INGEST_STEP_TIMEOUT_MS = 15_000

export type ImportHighlightsDeps = {
  parseFile: typeof parseImportFile
  preview: typeof previewImport
  previewBackup: typeof previewLocalMemoryBackup
  commit: typeof commitImport
  commitBackup: typeof commitLocalMemoryBackupImport
  undo: (
    batchId: string,
    onProgress?: (done: number, total: number) => void
  ) => Promise<ImportUndoResult>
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
  previewBackup: previewLocalMemoryBackup,
  commit: commitImport,
  commitBackup: commitLocalMemoryBackupImport,
  undo: async (batchId, onProgress) => {
    const { undoImportBatch } = await import('@/application/import/import-undo')
    return undoImportBatch(batchId, undefined, onProgress)
  },
  readFileBytes: defaultReadFileBytes
}

const BACKUP_ERROR_MESSAGE_KEYS: Record<LocalMemoryBackupImportParseErrorCode, MessageKey> = {
  LOCAL_IMPORT_INVALID_FORMAT: 'import_backup_error_invalid',
  LOCAL_IMPORT_UNSUPPORTED_VERSION: 'import_backup_error_unsupported_version',
  LOCAL_IMPORT_EMPTY: 'import_backup_error_empty',
  LOCAL_IMPORT_TOO_LARGE: 'import_backup_error_too_large'
}

export function useImportHighlights(deps: ImportHighlightsDeps = defaultDeps) {
  const phase = ref<ImportHighlightsPhase>('idle')
  const parsingFileName = ref('')
  const parseAccumulator = shallowRef<ImportParseAccumulator>(createEmptyParseAccumulator())
  const preview = shallowRef<ImportPreviewResult | null>(null)
  const importReport = shallowRef<ImportReport | null>(null)
  const importFileLabel = ref('')
  const errorMessageKey = ref<MessageKey>('import_error_parse_failed')
  const backupErrorCode = ref<LocalMemoryBackupImportParseErrorCode | null>(null)
  const bookmarkHtmlCount = ref(0)
  const undoResult = shallowRef<ImportUndoResult | null>(null)
  const undoPerformed = ref(false)
  /** 撤销落库失败（含 ownerMismatch）；仪式停倒放回完成态 */
  const undoFailed = ref(false)
  const undoErrorKey = ref<MessageKey | null>(null)
  const undoInFlight = ref(false)
  const undoProgress = ref<{ done: number; total: number }>({ done: 0, total: 0 })
  const importCandidates = shallowRef<ImportCandidate[]>([])
  const backupContent = ref<string | null>(null)
  /** 最近一次选中的文件；失败重试可直接再 ingest，勿逼用户重选。 */
  const lastIngestFiles = shallowRef<File[]>([])
  const importProgress = ref<{ done: number; total: number }>({ done: 0, total: 0 })
  const importCancelling = ref(false)
  let activeAbortController: AbortController | null = null

  const canConfirm = computed(() => canConfirmImportPreview(preview.value))
  /** 解析 / 落库 / 撤销进行中：禁关弹窗、禁重复确认（真实忙态；不演进度条）。 */
  const busyLocked = computed(
    () => phase.value === 'parsing' || phase.value === 'importing' || undoInFlight.value
  )
  const isBackupImport = computed(() => backupContent.value != null)

  function resetToIdle(): void {
    phase.value = 'idle'
    parsingFileName.value = ''
    parseAccumulator.value = createEmptyParseAccumulator()
    preview.value = null
    importReport.value = null
    importFileLabel.value = ''
    errorMessageKey.value = 'import_error_parse_failed'
    backupErrorCode.value = null
    bookmarkHtmlCount.value = 0
    undoResult.value = null
    undoPerformed.value = false
    undoFailed.value = false
    undoErrorKey.value = null
    undoInFlight.value = false
    undoProgress.value = { done: 0, total: 0 }
    importCandidates.value = []
    backupContent.value = null
    lastIngestFiles.value = []
    importProgress.value = { done: 0, total: 0 }
    importCancelling.value = false
    activeAbortController?.abort()
    activeAbortController = null
  }

  /** 失败重试：有保留文件则直接再解析；否则回 idle 让用户重选。 */
  function retryLastIngest(): void {
    if (lastIngestFiles.value.length > 0) {
      void ingestFiles(lastIngestFiles.value)
      return
    }
    resetToIdle()
  }

  async function ingestFiles(files: readonly File[]): Promise<void> {
    if (files.length === 0 || busyLocked.value) {
      return
    }
    lastIngestFiles.value = [...files]
    const stepTimeoutMs = deps.ingestStepTimeoutMs ?? IMPORT_INGEST_STEP_TIMEOUT_MS
    const acc = createEmptyParseAccumulator()
    importFileLabel.value = files.length === 1 ? files[0]!.name : files.map(f => f.name).join(', ')
    phase.value = 'parsing'
    parsingFileName.value = files[0]!.name

    for (const file of files) {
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
    if (resolution.phase === 'backup_error') {
      phase.value = 'backup_error'
      backupErrorCode.value = resolution.errorCode
      errorMessageKey.value = BACKUP_ERROR_MESSAGE_KEYS[resolution.errorCode]
      return
    }
    if (resolution.phase === 'bookmark_html') {
      phase.value = 'bookmark_html'
      bookmarkHtmlCount.value = resolution.bookmarkCount
      return
    }

    backupContent.value = acc.backupContent
    importCandidates.value = [...acc.candidates]
    try {
      const previewResult = await withTimeout(
        acc.backupContent ? deps.previewBackup(acc.backupContent) : deps.preview(acc.candidates),
        stepTimeoutMs,
        'preview'
      )
      preview.value = previewResult
      // 统一进入预览态，待用户核对判断信息后再确认落库（新增为 0 时确认按钮禁用并明示原因）
      phase.value = 'preview'
    } catch {
      phase.value = 'error'
      errorMessageKey.value = 'import_error_all_files_unreadable'
    }
  }

  async function runCommit(): Promise<void> {
    const backup = backupContent.value
    if (!backup && importCandidates.value.length === 0) {
      return
    }
    phase.value = 'importing'
    importCancelling.value = false
    importProgress.value = backup
      ? { done: 0, total: 0 }
      : { done: 0, total: importCandidates.value.length }
    const controller = backup ? null : new AbortController()
    activeAbortController = controller
    try {
      const report = backup
        ? await deps.commitBackup(backup, {
            fileName: importFileLabel.value || 'backup.json'
          })
        : await deps.commit(
            importCandidates.value,
            {
              fileName: importFileLabel.value || 'import',
              signal: controller!.signal
            },
            (done, total) => {
              importProgress.value = { done, total }
            }
          )
      // Backup 跳过已在 commit 报告内；普通导入把 parse skipped 并入完成态失败摞
      importReport.value = backup
        ? report
        : mergeImportReportWithParseSkipped(report, parseAccumulator.value.skipped)
      phase.value = 'done'
    } catch {
      phase.value = 'error'
      errorMessageKey.value = 'import_error_commit_failed'
    } finally {
      activeAbortController = null
      importCancelling.value = false
    }
  }

  function cancelImport(): void {
    if (phase.value !== 'importing' || !activeAbortController || importCancelling.value) {
      return
    }
    importCancelling.value = true
    activeAbortController.abort()
  }

  /** 预览态确认落库：仅在有新增且非忙态时写入。 */
  async function confirmImport(): Promise<void> {
    if (busyLocked.value || !canConfirm.value) {
      return
    }
    await runCommit()
  }

  async function undoLastImport(): Promise<void> {
    if (undoPerformed.value || undoInFlight.value || phase.value !== 'done') {
      return
    }
    const batchId = importReport.value?.batchId
    if (!batchId) {
      return
    }
    // 与倒放动画并行：不先标 performed；失败则 undoFailed 让仪式中止
    undoInFlight.value = true
    undoProgress.value = { done: 0, total: importReport.value?.importedCount ?? 0 }
    undoFailed.value = false
    undoErrorKey.value = null
    undoResult.value = null
    try {
      const result = await deps.undo(batchId, (done, total) => {
        undoProgress.value = { done, total }
      })
      undoResult.value = result
      if (result.ownerMismatch) {
        undoFailed.value = true
        undoErrorKey.value = 'import_undo_owner_mismatch'
        return
      }
      undoPerformed.value = true
    } catch {
      undoFailed.value = true
      undoErrorKey.value = 'import_undo_failed'
    } finally {
      undoInFlight.value = false
    }
  }

  const detectedFormatLabel = computed(() =>
    formatDetectedFormatsLabel(parseAccumulator.value.detectedFormats, t)
  )

  return {
    phase,
    parsingFileName,
    parseAccumulator,
    preview,
    importReport,
    importFileLabel,
    errorMessageKey,
    backupErrorCode,
    bookmarkHtmlCount,
    undoResult,
    undoPerformed,
    undoFailed,
    undoErrorKey,
    undoInFlight,
    undoProgress,
    importProgress,
    importCancelling,
    canConfirm,
    busyLocked,
    isBackupImport,
    detectedFormatLabel,
    resetToIdle,
    retryLastIngest,
    ingestFiles,
    confirmImport,
    cancelImport,
    undoLastImport
  }
}

<script setup lang="ts">
/**
 * Vault 通用划重点文件导入：本机解析、预览去重、确认落库、批次撤销。
 */
import { computed, ref, watch } from 'vue'

import type { MessageKey } from '@/core/i18n/message-keys'
import type { ImportSkipReason } from '@/core/import/import-candidate'
import { openChromeBookmarkManager } from '@/infrastructure/browser/open-chrome-bookmark-manager'
import { t } from '@/infrastructure/i18n/t'
import {
  aggregateSkippedByReason,
  formatImportPreviewSampleLine,
  IMPORT_HIGHLIGHTS_FILE_ACCEPT
} from '@/pages/vault/import-highlights-logic'
import { useImportHighlights } from '@/pages/vault/use-import-highlights'
import AppButton from '@/ui/AppButton.vue'
import AppIcon from '@/ui/icons/AppIcon.vue'
import AppModal from '@/ui/AppModal.vue'
import AppSpinner from '@/ui/AppSpinner.vue'
import type { ImportUnboxRitualLabels } from '@/ui/import-unbox-ritual-meta'
import ImportUnboxRitual from '@/ui/ImportUnboxRitual.vue'

defineOptions({ name: 'ImportHighlightsModal' })

const props = defineProps<{
  open: boolean
}>()

const emit = defineEmits<{
  close: []
  imported: []
}>()

const fileInputRef = ref<HTMLInputElement | null>(null)
const dragActive = ref(false)

const {
  phase,
  parsingFileName,
  parseAccumulator,
  preview,
  importReport,
  errorMessageKey,
  bookmarkHtmlCount,
  undoResult,
  undoPerformed,
  canConfirm,
  busyLocked,
  detectedFormatLabel,
  resetToIdle,
  ingestFiles,
  confirmImport,
  undoLastImport,
  cancelToIdle
} = useImportHighlights()

const SKIP_REASON_ORDER: ImportSkipReason[] = [
  'empty',
  'binary',
  'too_large',
  'unsupported',
  'parse_error',
  'path_traversal',
  'attachment',
  'nested_archive'
]

const SKIP_REASON_KEYS: Record<ImportSkipReason, MessageKey> = {
  binary: 'import_skip_binary',
  empty: 'import_skip_empty',
  too_large: 'import_skip_too_large',
  unsupported: 'import_skip_unsupported',
  parse_error: 'import_skip_parse_error',
  path_traversal: 'import_skip_path_traversal',
  nested_archive: 'import_skip_nested_archive',
  attachment: 'import_skip_attachment'
}

watch(
  () => props.open,
  open => {
    if (!open) {
      resetToIdle()
    }
  }
)

const modalLoading = computed(() => busyLocked.value)

const previewSampleSlots = computed(() => {
  const samples = preview.value?.sampleNewEntries ?? []
  const rows: string[] = []
  for (let i = 0; i < 5; i += 1) {
    const sample = samples[i]
    rows.push(sample ? formatImportPreviewSampleLine(sample) : '')
  }
  return rows
})

const skippedReasonLines = computed(() => {
  const counts = aggregateSkippedByReason(parseAccumulator.value.skipped)
  const lines: string[] = []
  for (const reason of SKIP_REASON_ORDER) {
    const count = counts[reason]
    if (!count) {
      continue
    }
    lines.push(t(SKIP_REASON_KEYS[reason], [String(count)]))
  }
  const withinBatch = preview.value?.withinBatchDuplicateCount ?? 0
  if (withinBatch > 0) {
    lines.push(t('import_skip_within_batch', [String(withinBatch)]))
  }
  for (const err of parseAccumulator.value.fileReadErrors) {
    lines.push(t('import_file_failed_line', [err.fileName, err.message]))
  }
  return lines
})

const skippedTotal = computed(() => {
  const counts = aggregateSkippedByReason(parseAccumulator.value.skipped)
  let total = 0
  for (const reason of SKIP_REASON_ORDER) {
    total += counts[reason] ?? 0
  }
  total += preview.value?.withinBatchDuplicateCount ?? 0
  return total
})

function handleModalClose(): void {
  if (busyLocked.value) {
    return
  }
  emit('close')
}

function openFilePicker(): void {
  fileInputRef.value?.click()
}

async function onFilesSelected(fileList: FileList | null | undefined): Promise<void> {
  if (!fileList || fileList.length === 0) {
    return
  }
  await ingestFiles([...fileList])
  if (fileInputRef.value) {
    fileInputRef.value.value = ''
  }
}

function onFileInputChange(event: Event): void {
  const input = event.target as HTMLInputElement
  void onFilesSelected(input.files)
}

function onDrop(event: DragEvent): void {
  event.preventDefault()
  dragActive.value = false
  void onFilesSelected(event.dataTransfer?.files)
}

function onDragOver(event: DragEvent): void {
  event.preventDefault()
  dragActive.value = true
}

function onDragLeave(): void {
  dragActive.value = false
}

async function handleConfirm(): Promise<void> {
  await confirmImport()
  if (phase.value === 'done') {
    emit('imported')
  }
}

function handleCancelPreview(): void {
  cancelToIdle()
}

async function openBookmarkManager(): Promise<void> {
  await openChromeBookmarkManager()
}

const unboxLabels = computed<ImportUnboxRitualLabels>(() => ({
  regionAria: t('import_unbox_region_aria'),
  stageAria: t('import_unbox_stage_aria'),
  titleAnimating: t('import_unbox_title_animating'),
  titleAnimatingWithFails: t('import_unbox_title_animating_with_fails'),
  titleSettled: t('import_unbox_title_settled'),
  titleSettledWithFails: failCount => t('import_unbox_title_settled_with_fails', [failCount]),
  titleUndone: t('import_unbox_title_undone'),
  skip: t('import_unbox_skip'),
  statusShelved: t('import_unbox_status_shelved'),
  statusUndone: t('import_unbox_status_undone'),
  shelvedCount: count => t('import_unbox_shelved_count', [count]),
  undoneCount: count => t('import_unbox_undone_count', [count]),
  failedCount: count => t('import_unbox_failed_count', [count]),
  shelfTitle: t('import_unbox_shelf_title'),
  shelfCount: count => t('import_unbox_shelf_count', [count]),
  failTagAria: t('import_unbox_fail_tag_aria'),
  failDrawerTitle: t('import_unbox_fail_drawer_title'),
  failDrawerClose: t('import_unbox_fail_drawer_close'),
  undo: t('import_unbox_undo')
}))

async function handleUnboxUndo(): Promise<void> {
  await undoLastImport()
}
</script>

<template>
  <AppModal
    :open="open"
    size="md"
    body-overflow="hidden"
    :title="t('import_modal_title')"
    :description="t('import_modal_description')"
    :loading="modalLoading"
    :show-close-button="!modalLoading"
    :close-on-escape="!modalLoading"
    @close="handleModalClose"
  >
    <input
      ref="fileInputRef"
      type="file"
      class="import-highlights-file-input ui-visually-hidden"
      multiple
      :accept="IMPORT_HIGHLIGHTS_FILE_ACCEPT"
      tabindex="-1"
      aria-hidden="true"
      @change="onFileInputChange"
    />

    <div class="import-highlights-stage">
      <template v-if="phase === 'idle'">
        <div
          class="import-highlights-dropzone"
          :class="{ 'import-highlights-dropzone--active': dragActive }"
          @dragover="onDragOver"
          @dragleave="onDragLeave"
          @drop="onDrop"
        >
          <p class="import-highlights-lead ui-muted-meta">{{ t('import_idle_lead') }}</p>
          <p class="import-highlights-formats ui-muted-meta">{{ t('import_idle_formats') }}</p>
          <p class="import-highlights-privacy ui-muted-meta">{{ t('import_idle_privacy') }}</p>
          <AppButton type="button" variant="outlined" @click="openFilePicker">
            <AppIcon name="upload" size="18px" />
            {{ t('import_pick_files') }}
          </AppButton>
        </div>
      </template>

      <template v-else-if="phase === 'parsing'">
        <div class="import-highlights-center">
          <AppSpinner size="var(--text-title)" :aria-label="t('import_parsing_aria')" />
          <p class="import-highlights-status">{{ t('import_parsing_file', [parsingFileName]) }}</p>
        </div>
      </template>

      <template v-else-if="phase === 'preview' && preview">
        <p class="import-highlights-format">
          {{ t('import_preview_format', [detectedFormatLabel]) }}
        </p>
        <div
          class="import-highlights-stats"
          role="group"
          :aria-label="t('import_preview_stats_aria')"
        >
          <div class="import-highlights-stat">
            <span class="import-highlights-stat__value">{{ preview.newCount }}</span>
            <span class="import-highlights-stat__label">{{ t('import_preview_stat_new') }}</span>
          </div>
          <div class="import-highlights-stat">
            <span class="import-highlights-stat__value">{{ preview.duplicateCount }}</span>
            <span class="import-highlights-stat__label">{{
              t('import_preview_stat_duplicate')
            }}</span>
          </div>
          <div class="import-highlights-stat">
            <span class="import-highlights-stat__value">{{ skippedTotal }}</span>
            <span class="import-highlights-stat__label">{{
              t('import_preview_stat_skipped')
            }}</span>
          </div>
        </div>
        <p v-if="skippedReasonLines.length > 0" class="import-highlights-skipped ui-muted-meta">
          <span v-for="(line, index) in skippedReasonLines" :key="index">{{ line }}</span>
        </p>
        <p class="import-highlights-sample-heading">{{ t('import_preview_sample_heading') }}</p>
        <ul class="import-highlights-samples" aria-live="polite">
          <li
            v-for="(line, index) in previewSampleSlots"
            :key="index"
            class="import-highlights-sample-row"
            :class="{ 'import-highlights-sample-row--empty': !line }"
          >
            {{ line || '\u00a0' }}
          </li>
        </ul>
      </template>

      <template v-else-if="phase === 'importing'">
        <div class="import-highlights-center">
          <p class="import-highlights-status" role="status">{{ t('import_importing_aria') }}</p>
        </div>
      </template>

      <template v-else-if="phase === 'done' && importReport">
        <ImportUnboxRitual
          :imported-count="importReport.importedCount"
          :failed-count="importReport.failedCount"
          :failures="importReport.failures"
          :labels="unboxLabels"
          :undone="undoPerformed"
          @undo="() => void handleUnboxUndo()"
        />
        <p v-if="undoResult?.ownerMismatch" class="import-highlights-warn">
          {{ t('import_undo_owner_mismatch') }}
        </p>
        <p v-else-if="undoResult" class="import-highlights-undo-result ui-muted-meta">
          {{
            t('import_undo_result', [
              String(undoResult.deletedCount),
              String(undoResult.retainedEditedCount)
            ])
          }}
        </p>
        <p
          v-if="!undoPerformed && importReport.noteOverflowCount > 0"
          class="import-highlights-undo-result ui-muted-meta"
        >
          {{ t('import_done_note_overflow', [String(importReport.noteOverflowCount)]) }}
        </p>
      </template>

      <template v-else-if="phase === 'bookmark_html'">
        <p class="import-highlights-lead">
          {{ t('import_bookmark_html_body', [String(bookmarkHtmlCount)]) }}
        </p>
        <ol class="import-highlights-steps">
          <li>{{ t('import_bookmark_html_step1') }}</li>
          <li>{{ t('import_bookmark_html_step2') }}</li>
          <li>{{ t('import_bookmark_html_step3') }}</li>
        </ol>
        <AppButton type="button" variant="outlined" @click="() => void openBookmarkManager()">
          {{ t('import_open_bookmark_manager') }}
        </AppButton>
      </template>

      <template v-else-if="phase === 'error'">
        <p class="import-highlights-error">{{ t(errorMessageKey) }}</p>
        <AppButton type="button" variant="outlined" @click="resetToIdle">
          {{ t('import_error_retry') }}
        </AppButton>
      </template>
    </div>

    <template v-if="phase === 'preview'" #actions>
      <AppButton type="button" variant="text" @click="handleCancelPreview">
        {{ t('import_cancel') }}
      </AppButton>
      <AppButton type="button" :disabled="!canConfirm" @click="() => void handleConfirm()">
        {{ t('import_confirm', [String(preview?.newCount ?? 0)]) }}
      </AppButton>
    </template>

    <template v-else-if="phase === 'done'" #actions>
      <AppButton type="button" @click="handleModalClose">{{ t('import_close') }}</AppButton>
    </template>
  </AppModal>
</template>

<style scoped>
.import-highlights-file-input {
  position: absolute;
  width: 0;
  height: 0;
  opacity: 0;
  pointer-events: none;
}

.import-highlights-stage {
  display: flex;
  flex-direction: column;
  gap: var(--space-md);
  min-height: 16.5rem;
  box-sizing: border-box;
}

.import-highlights-dropzone {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--space-sm);
  min-height: 16.5rem;
  padding: var(--space-md);
  border: 1px dashed var(--border);
  border-radius: var(--radius-sm);
  text-align: center;
}

.import-highlights-dropzone--active {
  border-color: var(--accent);
  background: var(--surface-2);
}

.import-highlights-center {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--space-md);
  min-height: 16.5rem;
}

.import-highlights-lead {
  margin: 0;
}

.import-highlights-formats,
.import-highlights-privacy {
  margin: 0;
  font-size: var(--text-caption);
}

.import-highlights-format {
  margin: 0;
  font-size: var(--text-caption);
  color: var(--on-surface-muted);
}

.import-highlights-stats {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: var(--space-sm);
}

.import-highlights-stat {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: var(--space-sm);
  border-radius: var(--radius-sm);
  background: var(--surface-2);
}

.import-highlights-stat__value {
  font-size: var(--text-title);
  font-weight: 600;
}

.import-highlights-stat__label {
  font-size: var(--text-caption);
  color: var(--on-surface-muted);
  text-align: center;
}

.import-highlights-skipped {
  display: flex;
  flex-direction: column;
  gap: var(--space-2xs);
  margin: 0;
  font-size: var(--text-caption);
}

.import-highlights-sample-heading {
  margin: 0;
  font-size: var(--text-caption);
  color: var(--on-surface-muted);
}

.import-highlights-samples {
  margin: 0;
  padding: 0;
  list-style: none;
}

.import-highlights-sample-row {
  min-height: 1.375rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--text-body);
}

.import-highlights-sample-row--empty {
  color: var(--on-surface-muted);
}

.import-highlights-status {
  margin: 0;
  text-align: center;
}

.import-highlights-warn {
  margin: 0;
  color: var(--danger);
}

.import-highlights-undo-result {
  margin: 0;
}

.import-highlights-steps {
  margin: 0;
  padding-left: var(--space-lg);
}

.import-highlights-error {
  margin: 0;
  color: var(--danger);
}
</style>

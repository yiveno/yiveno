<script setup lang="ts">
/**
 * Vault 通用划重点文件导入：本机解析、预览核对后确认落库拆箱。
 * 预览态同舞台保留封箱仪式并呈现三数与样本；新增为 0 时禁用确认并明示原因；自家 Backup 嗅探后走恢复语义。
 */
import { computed, ref, watch } from 'vue'

import type { MessageKey } from '@/core/i18n/message-keys'
import type { ImportSkipReason } from '@/core/import/import-candidate'
import { openChromeBookmarkManager } from '@/infrastructure/browser/open-chrome-bookmark-manager'
import { t } from '@/infrastructure/i18n/t'
import {
  aggregateSkippedByReason,
  buildImportPreviewSummary,
  IMPORT_HIGHLIGHTS_FILE_ACCEPT,
  IMPORT_HIGHLIGHTS_STAGE_HEIGHT,
  type ImportPreviewZeroReason
} from '@/pages/vault/import-highlights-logic'
import { useImportHighlights } from '@/pages/vault/use-import-highlights'
import AppButton from '@/ui/AppButton.vue'
import AppButtonGroup from '@/ui/AppButtonGroup.vue'
import AppIcon from '@/ui/icons/AppIcon.vue'
import AppLinearProgress from '@/ui/AppLinearProgress.vue'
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
  importProgress,
  importCancelling,
  parseAccumulator,
  preview,
  importReport,
  importFileLabel,
  errorMessageKey,
  bookmarkHtmlCount,
  canConfirm,
  busyLocked,
  isBackupImport,
  detectedFormatLabel,
  resetToIdle,
  retryLastIngest,
  ingestFiles,
  confirmImport,
  cancelImport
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

const ZERO_NEW_REASON_KEYS: Record<ImportPreviewZeroReason, MessageKey> = {
  all_duplicate: 'import_preview_disabled_all_duplicate',
  all_failed: 'import_preview_disabled_all_failed',
  duplicate_and_failed: 'import_preview_disabled_duplicate_and_failed'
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

/** 预览态、导入中与完成/已取消态共用同一拆箱舞台，删除独立导入进度页 */
const showRitualStage = computed(
  () =>
    (phase.value === 'preview' && preview.value != null) ||
    phase.value === 'importing' ||
    (phase.value === 'done' && importReport.value != null)
)

const ritualAct = computed<'preview' | 'importing' | 'result'>(() => {
  if (phase.value === 'importing') return 'importing'
  if (phase.value === 'done') return 'result'
  return 'preview'
})

const previewSummary = computed(() => {
  if (phase.value !== 'preview' || !preview.value) {
    return null
  }
  return buildImportPreviewSummary(preview.value, parseAccumulator.value)
})

const previewZeroReasonKey = computed<MessageKey | null>(() => {
  const reason = previewSummary.value?.zeroNewReason
  return reason ? ZERO_NEW_REASON_KEYS[reason] : null
})

const ritualNewCount = computed(() => preview.value?.newCount ?? 0)
/** 重复：完成态取 report；预览幕取库内+批内重复 */
const ritualExistingCount = computed(() => {
  if (phase.value === 'done' && importReport.value) {
    return importReport.value.duplicateCount
  }
  return (preview.value?.duplicateCount ?? 0) + (preview.value?.withinBatchDuplicateCount ?? 0)
})
/** 无法识别/失败：完成态取 failedCount（含 parse skipped）；预览幕取 unrecognized+skipped+读错误 */
const ritualUnrecognizedCount = computed(() => {
  if (phase.value === 'done' && importReport.value) {
    return importReport.value.failedCount
  }
  const fromPreview = preview.value?.unrecognizedCount ?? 0
  const counts = aggregateSkippedByReason(parseAccumulator.value.skipped)
  let skipped = fromPreview + parseAccumulator.value.fileReadErrors.length
  for (const reason of SKIP_REASON_ORDER) {
    skipped += counts[reason] ?? 0
  }
  return skipped
})

const ritualImportedCount = computed(() => importReport.value?.importedCount ?? 0)
const ritualFailedCount = computed(() => importReport.value?.failedCount ?? 0)
const ritualFailures = computed(() => importReport.value?.failures ?? [])

function handleModalClose(): void {
  if (busyLocked.value) {
    return
  }
  emit('close')
}

function handlePreviewDiscard(): void {
  if (busyLocked.value) {
    return
  }
  resetToIdle()
}

async function handleConfirmImport(): Promise<void> {
  if (busyLocked.value || !canConfirm.value) {
    return
  }
  await confirmImport()
  if (phase.value === 'done') {
    emit('imported')
  }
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
  if (phase.value === 'done') {
    emit('imported')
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

async function openBookmarkManager(): Promise<void> {
  await openChromeBookmarkManager()
}

const unboxLabels = computed<ImportUnboxRitualLabels>(() => ({
  regionAria: t('import_unbox_region_aria'),
  stageAria: t('import_unbox_stage_aria'),
  titlePreview: t('import_unbox_title_preview'),
  titleAnimating: t('import_unbox_title_animating'),
  titleAnimatingWithFails: t('import_unbox_title_animating_with_fails'),
  titleSettled: t('import_unbox_title_settled'),
  titleCancelled: t('import_unbox_title_cancelled'),
  skip: t('import_unbox_skip'),
  statusCancelled: t('import_unbox_status_cancelled'),
  shelvedCount: count => t('import_unbox_shelved_count', [count]),
  failedBoth: (total, dup, unrec) => t('import_unbox_result_failed_both', [total, dup, unrec]),
  failedDupOnly: (total, dup) => t('import_unbox_result_failed_dup_only', [total, dup]),
  failedUnrecOnly: (total, unrec) => t('import_unbox_result_failed_unrec_only', [total, unrec]),
  failReasonEmptyName: t('import_unbox_fail_reason_empty_name'),
  failReasonTooLargeName: t('import_unbox_fail_reason_too_large_name'),
  failTagAria: t('import_unbox_fail_tag_aria'),
  failDrawerTitle: t('import_unbox_fail_drawer_title'),
  failDrawerClose: t('import_unbox_fail_drawer_close')
}))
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

    <div
      class="import-highlights-stage"
      data-testid="import-highlights-stage"
      :style="{ '--import-highlights-stage-height': IMPORT_HIGHLIGHTS_STAGE_HEIGHT }"
    >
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
          <p class="import-highlights-status">
            {{ t('import_parsing_file', [parsingFileName]) }}
          </p>
        </div>
      </template>

      <template v-else-if="showRitualStage">
        <!-- 元信息条恒高：导入中来源格式 / 完成提示切换零位移（预览态来源文件归信息卡内常显） -->
        <div class="import-highlights-meta" aria-live="polite">
          <div v-if="ritualAct === 'importing'" class="import-highlights-preview-meta">
            <span
              v-if="importFileLabel"
              class="import-highlights-source-file"
              :title="importFileLabel"
            >
              {{ t('import_preview_source_file', [importFileLabel]) }}
            </span>
            <span class="import-highlights-format">
              {{ t('import_preview_format', [detectedFormatLabel]) }}
            </span>
          </div>
          <p
            v-else-if="importReport?.cancelled"
            class="import-highlights-result-note ui-muted-meta"
          >
            {{ t('import_done_cancelled', [String(importReport.importedCount)]) }}
          </p>
          <p
            v-else-if="importReport?.backupSidecarCorrupt"
            class="import-highlights-result-note import-highlights-error"
            role="alert"
          >
            {{ t('import_backup_restore_sidecar_corrupt') }}
          </p>
          <p
            v-else-if="importReport && (importReport.backupImageFailureCount ?? 0) > 0"
            class="import-highlights-result-note import-highlights-error"
            role="alert"
          >
            {{
              t('import_backup_restore_images_partial', [
                String(importReport.backupImageFailureCount)
              ])
            }}
          </p>
          <p
            v-else-if="importReport && importReport.noteOverflowCount > 0"
            class="import-highlights-result-note ui-muted-meta"
          >
            {{ t('import_done_note_overflow', [String(importReport.noteOverflowCount)]) }}
          </p>
          <span v-else class="import-highlights-meta__spacer" aria-hidden="true">&nbsp;</span>
        </div>
        <ImportUnboxRitual
          :act="ritualAct"
          :cancelled="Boolean(importReport?.cancelled)"
          :imported-count="ritualImportedCount"
          :failed-count="ritualFailedCount"
          :failures="ritualFailures"
          :new-count="ritualNewCount"
          :existing-count="ritualExistingCount"
          :unrecognized-count="ritualUnrecognizedCount"
          :labels="unboxLabels"
        >
          <template #importing-overlay>
            <div class="import-highlights-progress" data-testid="import-importing-progress">
              <AppLinearProgress
                :value="importProgress.total > 0 ? importProgress.done / importProgress.total : 0"
                :sheen="!importCancelling"
                :aria-label="t('import_importing_progress_aria')"
                :aria-value-text="
                  importProgress.total > 0
                    ? t('import_importing_progress', [
                        String(importProgress.done),
                        String(importProgress.total)
                      ])
                    : t('import_importing_aria')
                "
              />
            </div>
            <p class="import-highlights-importing-status" data-testid="import-importing-status">
              {{
                importCancelling
                  ? t('import_importing_cancelling')
                  : importProgress.total > 0
                    ? t('import_importing_progress', [
                        String(importProgress.done),
                        String(importProgress.total)
                      ])
                    : t('import_importing_aria')
              }}
            </p>
          </template>
          <template #importing-footer>
            <span class="import-highlights-importing-footer-spacer" aria-hidden="true" />
            <AppButton
              type="button"
              variant="outlined"
              class="import-highlights-importing-cancel"
              data-testid="import-importing-cancel"
              :disabled="importCancelling"
              @click="cancelImport"
            >
              {{ t('import_importing_cancel') }}
            </AppButton>
          </template>
        </ImportUnboxRitual>

        <!-- 预览判断信息区：置于拆箱仪式下方，舞台内滚动不挤占动画主体；来源文件常显于卡片顶部 -->
        <section
          v-if="previewSummary"
          class="import-highlights-preview-panel"
          data-testid="import-preview-panel"
          :aria-label="t('import_preview_stats_aria')"
        >
          <div class="import-highlights-preview-meta">
            <span
              v-if="importFileLabel"
              class="import-highlights-source-file"
              data-testid="import-preview-source-file"
              :title="importFileLabel"
            >
              {{ t('import_preview_source_file', [importFileLabel]) }}
            </span>
            <span class="import-highlights-format">
              {{ t('import_preview_format', [detectedFormatLabel]) }}
            </span>
          </div>
          <div
            v-if="isBackupImport"
            class="import-highlights-backup-notice"
            data-testid="import-preview-full-backup-notice"
          >
            <span
              class="import-highlights-backup-badge"
              data-testid="import-preview-full-backup-badge"
            >
              {{ t('import_preview_full_backup_badge') }}
            </span>
            <span class="import-highlights-backup-notice__copy">
              {{ t('import_preview_full_backup_notice') }}
            </span>
          </div>
          <ul
            v-if="
              previewSummary.newCount > 0 ||
              previewSummary.vaultDuplicateCount > 0 ||
              previewSummary.withinBatchAndFailureCount > 0
            "
            class="import-highlights-preview-stats"
            data-testid="import-preview-stats"
          >
            <li
              v-if="previewSummary.newCount > 0"
              class="import-highlights-preview-stat import-highlights-preview-stat--new"
              data-testid="import-preview-stat-new"
            >
              {{ t('import_preview_count_new', [String(previewSummary.newCount)]) }}
            </li>
            <li
              v-if="previewSummary.vaultDuplicateCount > 0"
              class="import-highlights-preview-stat"
              data-testid="import-preview-stat-vault-duplicate"
            >
              {{
                t('import_preview_count_vault_duplicate', [
                  String(previewSummary.vaultDuplicateCount)
                ])
              }}
            </li>
            <li
              v-if="previewSummary.withinBatchAndFailureCount > 0"
              class="import-highlights-preview-stat import-highlights-preview-stat--warn"
              data-testid="import-preview-stat-batch-or-failed"
            >
              {{
                t('import_preview_count_batch_or_failed', [
                  String(previewSummary.withinBatchAndFailureCount)
                ])
              }}
            </li>
          </ul>

          <div
            v-if="previewSummary.samples.length > 0"
            class="import-highlights-preview-samples"
            data-testid="import-preview-samples"
          >
            <p class="import-highlights-preview-samples__heading">
              {{ t('import_preview_sample_heading') }}
            </p>
            <ul class="import-highlights-preview-samples__list">
              <li
                v-for="(sampleLine, index) in previewSummary.samples"
                :key="index"
                class="import-highlights-preview-samples__item"
              >
                {{ sampleLine }}
              </li>
            </ul>
          </div>
        </section>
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

      <template v-else-if="phase === 'backup_error'">
        <p class="import-highlights-error">{{ t(errorMessageKey) }}</p>
        <AppButtonGroup>
          <AppButton type="button" variant="outlined" @click="retryLastIngest">
            {{ t('import_error_retry') }}
          </AppButton>
          <AppButton type="button" variant="outlined" @click="resetToIdle">
            {{ t('import_pick_files') }}
          </AppButton>
        </AppButtonGroup>
      </template>

      <template v-else-if="phase === 'error'">
        <p class="import-highlights-error">{{ t(errorMessageKey) }}</p>
        <AppButton type="button" variant="outlined" @click="retryLastIngest">
          {{ t('import_error_retry') }}
        </AppButton>
      </template>
    </div>

    <!-- 仅预览态展示底部确认/放弃栏；其他态关闭入口只留右上 X -->
    <template v-if="previewSummary" #actions>
      <p
        v-if="!canConfirm && previewZeroReasonKey"
        class="import-highlights-preview-disabled-reason"
        data-testid="import-preview-disabled-reason"
      >
        {{ t(previewZeroReasonKey) }}
      </p>
      <AppButton
        type="button"
        variant="outlined"
        data-testid="import-preview-discard"
        @click="handlePreviewDiscard"
      >
        {{ t('import_preview_discard') }}
      </AppButton>
      <AppButton
        type="button"
        data-testid="import-preview-confirm"
        :disabled="!canConfirm"
        @click="() => void handleConfirmImport()"
      >
        {{ t('import_preview_confirm', [String(previewSummary.newCount)]) }}
      </AppButton>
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

/*
 * 四态同高：选文件 / 拆箱 / 完成 / 封箱共用固定舞台；
 * 高度以 meta + 顶栏 + 舞台 + 底栏总高为准（见 IMPORT_HIGHLIGHTS_STAGE_HEIGHT）；
 * 预览信息区、失败明细等超出 → 舞台内滚，不撑 AppModal、不挤占动画主体。
 */
.import-highlights-stage {
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
  box-sizing: border-box;
  height: var(--import-highlights-stage-height);
  min-height: var(--import-highlights-stage-height);
  max-height: var(--import-highlights-stage-height);
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-gutter: stable;
}

.import-highlights-stage :deep(.import-unbox-ritual) {
  flex: none;
}

.import-highlights-meta {
  flex: none;
  display: flex;
  align-items: center;
  min-height: 1.25rem;
  box-sizing: border-box;
}

.import-highlights-preview-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-xs) var(--space-sm);
  min-width: 0;
  width: 100%;
}

.import-highlights-source-file {
  font-size: var(--text-caption);
  color: var(--on-surface);
  font-weight: 500;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.import-highlights-meta__spacer {
  display: block;
  width: 100%;
  min-height: 1.25rem;
  line-height: 1.25rem;
}

.import-highlights-preview-panel {
  flex: none;
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
  padding: var(--space-sm) var(--space-md);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--surface-card);
}

.import-highlights-backup-notice {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2xs) var(--space-xs);
  font-size: var(--text-caption);
  color: var(--on-surface);
}

.import-highlights-backup-badge {
  display: inline-flex;
  align-items: center;
  padding: 0 var(--space-2xs);
  border-radius: var(--radius-xs);
  background: var(--surface-2);
  color: var(--accent);
  font-weight: 600;
}

.import-highlights-backup-notice__copy {
  color: var(--on-surface-muted);
}

.import-highlights-preview-stats {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-xs) var(--space-sm);
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: var(--text-caption);
  font-variant-numeric: tabular-nums;
  color: var(--on-surface-muted);
}

.import-highlights-preview-stat--new {
  color: var(--accent);
  font-weight: 600;
}

.import-highlights-preview-stat--warn {
  color: var(--danger);
}

.import-highlights-preview-samples {
  display: flex;
  flex-direction: column;
  gap: var(--space-2xs);
}

.import-highlights-preview-samples__heading {
  margin: 0;
  font-size: var(--text-caption);
  font-weight: 600;
  color: var(--on-surface-muted);
}

.import-highlights-preview-samples__list {
  margin: 0;
  padding-left: var(--space-md);
  display: flex;
  flex-direction: column;
  gap: var(--space-3xs);
  font-size: var(--text-caption);
  color: var(--on-surface);
}

.import-highlights-preview-samples__item {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.import-highlights-preview-disabled-reason {
  margin: 0 auto 0 0;
  font-size: var(--text-caption);
  color: var(--danger);
}

.import-highlights-dropzone {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--space-sm);
  min-height: 0;
  height: 100%;
  padding: var(--space-md);
  border: 1px dashed var(--border);
  border-radius: var(--radius-sm);
  text-align: center;
  box-sizing: border-box;
}

.import-highlights-dropzone--active {
  border-color: var(--accent);
  background: var(--surface-2);
}

.import-highlights-center {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--space-md);
  min-height: 0;
  height: 100%;
  box-sizing: border-box;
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

.import-highlights-status {
  margin: 0;
  text-align: center;
}

.import-highlights-progress {
  width: 100%;
}

.import-highlights-importing-status {
  margin: 0;
  font-size: var(--text-caption);
  font-variant-numeric: tabular-nums;
  color: var(--on-surface);
  text-align: center;
}

.import-highlights-importing-footer-spacer {
  flex: 1 1 auto;
}

.import-highlights-importing-cancel {
  flex: none;
}

.import-highlights-result-note {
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

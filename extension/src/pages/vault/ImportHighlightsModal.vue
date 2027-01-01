<script setup lang="ts">
/**
 * Vault 通用划重点文件导入：本机解析、有新增直达落库拆箱、批次撤销。
 * 全已有停封箱面单；完成同舞台 ImportUnboxRitual；自家 Backup 嗅探后走恢复语义。
 */
import { computed, ref, watch } from 'vue'

import type { ImportSkipReason } from '@/core/import/import-candidate'
import { openChromeBookmarkManager } from '@/infrastructure/browser/open-chrome-bookmark-manager'
import { focusOrOpenSettingsTab } from '@/infrastructure/browser/extension-tab'
import { t } from '@/infrastructure/i18n/t'
import {
  aggregateSkippedByReason,
  IMPORT_HIGHLIGHTS_FILE_ACCEPT,
  IMPORT_HIGHLIGHTS_STAGE_HEIGHT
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
  errorMessageKey,
  bookmarkHtmlCount,
  undoResult,
  undoPerformed,
  undoFailed,
  undoErrorKey,
  busyLocked,
  detectedFormatLabel,
  resetToIdle,
  retryLastIngest,
  ingestFiles,
  cancelImport,
  undoLastImport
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

watch(
  () => props.open,
  open => {
    if (!open) {
      resetToIdle()
    }
  }
)

const modalLoading = computed(() => busyLocked.value)

/** 封箱仅全已有；落库中走 spinner，不闪确认幕；完成才演拆箱 */
const showRitualStage = computed(
  () =>
    (phase.value === 'preview' && preview.value != null) ||
    (phase.value === 'done' && importReport.value != null)
)

const ritualAct = computed(() => (phase.value === 'done' ? 'result' : 'preview'))

const ritualNewCount = computed(() => preview.value?.newCount ?? 0)
/** 重复：完成态取 report；封箱幕取预览库内+批内重复 */
const ritualExistingCount = computed(() => {
  if (phase.value === 'done' && importReport.value) {
    return importReport.value.duplicateCount
  }
  return (preview.value?.duplicateCount ?? 0) + (preview.value?.withinBatchDuplicateCount ?? 0)
})
/** 无法识别：完成态取 failedCount（含 parse skipped）；封箱幕取 unrecognized+skipped */
const ritualUnrecognizedCount = computed(() => {
  if (phase.value === 'done' && importReport.value) {
    return importReport.value.failedCount
  }
  const fromPreview = preview.value?.unrecognizedCount ?? 0
  const counts = aggregateSkippedByReason(parseAccumulator.value.skipped)
  let skipped = fromPreview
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

async function openSettingsRestore(): Promise<void> {
  await focusOrOpenSettingsTab({ section: 'data_management' })
  emit('close')
}

const unboxLabels = computed<ImportUnboxRitualLabels>(() => ({
  regionAria: t('import_unbox_region_aria'),
  stageAria: t('import_unbox_stage_aria'),
  titlePreview: t('import_unbox_title_preview'),
  titleAnimating: t('import_unbox_title_animating'),
  titleAnimatingWithFails: t('import_unbox_title_animating_with_fails'),
  titleSettled: t('import_unbox_title_settled'),
  titleUndone: t('import_unbox_title_undone'),
  skip: t('import_unbox_skip'),
  statusUndone: t('import_unbox_status_undone'),
  shelvedCount: count => t('import_unbox_shelved_count', [count]),
  undoneCount: count => t('import_unbox_undone_count', [count]),
  failedBoth: (total, dup, unrec) => t('import_unbox_result_failed_both', [total, dup, unrec]),
  failedDupOnly: (total, dup) => t('import_unbox_result_failed_dup_only', [total, dup]),
  failedUnrecOnly: (total, unrec) => t('import_unbox_result_failed_unrec_only', [total, unrec]),
  failReasonEmptyName: t('import_unbox_fail_reason_empty_name'),
  failReasonTooLargeName: t('import_unbox_fail_reason_too_large_name'),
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

      <template v-else-if="phase === 'parsing' || phase === 'importing'">
        <div class="import-highlights-center">
          <template v-if="phase === 'importing' && importProgress.total > 0">
            <div class="import-highlights-progress">
              <AppLinearProgress
                :value="importProgress.done / importProgress.total"
                :sheen="!importCancelling"
                :aria-label="t('import_importing_progress_aria')"
                :aria-value-text="
                  t('import_importing_progress', [
                    String(importProgress.done),
                    String(importProgress.total)
                  ])
                "
              />
            </div>
            <p class="import-highlights-status">
              {{
                importCancelling
                  ? t('import_importing_cancelling')
                  : t('import_importing_progress', [
                      String(importProgress.done),
                      String(importProgress.total)
                    ])
              }}
            </p>
            <AppButton
              type="button"
              variant="outlined"
              :disabled="importCancelling"
              @click="cancelImport"
            >
              {{ t('import_importing_cancel') }}
            </AppButton>
          </template>
          <template v-else>
            <AppSpinner
              size="var(--text-title)"
              :aria-label="
                phase === 'importing' ? t('import_importing_aria') : t('import_parsing_aria')
              "
            />
            <p v-if="phase === 'parsing'" class="import-highlights-status">
              {{ t('import_parsing_file', [parsingFileName]) }}
            </p>
          </template>
        </div>
      </template>

      <template v-else-if="showRitualStage">
        <!-- 元信息条恒高：封箱格式 / 撤销结果切换零位移 -->
        <div class="import-highlights-meta" aria-live="polite">
          <p v-if="ritualAct === 'preview'" class="import-highlights-format">
            {{ t('import_preview_format', [detectedFormatLabel]) }}
          </p>
          <p v-else-if="undoFailed && undoErrorKey" class="import-highlights-warn">
            {{ t(undoErrorKey) }}
          </p>
          <p
            v-else-if="undoPerformed && undoResult"
            class="import-highlights-undo-result ui-muted-meta"
          >
            {{
              t('import_undo_result', [
                String(undoResult.deletedCount),
                String(undoResult.retainedEditedCount)
              ])
            }}
          </p>
          <p
            v-else-if="importReport?.cancelled"
            class="import-highlights-undo-result ui-muted-meta"
          >
            {{ t('import_done_cancelled', [String(importReport.importedCount)]) }}
          </p>
          <p
            v-else-if="importReport && importReport.noteOverflowCount > 0"
            class="import-highlights-undo-result ui-muted-meta"
          >
            {{ t('import_done_note_overflow', [String(importReport.noteOverflowCount)]) }}
          </p>
          <span v-else class="import-highlights-meta__spacer" aria-hidden="true">&nbsp;</span>
        </div>
        <ImportUnboxRitual
          :act="ritualAct"
          :imported-count="ritualImportedCount"
          :failed-count="ritualFailedCount"
          :failures="ritualFailures"
          :new-count="ritualNewCount"
          :existing-count="ritualExistingCount"
          :unrecognized-count="ritualUnrecognizedCount"
          :labels="unboxLabels"
          :undone="undoPerformed"
          :undo-failed="undoFailed"
          :show-undo="true"
          @undo="() => void handleUnboxUndo()"
        />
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
        <p class="import-highlights-lead ui-muted-meta">
          {{ t('import_backup_error_settings_hint') }}
        </p>
        <AppButtonGroup>
          <AppButton type="button" @click="() => void openSettingsRestore()">
            {{ t('import_backup_open_settings_restore') }}
          </AppButton>
          <AppButton type="button" variant="outlined" @click="retryLastIngest">
            {{ t('import_error_retry') }}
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

    <!-- 关闭入口只留右上 X；禁底栏取消/关闭重复 -->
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
 * 失败明细等超出 → 舞台内滚，不撑 AppModal、不裁切底栏。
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

.import-highlights-meta__spacer {
  display: block;
  width: 100%;
  min-height: 1.25rem;
  line-height: 1.25rem;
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
  max-width: 22rem;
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

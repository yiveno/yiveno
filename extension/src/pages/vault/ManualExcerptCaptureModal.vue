<script setup lang="ts">
/**
 * Vault 手动存摘录表单：正文 + 可选来源 + 可选附注；成功 emit saved。
 */
import { computed, nextTick, ref, watch } from 'vue'

import { MANUAL_TEXT_EXCERPT_SOURCE_MAX_LENGTH } from '@/core/capture/manual-text-excerpt'
import { TEXT_EXCERPT_SELECTED_TEXT_MAX_LENGTH } from '@/core/capture/text-excerpt-selection'
import { EXCERPT_NOTE_CLIENT_MAX } from '@/core/memory/bookmark-note-annotation'
import { t } from '@/infrastructure/i18n/t'
import { captureManualTextExcerpt } from '@/infrastructure/messaging/background-client'
import AppButton from '@/ui/AppButton.vue'
import AppConfirmModal from '@/ui/AppConfirmModal.vue'
import AppInput from '@/ui/AppInput.vue'
import AppModal from '@/ui/AppModal.vue'
import AppTextarea from '@/ui/AppTextarea.vue'

defineOptions({ name: 'ManualExcerptCaptureModal' })

const props = defineProps<{
  open: boolean
}>()

const emit = defineEmits<{
  close: []
  saved: []
}>()

const bodyDraft = ref('')
const sourceDraft = ref('')
const noteDraft = ref('')
const saving = ref(false)
const formError = ref<'duplicate' | 'failed' | null>(null)
/** 有草稿时关闭前的抛弃确认层。 */
const discardConfirmOpen = ref(false)
const bodyTextareaId = 'manual-excerpt-body'
const sourceInputId = 'manual-excerpt-source'
const noteTextareaId = 'manual-excerpt-note'

const canSave = computed(() => bodyDraft.value.trim().length > 0 && !saving.value)
const atBodyLimit = computed(() => bodyDraft.value.length >= TEXT_EXCERPT_SELECTED_TEXT_MAX_LENGTH)
/** 任一字段 trim 后非空即有草稿；纯空白不算。 */
const hasDraft = computed(
  () =>
    bodyDraft.value.trim().length > 0 ||
    sourceDraft.value.trim().length > 0 ||
    noteDraft.value.trim().length > 0
)
/** 固定高度状态行：上限提示 / duplicate / 失败，避免布局跳变。 */
const statusMessage = computed(() => {
  if (formError.value === 'duplicate') {
    return t('manual_excerpt_duplicate')
  }
  if (formError.value === 'failed') {
    return t('manual_excerpt_failed')
  }
  if (atBodyLimit.value) {
    return t('manual_excerpt_limit')
  }
  return ''
})

function resetDraft(): void {
  bodyDraft.value = ''
  sourceDraft.value = ''
  noteDraft.value = ''
  formError.value = null
  saving.value = false
  discardConfirmOpen.value = false
}

async function focusBody(): Promise<void> {
  await nextTick()
  const host = document.getElementById(bodyTextareaId)
  if (host instanceof HTMLTextAreaElement) {
    host.focus()
  }
}

watch(
  () => props.open,
  open => {
    if (open) {
      resetDraft()
      void focusBody()
      return
    }
    discardConfirmOpen.value = false
  }
)

/** 统一关闭入口：saving 不关；无草稿直接关；有草稿先确认。 */
function handleClose(): void {
  if (saving.value) {
    return
  }
  if (!hasDraft.value) {
    emit('close')
    return
  }
  discardConfirmOpen.value = true
}

/** 继续编辑：只关确认层，草稿保留（焦点由 AppConfirmModal 还原）。 */
function handleDiscardKeep(): void {
  discardConfirmOpen.value = false
}

/** 确认抛弃：关闭原弹窗；saving 中不得关。 */
function handleDiscardConfirm(): void {
  if (saving.value) {
    return
  }
  discardConfirmOpen.value = false
  emit('close')
}

async function handleSave(): Promise<void> {
  if (!canSave.value) {
    return
  }
  saving.value = true
  formError.value = null
  try {
    const source = sourceDraft.value.trim()
    const note = noteDraft.value.trim()
    const response = await captureManualTextExcerpt({
      text: bodyDraft.value,
      ...(source ? { source } : {}),
      ...(note ? { note } : {})
    })
    if (!response.ok) {
      formError.value = 'failed'
      return
    }
    if ('duplicate' in response && response.duplicate) {
      formError.value = 'duplicate'
      return
    }
    emit('saved')
    emit('close')
  } catch {
    formError.value = 'failed'
  } finally {
    saving.value = false
  }
}

function onComposerKeydown(event: KeyboardEvent): void {
  if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
    event.preventDefault()
    void handleSave()
  }
}
</script>

<template>
  <AppModal
    :open="open"
    :title="t('manual_excerpt_title')"
    :description="t('manual_excerpt_hint')"
    :loading="saving"
    :close-on-escape="!discardConfirmOpen"
    @close="handleClose"
  >
    <div class="manual-excerpt-form">
      <label class="manual-excerpt-label" :for="bodyTextareaId">{{
        t('manual_excerpt_body_label')
      }}</label>
      <AppTextarea
        :id="bodyTextareaId"
        v-model="bodyDraft"
        :rows="6"
        :maxlength="TEXT_EXCERPT_SELECTED_TEXT_MAX_LENGTH"
        :placeholder="t('manual_excerpt_body_placeholder')"
        :disabled="saving"
        resize="none"
        @keydown="onComposerKeydown"
      />

      <label class="manual-excerpt-label" :for="sourceInputId">{{
        t('manual_excerpt_source_label')
      }}</label>
      <AppInput
        :id="sourceInputId"
        v-model="sourceDraft"
        class="manual-excerpt-source-input"
        type="text"
        :maxlength="MANUAL_TEXT_EXCERPT_SOURCE_MAX_LENGTH"
        :placeholder="t('manual_excerpt_source_placeholder')"
        :disabled="saving"
        @keydown="onComposerKeydown"
      />

      <label class="manual-excerpt-label" :for="noteTextareaId">{{
        t('manual_excerpt_note_label')
      }}</label>
      <AppTextarea
        :id="noteTextareaId"
        v-model="noteDraft"
        :rows="2"
        :maxlength="EXCERPT_NOTE_CLIENT_MAX"
        :placeholder="t('selection_toolbar_note_placeholder')"
        :disabled="saving"
        resize="none"
        @keydown="onComposerKeydown"
      />

      <p
        class="manual-excerpt-status"
        :class="{ 'manual-excerpt-status--error': Boolean(formError) }"
        role="status"
      >
        {{ statusMessage }}
      </p>
    </div>

    <template #actions>
      <AppButton type="button" variant="outlined" :disabled="saving" @click="handleClose">
        {{ t('common_cancel') }}
      </AppButton>
      <AppButton
        type="button"
        variant="filled"
        :disabled="!canSave"
        :busy="saving"
        :busy-label="t('manual_excerpt_saving')"
        @click="handleSave"
      >
        {{ t('manual_excerpt_save') }}
      </AppButton>
    </template>
  </AppModal>

  <AppConfirmModal
    :open="discardConfirmOpen"
    :title="t('manual_excerpt_discard_title')"
    :body="t('manual_excerpt_discard_body')"
    :cancel-label="t('manual_excerpt_discard_keep')"
    :confirm-label="t('manual_excerpt_discard_confirm')"
    confirm-tone="danger"
    :loading="saving"
    @close="handleDiscardKeep"
    @confirm="handleDiscardConfirm"
  />
</template>

<style scoped>
.manual-excerpt-form {
  display: grid;
  gap: var(--space-xs);
}

.manual-excerpt-label {
  margin: 0;
  font-size: var(--text-meta);
  line-height: var(--leading-relaxed);
  color: var(--on-surface-muted);
}

.manual-excerpt-source-input {
  width: 100%;
}

.manual-excerpt-status {
  min-height: calc(var(--text-meta) * var(--leading-relaxed));
  margin: 0;
  font-size: var(--text-meta);
  line-height: var(--leading-relaxed);
  color: var(--on-surface-muted);
}

.manual-excerpt-status--error {
  color: var(--danger, var(--on-surface-muted));
}
</style>

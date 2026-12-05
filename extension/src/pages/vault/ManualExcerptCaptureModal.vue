<script setup lang="ts">
/**
 * Vault 手动存摘录表单：正文 + 可选来源；成功 emit saved。
 */
import { computed, nextTick, ref, watch } from 'vue'

import { MANUAL_TEXT_EXCERPT_SOURCE_MAX_LENGTH } from '@/core/capture/manual-text-excerpt'
import { TEXT_EXCERPT_SELECTED_TEXT_MAX_LENGTH } from '@/core/capture/text-excerpt-selection'
import { t } from '@/infrastructure/i18n/t'
import { captureManualTextExcerpt } from '@/infrastructure/messaging/background-client'
import AppButton from '@/infrastructure/ui/AppButton.vue'
import AppModal from '@/infrastructure/ui/AppModal.vue'
import AppTextarea from '@/infrastructure/ui/AppTextarea.vue'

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
const saving = ref(false)
const formError = ref<'duplicate' | 'failed' | null>(null)
const bodyTextareaId = 'manual-excerpt-body'
const sourceInputId = 'manual-excerpt-source'

const canSave = computed(() => bodyDraft.value.trim().length > 0 && !saving.value)
const atBodyLimit = computed(() => bodyDraft.value.length >= TEXT_EXCERPT_SELECTED_TEXT_MAX_LENGTH)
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
  formError.value = null
  saving.value = false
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
    }
  }
)

function handleClose(): void {
  if (saving.value) {
    return
  }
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
    const response = await captureManualTextExcerpt({
      text: bodyDraft.value,
      ...(source ? { source } : {})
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
      <input
        :id="sourceInputId"
        v-model="sourceDraft"
        class="manual-excerpt-source-input"
        type="text"
        :maxlength="MANUAL_TEXT_EXCERPT_SOURCE_MAX_LENGTH"
        :placeholder="t('manual_excerpt_source_placeholder')"
        :disabled="saving"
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
  display: block;
  box-sizing: border-box;
  width: 100%;
  margin: 0;
  padding: var(--space-sm);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  font-family: inherit;
  font-size: var(--text-body);
  line-height: var(--leading-relaxed);
  color: var(--on-surface);
  background: var(--surface-white);
}

.manual-excerpt-source-input::placeholder {
  color: var(--on-surface-muted);
}

.manual-excerpt-source-input:focus {
  outline: 2px solid var(--focus-ring);
  outline-offset: 1px;
}

.manual-excerpt-source-input:disabled {
  opacity: var(--disabled-opacity);
  cursor: not-allowed;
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

<script setup lang="ts">
/**
 * 详情附注新增/编辑弹窗：复用 AppModal + 手动摘录抛弃确认口径。
 * 时间轴容器只展示；保存成功由父组件做墨迹/淡入。
 */
import { computed, nextTick, ref, watch } from 'vue'

import { t } from '@/infrastructure/i18n/t'
import { tMemoryError } from '@/infrastructure/i18n/memory-error'
import { addNoteEntry, updateNoteEntry } from '@/infrastructure/messaging/background-client'
import AppButton from '@/ui/AppButton.vue'
import AppConfirmModal from '@/ui/AppConfirmModal.vue'
import AppMicroConfirm from '@/ui/AppMicroConfirm.vue'
import AppModal from '@/ui/AppModal.vue'
import AppTextarea from '@/ui/AppTextarea.vue'
import { triggerMicroConfirm } from '@/ui/use-micro-confirm'

defineOptions({ name: 'DetailNoteFormModal' })

const props = defineProps<{
  open: boolean
  /** add=新增；edit=编辑已有节点 */
  mode: 'add' | 'edit'
  /** 摘录/书签标题摘要（单行截断上下文） */
  contextTitle: string
  memoryItemId: string
  /** 新写上限；编辑时允许不低于原文长度 */
  clientMax: number
  /** 编辑目标节点 id */
  noteEntryId?: string | undefined
  /** 编辑打开时的原文（用于无修改直关） */
  initialBody?: string | undefined
}>()

const emit = defineEmits<{
  close: []
  /** 保存成功；父组件 reload + 进场/淡入 */
  saved: [payload: { mode: 'add' } | { mode: 'edit'; noteEntryId: string }]
}>()

const COMPOSE_ROWS = 3
const draft = ref('')
const baseline = ref('')
const saving = ref(false)
const formError = ref('')
const discardConfirmOpen = ref(false)
const textareaId = 'detail-note-form-body'

const title = computed(() =>
  props.mode === 'edit' ? t('detail_note_form_edit_title') : t('detail_note_form_add_title')
)

/** 编辑允许保留已超新写上限的原文长度；禁止静默截断 */
const effectiveMax = computed(() =>
  Math.max(props.clientMax, baseline.value.length, draft.value.length)
)

const atLimit = computed(() => draft.value.length >= effectiveMax.value)

const isDirty = computed(() => draft.value !== baseline.value)

/** 新增：trim 非空；编辑：trim 非空且相对打开时有改动 */
const canSave = computed(() => {
  if (saving.value) return false
  const body = draft.value.trim()
  if (!body) return false
  if (props.mode === 'edit' && !isDirty.value) return false
  return true
})

const hasDiscardableDraft = computed(() => {
  if (props.mode === 'edit') return isDirty.value
  return draft.value.trim().length > 0
})

const statusMessage = computed(() => {
  if (formError.value) return formError.value
  if (atLimit.value) return t('detail_note_form_limit')
  return ''
})

const contextLine = computed(() => props.contextTitle.trim() || '\u00a0')

function resetForOpen(): void {
  const initial = props.mode === 'edit' ? (props.initialBody ?? '') : ''
  baseline.value = initial
  draft.value = initial
  formError.value = ''
  saving.value = false
  discardConfirmOpen.value = false
}

async function focusBody(): Promise<void> {
  await nextTick()
  const host = document.getElementById(textareaId)
  if (host instanceof HTMLTextAreaElement) {
    host.focus()
    const len = host.value.length
    host.setSelectionRange(len, len)
  }
}

watch(
  () => props.open,
  open => {
    if (open) {
      resetForOpen()
      void focusBody()
      return
    }
    discardConfirmOpen.value = false
  },
  { immediate: true }
)

/** 统一关闭：saving 不关；无草稿/无修改直关；有草稿先确认 */
function handleClose(): void {
  if (saving.value) return
  if (!hasDiscardableDraft.value) {
    emit('close')
    return
  }
  discardConfirmOpen.value = true
}

function handleDiscardKeep(): void {
  discardConfirmOpen.value = false
}

function handleDiscardConfirm(): void {
  if (saving.value) return
  discardConfirmOpen.value = false
  emit('close')
}

async function handleSave(): Promise<void> {
  if (!canSave.value) return
  const body = draft.value.trim()
  if (body.length > effectiveMax.value) {
    formError.value = tMemoryError('MEMORY_NOTE_TOO_LONG')
    triggerMicroConfirm('detail:note-form-save', 'error', {
      label: t('micro_confirm_save_failed'),
      labelIcon: 'circle_alert',
      announce: formError.value
    })
    return
  }
  saving.value = true
  formError.value = ''
  try {
    if (props.mode === 'edit') {
      const noteEntryId = props.noteEntryId
      if (!noteEntryId) {
        formError.value = t('detail_note_save_failed')
        triggerMicroConfirm('detail:note-form-save', 'error', {
          label: t('micro_confirm_save_failed'),
          labelIcon: 'circle_alert',
          announce: formError.value
        })
        return
      }
      // 无修改：直关不写库（防御；canSave 已挡）
      if (!isDirty.value) {
        emit('close')
        return
      }
      const response = await updateNoteEntry({
        memoryItemId: props.memoryItemId,
        noteEntryId,
        body
      })
      if (!response.ok) {
        formError.value = tMemoryError(response.errorCode)
        triggerMicroConfirm('detail:note-form-save', 'error', {
          label: t('micro_confirm_save_failed'),
          labelIcon: 'circle_alert',
          announce: formError.value
        })
        return
      }
      emit('saved', { mode: 'edit', noteEntryId })
      emit('close')
      return
    }

    const response = await addNoteEntry({
      memoryItemId: props.memoryItemId,
      body
    })
    if (!response.ok) {
      formError.value = tMemoryError(response.errorCode)
      triggerMicroConfirm('detail:note-form-save', 'error', {
        label: t('micro_confirm_save_failed'),
        labelIcon: 'circle_alert',
        announce: formError.value
      })
      return
    }
    emit('saved', { mode: 'add' })
    emit('close')
  } catch {
    formError.value = t('detail_note_save_failed')
    triggerMicroConfirm('detail:note-form-save', 'error', {
      label: t('micro_confirm_save_failed'),
      labelIcon: 'circle_alert',
      announce: formError.value
    })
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
    :title="title"
    :loading="saving"
    :show-close-button="!saving"
    :close-on-escape="!discardConfirmOpen"
    @close="handleClose"
  >
    <div class="detail-note-form">
      <p class="detail-note-form-context" :title="contextTitle.trim() || undefined">
        {{ contextLine }}
      </p>

      <label class="detail-note-form-label ui-muted-meta" :for="textareaId">{{
        t('detail_note_label')
      }}</label>
      <AppTextarea
        :id="textareaId"
        v-model="draft"
        class="detail-note-form-textarea"
        :rows="COMPOSE_ROWS"
        :maxlength="effectiveMax"
        :placeholder="t('selection_toolbar_note_placeholder')"
        :disabled="saving"
        :aria-label="t('detail_note_label')"
        resize="none"
        @keydown="onComposerKeydown"
      />

      <p
        class="detail-note-form-status"
        :class="{ 'detail-note-form-status--error': Boolean(formError) }"
        role="status"
      >
        <AppMicroConfirm mode="slot" channel="detail:note-form-save" size="16px" />
        <span>{{ statusMessage }}</span>
      </p>
    </div>

    <template #actions>
      <!-- 关闭入口只留右上 X；底栏仅保留主操作保存 -->
      <AppButton
        type="button"
        variant="filled"
        :disabled="!canSave"
        :busy="saving"
        :busy-label="t('detail_note_form_saving')"
        @click="handleSave"
      >
        {{ t('selection_toolbar_note_save') }}
      </AppButton>
    </template>
  </AppModal>

  <AppConfirmModal
    :open="discardConfirmOpen"
    :title="t('detail_note_discard_title')"
    :body="t('detail_note_discard_body')"
    :cancel-label="t('detail_note_discard_keep')"
    :confirm-label="t('detail_note_discard_confirm')"
    confirm-tone="danger"
    confirm-icon="delete"
    :loading="saving"
    @close="handleDiscardKeep"
    @confirm="handleDiscardConfirm"
  />
</template>

<style scoped>
.detail-note-form {
  display: grid;
  gap: var(--space-xs);
}

.detail-note-form-context {
  margin: 0;
  font-size: var(--text-meta);
  line-height: var(--leading-snug);
  white-space: nowrap;
  color: var(--on-surface-muted);
  overflow: hidden;
  text-overflow: ellipsis;
}

/* 默认 3 行；超过 8 行内部滚动（--app-textarea-*，禁 :deep） */
.detail-note-form-textarea {
  --app-textarea-max-height: calc(
    var(--text-body) * var(--leading-relaxed) * 8 + var(--space-sm) * 2
  );
  --app-textarea-overflow-y: auto;

  box-sizing: border-box;
  width: 100%;
  max-width: 100%;
}

.detail-note-form-status {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2xs);
  min-height: calc(var(--text-meta) * var(--leading-relaxed));
  margin: 0;
  font-size: var(--text-meta);
  line-height: var(--leading-relaxed);
  color: var(--on-surface-muted);
}

.detail-note-form-status--error {
  color: var(--danger, var(--on-surface-muted));
}
</style>

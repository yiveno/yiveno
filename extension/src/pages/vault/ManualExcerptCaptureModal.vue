<script setup lang="ts">
/**
 * Vault 手动存摘录表单：标题 / 内容 / 来源 / 附注；内容防抖自动命题标题。
 */
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'

import {
  ManualExcerptAutoTitleController,
  normalizeManualExcerptTitleSignal
} from '@/core/capture/manual-excerpt-auto-title'
import {
  MANUAL_TEXT_EXCERPT_SOURCE_MAX_LENGTH,
  MANUAL_TEXT_EXCERPT_TITLE_MAX_LENGTH
} from '@/core/capture/manual-text-excerpt'
import { TEXT_EXCERPT_SELECTED_TEXT_MAX_LENGTH } from '@/core/capture/text-excerpt-selection'
import { EXCERPT_NOTE_CLIENT_MAX } from '@/core/memory/bookmark-note-annotation'
import { extractDomainFromUrl } from '@/core/memory/payload'
import { t } from '@/infrastructure/i18n/t'
import {
  captureManualTextExcerpt,
  completeManualExcerptTitle
} from '@/infrastructure/messaging/background-client'
import AppButton from '@/ui/AppButton.vue'
import AppConfirmModal from '@/ui/AppConfirmModal.vue'
import AppIcon from '@/ui/icons/AppIcon.vue'
import AppIconButton from '@/ui/AppIconButton.vue'
import AppInput from '@/ui/AppInput.vue'
import AppModal from '@/ui/AppModal.vue'
import AppSpinner from '@/ui/AppSpinner.vue'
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
const titleDraft = ref('')
const sourceDraft = ref('')
const noteDraft = ref('')
const saving = ref(false)
const formError = ref<'duplicate' | 'failed' | null>(null)
/** 有草稿时关闭前的抛弃确认层。 */
const discardConfirmOpen = ref(false)
/** 标题生成中：标题框禁用，内容框仍可编。 */
const titleGenerating = ref(false)
/**
 * 弹窗内标题来源：
 * - none：空或未生成（保存 → derived）
 * - llm：自动/点击生成且用户未改（保存 → llm）
 * - user：用户改过（保存 → user）
 */
const titleOrigin = ref<'none' | 'llm' | 'user'>('none')
/** 程序写入 LLM 标题时跳过「用户编辑」标记。 */
let applyingLlmTitle = false
/** 会话级自动标题控制器；打开时新建，关闭时 dispose。 */
let sessionAutoTitle: ManualExcerptAutoTitleController | null = null

const bodyTextareaId = 'manual-excerpt-body'
const titleInputId = 'manual-excerpt-title-field'
const sourceInputId = 'manual-excerpt-source'
const noteTextareaId = 'manual-excerpt-note'

const canSave = computed(() => bodyDraft.value.trim().length > 0 && !saving.value)
const atBodyLimit = computed(() => bodyDraft.value.length >= TEXT_EXCERPT_SELECTED_TEXT_MAX_LENGTH)
const hasTitleText = computed(() => titleDraft.value.length > 0)
const hasSourceText = computed(() => sourceDraft.value.length > 0)
const hasNoteText = computed(() => noteDraft.value.length > 0)
/** 任一字段 trim 后非空即有草稿；纯空白不算。 */
const hasDraft = computed(
  () =>
    bodyDraft.value.trim().length > 0 ||
    titleDraft.value.trim().length > 0 ||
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

/** 将来源草稿解析为轻量标题 API 字段。 */
function resolveTitleApiSourceFields(source: string): {
  url?: string
  domain?: string
  sourceLabel?: string
} {
  const trimmed = source.trim()
  if (!trimmed) {
    return {}
  }
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      const href = parsed.href
      return { url: href, domain: extractDomainFromUrl(href) }
    }
  } catch {
    // 非 URL → sourceLabel
  }
  return { sourceLabel: trimmed }
}

function createSessionController(): ManualExcerptAutoTitleController {
  return new ManualExcerptAutoTitleController(
    async ({ text, source, signal: _signal }) => {
      // AbortSignal 不经 messaging；过期响应由控制器序号丢弃
      const sourceFields = resolveTitleApiSourceFields(source ?? '')
      const response = await completeManualExcerptTitle({
        text,
        ...sourceFields
      })
      if (!response.ok || !('title' in response) || !response.title?.trim()) {
        throw new Error('manual_excerpt_title_failed')
      }
      return { title: response.title.trim() }
    },
    {
      onGeneratingChange: generating => {
        titleGenerating.value = generating
      },
      onTitleApplied: title => {
        applyingLlmTitle = true
        titleDraft.value = title.slice(0, MANUAL_TEXT_EXCERPT_TITLE_MAX_LENGTH)
        titleOrigin.value = 'llm'
        void nextTick(() => {
          applyingLlmTitle = false
        })
      }
    }
  )
}

function tearDownSession(): void {
  sessionAutoTitle?.dispose()
  sessionAutoTitle = null
  titleGenerating.value = false
}

function resetFormFields(): void {
  bodyDraft.value = ''
  titleDraft.value = ''
  sourceDraft.value = ''
  noteDraft.value = ''
  formError.value = null
  saving.value = false
  discardConfirmOpen.value = false
  titleOrigin.value = 'none'
  applyingLlmTitle = false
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
    tearDownSession()
    if (open) {
      resetFormFields()
      sessionAutoTitle = createSessionController()
      void focusBody()
      return
    }
    discardConfirmOpen.value = false
  },
  { immediate: true }
)

onBeforeUnmount(() => {
  tearDownSession()
})

watch([bodyDraft, sourceDraft], () => {
  sessionAutoTitle?.notifyBodyOrSourceChanged(bodyDraft.value, sourceDraft.value)
})

function onTitleUpdate(value: string): void {
  titleDraft.value = value
  if (applyingLlmTitle) {
    return
  }
  if (!value.trim()) {
    titleOrigin.value = 'none'
    sessionAutoTitle?.notifyTitleCleared()
    return
  }
  titleOrigin.value = 'user'
  sessionAutoTitle?.notifyUserEditedTitle()
}

function clearTitleField(): void {
  applyingLlmTitle = true
  titleDraft.value = ''
  titleOrigin.value = 'none'
  sessionAutoTitle?.notifyTitleCleared()
  void nextTick(() => {
    applyingLlmTitle = false
  })
}

function clearSourceField(): void {
  sourceDraft.value = ''
}

function clearNoteField(): void {
  noteDraft.value = ''
}

function handleGenerateTitleClick(): void {
  if (titleGenerating.value || saving.value) {
    return
  }
  if (!normalizeManualExcerptTitleSignal(bodyDraft.value)) {
    return
  }
  sessionAutoTitle?.requestGenerateNow(bodyDraft.value, sourceDraft.value)
}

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
  // 生成中不等待：取消在途，晚到响应由序号丢弃
  sessionAutoTitle?.dispose()
  sessionAutoTitle = null
  titleGenerating.value = false

  saving.value = true
  formError.value = null
  let savedOk = false
  try {
    const source = sourceDraft.value.trim()
    const note = noteDraft.value.trim()
    const title = titleDraft.value.trim()
    const response = await captureManualTextExcerpt({
      text: bodyDraft.value,
      ...(source ? { source } : {}),
      ...(note ? { note } : {}),
      ...(title
        ? {
            title,
            titleSource: titleOrigin.value === 'llm' ? ('llm' as const) : ('user' as const)
          }
        : {})
    })
    if (!response.ok) {
      formError.value = 'failed'
      return
    }
    if ('duplicate' in response && response.duplicate) {
      formError.value = 'duplicate'
      return
    }
    savedOk = true
    emit('saved')
    emit('close')
  } catch {
    formError.value = 'failed'
  } finally {
    saving.value = false
    // 失败仍开着：重建控制器，保留用户锁
    if (!savedOk && props.open && !sessionAutoTitle) {
      sessionAutoTitle = createSessionController()
      if (titleOrigin.value === 'user') {
        sessionAutoTitle.notifyUserEditedTitle()
      } else if (titleOrigin.value === 'none' && !titleDraft.value.trim()) {
        sessionAutoTitle.notifyTitleCleared()
      }
    }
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
      <label class="manual-excerpt-label ui-muted-meta" :for="titleInputId">{{
        t('manual_excerpt_title_field_label')
      }}</label>
      <AppInput
        :id="titleInputId"
        class="manual-excerpt-title-input"
        type="text"
        :model-value="titleDraft"
        :maxlength="MANUAL_TEXT_EXCERPT_TITLE_MAX_LENGTH"
        :placeholder="t('manual_excerpt_title_field_placeholder')"
        :disabled="saving || titleGenerating"
        @update:model-value="onTitleUpdate"
        @keydown="onComposerKeydown"
      >
        <template #suffix>
          <span class="manual-excerpt-title-affix">
            <span class="manual-excerpt-affix-slot">
              <AppIconButton
                v-if="hasTitleText"
                type="button"
                class="manual-excerpt-affix-btn"
                :title="t('manual_excerpt_clear_title')"
                :aria-label="t('manual_excerpt_clear_title')"
                :disabled="saving || titleGenerating"
                @mousedown.prevent
                @click="clearTitleField"
              >
                <AppIcon name="close" size="16px" />
              </AppIconButton>
            </span>
            <span class="manual-excerpt-affix-slot">
              <AppSpinner
                v-if="titleGenerating"
                class="manual-excerpt-title-spinner"
                :size="16"
                :aria-label="t('manual_excerpt_title_generating')"
              />
              <AppIconButton
                v-else
                type="button"
                class="manual-excerpt-affix-btn"
                :title="t('manual_excerpt_generate_title')"
                :aria-label="t('manual_excerpt_generate_title')"
                :disabled="saving || !bodyDraft.trim()"
                @mousedown.prevent
                @click="handleGenerateTitleClick"
              >
                <AppIcon name="sparkles" size="16px" />
              </AppIconButton>
            </span>
          </span>
        </template>
      </AppInput>

      <label class="manual-excerpt-label ui-muted-meta" :for="bodyTextareaId">{{
        t('manual_excerpt_body_label')
      }}</label>
      <AppTextarea
        :id="bodyTextareaId"
        v-model="bodyDraft"
        class="manual-excerpt-body"
        :rows="4"
        :maxlength="TEXT_EXCERPT_SELECTED_TEXT_MAX_LENGTH"
        :placeholder="t('manual_excerpt_body_placeholder')"
        :disabled="saving"
        resize="none"
        @keydown="onComposerKeydown"
      />

      <label class="manual-excerpt-label ui-muted-meta" :for="sourceInputId">{{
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
      >
        <template #suffix>
          <span class="manual-excerpt-affix-slot">
            <AppIconButton
              v-if="hasSourceText"
              type="button"
              class="manual-excerpt-affix-btn"
              :title="t('manual_excerpt_clear_source')"
              :aria-label="t('manual_excerpt_clear_source')"
              :disabled="saving"
              @mousedown.prevent
              @click="clearSourceField"
            >
              <AppIcon name="close" size="16px" />
            </AppIconButton>
          </span>
        </template>
      </AppInput>

      <label class="manual-excerpt-label ui-muted-meta" :for="noteTextareaId">{{
        t('manual_excerpt_note_label')
      }}</label>
      <div class="manual-excerpt-note-wrap">
        <AppTextarea
          :id="noteTextareaId"
          v-model="noteDraft"
          class="manual-excerpt-note"
          :rows="2"
          :maxlength="EXCERPT_NOTE_CLIENT_MAX"
          :placeholder="t('selection_toolbar_note_placeholder')"
          :disabled="saving"
          resize="none"
          @keydown="onComposerKeydown"
        />
        <span class="manual-excerpt-note-clear">
          <AppIconButton
            v-if="hasNoteText"
            type="button"
            class="manual-excerpt-affix-btn"
            :title="t('manual_excerpt_clear_note')"
            :aria-label="t('manual_excerpt_clear_note')"
            :disabled="saving"
            @mousedown.prevent
            @click="clearNoteField"
          >
            <AppIcon name="close" size="16px" />
          </AppIconButton>
        </span>
      </div>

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

.manual-excerpt-title-input,
.manual-excerpt-source-input {
  width: 100%;
}

/* 内容框：最高 40vh，超出内部滚动；不撑开弹窗其余字段 */
.manual-excerpt-body {
  --app-textarea-max-height: 40vh;
  --app-textarea-overflow-y: auto;
  --app-textarea-min-height: calc(
    var(--text-body) * var(--leading-relaxed) * 4 + 2 * var(--space-sm)
  );
}

.manual-excerpt-title-affix {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  gap: var(--space-2xs);
}

/* 恒定预留清空槽，显隐不挤文字区 */
.manual-excerpt-affix-slot {
  display: inline-flex;
  flex-shrink: 0;
  justify-content: center;
  align-items: center;
  width: var(--space-lg);
  height: var(--space-lg);
}

.manual-excerpt-affix-btn {
  --app-icon-button-size: var(--space-lg);
}

.manual-excerpt-title-spinner {
  display: inline-flex;
}

.manual-excerpt-note-wrap {
  position: relative;
}

.manual-excerpt-note {
  /* 右侧恒定预留清空钮宽，避免显隐跳动 */
  --app-textarea-padding-right: calc(var(--space-sm) + var(--space-lg) + var(--space-2xs));
}

.manual-excerpt-note-clear {
  position: absolute;
  top: var(--space-2xs);
  right: var(--space-2xs);
  display: inline-flex;
  width: var(--space-lg);
  height: var(--space-lg);
  justify-content: center;
  align-items: center;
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

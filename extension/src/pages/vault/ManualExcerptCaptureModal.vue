<script setup lang="ts">
/**
 * Vault 手动存摘录表单：标题 / 内容 / 来源 / 附注；标题仅点 sparkles 生成（可终止）。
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
import { convertPastedRichHtmlToMarkdown } from '@/core/capture/manual-paste-rich-html'
import { TEXT_EXCERPT_SELECTED_TEXT_MAX_LENGTH } from '@/core/capture/text-excerpt-selection'
import { EXCERPT_NOTE_CLIENT_MAX } from '@/core/memory/bookmark-note-annotation'
import { extractDomainFromUrl } from '@/core/memory/payload'
import { t } from '@/infrastructure/i18n/t'
import {
  captureManualTextExcerpt,
  completeManualExcerptTitle,
  fetchUserSettings
} from '@/infrastructure/messaging/background-client'
import AppButton from '@/ui/AppButton.vue'
import AppConfirmModal from '@/ui/AppConfirmModal.vue'
import AppIcon from '@/ui/icons/AppIcon.vue'
import AppIconButton from '@/ui/AppIconButton.vue'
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
const titleDraft = ref('')
const sourceDraft = ref('')
const noteDraft = ref('')
const saving = ref(false)
const formError = ref<'duplicate' | 'failed' | null>(null)
/** 有草稿时关闭前的抛弃确认层。 */
const discardConfirmOpen = ref(false)
/** 标题生成中：标题框禁用，内容框仍可编。 */
const titleGenerating = ref(false)
/** null = 未读设置；false 时生成按钮禁用（icon 仍在）。 */
const aiFeaturesEnabled = ref<boolean | null>(null)
/**
 * 弹窗内标题来源：
 * - none：空或未生成（保存 → derived）
 * - llm：点击生成且用户未改（保存 → llm）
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
/** 内容非空才渲染 sparkles（槽位恒定；空则隐藏图标）。 */
const hasBodyText = computed(() => bodyDraft.value.trim().length > 0)
const canGenerateTitle = computed(
  () => hasBodyText.value && !saving.value && aiFeaturesEnabled.value === true
)
const generateTitleButtonTitle = computed(() =>
  aiFeaturesEnabled.value === false
    ? t('manual_excerpt_generate_title_ai_off')
    : t('manual_excerpt_generate_title')
)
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
  const parsed = URL.parse(trimmed)
  if (parsed && (parsed.protocol === 'http:' || parsed.protocol === 'https:')) {
    const href = parsed.href
    return { url: href, domain: extractDomainFromUrl(href) }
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
      aiFeaturesEnabled.value = null
      void fetchUserSettings()
        .then(response => {
          aiFeaturesEnabled.value = response.ok ? response.settings.aiFeaturesEnabled : null
        })
        .catch(() => {
          aiFeaturesEnabled.value = null
        })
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

/**
 * 正文清空联动：仅清 llm 标题；user 手写保留。
 * 不清空时不触发生成（生成仅 sparkles）。
 */
watch(bodyDraft, body => {
  if (body.trim().length > 0) {
    return
  }
  if (titleGenerating.value) {
    sessionAutoTitle?.cancelGenerate()
  }
  if (titleOrigin.value !== 'llm') {
    return
  }
  applyingLlmTitle = true
  titleDraft.value = ''
  titleOrigin.value = 'none'
  sessionAutoTitle?.notifyTitleCleared()
  void nextTick(() => {
    applyingLlmTitle = false
  })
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
  if (titleGenerating.value || saving.value || aiFeaturesEnabled.value !== true) {
    return
  }
  if (!normalizeManualExcerptTitleSignal(bodyDraft.value)) {
    return
  }
  sessionAutoTitle?.requestGenerateNow(bodyDraft.value, sourceDraft.value)
}

/** 终止在途生成：序号作废；标题保持点击前。 */
function handleCancelGenerateClick(): void {
  if (!titleGenerating.value) {
    return
  }
  sessionAutoTitle?.cancelGenerate()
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

/**
 * 正文富文本粘贴：有图 HTML → Markdown 图片语法；无图 / 空 html 不拦截（纯文本默认）。
 * saving 与 disabled 口径一致，不拦截。
 */
function onBodyPaste(event: ClipboardEvent): void {
  if (saving.value) {
    return
  }
  const html = event.clipboardData?.getData('text/html') ?? ''
  if (!html) {
    return
  }
  const converted = convertPastedRichHtmlToMarkdown(html, sourceDraft.value.trim() || undefined)
  if (converted === null) {
    return
  }

  event.preventDefault()

  const target = event.target
  const current = bodyDraft.value
  let start = current.length
  let end = current.length
  if (target instanceof HTMLTextAreaElement) {
    start = target.selectionStart ?? current.length
    end = target.selectionEnd ?? current.length
  }
  const before = current.slice(0, start)
  const after = current.slice(end)
  const room = TEXT_EXCERPT_SELECTED_TEXT_MAX_LENGTH - before.length - after.length
  const insert = room <= 0 ? '' : converted.slice(0, room)
  const next = before + insert + after
  bodyDraft.value = next

  const caret = before.length + insert.length
  void nextTick(() => {
    const host = document.getElementById(bodyTextareaId)
    if (host instanceof HTMLTextAreaElement) {
      host.focus()
      host.setSelectionRange(caret, caret)
    }
  })
}
</script>

<template>
  <AppModal
    :open="open"
    size="lg"
    body-overflow="hidden"
    :title="t('manual_excerpt_title')"
    :description="t('manual_excerpt_hint')"
    :loading="saving"
    :show-close-button="!saving"
    :close-on-escape="!discardConfirmOpen"
    @close="handleClose"
  >
    <div class="manual-excerpt-form">
      <div class="manual-excerpt-field manual-excerpt-field--title">
        <label class="manual-excerpt-float-label" :for="titleInputId">{{
          t('manual_excerpt_title_field_label')
        }}</label>
        <AppInput
          :id="titleInputId"
          class="manual-excerpt-title-input"
          chrome="borderless"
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
                <AppIconButton
                  v-if="titleGenerating"
                  type="button"
                  class="manual-excerpt-affix-btn"
                  :title="t('manual_excerpt_cancel_title')"
                  :aria-label="t('manual_excerpt_cancel_title')"
                  :disabled="saving"
                  @mousedown.prevent
                  @click="handleCancelGenerateClick"
                >
                  <AppIcon name="square" size="16px" />
                </AppIconButton>
                <AppIconButton
                  v-else-if="hasBodyText"
                  type="button"
                  class="manual-excerpt-affix-btn"
                  :title="generateTitleButtonTitle"
                  :aria-label="generateTitleButtonTitle"
                  :disabled="!canGenerateTitle"
                  @mousedown.prevent
                  @click="handleGenerateTitleClick"
                >
                  <AppIcon name="sparkles" size="16px" />
                </AppIconButton>
              </span>
            </span>
          </template>
        </AppInput>
      </div>

      <!--
        内容框：外壳（label 固定顶）+ 内层独立滚动；label 永不进滚动容器，避免滚后叠首行。
      -->
      <div class="manual-excerpt-field manual-excerpt-field--body">
        <div class="manual-excerpt-body-shell">
          <label class="manual-excerpt-body-label" :for="bodyTextareaId">
            {{ t('manual_excerpt_body_label')
            }}<span class="manual-excerpt-required" aria-hidden="true">*</span>
          </label>
          <div class="manual-excerpt-body-scroll">
            <AppTextarea
              :id="bodyTextareaId"
              v-model="bodyDraft"
              class="manual-excerpt-body-control"
              chrome="borderless"
              :rows="4"
              :maxlength="TEXT_EXCERPT_SELECTED_TEXT_MAX_LENGTH"
              :placeholder="t('manual_excerpt_body_placeholder')"
              :disabled="saving"
              resize="none"
              @keydown="onComposerKeydown"
              @paste="onBodyPaste"
            />
          </div>
        </div>
      </div>

      <div class="manual-excerpt-field manual-excerpt-field--source">
        <label class="manual-excerpt-float-label" :for="sourceInputId">{{
          t('manual_excerpt_source_label')
        }}</label>
        <AppInput
          :id="sourceInputId"
          v-model="sourceDraft"
          class="manual-excerpt-source-input"
          chrome="borderless"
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
      </div>

      <div class="manual-excerpt-field manual-excerpt-field--note">
        <label class="manual-excerpt-float-label" :for="noteTextareaId">{{
          t('manual_excerpt_note_label')
        }}</label>
        <div class="manual-excerpt-note-wrap">
          <AppTextarea
            :id="noteTextareaId"
            v-model="noteDraft"
            class="manual-excerpt-note"
            chrome="borderless"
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
      <!-- 关闭入口只留右上 X；底栏仅保留主操作保存 -->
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
/*
 * 零滚动壳：表单吃满 AppModal body；仅内容框内滚。
 * CSS 变量挂在本组件包裹层（可继承进 AppInput/AppTextarea），避免子组件 class 上 scoped 未命中。
 * 边框：chrome=borderless 钉死；底色/顶垫经变量。
 */
.manual-excerpt-form {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  gap: var(--space-xs);
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  height: 100%;
  min-height: 0;
  overflow: hidden;
}

.manual-excerpt-field {
  /* 四控件共用底色/顶垫/禁描边变量（继承进子控件） */
  --app-input-border: none;
  --app-input-border-hover: transparent;
  --app-input-outline-hover: none;
  --app-input-focus-outline: none;
  --app-input-focus-outline-offset: 0;
  --app-input-bg: var(--manual-excerpt-control-bg);
  --app-input-bg-hover: var(--manual-excerpt-control-bg);
  --app-input-focus-bg: var(--manual-excerpt-control-bg-focus);
  --app-input-shadow: none;
  --app-input-shadow-hover: none;
  --app-input-focus-shadow: none;
  --app-input-padding: var(--manual-excerpt-label-pad-top) var(--space-sm) var(--space-sm);
  --app-input-height: calc(
    var(--manual-excerpt-label-pad-top) + var(--text-body) * var(--leading-relaxed) +
      var(--space-sm)
  );
  --app-input-radius: var(--radius);
  --app-textarea-border: none;
  --app-textarea-border-hover: transparent;
  --app-textarea-focus-outline: none;
  --app-textarea-focus-outline-offset: 0;
  --app-textarea-bg: var(--manual-excerpt-control-bg);
  --app-textarea-bg-hover: var(--manual-excerpt-control-bg);
  --app-textarea-focus-bg: var(--manual-excerpt-control-bg-focus);
  --app-textarea-shadow: none;
  --app-textarea-shadow-hover: none;
  --app-textarea-focus-shadow: none;
  --app-textarea-radius: var(--radius);
  --app-textarea-padding: var(--space-sm);
  --app-textarea-padding-top: var(--manual-excerpt-label-pad-top);

  position: relative;
  flex-shrink: 0;
  min-width: 0;
  max-width: 100%;
}

.manual-excerpt-field--body {
  /* label 在外壳外；滚动区内不再预留浮动顶垫 */
  --app-textarea-padding-top: var(--space-sm);

  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-height: 0;
}

/* 浮动 label（仅标题/来源/附注）：恒显；底色与控件同色；三态不改 top/left */
.manual-excerpt-float-label {
  position: absolute;
  top: var(--space-2xs);
  left: var(--space-sm);
  z-index: calc(var(--z-base) + 1);
  max-width: calc(100% - 2 * var(--space-sm));
  margin: 0;
  padding: 0 var(--space-2xs);
  font-size: var(--text-caption);
  line-height: var(--leading-snug);
  white-space: nowrap;
  color: var(--on-surface-muted);
  background: var(--manual-excerpt-control-bg);
  pointer-events: none;
  overflow: hidden;
  text-overflow: ellipsis;
}

.manual-excerpt-required {
  margin-left: var(--space-2xs);
  color: var(--manual-excerpt-required);
}

.manual-excerpt-title-input,
.manual-excerpt-source-input {
  width: 100%;
  min-width: 0;
  max-width: 100%;
}

/*
 * 内容外壳：label 固定顶（非滚动）+ 内层 scroll；底色同控件。
 */
.manual-excerpt-body-shell {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  box-sizing: border-box;
  min-width: 0;
  max-width: 100%;
  min-height: 0;
  border-radius: var(--radius);
  background: var(--manual-excerpt-control-bg);
  overflow: hidden;
}

.manual-excerpt-body-label {
  flex-shrink: 0;
  box-sizing: border-box;
  width: 100%;
  max-width: 100%;
  margin: 0;
  padding: var(--space-2xs) var(--space-sm) 0;
  font-size: var(--text-caption);
  line-height: var(--leading-snug);
  white-space: nowrap;
  color: var(--on-surface-muted);
  background: var(--manual-excerpt-control-bg);
  overflow: hidden;
  text-overflow: ellipsis;
}

.manual-excerpt-body-shell:focus-within {
  background: var(--manual-excerpt-control-bg-focus);
}

.manual-excerpt-body-shell:focus-within .manual-excerpt-body-label {
  background: var(--manual-excerpt-control-bg-focus);
}

/*
 * 内容滚动层：锁高；仅此层 / textarea 内滚。label 不得放入本容器。
 */
.manual-excerpt-body-scroll {
  --app-textarea-field-height: 100%;
  --app-textarea-field-min-height: 0;
  --app-textarea-height: 100%;
  --app-textarea-min-height: 0;
  --app-textarea-max-height: none;
  --app-textarea-overflow-y: auto;
  --app-textarea-field-sizing: fixed;

  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.manual-excerpt-body-control {
  flex: 1 1 auto;
  box-sizing: border-box;
  width: 100%;
  height: 100%;
  min-height: 0;
}

.manual-excerpt-title-affix {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  gap: var(--space-2xs);
}

/* 恒定预留清空/生成槽，显隐不挤文字区 */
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

.manual-excerpt-note-wrap {
  /* 附注定高内滚；变量挂包裹层 */
  --app-textarea-field-height: var(--manual-excerpt-note-height);
  --app-textarea-field-min-height: var(--manual-excerpt-note-height);
  --app-textarea-height: 100%;
  --app-textarea-min-height: 0;
  --app-textarea-max-height: none;
  --app-textarea-overflow-y: auto;
  --app-textarea-field-sizing: fixed;

  /* 右侧恒定预留清空钮宽，避免显隐跳动 */
  --app-textarea-padding-right: calc(var(--space-sm) + var(--space-lg) + var(--space-2xs));

  position: relative;
}

.manual-excerpt-note {
  width: 100%;
}

.manual-excerpt-note-clear {
  position: absolute;
  top: var(--manual-excerpt-label-pad-top);
  right: var(--space-2xs);
  display: inline-flex;
  justify-content: center;
  align-items: center;
  width: var(--space-lg);
  height: var(--space-lg);
}

.manual-excerpt-status {
  flex-shrink: 0;
  min-height: calc(var(--text-meta) * var(--leading-relaxed));
  margin: 0;
  font-size: var(--text-meta);
  line-height: var(--leading-relaxed);
  color: var(--on-surface-muted);
}

.manual-excerpt-status--error {
  color: var(--danger, var(--on-surface-muted));
}

/* 焦点时 label 底色跟随控件加深，避免露缝 */
.manual-excerpt-field:focus-within .manual-excerpt-float-label {
  background: var(--manual-excerpt-control-bg-focus);
}
</style>

<script setup lang="ts">
/**
 * Vault 手动存摘录弹窗（方案 B · 暖纸留档卡）：
 * 录入区即待落档的暖纸摘录卡，与列表卡 B 同语言；
 * 纸眉选填标题（留空取首句 / 显性生成入口）→ 纸心必填正文（赭黄轨）→ 纸脚一句话批注 + 来源（粘贴自动识链）。
 */
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'

import {
  ManualExcerptAutoTitleController,
  normalizeManualExcerptTitleSignal
} from '@/core/capture/manual-excerpt-auto-title'
import { convertPastedRichHtmlToMarkdown } from '@/core/capture/manual-paste-rich-html'
import {
  extractUrlFromManualPaste,
  MANUAL_TEXT_EXCERPT_SOURCE_MAX_LENGTH,
  MANUAL_TEXT_EXCERPT_TITLE_MAX_LENGTH
} from '@/core/capture/manual-text-excerpt'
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
/** null = 未读设置；false 时生成按钮禁用并明示原因。 */
const aiFeaturesEnabled = ref<boolean | null>(null)
/**
 * 弹窗内标题来源：
 * - none：空或未生成（保存 → 后端 derived 首句兜底，绝不留空）
 * - llm：点击生成且用户未改（保存 → llm）
 * - user：用户改过（保存 → user，手填优先）
 */
const titleOrigin = ref<'none' | 'llm' | 'user'>('none')
/** 粘贴自动识别填入来源的 URL；用户改写或撤销后清空。 */
const autoDetectedSourceUrl = ref<string | null>(null)
/** 自动识别前的来源值（仅空时自动填入，供撤销还原）。 */
const prevSourceBeforeAuto = ref('')
/** 程序写入 LLM 标题时跳过「用户编辑」标记。 */
let applyingLlmTitle = false
/** 会话级自动标题控制器；打开时新建，关闭时 dispose。 */
let sessionAutoTitle: ManualExcerptAutoTitleController | null = null

const bodyTextareaId = 'manual-excerpt-body'
const titleInputId = 'manual-excerpt-title-field'
const sourceInputId = 'manual-excerpt-source'
const noteInputId = 'manual-excerpt-note'

const hasBodyText = computed(() => bodyDraft.value.trim().length > 0)
const canSave = computed(() => hasBodyText.value && !saving.value)
const atBodyLimit = computed(() => bodyDraft.value.length >= TEXT_EXCERPT_SELECTED_TEXT_MAX_LENGTH)
const nearBodyLimit = computed(
  () => bodyDraft.value.length >= TEXT_EXCERPT_SELECTED_TEXT_MAX_LENGTH - 200
)
const hasBodyRaw = computed(() => bodyDraft.value.length > 0)
const hasTitleText = computed(() => titleDraft.value.length > 0)
const hasSourceText = computed(() => sourceDraft.value.length > 0)
const hasNoteText = computed(() => noteDraft.value.length > 0)
const showAutoSourceBadge = computed(
  () => autoDetectedSourceUrl.value !== null && sourceDraft.value === autoDetectedSourceUrl.value
)

const canGenerateTitle = computed(
  () => hasBodyText.value && !saving.value && aiFeaturesEnabled.value === true
)
const generateTitleButtonTitle = computed(() => {
  if (aiFeaturesEnabled.value === false) {
    return t('manual_excerpt_generate_title_ai_off')
  }
  if (!hasBodyText.value) {
    return t('manual_excerpt_generate_title_need_body')
  }
  return t('manual_excerpt_generate_title')
})

/** 任一字段 trim 后非空即有草稿；纯空白不算。 */
const hasDraft = computed(
  () =>
    bodyDraft.value.trim().length > 0 ||
    titleDraft.value.trim().length > 0 ||
    sourceDraft.value.trim().length > 0 ||
    noteDraft.value.trim().length > 0
)

/** 暖纸卡下方一行恒定状态提示（标题自动兜底 / AI 关 / 粘贴识链），零跳变。 */
const subCueState = computed<'auto' | 'llm' | 'ai-off'>(() => {
  if (titleGenerating.value) {
    return 'llm'
  }
  if (aiFeaturesEnabled.value === false) {
    return 'ai-off'
  }
  if ((titleOrigin.value === 'llm' && titleDraft.value.trim()) || showAutoSourceBadge.value) {
    return 'llm'
  }
  return 'auto'
})

const subCueLeftText = computed(() => {
  if (titleGenerating.value) {
    return t('manual_excerpt_title_generating')
  }
  if (aiFeaturesEnabled.value === false) {
    return t('manual_excerpt_title_ai_off_cue')
  }
  if (titleOrigin.value === 'llm' && titleDraft.value.trim()) {
    return t('manual_excerpt_title_generated_cue')
  }
  if (showAutoSourceBadge.value) {
    return t('manual_excerpt_source_auto_cue')
  }
  return t('manual_excerpt_title_auto_cue')
})

const subCueRightText = computed(() =>
  titleDraft.value.trim()
    ? t('manual_excerpt_title_filled_badge')
    : t('manual_excerpt_optional_summary')
)

/** 底栏左侧恒定原因/状态槽：空内容直接明示禁用原因，有内容切换就绪或报错，零跳变。 */
const footerReasonTone = computed<'blocked' | 'ready' | 'error'>(() => {
  if (formError.value || atBodyLimit.value) {
    return 'error'
  }
  if (!hasBodyText.value) {
    return 'blocked'
  }
  return 'ready'
})

const footerReasonIcon = computed<'circle_alert' | 'info' | 'check'>(() => {
  if (footerReasonTone.value === 'error') {
    return 'circle_alert'
  }
  if (footerReasonTone.value === 'blocked') {
    return 'info'
  }
  return 'check'
})

const footerReasonText = computed(() => {
  if (formError.value === 'duplicate') {
    return t('manual_excerpt_duplicate')
  }
  if (formError.value === 'failed') {
    return t('manual_excerpt_failed')
  }
  if (!hasBodyText.value) {
    return t('manual_excerpt_save_disabled_reason')
  }
  if (atBodyLimit.value) {
    return t('manual_excerpt_limit')
  }
  return titleDraft.value.trim()
    ? t('manual_excerpt_save_ready_with_title')
    : t('manual_excerpt_save_ready_auto_title')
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
  autoDetectedSourceUrl.value = null
  prevSourceBeforeAuto.value = ''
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
 * 有改动时清除上一次提交错误，避免陈旧报错滞留。
 */
watch(bodyDraft, body => {
  if (formError.value) {
    formError.value = null
  }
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

function onSourceUpdate(value: string): void {
  sourceDraft.value = value
  if (formError.value === 'duplicate') {
    formError.value = null
  }
  if (value !== autoDetectedSourceUrl.value) {
    autoDetectedSourceUrl.value = null
  }
}

function clearBodyField(): void {
  bodyDraft.value = ''
  formError.value = null
  void focusBody()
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
  autoDetectedSourceUrl.value = null
  prevSourceBeforeAuto.value = ''
}

function undoAutoDetectedSource(): void {
  sourceDraft.value = prevSourceBeforeAuto.value
  autoDetectedSourceUrl.value = null
  prevSourceBeforeAuto.value = ''
}

function clearNoteField(): void {
  noteDraft.value = ''
}

/** 仅当来源为空时，从粘贴文本自动识别首个 http(s) 链接填入来源（绝不覆盖手填值）。 */
function tryAutoFillSourceFromPaste(pastedText: string): void {
  if (!pastedText || sourceDraft.value.trim().length > 0) {
    return
  }
  const detected = extractUrlFromManualPaste(pastedText)
  if (!detected) {
    return
  }
  prevSourceBeforeAuto.value = sourceDraft.value
  sourceDraft.value = detected.href
  autoDetectedSourceUrl.value = detected.href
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
 * 正文粘贴：
 * 1) 有图 HTML → Markdown 图片语法（无图不拦截默认纯文本粘贴）；
 * 2) 来源为空时，自动识别粘贴文本中的 http(s) 链接填入来源并支持撤销。
 */
function onBodyPaste(event: ClipboardEvent): void {
  if (saving.value) {
    return
  }
  const plainText = event.clipboardData?.getData('text/plain') ?? ''
  const html = event.clipboardData?.getData('text/html') ?? ''
  const converted = html
    ? convertPastedRichHtmlToMarkdown(html, sourceDraft.value.trim() || undefined)
    : null

  if (converted !== null) {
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
    bodyDraft.value = before + insert + after

    const caret = before.length + insert.length
    void nextTick(() => {
      const host = document.getElementById(bodyTextareaId)
      if (host instanceof HTMLTextAreaElement) {
        host.focus()
        host.setSelectionRange(caret, caret)
      }
    })
  }

  tryAutoFillSourceFromPaste(plainText || converted || '')
}
</script>

<template>
  <AppModal
    :open="open"
    size="lg"
    body-overflow="hidden"
    :title="t('manual_excerpt_title')"
    :loading="saving"
    :show-close-button="!saving"
    :close-on-escape="!discardConfirmOpen"
    @close="handleClose"
  >
    <div class="manual-excerpt-form">
      <!-- 方案 B · 一体化暖纸留档卡（与重点本列表卡 B 同语言） -->
      <div class="manual-excerpt-paper-card" :data-has-body="String(hasBodyText)">
        <!-- 纸眉：选填小字标题 + 显性定宽生成标题/停止入口 -->
        <div class="manual-excerpt-card-brow">
          <AppInput
            :id="titleInputId"
            class="manual-excerpt-title-input"
            chrome="borderless"
            type="text"
            :aria-label="t('manual_excerpt_title_field_label')"
            :model-value="titleDraft"
            :maxlength="MANUAL_TEXT_EXCERPT_TITLE_MAX_LENGTH"
            :placeholder="t('manual_excerpt_title_field_placeholder')"
            :disabled="saving || titleGenerating"
            @update:model-value="onTitleUpdate"
            @keydown="onComposerKeydown"
          />

          <span class="manual-excerpt-affix-slot">
            <AppIconButton
              v-if="hasTitleText && !titleGenerating"
              type="button"
              class="manual-excerpt-affix-btn"
              :title="t('manual_excerpt_clear_title')"
              :aria-label="t('manual_excerpt_clear_title')"
              :disabled="saving"
              @mousedown.prevent
              @click="clearTitleField"
            >
              <AppIcon name="close" size="14px" />
            </AppIconButton>
          </span>

          <button
            v-if="titleGenerating"
            type="button"
            class="manual-excerpt-gen-btn"
            data-generating="true"
            :title="t('manual_excerpt_cancel_title')"
            :aria-label="t('manual_excerpt_cancel_title')"
            :disabled="saving"
            @mousedown.prevent
            @click="handleCancelGenerateClick"
          >
            <AppIcon name="square" size="11px" />
            <span>{{ t('manual_excerpt_generate_title_stop_short') }}</span>
          </button>
          <button
            v-else
            type="button"
            class="manual-excerpt-gen-btn"
            data-generating="false"
            :title="generateTitleButtonTitle"
            :aria-label="generateTitleButtonTitle"
            :disabled="!canGenerateTitle"
            @mousedown.prevent
            @click="handleGenerateTitleClick"
          >
            <AppIcon name="sparkles" size="12px" />
            <span>{{ t('manual_excerpt_generate_title') }}</span>
          </button>
        </div>

        <!-- 纸心：唯一必填主角 + 仅贴正文 3px 赭黄引文轨 -->
        <div class="manual-excerpt-card-core">
          <div class="manual-excerpt-core-head">
            <label class="manual-excerpt-core-label" :for="bodyTextareaId">
              <span>{{ t('manual_excerpt_body_label') }}</span>
              <span class="manual-excerpt-req-pill">{{ t('manual_excerpt_body_required') }}</span>
            </label>
            <div class="manual-excerpt-core-tools">
              <span class="manual-excerpt-char-meter" :data-warn="String(nearBodyLimit)">
                {{ bodyDraft.length }} / {{ TEXT_EXCERPT_SELECTED_TEXT_MAX_LENGTH }}
              </span>
              <span class="manual-excerpt-affix-slot">
                <AppIconButton
                  v-if="hasBodyRaw"
                  type="button"
                  class="manual-excerpt-affix-btn"
                  :title="t('manual_excerpt_clear_body')"
                  :aria-label="t('manual_excerpt_clear_body')"
                  :disabled="saving"
                  @mousedown.prevent
                  @click="clearBodyField"
                >
                  <AppIcon name="close" size="14px" />
                </AppIconButton>
              </span>
            </div>
          </div>

          <div class="manual-excerpt-rail-wrap">
            <span class="manual-excerpt-quote-rail" aria-hidden="true" />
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

        <!-- 纸脚：一句话批注（上）+ 脚注来源（下），镜像重点本卡片顺序 -->
        <div class="manual-excerpt-card-foot">
          <div class="manual-excerpt-foot-row manual-excerpt-foot-row--note">
            <label
              class="manual-excerpt-foot-icon"
              :for="noteInputId"
              :title="t('manual_excerpt_note_label')"
            >
              <AppIcon name="note" size="14px" />
            </label>
            <AppInput
              :id="noteInputId"
              v-model="noteDraft"
              class="manual-excerpt-note-input"
              chrome="borderless"
              type="text"
              :aria-label="t('manual_excerpt_note_label')"
              :maxlength="EXCERPT_NOTE_CLIENT_MAX"
              :placeholder="t('manual_excerpt_note_placeholder')"
              :disabled="saving"
              @keydown="onComposerKeydown"
            />
            <span class="manual-excerpt-affix-slot">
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
                <AppIcon name="close" size="14px" />
              </AppIconButton>
            </span>
          </div>

          <div class="manual-excerpt-foot-row manual-excerpt-foot-row--source">
            <label
              class="manual-excerpt-foot-icon"
              :for="sourceInputId"
              :title="t('manual_excerpt_source_label')"
            >
              <AppIcon name="globe" size="14px" />
            </label>
            <AppInput
              :id="sourceInputId"
              class="manual-excerpt-source-input"
              chrome="borderless"
              type="text"
              :aria-label="t('manual_excerpt_source_label')"
              :model-value="sourceDraft"
              :maxlength="MANUAL_TEXT_EXCERPT_SOURCE_MAX_LENGTH"
              :placeholder="t('manual_excerpt_source_placeholder')"
              :disabled="saving"
              @update:model-value="onSourceUpdate"
              @keydown="onComposerKeydown"
            />
            <span v-if="showAutoSourceBadge" class="manual-excerpt-auto-src-pill">
              <span>{{ t('manual_excerpt_source_auto_badge') }}</span>
              <button
                type="button"
                class="manual-excerpt-undo-btn"
                :disabled="saving"
                @mousedown.prevent
                @click="undoAutoDetectedSource"
              >
                {{ t('manual_excerpt_source_auto_undo') }}
              </button>
            </span>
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
                <AppIcon name="close" size="14px" />
              </AppIconButton>
            </span>
          </div>
        </div>
      </div>

      <!-- 暖纸卡下方恒定单行状态提示（留空标题自动取首句 / AI 关 / 自动识链） -->
      <div class="manual-excerpt-sub-cue" :data-state="subCueState">
        <span class="manual-excerpt-sub-cue__left" :title="subCueLeftText">
          {{ subCueLeftText }}
        </span>
        <span class="manual-excerpt-sub-cue__right">{{ subCueRightText }}</span>
      </div>
    </div>

    <template #actions>
      <!-- 底栏左：恒定原因/状态槽（空内容明示禁用原因）；右：主操作存好 -->
      <div
        class="manual-excerpt-footer-reason"
        :data-tone="footerReasonTone"
        :title="footerReasonText"
        role="status"
        aria-live="polite"
      >
        <AppIcon class="manual-excerpt-footer-reason__icon" :name="footerReasonIcon" size="14px" />
        <span class="manual-excerpt-footer-reason__text">{{ footerReasonText }}</span>
      </div>
      <AppButton
        type="button"
        class="manual-excerpt-save-btn"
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
    confirm-icon="delete"
    :loading="saving"
    @close="handleDiscardKeep"
    @confirm="handleDiscardConfirm"
  />
</template>

<style scoped>
/*
 * 方案 B · 暖纸留档卡（preview.html 正本参数逐项搬运）：
 * - 复用 --highlight-paper-*（浅/深双档同构，与列表卡 B 同语言）
 * - 零跳变：清空/生成/状态槽恒定占位，边框恒宽 1px，交互禁位移缩放
 * - 360px 窄宽安全：min-width: 0 + 紧凑窄宽断点
 */
.manual-excerpt-form {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.manual-excerpt-paper-card {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  border: 1px solid var(--highlight-paper-border);
  border-radius: var(--radius-lg);
  background: var(--highlight-paper-bg);
  overflow: hidden;
  transition:
    border-color var(--motion-duration-fast) var(--motion-easing-standard),
    box-shadow var(--motion-duration-fast) var(--motion-easing-standard);
}

.manual-excerpt-paper-card:focus-within {
  border-color: var(--highlight-paper-border-hover);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--highlight-paper-rail) 40%, transparent);
}

/* ── 纸眉：选填小字标题 + 显性定宽生成按钮 ── */
.manual-excerpt-card-brow {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: var(--space-2xs);
  min-width: 0;
  min-height: var(--manual-excerpt-brow-min-height);
  padding: var(--space-2xs) var(--space-xs) var(--space-2xs) var(--manual-excerpt-card-pad-x);
  border-bottom: 1px dashed var(--highlight-paper-note-border);
}

.manual-excerpt-title-input {
  --app-input-bg: transparent;
  --app-input-bg-hover: transparent;
  --app-input-focus-bg: transparent;
  --app-input-height: var(--space-lg);
  --app-input-padding: 0;

  flex: 1 1 auto;
  min-width: 0;
  color: var(--highlight-paper-note-text);
  caret-color: var(--highlight-paper-accent);
}

.manual-excerpt-gen-btn {
  display: inline-flex;
  flex-shrink: 0;
  justify-content: center;
  align-items: center;
  gap: var(--space-2xs);
  box-sizing: border-box;
  width: var(--manual-excerpt-gen-btn-width);
  height: var(--manual-excerpt-gen-btn-height);
  padding: 0 var(--space-2xs);
  border: 1px solid var(--manual-excerpt-gen-border);
  border-radius: var(--radius-sm);
  font-family: inherit;
  font-size: var(--text-caption);
  font-weight: var(--font-weight-medium);
  line-height: 1;
  white-space: nowrap;
  color: var(--highlight-paper-accent);
  background: var(--manual-excerpt-chip-bg);
  cursor: pointer;
  transition:
    background-color var(--motion-duration-fast) var(--motion-easing-standard),
    border-color var(--motion-duration-fast) var(--motion-easing-standard),
    color var(--motion-duration-fast) var(--motion-easing-standard),
    filter var(--motion-duration-fast) var(--motion-easing-standard);
}

.manual-excerpt-gen-btn:hover:not(:disabled) {
  border-color: var(--highlight-paper-rail);
  color: var(--highlight-paper-accent-hover);
  background: var(--manual-excerpt-chip-bg-hover);
}

.manual-excerpt-gen-btn:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 1px;
}

.manual-excerpt-gen-btn:disabled {
  filter: var(--disabled-filter);
  cursor: not-allowed;
}

.manual-excerpt-gen-btn[data-generating='true'] {
  border-color: color-mix(in srgb, var(--danger) 45%, var(--highlight-paper-border));
  color: var(--danger);
  background: color-mix(in srgb, var(--danger) 12%, var(--highlight-paper-bg));
}

/* ── 纸心：必填内容主角 + 仅贴正文 3px 赭黄引文轨 ── */
.manual-excerpt-card-core {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  padding: var(--manual-excerpt-card-pad-y) var(--manual-excerpt-card-gap)
    var(--manual-excerpt-card-pad-y) var(--manual-excerpt-card-pad-x);
}

.manual-excerpt-core-head {
  display: flex;
  flex-shrink: 0;
  justify-content: space-between;
  align-items: center;
  gap: var(--space-xs);
  min-width: 0;
  margin-bottom: var(--space-2xs);
}

.manual-excerpt-core-label {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2xs);
  min-width: 0;
  font-size: var(--text-caption);
  font-weight: var(--font-weight-semibold);
  line-height: var(--leading-snug);
  color: var(--highlight-paper-accent);
  cursor: pointer;
}

.manual-excerpt-req-pill {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  padding: 1px var(--space-2xs);
  border-radius: var(--radius-full);
  font-size: var(--text-highlight-count);
  font-weight: var(--font-weight-semibold);
  line-height: var(--leading-tight);
  color: var(--highlight-paper-accent);
  background: var(--manual-excerpt-chip-bg);
}

.manual-excerpt-core-tools {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  gap: var(--space-2xs);
}

.manual-excerpt-char-meter {
  font-size: var(--text-highlight-count);
  font-variant-numeric: tabular-nums;
  line-height: var(--leading-tight);
  white-space: nowrap;
  color: var(--highlight-paper-meta-muted);
}

.manual-excerpt-char-meter[data-warn='true'] {
  font-weight: var(--font-weight-semibold);
  color: var(--danger);
}

.manual-excerpt-rail-wrap {
  display: flex;
  flex: 1 1 auto;
  align-items: stretch;
  gap: var(--manual-excerpt-card-gap);
  min-width: 0;
  min-height: 0;
}

.manual-excerpt-quote-rail {
  flex-shrink: 0;
  width: var(--manual-excerpt-rail-width);
  margin: var(--space-3xs) 0;
  border-radius: var(--radius-full);
  background: var(--manual-excerpt-rail-idle);
  transition: background-color var(--motion-duration-short) var(--motion-easing-standard);
}

.manual-excerpt-paper-card[data-has-body='true'] .manual-excerpt-quote-rail,
.manual-excerpt-card-core:focus-within .manual-excerpt-quote-rail {
  background: var(--highlight-paper-rail);
}

.manual-excerpt-body-scroll {
  --app-textarea-bg: transparent;
  --app-textarea-bg-hover: transparent;
  --app-textarea-focus-bg: transparent;
  --app-textarea-padding: 0;
  --app-textarea-padding-right: var(--space-2xs);
  --app-textarea-min-height: var(--manual-excerpt-body-min-height);
  --app-textarea-max-height: var(--manual-excerpt-body-max-height);
  --app-textarea-overflow-y: auto;
  --app-textarea-field-sizing: content;

  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.manual-excerpt-body-control {
  flex: 1 1 auto;
  width: 100%;
  min-width: 0;
  min-height: 0;
  caret-color: var(--highlight-paper-accent);
}

/* ── 纸脚：一句话批注（上）+ 脚注来源（下） ── */
.manual-excerpt-card-foot {
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
  min-width: 0;
  border-top: 1px solid var(--highlight-paper-note-border);
  background: var(--highlight-paper-note-bg);
}

.manual-excerpt-foot-row {
  display: flex;
  align-items: center;
  gap: var(--space-xs);
  min-width: 0;
  padding: var(--space-3xs) var(--space-xs) var(--space-3xs) var(--manual-excerpt-card-pad-x);
  transition: background-color var(--motion-duration-fast) var(--motion-easing-standard);
}

.manual-excerpt-foot-row--note {
  min-height: var(--manual-excerpt-foot-note-height);
  border-bottom: 1px solid color-mix(in srgb, var(--highlight-paper-note-border) 75%, transparent);
}

.manual-excerpt-foot-row--source {
  min-height: var(--manual-excerpt-foot-source-height);
}

.manual-excerpt-foot-row:focus-within {
  background: color-mix(in srgb, var(--highlight-paper-bg) 55%, var(--highlight-paper-note-bg));
}

.manual-excerpt-foot-icon {
  display: inline-flex;
  flex-shrink: 0;
  justify-content: center;
  align-items: center;
  color: var(--highlight-paper-meta-muted);
  cursor: pointer;
}

.manual-excerpt-foot-row:focus-within .manual-excerpt-foot-icon {
  color: var(--highlight-paper-accent);
}

.manual-excerpt-note-input,
.manual-excerpt-source-input {
  --app-input-bg: transparent;
  --app-input-bg-hover: transparent;
  --app-input-focus-bg: transparent;
  --app-input-height: var(--space-lg);
  --app-input-padding: 0;

  flex: 1 1 auto;
  min-width: 0;
  color: var(--highlight-paper-note-text);
  caret-color: var(--highlight-paper-accent);
}

.manual-excerpt-auto-src-pill {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  gap: var(--space-2xs);
  padding: 1px var(--space-xs);
  border-radius: var(--radius-full);
  font-size: var(--text-highlight-count);
  font-weight: var(--font-weight-medium);
  line-height: var(--leading-snug);
  white-space: nowrap;
  color: var(--highlight-paper-accent);
  background: var(--manual-excerpt-chip-bg);
}

.manual-excerpt-undo-btn {
  padding: 0 2px;
  border: none;
  font-family: inherit;
  font-size: inherit;
  font-weight: var(--font-weight-semibold);
  text-decoration: underline;
  text-underline-offset: 2px;
  color: inherit;
  background: transparent;
  cursor: pointer;
}

.manual-excerpt-undo-btn:focus-visible {
  border-radius: var(--radius-2xs);
  outline: 2px solid var(--focus-ring);
}

.manual-excerpt-undo-btn:disabled {
  filter: var(--disabled-filter);
  cursor: not-allowed;
}

/* 恒定预留清空槽，显隐不挤文字区 */
.manual-excerpt-affix-slot {
  display: inline-flex;
  flex-shrink: 0;
  justify-content: center;
  align-items: center;
  width: var(--manual-excerpt-slot-size);
  height: var(--manual-excerpt-slot-size);
}

.manual-excerpt-affix-btn {
  --app-icon-button-size: var(--manual-excerpt-slot-size);

  color: var(--highlight-paper-meta-muted);
}

/* ── 卡片下方恒定单行状态提示 ── */
.manual-excerpt-sub-cue {
  display: flex;
  flex-shrink: 0;
  justify-content: space-between;
  align-items: center;
  gap: var(--space-xs);
  min-width: 0;
  padding: 0 var(--space-3xs);
  font-size: var(--text-caption);
  line-height: var(--leading-snug);
  color: var(--on-surface-muted);
}

.manual-excerpt-sub-cue__left {
  flex: 1 1 auto;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.manual-excerpt-sub-cue__right {
  flex-shrink: 0;
  white-space: nowrap;
}

.manual-excerpt-sub-cue[data-state='llm'] .manual-excerpt-sub-cue__left {
  font-weight: var(--font-weight-medium);
  color: var(--highlight-paper-accent);
}

.manual-excerpt-sub-cue[data-state='ai-off'] .manual-excerpt-sub-cue__left {
  color: var(--danger);
}

/* ── 底栏左侧原因/状态槽（恒定占左侧剩余宽，零高度跳变） ── */
.manual-excerpt-footer-reason {
  display: flex;
  flex: 1 1 0;
  align-items: center;
  gap: var(--space-2xs);
  min-width: 0;
  margin-right: auto;
  font-size: var(--text-caption);
  line-height: var(--leading-snug);
  color: var(--on-surface-muted);
}

.manual-excerpt-footer-reason__icon {
  flex-shrink: 0;
  color: var(--accent);
}

.manual-excerpt-footer-reason__text {
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.manual-excerpt-footer-reason[data-tone='error'] {
  font-weight: var(--font-weight-medium);
  color: var(--danger);
}

.manual-excerpt-footer-reason[data-tone='error'] .manual-excerpt-footer-reason__icon {
  color: var(--danger);
}

.manual-excerpt-save-btn {
  flex-shrink: 0;
}

/* ── 360px 窄宽安全适配：收紧内边距与生成钮宽，零横向溢出 ── */
@media (width <= 420px) {
  .manual-excerpt-card-brow {
    padding-left: var(--space-sm);
  }

  .manual-excerpt-card-core {
    padding: var(--space-xs) var(--space-xs) var(--space-xs) var(--space-sm);
  }

  .manual-excerpt-foot-row {
    padding-left: var(--space-sm);
  }

  .manual-excerpt-gen-btn {
    width: var(--manual-excerpt-gen-btn-width-narrow);
    gap: var(--space-3xs);
    font-size: var(--text-highlight-count);
  }
}
</style>

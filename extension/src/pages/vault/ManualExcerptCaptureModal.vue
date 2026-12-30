<script setup lang="ts">
/**
 * Vault 手动存摘录弹窗（方案 B · 暖纸留档卡）：
 * 录入区即待落档的暖纸摘录卡，与列表卡 B 同语言；
 * 纸眉必填标题（手写或点右侧 AI 生成）→ 纸心必填正文（赭黄轨）→ 纸脚一句话批注 + 来源（粘贴自动识链）。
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
/** null = 未读设置；false 时生成按钮禁用并提示。 */
const aiFeaturesEnabled = ref<boolean | null>(null)
/**
 * 弹窗内标题来源：
 * - none：空或未生成（标题必填，空时禁用存好）
 * - llm：点击生成且用户未改（保存 → llm）
 * - user：用户手动输入或改过（保存 → user，手填优先）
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
const hasTitleTrimmed = computed(() => titleDraft.value.trim().length > 0)
/** 标题与内容均必填，两者均非空且非保存中才可存好。 */
const canSave = computed(() => hasBodyText.value && hasTitleTrimmed.value && !saving.value)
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

const titlePlaceholder = computed(() =>
  titleGenerating.value
    ? t('manual_excerpt_title_generating')
    : t('manual_excerpt_title_field_placeholder')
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

/** 底栏左侧状态位：常态干净无多余文案，仅错误或触顶时原地显红（零高度跳变）。 */
const footerErrorText = computed(() => {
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
      title,
      titleSource: titleOrigin.value === 'llm' ? ('llm' as const) : ('user' as const),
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
      <!-- 方案 B · 一体化暖纸留档卡（100% 还原 preview.html 色值与间距） -->
      <div class="manual-excerpt-paper-card" :data-has-body="String(hasBodyText)">
        <!-- 纸眉：必填标题（手写或点右侧 AI 生成）+ 显性定宽生成/停止按钮 -->
        <div class="manual-excerpt-card-brow">
          <span class="manual-excerpt-req-pill">{{ t('manual_excerpt_body_required') }}</span>
          <AppInput
            :id="titleInputId"
            class="manual-excerpt-title-input"
            chrome="borderless"
            type="text"
            :aria-label="t('manual_excerpt_title_field_label')"
            :model-value="titleDraft"
            :maxlength="MANUAL_TEXT_EXCERPT_TITLE_MAX_LENGTH"
            :placeholder="titlePlaceholder"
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
              <AppIcon name="close" size="13px" />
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

        <!-- 纸心：必填内容主角 + 仅贴正文 3px 赭黄引文轨 -->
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
                  <AppIcon name="close" size="13px" />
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
              <AppIcon name="note" size="13px" />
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
                <AppIcon name="close" size="13px" />
              </AppIconButton>
            </span>
          </div>

          <div class="manual-excerpt-foot-row manual-excerpt-foot-row--source">
            <label
              class="manual-excerpt-foot-icon"
              :for="sourceInputId"
              :title="t('manual_excerpt_source_label')"
            >
              <AppIcon name="globe" size="13px" />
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
                :title="t('manual_excerpt_source_auto_undo')"
                :aria-label="t('manual_excerpt_source_auto_undo')"
                :disabled="saving"
                @mousedown.prevent
                @click="undoAutoDetectedSource"
              >
                <AppIcon name="undo" size="12px" />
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
                <AppIcon name="close" size="13px" />
              </AppIconButton>
            </span>
          </div>
        </div>
      </div>
    </div>

    <template #actions>
      <!-- 底栏左：仅在报错/触顶时原地显示状态（常态安静干净，零跳变）；右：存好主按钮 -->
      <div
        class="manual-excerpt-footer-status"
        :data-has-error="String(Boolean(footerErrorText))"
        :title="footerErrorText || undefined"
        role="status"
        aria-live="polite"
      >
        <AppIcon
          v-if="footerErrorText"
          class="manual-excerpt-footer-status__icon"
          name="circle_alert"
          size="14px"
        />
        <span class="manual-excerpt-footer-status__text">{{ footerErrorText }}</span>
      </div>
      <AppButton
        type="button"
        class="manual-excerpt-save-btn"
        variant="filled"
        :disabled="!canSave"
        :title="!canSave && !saving ? t('manual_excerpt_save_need_required') : undefined"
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
 * 方案 B · 暖纸留档卡（100% 还原 preview.html 正本色值与间距）：
 * - 所有 --app-input-* / --app-textarea-* 挂在本组件原生包裹层上向下继承，
 *   避免多根子组件（AppInput / AppTextarea）未透传 scoped attribute 导致漏掉透明底色。
 */
.manual-excerpt-form {
  display: flex;
  flex-direction: column;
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
  border: 1px solid var(--asset-highlight-border);
  border-radius: var(--radius-lg);
  background: var(--asset-highlight-bg);
  overflow: hidden;
  transition:
    border-color var(--motion-duration-fast) var(--motion-easing-standard),
    box-shadow var(--motion-duration-fast) var(--motion-easing-standard);
}

.manual-excerpt-paper-card:focus-within {
  border-color: var(--asset-highlight-border-hover);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--asset-highlight-rail) 40%, transparent);
}

/* ── 纸眉：必填标题 + 显性定宽生成按钮（所有 --app-input-* 挂于本层向下继承） ── */
.manual-excerpt-card-brow {
  --app-input-bg: transparent;
  --app-input-bg-hover: transparent;
  --app-input-focus-bg: transparent;
  --app-input-height: var(--manual-excerpt-title-input-height);
  --app-input-padding: 0;
  --app-input-radius: 0;
  --app-input-color: var(--asset-highlight-note-text);
  --app-input-placeholder-color: var(--asset-highlight-meta-muted);
  --app-input-caret-color: var(--asset-highlight);
  --app-input-font-size: var(--text-meta);
  --app-input-font-weight: var(--font-weight-medium);
  --app-input-line-height: var(--manual-excerpt-title-leading);

  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: var(--manual-excerpt-tight-gap);
  min-width: 0;
  min-height: var(--manual-excerpt-brow-min-height);
  padding: var(--space-2xs) var(--space-xs) var(--space-2xs) var(--manual-excerpt-card-pad-x);
  border-bottom: 1px dashed var(--asset-highlight-note-border);
}

.manual-excerpt-title-input {
  flex: 1 1 auto;
  min-width: 0;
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
  padding: 0 var(--manual-excerpt-gen-pad-x);
  border: 1px solid var(--manual-excerpt-gen-border);
  border-radius: var(--radius-sm);
  font-family: inherit;
  font-size: var(--text-highlight-count);
  font-weight: var(--font-weight-medium);
  line-height: 1;
  white-space: nowrap;
  color: var(--asset-highlight);
  background: var(--manual-excerpt-chip-bg);
  cursor: pointer;
  transition:
    background-color var(--motion-duration-fast) var(--motion-easing-standard),
    border-color var(--motion-duration-fast) var(--motion-easing-standard),
    color var(--motion-duration-fast) var(--motion-easing-standard),
    filter var(--motion-duration-fast) var(--motion-easing-standard);
}

.manual-excerpt-gen-btn:hover:not(:disabled) {
  border-color: var(--asset-highlight-rail);
  color: var(--asset-highlight-hover);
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
  border-color: color-mix(in srgb, var(--danger) 45%, var(--asset-highlight-border));
  color: var(--danger);
  background: color-mix(in srgb, var(--danger) 12%, var(--asset-highlight-bg));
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
  min-height: var(--space-indent);
  margin-bottom: var(--manual-excerpt-tight-gap);
}

.manual-excerpt-core-label {
  display: inline-flex;
  align-items: center;
  gap: var(--manual-excerpt-tight-gap);
  min-width: 0;
  font-size: var(--text-caption);
  font-weight: var(--font-weight-semibold);
  line-height: var(--leading-snug);
  color: var(--asset-highlight);
  cursor: pointer;
}

.manual-excerpt-req-pill {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  height: var(--manual-excerpt-req-pill-height);
  padding: 0 var(--manual-excerpt-req-pill-pad-x);
  border-radius: var(--radius-full);
  font-size: var(--text-highlight-count);
  font-weight: var(--font-weight-semibold);
  line-height: 1;
  color: var(--asset-highlight);
  background: var(--manual-excerpt-chip-bg);
}

.manual-excerpt-core-tools {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  gap: var(--manual-excerpt-tight-gap);
}

.manual-excerpt-char-meter {
  font-size: var(--text-highlight-count);
  font-variant-numeric: tabular-nums;
  line-height: var(--leading-tight);
  white-space: nowrap;
  color: var(--asset-highlight-meta-muted);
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
  margin: var(--manual-excerpt-rail-inset-y) 0;
  border-radius: var(--radius-full);
  background: var(--manual-excerpt-rail-idle);
  transition: background-color var(--motion-duration-short) var(--motion-easing-standard);
}

.manual-excerpt-paper-card[data-has-body='true'] .manual-excerpt-quote-rail,
.manual-excerpt-card-core:focus-within .manual-excerpt-quote-rail {
  background: var(--asset-highlight-rail);
}

/* 正文容器：所有 --app-textarea-* 挂于本层向下继承，保持透明底 + 15px 正本字阶 */
.manual-excerpt-body-scroll {
  --app-textarea-bg: transparent;
  --app-textarea-bg-hover: transparent;
  --app-textarea-focus-bg: transparent;
  --app-textarea-radius: 0;
  --app-textarea-padding: 0;
  --app-textarea-padding-right: var(--space-2xs);
  --app-textarea-padding-bottom: var(--space-3xs);
  --app-textarea-min-height: var(--manual-excerpt-body-min-height);
  --app-textarea-max-height: var(--manual-excerpt-body-max-height);
  --app-textarea-overflow-y: auto;
  --app-textarea-field-sizing: content;
  --app-textarea-color: var(--on-surface);
  --app-textarea-placeholder-color: var(--asset-highlight-meta-muted);
  --app-textarea-caret-color: var(--asset-highlight);
  --app-textarea-font-size: var(--text-highlight-body);
  --app-textarea-line-height: var(--manual-excerpt-body-leading);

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
}

/* ── 纸脚：一句话批注（上）+ 脚注来源（下），所有 --app-input-* 挂于行包裹层消除白底 ── */
.manual-excerpt-card-foot {
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
  min-width: 0;
  border-top: 1px solid var(--asset-highlight-note-border);
  background: var(--asset-highlight-note-bg);
}

.manual-excerpt-foot-row {
  --app-input-bg: transparent;
  --app-input-bg-hover: transparent;
  --app-input-focus-bg: transparent;
  --app-input-height: var(--manual-excerpt-foot-input-height);
  --app-input-padding: 0;
  --app-input-radius: 0;
  --app-input-color: var(--asset-highlight-note-text);
  --app-input-placeholder-color: var(--asset-highlight-meta-muted);
  --app-input-caret-color: var(--asset-highlight);
  --app-input-font-size: var(--text-meta);
  --app-input-line-height: var(--leading-snug);

  display: flex;
  align-items: center;
  gap: var(--space-xs);
  min-width: 0;
  padding: var(--space-3xs) var(--space-xs) var(--space-3xs) var(--manual-excerpt-card-pad-x);
  transition: background-color var(--motion-duration-fast) var(--motion-easing-standard);
}

.manual-excerpt-foot-row--note {
  min-height: var(--manual-excerpt-foot-note-height);
  border-bottom: 1px solid color-mix(in srgb, var(--asset-highlight-note-border) 75%, transparent);
}

.manual-excerpt-foot-row--source {
  --app-input-font-size: var(--text-caption);

  min-height: var(--manual-excerpt-foot-source-height);
}

.manual-excerpt-foot-row:focus-within {
  background: color-mix(in srgb, var(--asset-highlight-bg) 55%, var(--asset-highlight-note-bg));
}

.manual-excerpt-foot-icon {
  display: inline-flex;
  flex-shrink: 0;
  justify-content: center;
  align-items: center;
  width: var(--space-md);
  height: var(--space-md);
  color: var(--asset-highlight-meta-muted);
  cursor: pointer;
}

.manual-excerpt-foot-row:focus-within .manual-excerpt-foot-icon {
  color: var(--asset-highlight);
}

.manual-excerpt-note-input,
.manual-excerpt-source-input {
  flex: 1 1 auto;
  min-width: 0;
}

.manual-excerpt-auto-src-pill {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  gap: var(--space-2xs);
  padding: 1px var(--manual-excerpt-req-pill-pad-x);
  border-radius: var(--radius-full);
  font-size: var(--text-highlight-count);
  font-weight: var(--font-weight-medium);
  line-height: var(--leading-snug);
  white-space: nowrap;
  color: var(--asset-highlight);
  background: var(--manual-excerpt-chip-bg);
}

.manual-excerpt-undo-btn {
  display: inline-flex;
  justify-content: center;
  align-items: center;
  width: 18px;
  height: 18px;
  padding: 0;
  border: none;
  border-radius: var(--radius-full);
  color: inherit;
  background: transparent;
  cursor: pointer;
}

.manual-excerpt-undo-btn:hover:not(:disabled) {
  background: color-mix(in srgb, currentcolor 12%, transparent);
}

.manual-excerpt-undo-btn:focus-visible {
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
  --app-icon-button-color: var(--asset-highlight-meta-muted);
  --app-icon-button-hover-color: var(--asset-highlight);
  --app-icon-button-hover-bg: var(--asset-highlight-bg-hover);
  --app-icon-button-active-bg: var(--asset-highlight-selected-bg);

  color: var(--asset-highlight-meta-muted);
}

/* ── 底栏左侧状态位：常态干净无文案，仅错误/触顶原地标红 ── */
.manual-excerpt-footer-status {
  display: flex;
  flex: 1 1 0;
  align-items: center;
  gap: var(--space-2xs);
  min-width: 0;
  margin-right: auto;
  font-size: var(--text-caption);
  font-weight: var(--font-weight-medium);
  line-height: var(--leading-snug);
  color: var(--danger);
}

.manual-excerpt-footer-status__icon {
  flex-shrink: 0;
  color: var(--danger);
}

.manual-excerpt-footer-status__text {
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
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
    padding: 0 var(--space-2xs);
    gap: var(--space-3xs);
  }
}
</style>

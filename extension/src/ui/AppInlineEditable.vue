<script setup lang="ts">
/**
 * 共享内联编辑组件（A 类可逆文本统一入口）：
 * - 展示态：点击进入编辑，hover 淡背景 + 右上角铅笔 icon 纯 CSS 示意，cursor: text，拖选文本不误触；
 * - 编辑态：同字号 / 同行高 / 同盒模型零位移；单行 Enter（IME 守卫）/ 失焦自动保存；Esc 取消恢复；
 * - 微反馈：成功微确认与失败浮文统一纯 CSS Anchor 锚定组件本身，支持 12 方向 placement（默认 top 正上方居中），近边自动翻转。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useAttrs, watch } from 'vue'
import type { MicroConfirmState, MicroFeedbackPlacement } from '@/core/feedback/micro-confirm'
import AppIcon from '@/ui/icons/AppIcon.vue'
import type { AppIconName } from '@/ui/icons/icon-paths'
import AppIconButton from '@/ui/AppIconButton.vue'
import AppInput from '@/ui/AppInput.vue'
import AppTextarea from '@/ui/AppTextarea.vue'
import { getMicroConfirmChannel } from '@/ui/use-micro-confirm'
import '@/ui/inline-editable.css'

defineOptions({ name: 'AppInlineEditable' })

const props = withDefaults(
  defineProps<{
    /** 展示态正式文本 */
    displayValue: string
    /** 展示态为空时的占位文本 */
    placeholder?: string
    /** 是否显示占位样式（如待生成标题或空称呼） */
    isPlaceholder?: boolean
    /** 是否处于编辑态（受控） */
    editing: boolean
    /** 编辑态草稿（受控） */
    draft: string
    /** 是否正在保存 */
    saving?: boolean
    /** 是否禁用进入编辑 */
    disabled?: boolean
    /** 多行模式（如批注）；默认单行 */
    multiline?: boolean
    /** 单行展示是否允许自然换行（如详情页大标题）；默认单行省略 */
    wrapDisplay?: boolean
    /** 文本对齐方向 */
    align?: 'start' | 'end'
    /** 微反馈浮文 12 方向定位（默认 top 正上方居中，近边纯 CSS 自动翻转） */
    placement?: MicroFeedbackPlacement
    /** 保存成功微确认具名通道（锚定内联编辑元素本身） */
    confirmChannel?: string
    /** 最大字数 */
    maxlength?: number
    /** 原地红边（含空值校验失败或保存失败） */
    invalid?: boolean
    /** 失败浮文文案（非空时浮出并自动标红边） */
    error?: string
    /** 是否在编辑框右上角显示清空按钮（批注等场景） */
    clearable?: boolean
    /** 清空按钮 aria-label / title */
    clearLabel?: string
    /** 展示态 aria-label */
    ariaLabel?: string
    /** 展示态 tooltip title */
    displayTitle?: string
    /** 编辑态输入框 aria-label */
    editorAriaLabel?: string
    /** 展示态元素 id */
    displayId?: string
    /** 编辑态输入控件 id */
    editorId?: string
    /** 展示态附加 class */
    displayClass?: string | Record<string, boolean>
    /** 编辑态外层附加 class */
    editorClass?: string | Record<string, boolean>
    /** 展示态 data-testid */
    displayTestId?: string
    /** 编辑态外层 data-testid */
    editorTestId?: string
    /** 清空按钮 data-testid */
    clearTestId?: string
    /** 失败浮文 data-testid */
    errorTestId?: string
    /** 保存成功微确认浮文 data-testid */
    confirmTestId?: string
    /** 是否按 inline-block 排布 */
    inline?: boolean
  }>(),
  {
    placeholder: '',
    isPlaceholder: false,
    saving: false,
    disabled: false,
    multiline: false,
    wrapDisplay: false,
    align: 'start',
    placement: 'top',
    invalid: false,
    error: '',
    clearable: false,
    clearLabel: '',
    ariaLabel: '',
    inline: false
  }
)

const emit = defineEmits<{
  start: []
  'update:draft': [value: string]
  commit: []
  cancel: []
  clear: []
}>()

const rootRef = ref<HTMLElement | null>(null)
const inputCompRef = ref<{ focus: () => void; inputEl?: HTMLInputElement | null } | null>(null)
const textareaCompRef = ref<{ focus: () => void; textareaEl?: HTMLTextAreaElement | null } | null>(
  null
)

const confirmChannelHandle = computed(() =>
  props.confirmChannel ? getMicroConfirmChannel(props.confirmChannel) : null
)
const confirmState = computed<MicroConfirmState>(() =>
  confirmChannelHandle.value ? confirmChannelHandle.value.state.value : 'idle'
)
const confirmLabel = computed<string>(() =>
  confirmChannelHandle.value ? confirmChannelHandle.value.label.value.trim() : ''
)
const confirmLabelIcon = computed<AppIconName | null>(() =>
  confirmChannelHandle.value ? confirmChannelHandle.value.labelIcon.value : null
)
const confirmRunKey = computed<number>(() =>
  confirmChannelHandle.value ? confirmChannelHandle.value.runKey.value : 0
)

onMounted(() => {
  confirmChannelHandle.value?.bindAnchor(rootRef.value)
})

watch(confirmChannelHandle, (next, prev) => {
  prev?.bindAnchor(null)
  next?.bindAnchor(rootRef.value)
})

onBeforeUnmount(() => {
  confirmChannelHandle.value?.bindAnchor(null)
})

/** Esc / 取消时抑制紧随的失焦自动保存 */
let suppressBlurCommit = false
/** 拖选文本防误触：记录 pointerdown 坐标 */
let pointerDownPos: { x: number; y: number } | null = null
const DRAG_THRESHOLD_PX = 4

const attrs = useAttrs()
const resolvedAriaLabel = computed(() => {
  if (props.ariaLabel) {
    return props.ariaLabel
  }
  return typeof attrs['aria-label'] === 'string' ? attrs['aria-label'] : ''
})
const editorOptionalAttrs = computed(() => ({
  ...(props.editorId !== undefined ? { id: props.editorId } : {}),
  ...(props.maxlength !== undefined ? { maxlength: props.maxlength } : {})
}))

const isInvalid = computed(() => Boolean(props.invalid || props.error))
const shownText = computed(() => props.displayValue || props.placeholder || '\u00a0')
const usePlaceholderStyle = computed(() =>
  Boolean(props.isPlaceholder || (!props.displayValue && props.placeholder))
)

function focusEditor(): void {
  if (props.multiline) {
    const el = textareaCompRef.value?.textareaEl
    if (el) {
      el.focus()
      const len = el.value.length
      el.setSelectionRange(len, len)
    } else {
      textareaCompRef.value?.focus()
    }
    return
  }
  const el = inputCompRef.value?.inputEl
  if (el) {
    el.focus()
    el.select()
  } else {
    inputCompRef.value?.focus()
  }
}

watch(
  () => props.editing,
  editing => {
    if (editing) {
      suppressBlurCommit = false
      void nextTick(() => {
        focusEditor()
      })
    } else {
      pointerDownPos = null
    }
  }
)

function onTriggerPointerDown(event: PointerEvent): void {
  pointerDownPos = { x: event.clientX, y: event.clientY }
}

function shouldIgnoreTriggerClick(event: MouseEvent): boolean {
  const sel = typeof window.getSelection === 'function' ? window.getSelection() : null
  if (sel && !sel.isCollapsed && (sel.toString() || '').length > 0) {
    return true
  }
  if (pointerDownPos) {
    const dx = Math.abs(event.clientX - pointerDownPos.x)
    const dy = Math.abs(event.clientY - pointerDownPos.y)
    if (dx > DRAG_THRESHOLD_PX || dy > DRAG_THRESHOLD_PX) {
      return true
    }
  }
  return false
}

function onTriggerClick(event: MouseEvent): void {
  if (props.disabled || props.saving) {
    pointerDownPos = null
    return
  }
  if (shouldIgnoreTriggerClick(event)) {
    pointerDownPos = null
    return
  }
  pointerDownPos = null
  emit('start')
}

function onDraftUpdate(value: string): void {
  emit('update:draft', value)
}

function onEditorKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    event.preventDefault()
    suppressBlurCommit = true
    emit('cancel')
    return
  }
  if (!props.multiline && event.key === 'Enter') {
    if (event.isComposing || event.keyCode === 229) {
      return
    }
    event.preventDefault()
    emit('commit')
  }
}

async function onEditorBlur(): Promise<void> {
  await nextTick()
  if (suppressBlurCommit) {
    suppressBlurCommit = false
    return
  }
  if (!props.editing || props.saving) {
    return
  }
  emit('commit')
}

function onClearMousedown(): void {
  if (props.saving || props.disabled) {
    return
  }
  emit('clear')
  void nextTick(() => {
    focusEditor()
  })
}

defineExpose({
  focusEditor,
  suppressNextBlur: () => {
    suppressBlurCommit = true
  }
})
</script>

<template>
  <div ref="rootRef" class="app-inline-editable" :class="{ 'app-inline-editable--inline': inline }">
    <div
      v-if="editing"
      class="app-inline-editable__editor"
      :class="editorClass"
      :data-testid="editorTestId"
    >
      <AppTextarea
        v-if="multiline"
        ref="textareaCompRef"
        v-bind="editorOptionalAttrs"
        class="app-inline-editable__textarea"
        :model-value="draft"
        :rows="1"
        :placeholder="placeholder"
        :invalid="isInvalid"
        :disabled="saving || disabled"
        :aria-label="editorAriaLabel || resolvedAriaLabel"
        resize="none"
        @update:model-value="onDraftUpdate"
        @keydown="onEditorKeydown"
        @blur="onEditorBlur"
      />
      <AppInput
        v-else
        ref="inputCompRef"
        v-bind="editorOptionalAttrs"
        class="app-inline-editable__input"
        :class="{ 'app-inline-editable__input--align-end': align === 'end' }"
        type="text"
        :model-value="draft"
        :placeholder="placeholder"
        :invalid="isInvalid"
        :disabled="saving || disabled"
        :aria-label="editorAriaLabel || resolvedAriaLabel"
        @update:model-value="onDraftUpdate"
        @keydown="onEditorKeydown"
        @blur="onEditorBlur"
      />
      <AppIconButton
        v-if="clearable && draft.length > 0"
        type="button"
        class="app-inline-editable__clear"
        :data-testid="clearTestId"
        :title="clearLabel"
        :aria-label="clearLabel"
        :disabled="saving || disabled"
        @mousedown.prevent="onClearMousedown"
      >
        <AppIcon name="close" size="14px" />
      </AppIconButton>
    </div>
    <button
      v-else
      :id="displayId"
      type="button"
      class="app-inline-editable__trigger"
      :class="[
        displayClass,
        {
          'app-inline-editable__trigger--single': !multiline && !wrapDisplay,
          'app-inline-editable__trigger--wrap': !multiline && wrapDisplay,
          'app-inline-editable__trigger--placeholder': usePlaceholderStyle
        }
      ]"
      :data-testid="displayTestId"
      :title="displayTitle || resolvedAriaLabel"
      :aria-label="resolvedAriaLabel"
      :disabled="disabled || saving"
      @pointerdown="onTriggerPointerDown"
      @click="onTriggerClick"
    >
      <slot name="display">{{ shownText }}</slot>
      <span v-if="!disabled" class="app-inline-editable__pencil" aria-hidden="true">
        <AppIcon name="edit_note" size="12px" />
      </span>
    </button>
    <div
      v-if="editing && error"
      class="app-inline-editable__float app-inline-editable__error-float"
      :data-placement="placement"
      :data-testid="errorTestId"
      role="alert"
    >
      <span class="app-inline-editable__error-inner">
        <AppIcon name="circle_alert" size="12px" class="app-inline-editable__error-icon" />
        <span>{{ error }}</span>
      </span>
    </div>
    <span
      v-if="confirmLabel && !error"
      :key="`confirm-${confirmRunKey}-${confirmLabelIcon ?? 'text'}`"
      class="app-inline-editable__float app-inline-editable__confirm-float"
      :data-placement="placement"
      :data-mc-label-state="confirmState"
      :data-testid="confirmTestId || 'inline-confirm-float'"
      aria-hidden="true"
    >
      <span class="app-inline-editable__confirm-inner">
        <AppIcon
          v-if="confirmLabelIcon"
          :name="confirmLabelIcon"
          size="12px"
          class="app-inline-editable__confirm-icon"
        />
        <span>{{ confirmLabel }}</span>
      </span>
    </span>
  </div>
</template>

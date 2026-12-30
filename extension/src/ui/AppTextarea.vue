<script setup lang="ts">
/**
 * 自研多行输入：附注等表单场景；Getting Started / Recall Composer 等个性化输入可保持独立样式。
 * 边框 / 圆角 / 焦点 / 错误 / 禁用与 AppInput 同口径。
 */
import { computed, ref, useAttrs, useId } from 'vue'

defineOptions({ name: 'AppTextarea', inheritAttrs: false })

const props = withDefaults(
  defineProps<{
    modelValue: string
    disabled?: boolean
    rows?: number
    maxlength?: number
    placeholder?: string
    id?: string
    ariaLabel?: string
    ariaLabelledby?: string
    /** 错误态描边；错误文案默认可由父渲染，也可经 error 挂内置行 */
    invalid?: boolean
    error?: string
    readonly?: boolean
    /**
     * default=自带控制边框；焦点只加浓同一层边框 + 可选内阴影（禁外圈 outline）；
     * borderless=零边框/零 outline/零 shadow（宿主用底色差，如手动摘录弹窗）
     */
    chrome?: 'default' | 'borderless'
    /** vertical=可纵向拖拽（默认）；none=固定高度 */
    resize?: 'vertical' | 'none'
  }>(),
  {
    disabled: false,
    rows: 4,
    chrome: 'default',
    resize: 'vertical',
    invalid: false,
    readonly: false
  }
)

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

const attrs = useAttrs()
const textareaRef = ref<HTMLTextAreaElement | null>(null)
const errorId = useId()
const showError = computed(() => Boolean(props.invalid && props.error))

const rootClass = computed(() => attrs.class)
const rootStyle = computed(() => attrs.style)
const controlAttrs = computed(() => {
  const next: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(attrs)) {
    if (key === 'class' || key === 'style') {
      continue
    }
    next[key] = value
  }
  return next
})

const describedBy = computed(() => {
  const fromAttrs = controlAttrs.value['aria-describedby']
  const existing = typeof fromAttrs === 'string' && fromAttrs.trim() ? fromAttrs.trim() : ''
  if (!showError.value) {
    return existing || undefined
  }
  return existing ? `${existing} ${errorId}` : errorId
})

const resolvedAriaLabel = computed(() => {
  if (props.ariaLabel) {
    return props.ariaLabel
  }
  const fromAttrs = controlAttrs.value['aria-label']
  return typeof fromAttrs === 'string' ? fromAttrs : undefined
})

function onInput(event: Event) {
  const target = event.target
  if (!(target instanceof HTMLTextAreaElement)) {
    return
  }
  emit('update:modelValue', target.value)
}

defineExpose({
  focus: () => textareaRef.value?.focus(),
  blur: () => textareaRef.value?.blur(),
  get textareaEl() {
    return textareaRef.value
  }
})
</script>

<template>
  <div
    class="app-textarea-field"
    :class="[
      rootClass,
      {
        'app-textarea-field--borderless': chrome === 'borderless',
        'app-textarea-field--invalid': invalid,
        'app-textarea-field--disabled': disabled
      }
    ]"
    :style="rootStyle"
  >
    <textarea
      v-bind="controlAttrs"
      :id="id"
      ref="textareaRef"
      class="app-textarea"
      :class="{ 'app-textarea--resize-none': resize === 'none' }"
      :value="modelValue"
      :rows="rows"
      :maxlength="maxlength"
      :placeholder="placeholder"
      :disabled="disabled"
      :readonly="readonly"
      :aria-label="resolvedAriaLabel"
      :aria-labelledby="ariaLabelledby"
      :aria-invalid="invalid ? 'true' : undefined"
      :aria-describedby="describedBy"
      @input="onInput"
    />
  </div>
  <p v-if="showError" :id="errorId" class="app-textarea__error" role="alert">
    {{ error }}
  </p>
</template>

<style scoped>
/*
 * 外壳可由宿主经 CSS 变量覆写（默认外观不变）：
 * --app-textarea-border / border-hover / radius / bg / bg-hover /
 * --app-textarea-focus-border / focus-bg / focus-shadow
 * 焦点口径：单层边框变色 + 内阴影；禁止外圈 outline（对齐 AppInput）。
 */

/*
 * 外壳几何亦可经变量：--app-textarea-field-height / field-min-height（默认 auto / unset）。
 */
.app-textarea-field {
  display: block;
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  max-width: 100%;
  height: var(--app-textarea-field-height, auto);
  min-height: var(--app-textarea-field-min-height, unset);
  margin: 0;
  border: var(--app-textarea-border, 1px solid var(--border-control));
  border-radius: var(--app-textarea-radius, var(--radius));
  color: var(--app-textarea-color, var(--on-surface));
  background: var(--app-textarea-bg, var(--surface-card));

  /* clip 不触发「一轴 visible → 另一轴变 auto」；禁横滚出壳 */
  overflow-x: clip;
  box-shadow: var(--app-textarea-shadow, none);
}

.app-textarea-field:hover:not(.app-textarea-field--disabled) {
  border-color: var(--app-textarea-border-hover, var(--border-strong));
  outline: none;
  outline-offset: 0;
  background: var(--app-textarea-bg-hover, var(--app-textarea-bg, var(--surface-card)));
  box-shadow: var(--app-textarea-shadow-hover, var(--app-textarea-shadow, none));
}

.app-textarea-field:focus-within:not(.app-textarea-field--invalid) {
  border-color: var(--app-textarea-focus-border, var(--focus-ring));
  outline: none;
  outline-offset: 0;
  background: var(--app-textarea-focus-bg, var(--app-textarea-bg, var(--surface-card)));
  box-shadow: var(--app-textarea-focus-shadow, inset 0 0 0 1px var(--focus-ring));
}

.app-textarea-field--invalid {
  border-color: var(--danger);
}

.app-textarea-field--invalid:focus-within {
  border-color: var(--danger);
  outline: none;
  outline-offset: 0;
  box-shadow: var(--app-textarea-focus-shadow, inset 0 0 0 1px var(--danger-ring));
}

/*
 * borderless：边框在静态选择器钉死（禁在 :hover/:focus 改 border，过 no-motion-on-interaction）；
 * 交互态只清 outline/shadow，避免默认焦点描边冒出来。
 */
.app-textarea-field--borderless,
.app-textarea-field--borderless.app-textarea-field--invalid {
  border: none;
  outline: none;
  outline-offset: 0;
  box-shadow: none;
}

.app-textarea-field--borderless:hover:not(.app-textarea-field--disabled),
.app-textarea-field--borderless:focus-within:not(.app-textarea-field--invalid),
.app-textarea-field--borderless.app-textarea-field--invalid:focus-within {
  outline: none;
  outline-offset: 0;
  box-shadow: none;
}

.app-textarea-field--disabled {
  /* 保留空闲边/字色；蒙版滤镜（批 V5.1 · 取代 chrome / muted） */
  filter: var(--disabled-filter);
  cursor: not-allowed;
}

/*
 * 几何可由宿主经 CSS 变量覆写（挂在 field 根即可继承，无需 :deep）：
 * --app-textarea-height / min-height / max-height /
 * --app-textarea-padding / padding-top / padding-right / padding-bottom /
 * overflow-y / field-sizing（默认 content；锁高宿主可设 fixed）
 * 横溢：一律 clip（禁横条）；不用 hidden——与 overflow-y:visible 配对会把 y 算成 auto。
 */
.app-textarea {
  display: block;
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  max-width: 100%;
  height: var(--app-textarea-height, auto);
  min-height: var(--app-textarea-min-height, unset);
  max-height: var(--app-textarea-max-height, none);

  /* 默认随内容长高；锁高场景设 --app-textarea-field-sizing: fixed，否则空态压成一行 */
  field-sizing: var(--app-textarea-field-sizing, content);
  margin: 0;
  padding: var(--app-textarea-padding, var(--space-sm));
  padding-top: var(--app-textarea-padding-top, var(--app-textarea-padding, var(--space-sm)));
  padding-right: var(--app-textarea-padding-right, var(--app-textarea-padding, var(--space-sm)));
  padding-bottom: var(--app-textarea-padding-bottom, var(--app-textarea-padding, var(--space-sm)));
  border: none;
  border-radius: inherit;
  outline: none;
  font-family: inherit;
  font-size: var(--app-textarea-font-size, var(--text-body));
  line-height: var(--app-textarea-line-height, var(--leading-relaxed));
  white-space: pre-wrap;
  color: inherit;
  background: transparent;
  caret-color: var(--app-textarea-caret-color, auto);
  overflow: clip var(--app-textarea-overflow-y, visible);
  overflow-wrap: anywhere;
  word-break: normal;
  overscroll-behavior: contain;
  resize: vertical;
}

.app-textarea--resize-none {
  resize: none;
}

.app-textarea::placeholder {
  color: var(--app-textarea-placeholder-color, var(--on-surface-muted));
}

.app-textarea:disabled {
  cursor: not-allowed;
}

.app-textarea__error {
  margin: var(--space-2xs) 0 0;
  font-size: var(--text-meta);
  line-height: var(--leading-snug);
  color: var(--danger);
}
</style>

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
    /** vertical=可纵向拖拽（默认）；none=固定高度 */
    resize?: 'vertical' | 'none'
  }>(),
  {
    disabled: false,
    rows: 4,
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
.app-textarea-field {
  display: block;
  box-sizing: border-box;
  width: 100%;
  margin: 0;
  border: 1px solid var(--border-control);
  border-radius: var(--radius);
  color: var(--on-surface);
  background: var(--surface-card);
}

.app-textarea-field:hover:not(.app-textarea-field--disabled) {
  border-color: var(--border-strong);
}

.app-textarea-field:focus-within:not(.app-textarea-field--invalid) {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.app-textarea-field--invalid {
  border-color: var(--danger);
}

.app-textarea-field--invalid:focus-within {
  outline: 2px solid var(--danger-ring);
  outline-offset: 2px;
}

.app-textarea-field--disabled {
  /* 保留空闲边/字色；蒙版滤镜（批 V5.1 · 取代 chrome / muted） */
  filter: var(--disabled-filter);
  cursor: not-allowed;
}

/*
 * 几何可由宿主经 CSS 变量覆写（挂在 field 根即可继承，无需 :deep）：
 * --app-textarea-height / min-height / max-height / padding-right / padding-bottom /
 * overflow-y / field-sizing（默认 content；锁高宿主可设 fixed）
 */
.app-textarea {
  display: block;
  box-sizing: border-box;
  width: 100%;
  height: var(--app-textarea-height, auto);
  min-height: var(--app-textarea-min-height, unset);
  max-height: var(--app-textarea-max-height, none);

  /* 默认随内容长高；锁高场景设 --app-textarea-field-sizing: fixed，否则空态压成一行 */
  field-sizing: var(--app-textarea-field-sizing, content);
  margin: 0;
  padding: var(--space-sm);
  padding-right: var(--app-textarea-padding-right, var(--space-sm));
  padding-bottom: var(--app-textarea-padding-bottom, var(--space-sm));
  border: none;
  border-radius: inherit;
  outline: none;
  font-family: inherit;
  font-size: var(--text-body);
  line-height: var(--leading-relaxed);
  color: inherit;
  background: transparent;
  overflow-y: var(--app-textarea-overflow-y, visible);
  overscroll-behavior: contain;
  resize: vertical;
}

.app-textarea--resize-none {
  resize: none;
}

.app-textarea::placeholder {
  color: var(--on-surface-muted);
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

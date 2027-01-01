<script setup lang="ts">
/**
 * 自研单行文本输入：表单 / 查找框统一边框与焦点口径；业务样式经 class 透传。
 * type=search 时隐藏浏览器原生清除钮，避免与自有清除钮双份（对齐 Vault 查找框）。
 */
import { computed, ref, useAttrs, useId, useSlots } from 'vue'

defineOptions({ name: 'AppInput', inheritAttrs: false })

const props = withDefaults(
  defineProps<{
    modelValue: string
    /** text=普通；email=邮箱；password=密码；search=查找（无原生清除钮） */
    type?: 'text' | 'email' | 'password' | 'search'
    /**
     * default=自带控制边框；焦点只加浓同一层边框 + 可选内阴影（禁外圈 outline）；
     * borderless=零边框/零 outline/零 shadow（宿主自绘外围单边框，如 Vault 顶栏查找）
     */
    chrome?: 'default' | 'borderless'
    placeholder?: string
    disabled?: boolean
    readonly?: boolean
    id?: string
    ariaLabel?: string
    ariaLabelledby?: string
    /** 错误态：描边 danger，并可渲染下方错误行 */
    invalid?: boolean
    /** 错误说明文案；与 invalid 同时有值时渲染并挂 aria-describedby */
    error?: string
    autocomplete?: string
    inputmode?: 'none' | 'text' | 'decimal' | 'numeric' | 'tel' | 'search' | 'email' | 'url'
    maxlength?: number | string
    name?: string
  }>(),
  {
    type: 'text',
    chrome: 'default',
    disabled: false,
    readonly: false,
    invalid: false
  }
)

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

const attrs = useAttrs()
const slots = useSlots()
const inputRef = ref<HTMLInputElement | null>(null)
const errorId = useId()

const hasPrefix = computed(() => Boolean(slots.prefix))
const hasSuffix = computed(() => Boolean(slots.suffix))
const showError = computed(() => Boolean(props.invalid && props.error))

/** class/style 挂外壳；其余原生属性透传到 input */
const rootClass = computed(() => attrs.class)
const rootStyle = computed(() => attrs.style)
const inputAttrs = computed(() => {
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
  const fromAttrs = inputAttrs.value['aria-describedby']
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
  const fromAttrs = inputAttrs.value['aria-label']
  return typeof fromAttrs === 'string' ? fromAttrs : undefined
})

function onInput(event: Event): void {
  const target = event.target
  if (!(target instanceof HTMLInputElement)) {
    return
  }
  emit('update:modelValue', target.value)
}

defineExpose({
  focus: () => inputRef.value?.focus(),
  blur: () => inputRef.value?.blur(),
  get inputEl() {
    return inputRef.value
  }
})
</script>

<template>
  <div
    class="app-input"
    :class="[
      rootClass,
      {
        'app-input--borderless': chrome === 'borderless',
        'app-input--invalid': invalid,
        'app-input--disabled': disabled,
        'app-input--has-prefix': hasPrefix,
        'app-input--has-suffix': hasSuffix
      }
    ]"
    :style="rootStyle"
  >
    <span v-if="hasPrefix" class="app-input__affix app-input__affix--prefix">
      <slot name="prefix" />
    </span>
    <input
      v-bind="inputAttrs"
      :id="id"
      ref="inputRef"
      class="app-input__control"
      :type="type"
      :value="modelValue"
      :placeholder="placeholder"
      :disabled="disabled"
      :readonly="readonly"
      :name="name"
      :maxlength="maxlength"
      :autocomplete="autocomplete"
      :inputmode="inputmode"
      :aria-label="resolvedAriaLabel"
      :aria-labelledby="ariaLabelledby"
      :aria-invalid="invalid ? 'true' : undefined"
      :aria-describedby="describedBy"
      @input="onInput"
    />
    <span v-if="hasSuffix" class="app-input__affix app-input__affix--suffix">
      <slot name="suffix" />
    </span>
  </div>
  <p v-if="showError" :id="errorId" class="app-input__error" role="alert">
    {{ error }}
  </p>
</template>

<style scoped>
/*
 * 外壳可由宿主经 CSS 变量覆写（挂在根 class 即可，无需 :deep）：
 * --app-input-height / padding / border / radius / bg / shadow /
 * --app-input-border-hover / --app-input-focus-border / --app-input-focus-bg / --app-input-focus-shadow
 * 焦点口径：单层边框变色 + 内阴影；禁止外圈 outline（与 Vault 查找 / Recall composer 同标准）。
 */
.app-input {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2xs);
  box-sizing: border-box;
  width: 100%;
  height: var(--app-input-height, 36px);
  margin: 0;
  padding: var(--app-input-padding, 0 var(--space-sm));
  border: var(--app-input-border, 1px solid var(--border-control));
  border-radius: var(--app-input-radius, var(--radius));
  color: var(--app-input-color, var(--on-surface));
  background: var(--app-input-bg, var(--surface-card));
  box-shadow: var(--app-input-shadow, none);
}

.app-input:hover:not(.app-input--disabled) {
  border-color: var(--app-input-border-hover, var(--border-strong));
  outline: none;
  outline-offset: 0;
  background: var(--app-input-bg-hover, var(--app-input-bg, var(--surface-card)));
  box-shadow: var(--app-input-shadow-hover, var(--app-input-shadow, none));
}

.app-input:focus-within:not(.app-input--invalid) {
  border-color: var(--app-input-focus-border, var(--focus-ring));
  outline: none;
  outline-offset: 0;
  background: var(--app-input-focus-bg, var(--app-input-bg, var(--surface-card)));
  box-shadow: var(--app-input-focus-shadow, inset 0 0 0 1px var(--focus-ring));
}

.app-input--invalid {
  border-color: var(--danger);
}

.app-input--invalid:focus-within {
  border-color: var(--danger);
  outline: none;
  outline-offset: 0;
  box-shadow: var(--app-input-focus-shadow, inset 0 0 0 1px var(--danger-ring));
}

/*
 * borderless：静态选择器钉死 gap/padding/border（禁在交互伪类里改几何，过 no-motion-on-interaction）；
 * 交互态仅清 outline/shadow，避免默认焦点描边冒出来。
 */
.app-input--borderless,
.app-input--borderless.app-input--invalid {
  gap: 0;
  padding: var(--app-input-padding, 0);
  border: none;
  outline: none;
  outline-offset: 0;
  box-shadow: none;
}

.app-input--borderless:hover:not(.app-input--disabled),
.app-input--borderless:focus-within:not(.app-input--invalid),
.app-input--borderless.app-input--invalid:focus-within {
  outline: none;
  outline-offset: 0;
  box-shadow: none;
}

.app-input--disabled {
  /* 保留空闲边/字色；蒙版滤镜（批 V5.1 · 取代 chrome / muted） */
  filter: var(--disabled-filter);
  cursor: not-allowed;
}

.app-input__control {
  flex: 1 1 auto;
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  height: 100%;
  margin: 0;
  padding: 0;
  border: none;
  border-radius: 0;
  outline: none;
  font-family: inherit;
  font-size: var(--app-input-font-size, var(--text-body));
  font-weight: var(--app-input-font-weight, inherit);
  line-height: var(--app-input-line-height, var(--leading-relaxed));
  text-align: var(--app-input-text-align, start);
  color: inherit;
  background: transparent;
  caret-color: var(--app-input-caret-color, auto);
}

.app-input__control::placeholder {
  font-weight: var(--font-weight-regular);
  color: var(--app-input-placeholder-color, var(--on-surface-muted));
}

.app-input__control:disabled {
  cursor: not-allowed;
}

/* type=search：隐藏原生清除，留给业务自有清除钮（Vault 对齐） */
.app-input__control[type='search']::-webkit-search-cancel-button,
.app-input__control[type='search']::-webkit-search-decoration {
  appearance: none;
}

.app-input__affix {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;

  /* 前/后缀 icon 吃 accent（批 V6） */
  color: var(--accent);
}

.app-input__error {
  margin: var(--space-2xs) 0 0;
  font-size: var(--text-meta);
  line-height: var(--leading-snug);
  color: var(--danger);
}
</style>

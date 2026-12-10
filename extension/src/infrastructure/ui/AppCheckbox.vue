<script setup lang="ts">
/**
 * 自研复选框：保留原生 input checkbox 语义；视觉框自定义。
 * 整行 label 为热区（min-height 36px）；勾选底 --accent、勾号 --on-accent。
 */
import { useSlots } from 'vue'

defineOptions({ name: 'AppCheckbox' })

const props = withDefaults(
  defineProps<{
    modelValue: boolean
    disabled?: boolean
    /** 无可见文案时必填，供读屏 */
    ariaLabel?: string
    id?: string
    name?: string
  }>(),
  {
    disabled: false
  }
)

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
}>()

const slots = useSlots()

function onChange(event: Event): void {
  if (props.disabled) {
    return
  }
  const target = event.target
  if (!(target instanceof HTMLInputElement)) {
    return
  }
  emit('update:modelValue', target.checked)
}
</script>

<template>
  <label
    class="app-checkbox"
    :class="{ 'app-checkbox--disabled': disabled, 'app-checkbox--checked': modelValue }"
  >
    <input
      :id="id"
      class="app-checkbox__input"
      type="checkbox"
      :name="name"
      :checked="modelValue"
      :disabled="disabled"
      :aria-label="ariaLabel"
      @change="onChange"
    />
    <span class="app-checkbox__box" aria-hidden="true">
      <svg
        v-if="modelValue"
        class="app-checkbox__check"
        viewBox="0 0 16 16"
        width="12"
        height="12"
        fill="none"
      >
        <path
          d="M3.5 8.2 6.4 11l6.1-7"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
    </span>
    <span v-if="slots.default" class="app-checkbox__label"><slot /></span>
  </label>
</template>

<style scoped>
.app-checkbox {
  display: inline-flex;
  align-items: flex-start;
  gap: var(--space-xs);
  min-height: 36px;
  margin: 0;
  padding: 0;
  font-size: var(--text-body);
  line-height: var(--leading-snug);
  color: var(--on-surface);
  cursor: pointer;
}

.app-checkbox--disabled {
  color: var(--on-surface-muted);
  opacity: var(--disabled-opacity);
  cursor: not-allowed;
}

.app-checkbox__input {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  border: 0;
  white-space: nowrap;
  overflow: hidden;

  /* sr-only：clip 已弃用 */
  clip-path: inset(50%);
}

.app-checkbox__box {
  display: inline-flex;
  flex-shrink: 0;
  justify-content: center;
  align-items: center;
  box-sizing: border-box;
  width: 18px;
  height: 18px;
  margin-top: var(--space-2xs);
  border: 1.5px solid var(--border-control);
  border-radius: var(--radius-xs);
  color: var(--on-accent);
  background: transparent;
}

.app-checkbox--checked .app-checkbox__box {
  border-color: var(--accent);
  background: var(--accent);
}

.app-checkbox--disabled .app-checkbox__box {
  border-color: var(--border);
  color: var(--on-surface-muted);
  background: var(--surface-chrome);
}

.app-checkbox__input:focus-visible + .app-checkbox__box {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.app-checkbox__label {
  flex: 1;
  min-width: 0;
  padding-top: 2px;
}

.app-checkbox__check {
  display: block;
}
</style>

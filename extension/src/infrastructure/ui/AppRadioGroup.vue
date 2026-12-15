<script setup lang="ts">
/**
 * 自研单选组：原生 radio + 同 name 组；方向键切换并同步 focus。
 * 取舍：保留原生 radio 语义（读屏 / 表单），自绘圆点；不用 role=radio 手写 roving。
 * API 可承载 SettingsColorModePicker（value/label/disabled/说明）；卡面预览壳归 3A。
 */
import { computed, nextTick, ref, useId } from 'vue'

import AppInfoTip from '@/infrastructure/ui/AppInfoTip.vue'

export type AppRadioOption = {
  value: string
  label: string
  disabled?: boolean
  /** A 档可见说明（可选） */
  description?: string
  /** B 档机制说明（label 后 info tip） */
  infoTip?: string
  /** info tip aria-label；有 infoTip 时必填 */
  infoTipAriaLabel?: string
}

defineOptions({ name: 'AppRadioGroup' })

const props = withDefaults(
  defineProps<{
    modelValue: string
    options: readonly AppRadioOption[]
    name?: string
    disabled?: boolean
    ariaLabel?: string
    ariaLabelledby?: string
  }>(),
  {
    disabled: false
  }
)

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

const autoName = useId()
const groupName = computed(() => props.name ?? `app-radio-${autoName}`)
const inputRefs = ref<Array<HTMLInputElement | null>>([])

function setInputRef(el: unknown, index: number): void {
  if (el instanceof HTMLInputElement) {
    inputRefs.value[index] = el
  } else if (el == null) {
    inputRefs.value[index] = null
  }
}

function isOptionDisabled(option: AppRadioOption): boolean {
  return props.disabled || Boolean(option.disabled)
}

function selectValue(value: string): void {
  if (props.disabled || value === props.modelValue) {
    return
  }
  const option = props.options.find(item => item.value === value)
  if (!option || isOptionDisabled(option)) {
    return
  }
  emit('update:modelValue', value)
}

function enabledIndexes(): number[] {
  return props.options
    .map((option, index) => (isOptionDisabled(option) ? -1 : index))
    .filter(index => index >= 0)
}

async function focusIndex(index: number): Promise<void> {
  await nextTick()
  inputRefs.value[index]?.focus()
}

function onChange(value: string): void {
  selectValue(value)
}

async function onKeydown(event: KeyboardEvent, index: number): Promise<void> {
  if (props.disabled) {
    return
  }
  const enabled = enabledIndexes()
  if (enabled.length === 0) {
    return
  }
  const position = enabled.indexOf(index)
  if (position < 0) {
    return
  }

  let nextPos = position
  if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
    nextPos = (position + 1) % enabled.length
  } else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
    nextPos = (position - 1 + enabled.length) % enabled.length
  } else {
    return
  }

  event.preventDefault()
  const nextIndex = enabled[nextPos]!
  const nextValue = props.options[nextIndex]!.value
  selectValue(nextValue)
  await focusIndex(nextIndex)
}
</script>

<template>
  <div
    class="app-radio-group"
    role="radiogroup"
    :aria-label="ariaLabel"
    :aria-labelledby="ariaLabelledby"
    :aria-disabled="disabled ? 'true' : undefined"
  >
    <label
      v-for="(option, index) in options"
      :key="option.value"
      class="app-radio"
      :class="{
        'app-radio--disabled': isOptionDisabled(option),
        'app-radio--checked': modelValue === option.value
      }"
    >
      <input
        :ref="el => setInputRef(el, index)"
        class="app-radio__input"
        type="radio"
        :name="groupName"
        :value="option.value"
        :checked="modelValue === option.value"
        :disabled="isOptionDisabled(option)"
        @change="onChange(option.value)"
        @keydown="onKeydown($event, index)"
      />
      <span class="app-radio__dot" aria-hidden="true">
        <span class="app-radio__dot-inner" />
      </span>
      <span class="app-radio__copy">
        <span class="app-radio__label-row">
          <span class="app-radio__label">{{ option.label }}</span>
          <AppInfoTip
            v-if="option.infoTip && option.infoTipAriaLabel"
            :text="option.infoTip"
            :ariaLabel="option.infoTipAriaLabel"
          />
        </span>
        <span v-if="option.description" class="app-radio__description">{{
          option.description
        }}</span>
      </span>
    </label>
  </div>
</template>

<style scoped>
.app-radio-group {
  display: flex;
  flex-direction: column;
  gap: 0;
  margin: 0;
  padding: 0;
}

.app-radio {
  display: flex;
  align-items: flex-start;
  gap: var(--space-xs);
  min-height: 36px;
  margin: 0;
  padding: var(--space-sm) var(--space-md);
  font-size: var(--text-body);
  line-height: var(--leading-snug);
  color: var(--on-surface);
  cursor: pointer;
}

.app-radio--disabled {
  /* 保留选中色相；蒙版滤镜（批 V5.1 · 取代 muted + 裸 opacity） */
  filter: var(--disabled-filter);
  cursor: not-allowed;
}

.app-radio__input {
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

.app-radio__dot {
  display: inline-flex;
  flex-shrink: 0;
  justify-content: center;
  align-items: center;
  box-sizing: border-box;
  width: 18px;
  height: 18px;
  margin-top: var(--space-2xs);
  border: 1.5px solid var(--border-control);
  border-radius: var(--radius-full);
  background: transparent;
}

.app-radio--checked .app-radio__dot {
  border-color: var(--accent);
}

.app-radio__dot-inner {
  width: 8px;
  height: 8px;
  border-radius: var(--radius-full);
  background: transparent;
}

.app-radio--checked .app-radio__dot-inner {
  background: var(--accent);
}

.app-radio__input:focus-visible + .app-radio__dot {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.app-radio__copy {
  display: flex;
  flex-direction: column;
  flex: 1;
  gap: var(--space-2xs);
  min-width: 0;
  padding-top: 2px;
}

.app-radio__label-row {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2xs);
}

.app-radio__label {
  font-weight: var(--font-weight-semibold);
}

.app-radio__description {
  font-size: var(--text-caption);
  font-weight: var(--font-weight-regular);
  color: var(--on-surface-muted);
}
</style>

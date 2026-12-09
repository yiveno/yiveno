<script setup lang="ts">
/**
 * 外观 · 颜色模式三档卡片单选。
 * 评估：AppRadioGroup 仅承载圆点+文案行，无卡面预览壳 → 保留手写 radiogroup；键盘与 aria 对齐原语。
 */
import { nextTick, ref } from 'vue'

import type { ColorModePreference } from '@/core/settings/color-mode'

defineOptions({ name: 'SettingsColorModePicker' })

const props = defineProps<{
  modelValue: ColorModePreference
  disabled?: boolean
  groupLabel: string
  systemLabel: string
  lightLabel: string
  darkLabel: string
}>()

const emit = defineEmits<{
  'update:modelValue': [value: ColorModePreference]
}>()

const options: readonly {
  value: ColorModePreference
  label: () => string
  previewClass: string
}[] = [
  {
    value: 'system',
    label: () => props.systemLabel,
    previewClass: 'settings-color-mode-card__preview--system'
  },
  {
    value: 'light',
    label: () => props.lightLabel,
    previewClass: 'settings-color-mode-card__preview--light'
  },
  {
    value: 'dark',
    label: () => props.darkLabel,
    previewClass: 'settings-color-mode-card__preview--dark'
  }
]

const buttonRefs = ref<Array<HTMLButtonElement | null>>([])

function setButtonRef(el: unknown, index: number): void {
  if (el instanceof HTMLButtonElement) {
    buttonRefs.value[index] = el
  } else if (el == null) {
    buttonRefs.value[index] = null
  }
}

function select(value: ColorModePreference): void {
  if (props.disabled || value === props.modelValue) {
    return
  }
  emit('update:modelValue', value)
}

async function onKeydown(event: KeyboardEvent, index: number): Promise<void> {
  if (props.disabled) {
    return
  }
  let next = index
  if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
    next = (index + 1) % options.length
  } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
    next = (index - 1 + options.length) % options.length
  } else {
    return
  }
  event.preventDefault()
  select(options[next]!.value)
  await nextTick()
  buttonRefs.value[next]?.focus()
}
</script>

<template>
  <div
    class="settings-color-mode-picker"
    role="radiogroup"
    :aria-label="groupLabel"
    :aria-disabled="disabled ? 'true' : undefined"
  >
    <button
      v-for="(option, index) in options"
      :key="option.value"
      :ref="el => setButtonRef(el, index)"
      type="button"
      class="settings-color-mode-card"
      role="radio"
      :aria-checked="modelValue === option.value ? 'true' : 'false'"
      :aria-label="option.label()"
      :disabled="disabled"
      :tabindex="modelValue === option.value ? 0 : -1"
      @click="select(option.value)"
      @keydown="onKeydown($event, index)"
    >
      <span
        class="settings-color-mode-card__preview"
        :class="option.previewClass"
        aria-hidden="true"
      >
        <span class="settings-color-mode-card__chrome" />
        <span class="settings-color-mode-card__body">
          <span class="settings-color-mode-card__line" />
          <span class="settings-color-mode-card__line settings-color-mode-card__line--short" />
        </span>
      </span>
      <span class="settings-color-mode-card__label">{{ option.label() }}</span>
    </button>
  </div>
</template>

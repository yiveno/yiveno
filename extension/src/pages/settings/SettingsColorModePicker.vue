<script setup lang="ts">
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

function select(value: ColorModePreference): void {
  if (props.disabled || value === props.modelValue) {
    return
  }
  emit('update:modelValue', value)
}

function onKeydown(event: KeyboardEvent, index: number): void {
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
      type="button"
      class="settings-color-mode-card"
      role="radio"
      :aria-checked="modelValue === option.value ? 'true' : 'false'"
      :aria-pressed="modelValue === option.value ? 'true' : 'false'"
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

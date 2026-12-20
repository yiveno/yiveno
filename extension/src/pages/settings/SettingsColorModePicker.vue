<script setup lang="ts">
/**
 * 外观 · 颜色模式三档卡片单选。
 * 评估：AppRadioGroup 仅承载圆点+文案行，无卡面预览壳 → 保留手写 radiogroup；键盘与 aria 对齐原语。
 * 选中框：CSS anchor（实例锚名 + inset: anchor(*)；禁 position-area / JS 量测）。
 */
import { computed, nextTick, ref, useId } from 'vue'

import type { ColorModePreference } from '@/core/settings/color-mode'
import {
  setThemeTransitionOrigin,
  setThemeTransitionOriginFromElement
} from '@/ui/color-mode/theme-view-transition'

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
/** 本实例锚名，避免与同页 AppSectionTabs 抢 --list-selection-anchor-name */
const instanceAnchor = `--settings-color-mode-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
const selectionAnchorVarStyle = computed(() => ({
  '--list-selection-anchor-name': instanceAnchor
}))

function setButtonRef(el: unknown, index: number): void {
  if (el instanceof HTMLButtonElement) {
    buttonRefs.value[index] = el
  } else if (el == null) {
    buttonRefs.value[index] = null
  }
}

function select(
  value: ColorModePreference,
  originEl?: HTMLElement | null,
  point?: {
    x: number
    y: number
  }
): void {
  if (props.disabled || value === props.modelValue) {
    return
  }
  if (point) {
    setThemeTransitionOrigin(point.x, point.y)
  } else if (originEl) {
    setThemeTransitionOriginFromElement(originEl)
  }
  emit('update:modelValue', value)
}

function onCardClick(event: MouseEvent, value: ColorModePreference): void {
  select(value, event.currentTarget instanceof HTMLElement ? event.currentTarget : null, {
    x: event.clientX,
    y: event.clientY
  })
}

async function onKeydown(event: KeyboardEvent, index: number): Promise<void> {
  if (props.disabled) {
    return
  }
  let next = index
  // 首尾停住不循环（列表焦点=选中全局规则）
  if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
    next = Math.min(index + 1, options.length - 1)
  } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
    next = Math.max(index - 1, 0)
  } else {
    return
  }
  event.preventDefault()
  if (next === index) {
    return
  }
  const nextButton = buttonRefs.value[next]
  select(options[next]!.value, nextButton)
  await nextTick()
  buttonRefs.value[next]?.focus()
}
</script>

<template>
  <div
    class="settings-color-mode-picker"
    :style="selectionAnchorVarStyle"
    role="radiogroup"
    :aria-label="groupLabel"
    :aria-disabled="disabled ? 'true' : undefined"
  >
    <!-- 选中框：CSS anchor 贴选中卡；无短条（表面覆写指示层视觉） -->
    <div class="settings-color-mode-picker__indicator" aria-hidden="true" />
    <button
      v-for="(option, index) in options"
      :key="option.value"
      :ref="el => setButtonRef(el, index)"
      type="button"
      class="settings-color-mode-card list-selection-item"
      :class="{ 'list-selection-item--selected': modelValue === option.value }"
      role="radio"
      :aria-checked="modelValue === option.value ? 'true' : 'false'"
      :aria-label="option.label()"
      :disabled="disabled"
      :tabindex="modelValue === option.value ? 0 : -1"
      @click="onCardClick($event, option.value)"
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

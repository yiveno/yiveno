<script setup lang="ts">
/**
 * 外观 · 颜色模式三档卡片单选。
 * 评估：AppRadioGroup 仅承载圆点+文案行，无卡面预览壳 → 保留手写 radiogroup；键盘与 aria 对齐原语。
 * 选中框：绝对定位指示层 transform 滑动（不重排）；减动效时无过渡直接落位。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'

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

const rootRef = ref<HTMLElement | null>(null)
const buttonRefs = ref<Array<HTMLButtonElement | null>>([])
/** 首帧量完几何后再开 transition，避免挂载时从 0 滑入 */
const indicatorReady = ref(false)
const indicatorStyle = ref<Record<string, string>>({
  width: '0px',
  height: '0px',
  transform: 'translate(0px, 0px)'
})

const selectedIndex = computed(() =>
  Math.max(
    0,
    options.findIndex(option => option.value === props.modelValue)
  )
)

function setButtonRef(el: unknown, index: number): void {
  if (el instanceof HTMLButtonElement) {
    buttonRefs.value[index] = el
  } else if (el == null) {
    buttonRefs.value[index] = null
  }
}

/** 按选中卡几何写指示框（相对 picker 根；仅 transform/宽高，不重排卡）。 */
function syncIndicator(): void {
  const root = rootRef.value
  const button = buttonRefs.value[selectedIndex.value]
  if (!root || !button) {
    return
  }
  const rootRect = root.getBoundingClientRect()
  const buttonRect = button.getBoundingClientRect()
  indicatorStyle.value = {
    width: `${Math.round(buttonRect.width)}px`,
    height: `${Math.round(buttonRect.height)}px`,
    transform: `translate(${Math.round(buttonRect.left - rootRect.left)}px, ${Math.round(buttonRect.top - rootRect.top)}px)`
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

watch(
  () => props.modelValue,
  async () => {
    await nextTick()
    syncIndicator()
  }
)

let resizeObserver: ResizeObserver | null = null

onMounted(async () => {
  await nextTick()
  syncIndicator()
  // 下一帧再开过渡，避免首帧 width 0→实宽动画
  requestAnimationFrame(() => {
    indicatorReady.value = true
  })
  if (typeof ResizeObserver === 'function' && rootRef.value) {
    resizeObserver = new ResizeObserver(() => {
      syncIndicator()
    })
    resizeObserver.observe(rootRef.value)
  }
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  resizeObserver = null
})
</script>

<template>
  <div
    ref="rootRef"
    class="settings-color-mode-picker"
    role="radiogroup"
    :aria-label="groupLabel"
    :aria-disabled="disabled ? 'true' : undefined"
  >
    <div
      class="settings-color-mode-picker__indicator"
      :class="{ 'settings-color-mode-picker__indicator--ready': indicatorReady }"
      :style="indicatorStyle"
      aria-hidden="true"
    />
    <button
      v-for="(option, index) in options"
      :key="option.value"
      :ref="el => setButtonRef(el, index)"
      type="button"
      class="settings-color-mode-card list-selection-item"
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

<script setup lang="ts">
/**
 * Appearance · Accent 下拉：色点 + 名称 + 箭头；菜单项色点+名称+选中对勾。
 * 版式参照 ChatGPT；键盘 listbox/option 语义。
 */
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'

import {
  ACCENT_PREFERENCES,
  ACCENT_TOKEN_VALUES,
  type AccentPreference
} from '@/core/settings/accent-preference'
import { COLOR_SCHEME_DOM_ATTR } from '@/core/settings/color-mode'
import AppIcon from '@/infrastructure/ui/icons/AppIcon.vue'

defineOptions({ name: 'SettingsAccentPicker' })

const props = defineProps<{
  modelValue: AccentPreference
  disabled?: boolean
  /** 控件组无障碍名 */
  groupLabel: string
  /** 各预设显示名 */
  labels: Record<AccentPreference, string>
}>()

const emit = defineEmits<{
  'update:modelValue': [value: AccentPreference]
}>()

const open = ref(false)
const rootRef = ref<HTMLElement | null>(null)
const triggerRef = ref<HTMLButtonElement | null>(null)
const listboxRef = ref<HTMLElement | null>(null)

/** 当前生效浅/深（跟 documentElement；色点随两态自洽）。 */
const scheme = ref<'light' | 'dark'>('light')

function readScheme(): 'light' | 'dark' {
  const raw = document.documentElement.getAttribute(COLOR_SCHEME_DOM_ATTR)
  return raw === 'dark' ? 'dark' : 'light'
}

function syncScheme(): void {
  scheme.value = readScheme()
}

let schemeObserver: MutationObserver | null = null

function onDocumentClick(event: MouseEvent): void {
  const root = rootRef.value
  if (!root || !open.value) {
    return
  }
  if (event.target instanceof Node && root.contains(event.target)) {
    return
  }
  open.value = false
}

watch(open, next => {
  if (next) {
    document.addEventListener('mousedown', onDocumentClick)
    void nextTick(() => {
      const selected = listboxRef.value?.querySelector<HTMLElement>('[aria-selected="true"]')
      selected?.focus()
    })
  } else {
    document.removeEventListener('mousedown', onDocumentClick)
  }
})

onBeforeUnmount(() => {
  document.removeEventListener('mousedown', onDocumentClick)
  schemeObserver?.disconnect()
})

syncScheme()
if (typeof MutationObserver === 'function') {
  schemeObserver = new MutationObserver(() => syncScheme())
  schemeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: [COLOR_SCHEME_DOM_ATTR]
  })
}

const selectedLabel = computed(() => props.labels[props.modelValue])

function swatchColor(id: AccentPreference): string {
  return ACCENT_TOKEN_VALUES[id][scheme.value].accent
}

function select(value: AccentPreference): void {
  if (props.disabled || value === props.modelValue) {
    open.value = false
    return
  }
  emit('update:modelValue', value)
  open.value = false
  void nextTick(() => triggerRef.value?.focus())
}

function toggle(): void {
  if (props.disabled) {
    return
  }
  open.value = !open.value
}

function onTriggerKeydown(event: KeyboardEvent): void {
  if (props.disabled) {
    return
  }
  if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    open.value = true
  }
}

function onOptionKeydown(event: KeyboardEvent, index: number): void {
  if (event.key === 'Escape') {
    event.preventDefault()
    open.value = false
    triggerRef.value?.focus()
    return
  }
  let next = index
  if (event.key === 'ArrowDown') {
    next = (index + 1) % ACCENT_PREFERENCES.length
  } else if (event.key === 'ArrowUp') {
    next = (index - 1 + ACCENT_PREFERENCES.length) % ACCENT_PREFERENCES.length
  } else if (event.key === 'Home') {
    next = 0
  } else if (event.key === 'End') {
    next = ACCENT_PREFERENCES.length - 1
  } else if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    select(ACCENT_PREFERENCES[index]!)
    return
  } else {
    return
  }
  event.preventDefault()
  const options = listboxRef.value?.querySelectorAll<HTMLElement>('[role="option"]')
  options?.[next]?.focus()
}
</script>

<template>
  <div ref="rootRef" class="settings-accent-picker">
    <button
      ref="triggerRef"
      type="button"
      class="settings-accent-picker__trigger"
      :aria-label="groupLabel"
      :aria-expanded="open ? 'true' : 'false'"
      aria-haspopup="listbox"
      :disabled="disabled"
      @click="toggle"
      @keydown="onTriggerKeydown"
    >
      <span
        class="settings-accent-picker__swatch"
        :style="{ background: swatchColor(modelValue) }"
        aria-hidden="true"
      />
      <span class="settings-accent-picker__name">{{ selectedLabel }}</span>
      <AppIcon name="expand_more" :size="16" class="settings-accent-picker__chevron" />
    </button>

    <ul
      v-show="open"
      ref="listboxRef"
      class="settings-accent-picker__menu"
      role="listbox"
      :aria-label="groupLabel"
      :aria-activedescendant="`settings-accent-option-${modelValue}`"
    >
      <li
        v-for="(id, index) in ACCENT_PREFERENCES"
        :id="`settings-accent-option-${id}`"
        :key="id"
        role="option"
        class="settings-accent-picker__option"
        :aria-selected="modelValue === id ? 'true' : 'false'"
        tabindex="-1"
        @click="select(id)"
        @keydown="onOptionKeydown($event, index)"
      >
        <span
          class="settings-accent-picker__swatch"
          :style="{ background: swatchColor(id) }"
          aria-hidden="true"
        />
        <span class="settings-accent-picker__name">{{ labels[id] }}</span>
        <AppIcon
          v-if="modelValue === id"
          name="check_circle"
          :size="16"
          class="settings-accent-picker__check"
        />
      </li>
    </ul>
  </div>
</template>

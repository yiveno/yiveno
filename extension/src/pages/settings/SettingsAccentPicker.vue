<script setup lang="ts">
/**
 * Appearance · Accent 下拉：色点 + 名称 + 箭头；菜单项色点+名称+选中对勾。
 * 菜单 popover=auto（top layer）+ @position-try / flip 翻转，免祖先 overflow 裁切；
 * 色点左浅右深同时画双态；运行时强调色只读 --accent 系 token（禁现算 HCT）。
 * 焦点：展开后走 DOM focus 漫游（option tabindex=-1）；不写 aria-activedescendant。
 */
import { computed, nextTick, ref, useId, watch } from 'vue'

import { ACCENT_PREFERENCES, type AccentPreference } from '@/core/settings/accent-preference'
import AppIcon from '@/ui/icons/AppIcon.vue'

defineOptions({ name: 'SettingsAccentPicker' })

const props = defineProps<{
  modelValue: AccentPreference
  disabled?: boolean
  /** 控件组无障碍名（listbox） */
  groupLabel: string
  /** 字段标题元素 id；与当前色名 id 串联为触发钮 aria-labelledby */
  labelledBy: string
  /** 各预设显示名 */
  labels: Record<AccentPreference, string>
}>()

const emit = defineEmits<{
  'update:modelValue': [value: AccentPreference]
}>()

const open = ref(false)
const triggerRef = ref<HTMLButtonElement | null>(null)
const listboxRef = ref<HTMLElement | null>(null)
/** 当前色名元素 id（与 labelledBy 串联）。 */
const selectedNameId = useId()
const menuId = useId()
/** 本实例锚名，避免同页多下拉抢锚 */
const anchorName = `--settings-accent-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`

const selectedLabel = computed(() => props.labels[props.modelValue])
const triggerLabelledBy = computed(() => `${props.labelledBy} ${selectedNameId}`)
const rootStyle = computed(() => ({
  '--settings-accent-anchor': anchorName
}))

function select(value: AccentPreference): void {
  if (props.disabled || value === props.modelValue) {
    closeMenu()
    return
  }
  emit('update:modelValue', value)
  closeMenu()
  void nextTick(() => triggerRef.value?.focus({ preventScroll: true }))
}

function closeMenu(): void {
  const menu = listboxRef.value
  if (menu && typeof menu.hidePopover === 'function' && open.value) {
    menu.hidePopover()
    return
  }
  open.value = false
}

function openMenu(): void {
  if (props.disabled) {
    return
  }
  const menu = listboxRef.value
  if (menu && typeof menu.showPopover === 'function') {
    menu.showPopover()
  }
}

function toggle(): void {
  if (props.disabled) {
    return
  }
  const menu = listboxRef.value
  if (menu && typeof menu.togglePopover === 'function') {
    menu.togglePopover()
  }
}

function onMenuToggle(event: Event): void {
  const next = (event as Event & { newState?: string }).newState
  open.value = next === 'open'
}

watch(
  open,
  next => {
    if (!next) {
      return
    }
    void nextTick(() => {
      const selected = listboxRef.value?.querySelector<HTMLElement>('[aria-selected="true"]')
      // preventScroll：避免焦点进裁切/屏幕外 option 时把设置面板顶走
      selected?.focus({ preventScroll: true })
    })
  },
  { flush: 'post' }
)

function onTriggerKeydown(event: KeyboardEvent): void {
  if (props.disabled) {
    return
  }
  if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    openMenu()
  }
}

function onOptionKeydown(event: KeyboardEvent, index: number): void {
  if (event.key === 'Escape') {
    event.preventDefault()
    closeMenu()
    void nextTick(() => {
      triggerRef.value?.focus({ preventScroll: true })
    })
    return
  }
  let next = index
  // 首尾停住；方向键同步选中并保焦（菜单不关，至 Enter/Space/点击才收）
  if (event.key === 'ArrowDown') {
    next = Math.min(index + 1, ACCENT_PREFERENCES.length - 1)
  } else if (event.key === 'ArrowUp') {
    next = Math.max(index - 1, 0)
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
  if (next === index) {
    return
  }
  const nextId = ACCENT_PREFERENCES[next]!
  if (nextId !== props.modelValue) {
    emit('update:modelValue', nextId)
  }
  const options = listboxRef.value?.querySelectorAll<HTMLElement>('[role="option"]')
  options?.[next]?.focus({ preventScroll: true })
}
</script>

<template>
  <div class="settings-accent-picker" :style="rootStyle">
    <button
      ref="triggerRef"
      type="button"
      class="settings-accent-picker__trigger"
      :aria-labelledby="triggerLabelledBy"
      :aria-expanded="open ? 'true' : 'false'"
      :aria-controls="menuId"
      aria-haspopup="listbox"
      :disabled="disabled"
      @click="toggle"
      @keydown="onTriggerKeydown"
    >
      <span class="settings-accent-picker__swatch" :data-accent="modelValue" aria-hidden="true" />
      <span :id="selectedNameId" class="settings-accent-picker__name">{{ selectedLabel }}</span>
      <AppIcon name="expand_more" :size="16" class="settings-accent-picker__chevron" />
    </button>

    <ul
      :id="menuId"
      ref="listboxRef"
      class="settings-accent-picker__menu"
      popover="auto"
      role="listbox"
      :aria-label="groupLabel"
      @toggle="onMenuToggle"
    >
      <li
        v-for="(id, index) in ACCENT_PREFERENCES"
        :id="`settings-accent-option-${id}`"
        :key="id"
        role="option"
        class="settings-accent-picker__option list-selection-item"
        :class="{ 'list-selection-item--selected': modelValue === id }"
        :aria-selected="modelValue === id ? 'true' : 'false'"
        tabindex="-1"
        @click.stop="select(id)"
        @keydown="onOptionKeydown($event, index)"
      >
        <span class="settings-accent-picker__swatch" :data-accent="id" aria-hidden="true" />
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

<script setup lang="ts">
/**
 * Appearance · Accent 下拉：色点 + 名称 + 箭头；菜单项色点+名称+选中对勾。
 * 菜单 Teleport + fixed：避开 settings-group__card overflow:hidden 裁切，不占文档流。
 * 焦点：展开后走 DOM focus 漫游（option tabindex=-1）；不写 aria-activedescendant，避免双机制。
 */
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from 'vue'

import {
  ACCENT_PREFERENCES,
  ACCENT_TOKEN_VALUES,
  type AccentPreference
} from '@/core/settings/accent-preference'
import { COLOR_SCHEME_DOM_ATTR } from '@/core/settings/color-mode'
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
const rootRef = ref<HTMLElement | null>(null)
const triggerRef = ref<HTMLButtonElement | null>(null)
const listboxRef = ref<HTMLElement | null>(null)
/** fixed 菜单几何（相对视口）。 */
const menuStyle = ref<Record<string, string>>({})
/** 展开方向：下方优先；空间不足则向上。 */
const menuPlacement = ref<'below' | 'above'>('below')
/** 当前色名元素 id（与 labelledBy 串联）。 */
const selectedNameId = useId()

const MENU_GAP_PX = 4
const VIEWPORT_PAD_PX = 8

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

/** 按触发器矩形写 fixed 菜单位置；视口底部不够则向上。 */
function updateMenuPosition(): void {
  const trigger = triggerRef.value
  if (!trigger) {
    return
  }
  const rect = trigger.getBoundingClientRect()
  const menuEl = listboxRef.value
  const measuredHeight = menuEl?.offsetHeight ?? 0
  const estimatedHeight =
    measuredHeight > 0 ? measuredHeight : ACCENT_PREFERENCES.length * 36 + MENU_GAP_PX
  const spaceBelow = window.innerHeight - rect.bottom - VIEWPORT_PAD_PX
  const spaceAbove = rect.top - VIEWPORT_PAD_PX
  const placeBelow = spaceBelow >= estimatedHeight || spaceBelow >= spaceAbove
  menuPlacement.value = placeBelow ? 'below' : 'above'

  const width = Math.max(rect.width, 140)
  const maxLeft = window.innerWidth - VIEWPORT_PAD_PX - width
  const left = Math.min(
    Math.max(VIEWPORT_PAD_PX, rect.right - width),
    Math.max(VIEWPORT_PAD_PX, maxLeft)
  )

  const base: Record<string, string> = {
    position: 'fixed',
    left: `${Math.round(left)}px`,
    width: `${Math.round(width)}px`,
    bottom: 'auto',
    zIndex: '10000'
  }
  if (placeBelow) {
    menuStyle.value = {
      ...base,
      top: `${Math.round(rect.bottom + MENU_GAP_PX)}px`
    }
  } else {
    const top = Math.max(
      VIEWPORT_PAD_PX,
      rect.top - MENU_GAP_PX - (measuredHeight > 0 ? measuredHeight : estimatedHeight)
    )
    menuStyle.value = {
      ...base,
      top: `${Math.round(top)}px`
    }
  }
}

function onReposition(): void {
  if (!open.value) {
    return
  }
  updateMenuPosition()
}

function onDocumentClick(event: MouseEvent): void {
  if (!open.value) {
    return
  }
  const target = event.target
  if (!(target instanceof Node)) {
    return
  }
  // 菜单 Teleport 到 body，须同时认触发器根与 listbox
  if (rootRef.value?.contains(target) || listboxRef.value?.contains(target)) {
    return
  }
  open.value = false
}

function bindRepositionListeners(): void {
  window.addEventListener('resize', onReposition)
  // capture：设置页内部滚动容器也会冒泡不到 window scroll
  window.addEventListener('scroll', onReposition, true)
}

function unbindRepositionListeners(): void {
  window.removeEventListener('resize', onReposition)
  window.removeEventListener('scroll', onReposition, true)
}

watch(
  open,
  next => {
    if (next) {
      document.addEventListener('mousedown', onDocumentClick)
      bindRepositionListeners()
      void nextTick(() => {
        updateMenuPosition()
        // 二次测量：首帧高度估完后再精确定位（向上展开时尤其需要）
        void nextTick(() => {
          updateMenuPosition()
          const selected = listboxRef.value?.querySelector<HTMLElement>('[aria-selected="true"]')
          // preventScroll：避免焦点进裁切/屏幕外 option 时把设置面板顶走
          selected?.focus({ preventScroll: true })
        })
      })
    } else {
      document.removeEventListener('mousedown', onDocumentClick)
      unbindRepositionListeners()
    }
  },
  { flush: 'post' }
)

onBeforeUnmount(() => {
  document.removeEventListener('mousedown', onDocumentClick)
  unbindRepositionListeners()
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
const triggerLabelledBy = computed(() => `${props.labelledBy} ${selectedNameId}`)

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
  void nextTick(() => triggerRef.value?.focus({ preventScroll: true }))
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
  <div ref="rootRef" class="settings-accent-picker">
    <button
      ref="triggerRef"
      type="button"
      class="settings-accent-picker__trigger"
      :aria-labelledby="triggerLabelledBy"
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
      <span :id="selectedNameId" class="settings-accent-picker__name">{{ selectedLabel }}</span>
      <AppIcon name="expand_more" :size="16" class="settings-accent-picker__chevron" />
    </button>

    <Teleport to="body">
      <ul
        v-show="open"
        ref="listboxRef"
        class="settings-accent-picker__menu"
        :class="`settings-accent-picker__menu--${menuPlacement}`"
        role="listbox"
        :aria-label="groupLabel"
        :style="menuStyle"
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
    </Teleport>
  </div>
</template>

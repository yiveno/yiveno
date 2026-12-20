<script setup lang="ts">
/**
 * 带弹出菜单的按钮：点击 / 键盘展开；支持键盘导航、Esc 关闭与点击外部关闭。
 * 不悬停预展开（一律 click / ArrowDown|Up）。
 */
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'

import AppIcon from '@/ui/icons/AppIcon.vue'
import type { AppIconName } from '@/ui/icons/icon-paths'

defineOptions({ name: 'AppMenuButton' })

const props = withDefaults(
  defineProps<{
    label: string
    items: AppMenuButtonItem[]
    disabled?: boolean
    /** filled=主强调；tonal=次强调；outlined=描边；text=文字 */
    variant?: 'filled' | 'tonal' | 'outlined' | 'text'
    /** 菜单相对触发器弹出方向 */
    placement?: AppMenuPlacement
    icon?: AppIconName
    ariaLabel?: string
    /**
     * 纯 icon 触发器（Vault 工具栏等）：隐藏可见文案与 chevron；
     * 须传 icon；title / aria 仍用 ariaLabel ?? label。
     */
    iconOnly?: boolean
  }>(),
  {
    disabled: false,
    variant: 'outlined',
    placement: 'top',
    iconOnly: false
  }
)

const emit = defineEmits<{
  select: [id: string]
}>()

export type AppMenuPlacement = 'top' | 'bottom'

export type AppMenuButtonItem = {
  id: string
  label: string
}

const open = ref(false)
const rootRef = ref<HTMLElement | null>(null)
const triggerRef = ref<HTMLButtonElement | null>(null)

function getMenuItems(): HTMLButtonElement[] {
  const root = rootRef.value
  if (!root) {
    return []
  }
  return [...root.querySelectorAll<HTMLButtonElement>('.app-menu-button__item')]
}

function focusMenuItem(index: number): void {
  const items = getMenuItems()
  if (items.length === 0) {
    return
  }
  // 首尾停住不循环（菜单 roving 焦点=当前项视觉）
  const clamped = Math.max(0, Math.min(index, items.length - 1))
  items[clamped]?.focus()
}

function focusTriggerIfPresent(): void {
  triggerRef.value?.focus()
}

function setOpen(next: boolean): void {
  if (props.disabled) {
    open.value = false
    return
  }
  open.value = next
}

/** 关闭菜单并把焦点还回触发器（触发器仍在 DOM 时）。 */
function closeAndRestoreFocus(): void {
  setOpen(false)
  void nextTick(() => {
    focusTriggerIfPresent()
  })
}

function handleTriggerClick(): void {
  if (props.disabled) {
    return
  }
  setOpen(!open.value)
}

function handleItemClick(id: string): void {
  emit('select', id)
  closeAndRestoreFocus()
}

/** 键盘打开菜单并移焦；点击打开不走此路径。 */
function openViaKeyboard(focusTarget: 'first' | 'last'): void {
  if (props.disabled) {
    return
  }
  setOpen(true)
  void nextTick(() => {
    const items = getMenuItems()
    if (focusTarget === 'first') {
      items[0]?.focus()
    } else {
      items[items.length - 1]?.focus()
    }
  })
}

function handleTriggerKeyDown(event: KeyboardEvent): void {
  if (props.disabled) {
    return
  }
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    openViaKeyboard('first')
    return
  }
  if (event.key === 'ArrowUp') {
    event.preventDefault()
    openViaKeyboard('last')
  }
}

/** 菜单项方向键 / Home / End；Enter/Space 交给原生 button 点击。 */
function handleItemKeyDown(event: KeyboardEvent, index: number): void {
  const items = getMenuItems()
  if (items.length === 0) {
    return
  }

  switch (event.key) {
    case 'ArrowDown': {
      event.preventDefault()
      focusMenuItem(index + 1)
      return
    }
    case 'ArrowUp': {
      event.preventDefault()
      focusMenuItem(index - 1)
      return
    }
    case 'Home': {
      event.preventDefault()
      focusMenuItem(0)
      return
    }
    case 'End': {
      event.preventDefault()
      focusMenuItem(items.length - 1)
      return
    }
    case 'Escape': {
      event.preventDefault()
      closeAndRestoreFocus()
      return
    }
    default:
      break
  }
}

function onDocumentPointerDown(event: PointerEvent): void {
  const root = rootRef.value
  if (!root || !open.value) {
    return
  }
  if (!root.contains(event.target as Node)) {
    closeAndRestoreFocus()
  }
}

function onDocumentKeyDown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && open.value) {
    event.preventDefault()
    closeAndRestoreFocus()
  }
}

function bindDocumentListeners(): void {
  document.addEventListener('pointerdown', onDocumentPointerDown, true)
  document.addEventListener('keydown', onDocumentKeyDown)
}

function unbindDocumentListeners(): void {
  document.removeEventListener('pointerdown', onDocumentPointerDown, true)
  document.removeEventListener('keydown', onDocumentKeyDown)
}

watch(
  () => props.disabled,
  disabled => {
    if (disabled) {
      setOpen(false)
    }
  }
)

watch(open, isOpen => {
  if (isOpen) {
    bindDocumentListeners()
    return
  }
  unbindDocumentListeners()
})

onBeforeUnmount(() => {
  unbindDocumentListeners()
})
</script>

<template>
  <div
    ref="rootRef"
    class="app-menu-button"
    :class="[`app-menu-button--${placement}`, { 'app-menu-button--open': open }]"
  >
    <button
      ref="triggerRef"
      type="button"
      class="app-menu-button__trigger"
      :class="[
        `app-menu-button__trigger--${variant}`,
        {
          'app-menu-button__trigger--open': open,
          'app-menu-button__trigger--icon-only': iconOnly
        }
      ]"
      :disabled="disabled"
      :aria-label="ariaLabel ?? label"
      :title="ariaLabel ?? label"
      aria-haspopup="menu"
      :aria-expanded="open"
      @click="handleTriggerClick"
      @keydown="handleTriggerKeyDown"
    >
      <AppIcon v-if="icon" :name="icon" :size="iconOnly ? '22px' : '18px'" aria-hidden="true" />
      <span v-if="!iconOnly" class="app-menu-button__label ui-ellipsis">{{ label }}</span>
      <AppIcon
        v-if="!iconOnly"
        class="app-menu-button__chevron"
        name="expand_more"
        size="16px"
        aria-hidden="true"
      />
    </button>

    <div v-if="open" class="app-menu-button__flyout">
      <div class="app-menu-button__panel" role="menu" :aria-label="label">
        <button
          v-for="(item, index) in items"
          :key="item.id"
          type="button"
          class="app-menu-button__item list-selection-item list-selection-item--roving"
          role="menuitem"
          @click="handleItemClick(item.id)"
          @keydown="handleItemKeyDown($event, index)"
        >
          {{ item.label }}
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.app-menu-button {
  position: relative;
  display: inline-flex;
}

.app-menu-button__trigger {
  display: inline-flex;
  justify-content: center;
  align-items: center;
  gap: var(--space-2xs);
  min-height: 40px;
  padding: 0 var(--space-md);
  border: 1px solid transparent;
  border-radius: var(--radius);
  font-family: inherit;
  font-size: var(--text-body);
  font-weight: var(--font-weight-medium);
  line-height: var(--leading-tight);
  cursor: pointer;
  transition:
    background-color var(--motion-duration-fast) var(--motion-easing-standard),
    color var(--motion-duration-fast) var(--motion-easing-standard),
    border-color var(--motion-duration-fast) var(--motion-easing-standard);
}

.app-menu-button__trigger--outlined {
  border-color: var(--border);
  color: var(--on-surface);
  background: var(--surface-card);
}

.app-menu-button__trigger--outlined:hover:not(:disabled),
.app-menu-button__trigger--outlined.app-menu-button__trigger--open:not(:disabled) {
  background: color-mix(
    in srgb,
    var(--on-surface) calc(var(--state-hover-opacity) * 100%),
    transparent
  );
}

.app-menu-button__trigger--filled {
  border-color: var(--accent);
  color: var(--on-accent);
  background: var(--accent);
}

.app-menu-button__trigger--filled:hover:not(:disabled),
.app-menu-button__trigger--filled.app-menu-button__trigger--open:not(:disabled) {
  border-color: var(--accent-hover);
  background: var(--accent-hover);
}

.app-menu-button__trigger--tonal {
  color: var(--on-surface);
  background: color-mix(in srgb, var(--accent) 16%, var(--surface-raised));
}

.app-menu-button__trigger--tonal:hover:not(:disabled),
.app-menu-button__trigger--tonal.app-menu-button__trigger--open:not(:disabled) {
  background: color-mix(in srgb, var(--accent) 24%, var(--surface-raised));
}

.app-menu-button__trigger--text {
  min-height: 36px;
  padding: 0 var(--space-sm);
  color: var(--accent);
  background: transparent;
}

/* 纯 icon：对齐 AppIconButton 40；常态无可见描边（批 V5.1） */
.app-menu-button__trigger--icon-only {
  gap: 0;
  width: 40px;
  min-width: 40px;
  height: 40px;
  min-height: 40px;
  padding: 0;
  border-radius: var(--radius);
}

/* iconOnly + outlined：取消方框描边与卡片底；icon 吃 accent（批 V6） */
.app-menu-button__trigger--icon-only.app-menu-button__trigger--outlined {
  border-color: transparent;
  color: var(--accent);
  background: transparent;
}

/*
 * iconOnly outlined hover：默认 accent-hover；Vault 导出钮可覆写
 * --app-menu-icon-only-hover-color: var(--accent) 与批操作钮同口径。
 */
.app-menu-button__trigger--icon-only.app-menu-button__trigger--outlined:hover:not(:disabled),
.app-menu-button__trigger--icon-only.app-menu-button__trigger--outlined.app-menu-button__trigger--open:not(
    :disabled
  ) {
  color: var(--app-menu-icon-only-hover-color, var(--accent-hover));
  background: color-mix(
    in srgb,
    var(--accent) calc(var(--state-hover-opacity) * 100%),
    transparent
  );
}

.app-menu-button__trigger--text:hover:not(:disabled),
.app-menu-button__trigger--text.app-menu-button__trigger--open:not(:disabled) {
  background: color-mix(
    in srgb,
    var(--on-surface) calc(var(--state-hover-opacity) * 100%),
    transparent
  );
}

.app-menu-button__trigger:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

/* disabled 置末：保留变体色相 + 蒙版滤镜（批 V5.1 · 取代中性 chrome） */
.app-menu-button__trigger:disabled {
  filter: var(--disabled-filter);
  cursor: not-allowed;
}

.app-menu-button__chevron {
  flex-shrink: 0;
  opacity: 0.72;
  transition: transform var(--motion-duration-fast) var(--motion-easing-standard);
}

.app-menu-button--top .app-menu-button__chevron {
  transform: rotate(180deg);
}

.app-menu-button--open.app-menu-button--top .app-menu-button__chevron {
  transform: rotate(0deg);
}

.app-menu-button__flyout {
  position: absolute;
  right: 0;
  z-index: var(--z-dropdown);
  min-width: 100%;
}

.app-menu-button--top .app-menu-button__flyout {
  bottom: 100%;
  padding-bottom: var(--space-2xs);
}

.app-menu-button--bottom .app-menu-button__flyout {
  top: 100%;
  padding-top: var(--space-2xs);
}

.app-menu-button__panel {
  display: flex;
  flex-direction: column;
  min-width: 9.5rem;
  max-width: min(20rem, calc(100vw - 2 * var(--space-md)));
  padding: var(--space-2xs);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--surface-card);
  box-shadow: var(--shadow-ink-md);
}

.app-menu-button__item {
  display: flex;
  align-items: center;
  width: 100%;
  min-height: 40px;
  padding: 0 var(--space-sm);
  border: none;
  border-radius: var(--radius-sm);
  font-family: inherit;
  font-size: var(--text-body);
  line-height: var(--leading-tight);
  text-align: left;
  white-space: normal;
  overflow-wrap: anywhere;
  color: var(--on-surface);
  background: transparent;
  cursor: pointer;
  transition: background-color var(--motion-duration-fast) var(--motion-easing-standard);
}

.app-menu-button__item:hover {
  background: var(--list-selection-roving-fill);
}

/* 焦点=当前项：list-selection-item--roving（list-selection.css） */

@media (prefers-reduced-motion: reduce) {
  .app-menu-button__trigger,
  .app-menu-button__chevron,
  .app-menu-button__item {
    transition: none;
  }
}
</style>

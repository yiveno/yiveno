<script setup lang="ts">
/**
 * 带弹出菜单的按钮：点击 / 键盘展开；popover=auto + CSS anchor；
 * 保留方向键 roving / Esc 回焦；光驱退与 Esc 关由浏览器承担。
 */
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from 'vue'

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
const triggerRef = ref<HTMLButtonElement | null>(null)
const panelRef = ref<HTMLElement | null>(null)
/** 本实例锚名，避免同页多菜单抢锚 */
const anchorName = `--app-menu-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
const rootStyle = computed(() => ({
  '--app-menu-anchor': anchorName
}))

function getMenuItems(): HTMLButtonElement[] {
  const panel = panelRef.value
  if (!panel) {
    return []
  }
  return [...panel.querySelectorAll<HTMLButtonElement>('.app-menu-button__item')]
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

function closeMenu(): void {
  const panel = panelRef.value
  if (panel && typeof panel.hidePopover === 'function' && open.value) {
    panel.hidePopover()
    return
  }
  open.value = false
}

function openMenu(): void {
  if (props.disabled) {
    return
  }
  const panel = panelRef.value
  if (panel && typeof panel.showPopover === 'function') {
    panel.showPopover()
  }
}

function toggleMenu(): void {
  if (props.disabled) {
    return
  }
  const panel = panelRef.value
  if (panel && typeof panel.togglePopover === 'function') {
    panel.togglePopover()
  }
}

/** 关闭菜单并把焦点还回触发器（触发器仍在 DOM 时）。 */
function closeAndRestoreFocus(): void {
  closeMenu()
  void nextTick(() => {
    focusTriggerIfPresent()
  })
}

function handleTriggerClick(): void {
  if (props.disabled) {
    return
  }
  toggleMenu()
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
  openMenu()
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

function onPanelToggle(event: Event): void {
  const next = (event as ToggleEvent).newState === 'open'
  open.value = next
  if (!next) {
    return
  }
  // 键盘路径已在 openViaKeyboard 移焦；点击打开不抢焦
}

watch(
  () => props.disabled,
  disabled => {
    if (disabled) {
      closeMenu()
    }
  }
)

onBeforeUnmount(() => {
  closeMenu()
})
</script>

<template>
  <div
    class="app-menu-button"
    :class="[`app-menu-button--${placement}`, { 'app-menu-button--open': open }]"
    :style="rootStyle"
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

    <div
      ref="panelRef"
      class="app-menu-button__panel"
      popover="auto"
      role="menu"
      :aria-label="label"
      @toggle="onPanelToggle"
    >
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
  anchor-name: var(--app-menu-anchor);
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

.app-menu-button__trigger--outlined:active:not(:disabled) {
  background: color-mix(
    in srgb,
    var(--on-surface) calc(var(--state-pressed-opacity) * 100%),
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

.app-menu-button__trigger--filled:active:not(:disabled) {
  background: color-mix(in srgb, var(--accent-hover) 88%, var(--on-surface));
  border-color: color-mix(in srgb, var(--accent-hover) 88%, var(--on-surface));
}

.app-menu-button__trigger--tonal {
  color: var(--on-surface);
  background: color-mix(in srgb, var(--accent) 16%, var(--surface-raised));
}

.app-menu-button__trigger--tonal:hover:not(:disabled),
.app-menu-button__trigger--tonal.app-menu-button__trigger--open:not(:disabled) {
  background: color-mix(in srgb, var(--accent) 24%, var(--surface-raised));
}

.app-menu-button__trigger--tonal:active:not(:disabled) {
  background: color-mix(in srgb, var(--accent) 32%, var(--surface-raised));
}

.app-menu-button__trigger--text {
  min-height: 36px;
  padding: 0 var(--space-sm);
  color: var(--accent);
  background: transparent;
}

/* 纯 icon：对齐 AppIconButton 热区 token（默认 32）；常态无可见描边（批 V5.1） */
.app-menu-button__trigger--icon-only {
  gap: 0;
  box-sizing: border-box;
  width: var(--app-icon-button-size, 32px);
  min-width: var(--app-icon-button-size, 32px);
  height: var(--app-icon-button-size, 32px);
  min-height: var(--app-icon-button-size, 32px);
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

.app-menu-button__trigger--icon-only.app-menu-button__trigger--outlined:active:not(:disabled) {
  color: var(--app-menu-icon-only-hover-color, var(--accent-hover));
  background: color-mix(
    in srgb,
    var(--accent) calc(var(--state-pressed-opacity) * 100%),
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

.app-menu-button__trigger--text:active:not(:disabled) {
  background: color-mix(
    in srgb,
    var(--on-surface) calc(var(--state-pressed-opacity) * 100%),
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

.app-menu-button__label {
  min-width: 0;
  text-overflow: ellipsis;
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

/*
 * 菜单 popover=auto：顶层；相对触发器锚定位；top=上方、bottom=下方。
 * 未打开隐藏是 UA/popover 语义——禁止在基座写 display（会盖掉关闭态）。
 * 仅 :popover-open 设 flex；光驱退 / Esc 关由 UA；禁 document 监听。
 * Top Layer：免写 z-index。
 */
.app-menu-button__panel {
  right: anchor(right);
  left: auto;
  inset: auto;
  flex-direction: column;
  box-sizing: border-box;
  min-width: max(anchor-size(width), 9.5rem);
  max-width: min(20rem, calc(100vw - 2 * var(--space-md)));
  margin: 0;
  padding: var(--space-2xs);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--surface-card);
  box-shadow: var(--shadow-ink-md);
  position-anchor: var(--app-menu-anchor);
}

.app-menu-button__panel:popover-open {
  display: flex;
}

.app-menu-button--top .app-menu-button__panel {
  top: auto;
  bottom: calc(anchor(top) + var(--space-2xs));
}

.app-menu-button--bottom .app-menu-button__panel {
  top: calc(anchor(bottom) + var(--space-2xs));
  bottom: auto;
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

.app-menu-button__item:hover:not(:disabled) {
  background: var(--list-selection-roving-fill);
}

.app-menu-button__item:active:not(:disabled) {
  background: color-mix(
    in srgb,
    var(--on-surface) calc(var(--state-pressed-opacity) * 100%),
    transparent
  );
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

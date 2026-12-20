<script setup lang="ts">
/**
 * 悬停 / 键盘焦点时在触发器上方弹出的说明。
 * 无 title 时不渲染气泡（例如控件禁用、不需要提示）。
 * Esc：单独收起气泡，不挪焦点、不向外冒泡（AUD-14）。
 */
import { onUnmounted, ref } from 'vue'

defineOptions({ name: 'AppHoverTip' })

withDefaults(
  defineProps<{
    /** 气泡标题；空字符串则不显示 */
    title?: string
    /** 标题下的补充说明 */
    hint?: string
    /**
     * 气泡水平对齐。
     * - start：贴触发器左侧
     * - center：相对触发器水平居中
     * - end：贴触发器右侧
     */
    align?: 'start' | 'center' | 'end'
    /** 在 flex 行里吃满一格，子按钮可拉满 */
    fill?: boolean
  }>(),
  {
    title: '',
    hint: '',
    align: 'center',
    fill: false
  }
)

/** Esc 强制隐藏；指针离开 / 失焦后复位，下次悬停可再出。 */
const escDismissed = ref(false)

function onTipKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape' || escDismissed.value) {
    return
  }
  escDismissed.value = true
  event.preventDefault()
  event.stopPropagation()
}

function resetEscDismissed(): void {
  escDismissed.value = false
}

/** 焦点仍在 tip 内时不复位（仅真正离开才允许再次悬停出泡）。 */
function onTipFocusOut(event: FocusEvent): void {
  const current = event.currentTarget
  if (
    current instanceof Node &&
    event.relatedTarget instanceof Node &&
    current.contains(event.relatedTarget)
  ) {
    return
  }
  resetEscDismissed()
}

onUnmounted(() => {
  escDismissed.value = false
})
</script>

<template>
  <span
    class="app-hover-tip"
    :class="{
      'app-hover-tip--fill': fill,
      'app-hover-tip--esc-dismissed': escDismissed
    }"
    @keydown="onTipKeydown"
    @pointerleave="resetEscDismissed"
    @focusout="onTipFocusOut"
  >
    <slot />
    <span
      v-if="title"
      class="app-hover-tip__bubble"
      :class="{
        'app-hover-tip__bubble--start': align === 'start',
        'app-hover-tip__bubble--end': align === 'end'
      }"
      role="tooltip"
    >
      <span class="app-hover-tip__title">{{ title }}</span>
      <span v-if="hint" class="app-hover-tip__hint">{{ hint }}</span>
    </span>
  </span>
</template>

<style scoped>
.app-hover-tip {
  position: relative;
  display: inline-flex;
}

.app-hover-tip--fill {
  display: flex;
  flex: 1 1 0;
  min-width: 0;
}

.app-hover-tip__bubble {
  position: absolute;
  bottom: calc(100% + var(--space-2xs));
  left: 50%;
  z-index: calc(var(--z-base) + 1);
  display: flex;
  flex-direction: column;
  gap: var(--space-3xs);
  width: max-content;
  max-width: 14rem;
  padding: var(--space-2xs) var(--space-xs);
  border-radius: var(--radius-sm);
  font-size: var(--text-caption);
  font-weight: var(--font-weight-medium);
  line-height: var(--leading-tight);
  text-align: left;
  color: var(--on-inverse);
  background: var(--on-surface);
  opacity: 0;
  pointer-events: none;
  transform: translateX(-50%);
}

.app-hover-tip__bubble--start {
  left: 0;
  transform: none;
}

.app-hover-tip__bubble--end {
  right: 0;
  left: auto;
  transform: none;
}

.app-hover-tip__title {
  font-weight: var(--font-weight-semibold);
}

.app-hover-tip__hint {
  font-weight: var(--font-weight-regular);
  color: color-mix(in srgb, var(--on-inverse) 78%, transparent);
}

.app-hover-tip:hover .app-hover-tip__bubble,
.app-hover-tip:focus-within .app-hover-tip__bubble {
  opacity: 1;
}

.app-hover-tip--esc-dismissed .app-hover-tip__bubble,
.app-hover-tip--esc-dismissed:hover .app-hover-tip__bubble,
.app-hover-tip--esc-dismissed:focus-within .app-hover-tip__bubble {
  opacity: 0;
}
</style>

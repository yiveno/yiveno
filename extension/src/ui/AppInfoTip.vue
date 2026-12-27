<script setup lang="ts">
/**
 * Label 旁 info 图标 + 浮层机制说明（B 档）。
 * 触发：interestfor + popover=hint（悬停/焦点/UA 延时）；点击 togglePopover；
 * 定位：隐式锚 + position-area / position-try；无 JS 量测/翻转/延时/外部点击。
 */
import { ref, useId } from 'vue'

import AppIcon from '@/ui/icons/AppIcon.vue'

defineOptions({ name: 'AppInfoTip' })

const props = defineProps<{
  /** tooltip 纯文本（机制细节） */
  text: string
  /** 图标 aria-label（如「更多说明」） */
  ariaLabel: string
}>()

const tipId = useId()
const open = ref(false)
const bubbleRef = ref<HTMLElement | null>(null)

function onToggle(event: Event): void {
  const next = (event as Event & { newState?: string }).newState
  open.value = next === 'open'
}

function onClick(event: MouseEvent): void {
  event.preventDefault()
  event.stopPropagation()
  if (!props.text.trim()) {
    return
  }
  const bubble = bubbleRef.value
  if (!bubble || typeof bubble.togglePopover !== 'function') {
    return
  }
  bubble.togglePopover()
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape' || !open.value) {
    return
  }
  event.preventDefault()
  event.stopPropagation()
  const bubble = bubbleRef.value
  if (bubble && typeof bubble.hidePopover === 'function') {
    bubble.hidePopover()
  }
}
</script>

<template>
  <span class="app-info-tip" @keydown="onKeydown">
    <button
      type="button"
      class="app-info-tip__trigger"
      :interestfor="text.trim() ? tipId : undefined"
      :aria-label="ariaLabel"
      :aria-expanded="open ? 'true' : 'false'"
      :aria-describedby="open ? tipId : undefined"
      @click="onClick"
    >
      <AppIcon name="info" size="14px" aria-hidden="true" />
    </button>
    <div
      v-if="text.trim()"
      :id="tipId"
      ref="bubbleRef"
      class="app-info-tip__bubble"
      popover="hint"
      role="tooltip"
      @toggle="onToggle"
    >
      {{ text }}
    </div>
  </span>
</template>

<style scoped>
.app-info-tip {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  vertical-align: middle;
}

/* 去圆底：热区紧凑，不与开关抢注意力 */
.app-info-tip__trigger {
  display: inline-flex;
  justify-content: center;
  align-items: center;
  width: 22px;
  height: 22px;
  margin: 0;
  padding: 0;
  border: none;
  border-radius: var(--radius-sm);
  color: var(--on-surface-muted);
  background: transparent;
  cursor: pointer;
  transition:
    color var(--motion-duration-fast) var(--motion-easing-standard),
    background-color var(--motion-duration-fast) var(--motion-easing-standard);
}

@media (prefers-reduced-motion: reduce) {
  .app-info-tip__trigger {
    transition: none;
  }
}

.app-info-tip__trigger:hover,
.app-info-tip__trigger:focus-visible {
  color: var(--accent);
}

.app-info-tip__trigger:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 1px;
}

/*
 * interestfor 触发时触发器为隐式锚；覆盖 UA popover 居中。
 * position-area + try：上优先，溢出翻下。
 */
.app-info-tip__bubble {
  inset: auto;
  box-sizing: border-box;
  width: max-content;
  max-width: min(18rem, calc(100vw - 16px));
  margin: 0;
  padding: var(--space-2xs) var(--space-xs);
  border: none;
  border-radius: var(--radius-sm);
  font-size: var(--text-caption);
  font-weight: var(--font-weight-regular);
  line-height: var(--leading-snug);
  text-align: left;
  white-space: normal;
  color: var(--on-inverse);
  background: var(--on-surface);
  overflow-wrap: anywhere;
  position-area: block-start;
  position-try-fallbacks: flip-block;
  margin-block-end: 6px;

  /* Top Layer（popover=hint）：免写 z-index */
}
</style>

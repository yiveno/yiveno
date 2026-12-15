<script setup lang="ts">
/**
 * Label 旁 info 图标 + 浮层机制说明（B 档）。
 * 三路可达：悬停（短延迟）、键盘 focus、点击切换；Esc 关闭；overlay 不占文档流。
 */
import { nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'

import AppIcon from '@/infrastructure/ui/icons/AppIcon.vue'

defineOptions({ name: 'AppInfoTip' })

const props = defineProps<{
  /** tooltip 纯文本（机制细节） */
  text: string
  /** 图标 aria-label（如「更多说明」） */
  ariaLabel: string
}>()

const tipId = useId()
const open = ref(false)
/** 点击切换钉住；悬停/焦点离开时不因 unpin 以外的路径关掉 */
const pinned = ref(false)
const triggerRef = ref<HTMLButtonElement | null>(null)
const bubbleRef = ref<HTMLElement | null>(null)
const coords = ref({ top: 0, left: 0 })

const HOVER_DELAY_MS = 280
const VIEWPORT_MARGIN = 8
const GAP = 6

let hoverTimer: ReturnType<typeof setTimeout> | null = null

function clearHoverTimer(): void {
  if (hoverTimer == null) {
    return
  }
  clearTimeout(hoverTimer)
  hoverTimer = null
}

function positionBubble(): void {
  const trigger = triggerRef.value
  const bubble = bubbleRef.value
  if (!trigger || !bubble) {
    return
  }
  const tr = trigger.getBoundingClientRect()
  const br = bubble.getBoundingClientRect()
  let top = tr.top - br.height - GAP
  if (top < VIEWPORT_MARGIN) {
    top = tr.bottom + GAP
  }
  if (top + br.height > window.innerHeight - VIEWPORT_MARGIN) {
    top = Math.max(VIEWPORT_MARGIN, window.innerHeight - VIEWPORT_MARGIN - br.height)
  }
  let left = tr.left + tr.width / 2 - br.width / 2
  left = Math.min(Math.max(VIEWPORT_MARGIN, left), window.innerWidth - VIEWPORT_MARGIN - br.width)
  coords.value = { top, left }
}

async function show(): Promise<void> {
  if (!props.text.trim()) {
    return
  }
  open.value = true
  await nextTick()
  positionBubble()
}

function hideUnlessPinned(): void {
  if (pinned.value) {
    return
  }
  open.value = false
}

function closeAll(): void {
  clearHoverTimer()
  pinned.value = false
  open.value = false
}

function onPointerEnter(): void {
  clearHoverTimer()
  hoverTimer = setTimeout(() => {
    void show()
  }, HOVER_DELAY_MS)
}

function onPointerLeave(): void {
  clearHoverTimer()
  hideUnlessPinned()
}

function onFocus(): void {
  clearHoverTimer()
  void show()
}

function onBlur(): void {
  hideUnlessPinned()
}

function onClick(event: MouseEvent): void {
  event.preventDefault()
  event.stopPropagation()
  clearHoverTimer()
  if (pinned.value) {
    closeAll()
    return
  }
  pinned.value = true
  void show()
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape' || !open.value) {
    return
  }
  event.preventDefault()
  event.stopPropagation()
  closeAll()
}

function onDocumentPointerDown(event: PointerEvent): void {
  if (!pinned.value || !open.value) {
    return
  }
  const target = event.target
  if (!(target instanceof Node)) {
    return
  }
  if (triggerRef.value?.contains(target) || bubbleRef.value?.contains(target)) {
    return
  }
  closeAll()
}

function onViewportChange(): void {
  if (!open.value) {
    return
  }
  positionBubble()
}

watch(
  () => props.text,
  () => {
    if (open.value) {
      void nextTick(() => positionBubble())
    }
  }
)

onMounted(() => {
  document.addEventListener('pointerdown', onDocumentPointerDown, true)
  window.addEventListener('resize', onViewportChange)
  window.addEventListener('scroll', onViewportChange, true)
})

onBeforeUnmount(() => {
  clearHoverTimer()
  document.removeEventListener('pointerdown', onDocumentPointerDown, true)
  window.removeEventListener('resize', onViewportChange)
  window.removeEventListener('scroll', onViewportChange, true)
})
</script>

<template>
  <span class="app-info-tip" @keydown="onKeydown">
    <button
      ref="triggerRef"
      type="button"
      class="app-info-tip__trigger"
      :aria-label="ariaLabel"
      :aria-expanded="open ? 'true' : 'false'"
      :aria-describedby="open ? tipId : undefined"
      @pointerenter="onPointerEnter"
      @pointerleave="onPointerLeave"
      @focus="onFocus"
      @blur="onBlur"
      @click="onClick"
    >
      <AppIcon name="info" size="14px" aria-hidden="true" />
    </button>
    <Teleport to="body">
      <div
        v-show="open"
        :id="tipId"
        ref="bubbleRef"
        class="app-info-tip__bubble"
        role="tooltip"
        :style="{ top: `${coords.top}px`, left: `${coords.left}px` }"
      >
        {{ text }}
      </div>
    </Teleport>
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

.app-info-tip__trigger:hover,
.app-info-tip__trigger:focus-visible {
  color: var(--accent);
}

.app-info-tip__trigger:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 1px;
}

.app-info-tip__bubble {
  position: fixed;
  z-index: 10000;
  box-sizing: border-box;
  width: max-content;
  max-width: min(18rem, calc(100vw - 16px));
  padding: var(--space-2xs) var(--space-xs);
  border-radius: var(--radius-sm);
  font-size: var(--text-caption);
  font-weight: var(--font-weight-regular);
  line-height: var(--leading-snug);
  text-align: left;
  white-space: normal;
  overflow-wrap: anywhere;
  color: var(--on-inverse);
  background: var(--on-surface);
  pointer-events: none;
}
</style>

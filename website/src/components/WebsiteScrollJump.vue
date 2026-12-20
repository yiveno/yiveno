<script setup lang="ts">
/**
 * 官网长页一键到顶/到底：右下角竖排胶囊 + stadium 环占比。
 * 几何与扩展共用 @yiveno/design-tokens/scroll-jump-geometry。
 */
import { computed, onMounted, onUnmounted, ref, watch, type CSSProperties } from 'vue'

import {
  SCROLL_JUMP_RING_PATH_D,
  SCROLL_JUMP_RING_VIEWBOX
} from '@yiveno/design-tokens/scroll-jump-geometry'
import { t } from '../i18n/t'
import { bindScrollingScrollbarIndicator } from '../ui/bind-scrolling-scrollbar'
import {
  SCROLL_JUMP_RING_PATH_LENGTH,
  readScrollJumpGeometry,
  resolveScrollJumpMetrics,
  resolveScrollProgress,
  resolveScrollProgressDashLength,
  scrollJumpTargetToBottom,
  scrollJumpTargetToTop,
  type ScrollJumpTarget
} from '../ui/scroll-jump'

defineOptions({ name: 'WebsiteScrollJump' })

const props = withDefaults(
  defineProps<{
    /** 滚动目标：HTMLElement 或 document 视口；视觉一律 fixed 贴视口右下空白 */
    target?: ScrollJumpTarget | null
    /** 距底；默认抬高以避让 site-footer（min-height 84px） */
    insetBottom?: string
    /** 距右；贴视口右缘空白，勿推回内容列 */
    insetRight?: string
  }>(),
  {
    target: 'document',
    insetBottom: 'calc(5.25rem + var(--space-md))',
    insetRight: 'var(--space-md)'
  }
)

const canScroll = ref(false)
const visible = ref(false)
const topDisabled = ref(true)
const bottomDisabled = ref(true)
const scrollProgress = ref(0)

const topLabel = computed(() => t('ui_scroll_to_top'))
const bottomLabel = computed(() => t('ui_scroll_to_bottom'))
const groupLabel = computed(() => t('ui_scroll_jump_group'))

const ringDashLength = computed(() =>
  resolveScrollProgressDashLength(scrollProgress.value, SCROLL_JUMP_RING_PATH_LENGTH)
)
const ringDasharray = computed(() => `${ringDashLength.value} ${SCROLL_JUMP_RING_PATH_LENGTH}`)

const hostStyle = computed((): CSSProperties => ({
  position: 'fixed',
  right: props.insetRight,
  bottom: props.insetBottom
}))

function syncMetrics(): void {
  const geometry = readScrollJumpGeometry(props.target ?? null)
  if (!geometry) {
    canScroll.value = false
    visible.value = false
    topDisabled.value = true
    bottomDisabled.value = true
    scrollProgress.value = 0
    return
  }
  const metrics = resolveScrollJumpMetrics(geometry)
  canScroll.value = metrics.canScroll
  visible.value = metrics.visible
  topDisabled.value = metrics.topDisabled
  bottomDisabled.value = metrics.bottomDisabled
  scrollProgress.value = resolveScrollProgress(geometry)
}

function onScrollOrResize(): void {
  syncMetrics()
}

function bindTargetListeners(target: ScrollJumpTarget | null): () => void {
  if (target == null) {
    return () => undefined
  }
  if (target === 'document') {
    window.addEventListener('scroll', onScrollOrResize, { passive: true })
    window.addEventListener('resize', onScrollOrResize, { passive: true })
    return () => {
      window.removeEventListener('scroll', onScrollOrResize)
      window.removeEventListener('resize', onScrollOrResize)
    }
  }
  target.addEventListener('scroll', onScrollOrResize, { passive: true })
  return () => {
    target.removeEventListener('scroll', onScrollOrResize)
  }
}

let unbindTarget: (() => void) | null = null
let resizeObserver: ResizeObserver | null = null
let mutationObserver: MutationObserver | null = null

function teardownObservers(): void {
  unbindTarget?.()
  unbindTarget = null
  resizeObserver?.disconnect()
  resizeObserver = null
  mutationObserver?.disconnect()
  mutationObserver = null
}

function bindContentObservers(target: ScrollJumpTarget): void {
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => {
      syncMetrics()
    })
  }
  if (typeof MutationObserver !== 'undefined') {
    mutationObserver = new MutationObserver(records => {
      if (resizeObserver && target !== 'document') {
        for (const record of records) {
          for (const node of record.addedNodes) {
            if (node instanceof Element) {
              resizeObserver.observe(node)
            }
          }
        }
      }
      syncMetrics()
    })
  }

  if (target === 'document') {
    const root = document.documentElement
    resizeObserver?.observe(root)
    if (document.body) {
      resizeObserver?.observe(document.body)
    }
    mutationObserver?.observe(root, {
      childList: true,
      subtree: true,
      attributes: true
    })
    return
  }

  resizeObserver?.observe(target)
  for (const child of target.children) {
    if (child instanceof Element) {
      resizeObserver?.observe(child)
    }
  }
  mutationObserver?.observe(target, {
    childList: true,
    subtree: true,
    attributes: true
  })
}

function setupObservers(target: ScrollJumpTarget | null): void {
  teardownObservers()
  unbindTarget = bindTargetListeners(target)
  if (target != null) {
    bindContentObservers(target)
  }
  syncMetrics()
}

watch(
  () => props.target,
  target => {
    setupObservers(target ?? null)
  }
)

let unbindScrollingScrollbar: (() => void) | null = null

onMounted(() => {
  setupObservers(props.target ?? null)
  // 与扩展同契约：document 捕获 scroll → .is-scrolling（瘦身条显形）
  unbindScrollingScrollbar = bindScrollingScrollbarIndicator(document)
})

onUnmounted(() => {
  teardownObservers()
  unbindScrollingScrollbar?.()
  unbindScrollingScrollbar = null
})

function handleJumpTop(): void {
  if (topDisabled.value) {
    return
  }
  scrollJumpTargetToTop(props.target ?? null)
  requestAnimationFrame(() => {
    syncMetrics()
  })
}

function handleJumpBottom(): void {
  if (bottomDisabled.value) {
    return
  }
  scrollJumpTargetToBottom(props.target ?? null)
  requestAnimationFrame(() => {
    syncMetrics()
  })
}
</script>

<template>
  <div
    v-if="canScroll"
    class="website-scroll-jump"
    :class="{ 'website-scroll-jump--visible': visible }"
    :style="hostStyle"
    data-testid="website-scroll-jump"
  >
    <div class="website-scroll-jump__shell" data-testid="website-scroll-jump-shell">
      <svg
        class="website-scroll-jump__ring"
        :viewBox="SCROLL_JUMP_RING_VIEWBOX"
        fill="none"
        aria-hidden="true"
        focusable="false"
        data-testid="website-scroll-jump-ring"
      >
        <path
          class="website-scroll-jump__ring-track"
          pathLength="100"
          :d="SCROLL_JUMP_RING_PATH_D"
        />
        <!-- progress=0 不挂载：round linecap 零弧长仍画端帽圆点 -->
        <path
          v-if="ringDashLength > 0"
          class="website-scroll-jump__ring-progress"
          pathLength="100"
          :d="SCROLL_JUMP_RING_PATH_D"
          :stroke-dasharray="ringDasharray"
          stroke-dashoffset="0"
          data-testid="website-scroll-jump-ring-progress"
        />
      </svg>
      <div class="website-scroll-jump__capsule" role="group" :aria-label="groupLabel">
        <button
          type="button"
          class="website-scroll-jump__seg website-scroll-jump__seg--top"
          :title="topLabel"
          :aria-label="topLabel"
          :disabled="topDisabled"
          data-testid="website-scroll-jump-top"
          @click="handleJumpTop"
        >
          <svg
            class="website-scroll-jump__icon"
            viewBox="0 0 24 24"
            width="18"
            height="18"
            aria-hidden="true"
            focusable="false"
          >
            <path
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              d="m17 11-5-5-5 5"
            />
            <path
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              d="m17 18-5-5-5 5"
            />
          </svg>
        </button>
        <span class="website-scroll-jump__divider" aria-hidden="true" />
        <button
          type="button"
          class="website-scroll-jump__seg website-scroll-jump__seg--bottom"
          :title="bottomLabel"
          :aria-label="bottomLabel"
          :disabled="bottomDisabled"
          data-testid="website-scroll-jump-bottom"
          @click="handleJumpBottom"
        >
          <svg
            class="website-scroll-jump__icon"
            viewBox="0 0 24 24"
            width="18"
            height="18"
            aria-hidden="true"
            focusable="false"
          >
            <path
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              d="m7 6 5 5 5-5"
            />
            <path
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              d="m7 13 5 5 5-5"
            />
          </svg>
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.website-scroll-jump {
  z-index: 4;
  display: flex;
  justify-content: flex-end;
  align-items: flex-end;
  pointer-events: none;
  opacity: 0;
  transform: translateY(var(--space-2xs));
  transition:
    opacity var(--motion-duration-fast) var(--motion-easing-standard),
    transform var(--motion-duration-fast) var(--motion-easing-standard);
}

.website-scroll-jump--visible {
  pointer-events: auto;
  opacity: 1;
  transform: translateY(0);
}

@media (prefers-reduced-motion: reduce) {
  .website-scroll-jump {
    transition: none;
  }
}

.website-scroll-jump__shell {
  position: relative;
  display: inline-flex;
  box-sizing: border-box;
  width: var(--scroll-jump-shell-width);
  height: var(--scroll-jump-shell-height);
  padding: var(--scroll-jump-shell-pad);
  pointer-events: none;
}

.website-scroll-jump__ring {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  overflow: visible;
  pointer-events: none;
}

.website-scroll-jump__ring-track,
.website-scroll-jump__ring-progress {
  fill: none;
  stroke-width: var(--scroll-jump-ring-stroke);
  stroke-linecap: round;
  stroke-linejoin: round;
}

.website-scroll-jump__ring-track {
  stroke: var(--border);
}

.website-scroll-jump__ring-progress {
  stroke: var(--accent);
  transition: none;
}

.website-scroll-jump__capsule {
  display: inline-flex;
  flex-direction: column;
  box-sizing: border-box;
  align-items: stretch;
  width: var(--scroll-jump-capsule-width);
  height: var(--scroll-jump-capsule-height);
  overflow: hidden;
  pointer-events: auto;
  border: 1px solid var(--border);
  border-radius: var(--radius-full);
  background: var(--surface-raised);
  box-shadow: var(--shadow-popover-sm);
}

.website-scroll-jump__seg {
  display: inline-flex;
  flex: 0 0 auto;
  justify-content: center;
  align-items: center;
  box-sizing: border-box;
  width: 100%;
  height: var(--scroll-jump-seg);
  padding: 0;
  border: none;
  color: var(--accent);
  background: transparent;
  cursor: pointer;
  transition:
    background-color var(--motion-duration-fast) var(--motion-easing-standard),
    color var(--motion-duration-fast) var(--motion-easing-standard),
    filter var(--motion-duration-fast) var(--motion-easing-standard);
}

@media (prefers-reduced-motion: reduce) {
  .website-scroll-jump__seg {
    transition: none;
  }
}

.website-scroll-jump__seg:hover:not(:disabled) {
  color: var(--accent-hover);
  background: color-mix(
    in srgb,
    var(--accent) calc(var(--state-hover-opacity) * 100%),
    transparent
  );
}

.website-scroll-jump__seg:active:not(:disabled) {
  color: var(--accent-hover);
  background: color-mix(
    in srgb,
    var(--accent) calc(var(--state-pressed-opacity) * 100%),
    transparent
  );
}

.website-scroll-jump__seg:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: -2px;
  z-index: 1;
}

.website-scroll-jump__seg:disabled {
  filter: var(--disabled-filter);
  cursor: not-allowed;
}

.website-scroll-jump__divider {
  flex: 0 0 auto;
  width: auto;
  height: var(--scroll-jump-divider);
  margin-inline: var(--space-2xs);
  background: var(--border);
}

.website-scroll-jump__icon {
  display: block;
  flex-shrink: 0;
}
</style>

<script setup lang="ts">
/**
 * 长滚动面一键到顶/到底：右下角悬浮胶囊，两段 icon（chevrons-up / chevrons-down）。
 * 外围 stadium 环表示位置占比（填充=已滚过）；滚动容器由 prop 传入。
 */
import { computed, onMounted, onUnmounted, ref, watch, type CSSProperties } from 'vue'

import { t } from '@/infrastructure/i18n/t'
import {
  APP_SCROLL_JUMP_RING_PATH_LENGTH,
  readAppScrollJumpGeometry,
  resolveAppScrollJumpMetrics,
  resolveScrollProgress,
  resolveScrollProgressDashLength,
  scrollAppJumpTargetToBottom,
  scrollAppJumpTargetToTop,
  type AppScrollJumpTarget
} from '@/ui/app-scroll-jump'
import AppIcon from '@/ui/icons/AppIcon.vue'

defineOptions({ name: 'AppScrollJump' })

const props = withDefaults(
  defineProps<{
    /**
     * 滚动目标：HTMLElement = 容器滚动；`'document'` = 页面视口滚动。
     * 组件不猜容器。视觉定位一律 fixed 贴视口右下空白，不压内容列。
     */
    target: AppScrollJumpTarget | null
    /** 距底边距（CSS 长度；token 表达式）；避让底栏时由接入点覆盖 */
    insetBottom?: string
    /** 距右边距（CSS 长度；token 表达式）；贴视口右缘空白，勿推回内容列 */
    insetRight?: string
  }>(),
  {
    insetBottom: 'var(--space-lg)',
    insetRight: 'var(--space-md)'
  }
)

const emit = defineEmits<{
  /** 用户点置顶并已发起滚动 */
  jumpTop: []
  /** 用户点置底并已发起滚动 */
  jumpBottom: []
}>()

const canScroll = ref(false)
const visible = ref(false)
const topDisabled = ref(true)
const bottomDisabled = ref(true)
/** 位置占比 0..1；与显隐同一 sync 路径更新 */
const scrollProgress = ref(0)

const topLabel = computed(() => t('ui_scroll_to_top'))
const bottomLabel = computed(() => t('ui_scroll_to_bottom'))

/** pathLength=100 时 dash 已填长度；空白段恒 100 */
const ringDashLength = computed(() =>
  resolveScrollProgressDashLength(scrollProgress.value, APP_SCROLL_JUMP_RING_PATH_LENGTH)
)
const ringDasharray = computed(() => `${ringDashLength.value} ${APP_SCROLL_JUMP_RING_PATH_LENGTH}`)

const hostStyle = computed((): CSSProperties => ({
  position: 'fixed',
  right: props.insetRight,
  bottom: props.insetBottom
}))

function syncMetrics(): void {
  const geometry = readAppScrollJumpGeometry(props.target)
  if (!geometry) {
    canScroll.value = false
    visible.value = false
    topDisabled.value = true
    bottomDisabled.value = true
    scrollProgress.value = 0
    return
  }
  const metrics = resolveAppScrollJumpMetrics(geometry)
  canScroll.value = metrics.canScroll
  visible.value = metrics.visible
  topDisabled.value = metrics.topDisabled
  bottomDisabled.value = metrics.bottomDisabled
  scrollProgress.value = resolveScrollProgress(geometry)
}

function onScrollOrResize(): void {
  syncMetrics()
}

function bindTargetListeners(target: AppScrollJumpTarget | null): () => void {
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

/** 容器尺寸 + 内容子树变化都刷新（虚拟列表增高无 scroll 时亦须更新）。 */
function bindContentObservers(target: AppScrollJumpTarget): void {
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

function setupObservers(target: AppScrollJumpTarget | null): void {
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
    setupObservers(target)
  }
)

onMounted(() => {
  setupObservers(props.target)
})

onUnmounted(() => {
  teardownObservers()
})

function handleJumpTop(): void {
  if (topDisabled.value) {
    return
  }
  scrollAppJumpTargetToTop(props.target)
  emit('jumpTop')
  requestAnimationFrame(() => {
    syncMetrics()
  })
}

function handleJumpBottom(): void {
  if (bottomDisabled.value) {
    return
  }
  scrollAppJumpTargetToBottom(props.target)
  emit('jumpBottom')
  requestAnimationFrame(() => {
    syncMetrics()
  })
}
</script>

<template>
  <div
    v-if="canScroll"
    class="app-scroll-jump"
    :class="{ 'app-scroll-jump--visible': visible }"
    :style="hostStyle"
    data-testid="app-scroll-jump"
  >
    <!--
      shell = 固定 footprint（胶囊 + 环间隙 + 线宽）；环绝对铺满，progress 不改尺寸。
      SVG stadium：viewBox 对齐 shell；path 顶中起顺时针；pathLength=100。
    -->
    <div class="app-scroll-jump__shell" data-testid="app-scroll-jump-shell">
      <svg
        class="app-scroll-jump__ring"
        viewBox="0 0 83.5 50.5"
        fill="none"
        aria-hidden="true"
        focusable="false"
        data-testid="app-scroll-jump-ring"
      >
        <!--
          stadium：顶中起顺时针；中心线 inset 1.25；
          外壳 83.5×50.5 = 胶囊 73×40 + 2×(4+1.25)
        -->
        <path
          class="app-scroll-jump__ring-track"
          pathLength="100"
          d="M 41.75 1.25 H 58.25 A 24 24 0 0 1 58.25 49.25 H 25.25 A 24 24 0 0 1 25.25 1.25 H 41.75"
        />
        <path
          class="app-scroll-jump__ring-progress"
          pathLength="100"
          d="M 41.75 1.25 H 58.25 A 24 24 0 0 1 58.25 49.25 H 25.25 A 24 24 0 0 1 25.25 1.25 H 41.75"
          :stroke-dasharray="ringDasharray"
          stroke-dashoffset="0"
          data-testid="app-scroll-jump-ring-progress"
        />
      </svg>
      <div class="app-scroll-jump__capsule" role="group" :aria-label="t('ui_scroll_jump_group')">
        <button
          type="button"
          class="app-scroll-jump__seg app-scroll-jump__seg--top"
          :title="topLabel"
          :aria-label="topLabel"
          :disabled="topDisabled"
          data-testid="app-scroll-jump-top"
          @click="handleJumpTop"
        >
          <AppIcon name="chevrons_up" size="18px" />
        </button>
        <span class="app-scroll-jump__divider" aria-hidden="true" />
        <button
          type="button"
          class="app-scroll-jump__seg app-scroll-jump__seg--bottom"
          :title="bottomLabel"
          :aria-label="bottomLabel"
          :disabled="bottomDisabled"
          data-testid="app-scroll-jump-bottom"
          @click="handleJumpBottom"
        >
          <AppIcon name="chevrons_down" size="18px" />
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
/*
 * 几何合同（token 化）：
 * - 一律 position:fixed 贴视口右下空白（不 absolute 压内容）
 * - 胶囊高 = 40px（对齐 AppIconButton 热区）；段宽 36px；分隔 1px → 宽 73
 * - shell padding = --space-2xs（环与边框间隙）+ 半线宽；环线宽 2.5px
 * - 默认 inset：右 --space-md、底 --space-lg；z-index:4（内容之上、弹窗之下）
 * - wrapper pointer-events:none，仅胶囊本体可点
 */
.app-scroll-jump {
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

.app-scroll-jump--visible {
  pointer-events: auto;
  opacity: 1;
  transform: translateY(0);
}

@media (prefers-reduced-motion: reduce) {
  .app-scroll-jump {
    transition: none;
  }
}

.app-scroll-jump__shell {
  position: relative;
  display: inline-flex;
  box-sizing: border-box;
  /* 固定 footprint：胶囊 73×40 + 环间隙与半线宽；progress 不改此尺寸 */
  width: calc(73px + 2 * (var(--space-2xs) + 1.25px));
  height: calc(40px + 2 * (var(--space-2xs) + 1.25px));
  padding: calc(var(--space-2xs) + 1.25px);
  pointer-events: none;
}

.app-scroll-jump__ring {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  overflow: visible;
  pointer-events: none;
}

.app-scroll-jump__ring-track,
.app-scroll-jump__ring-progress {
  fill: none;
  stroke-width: 2.5;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.app-scroll-jump__ring-track {
  stroke: var(--border);
}

.app-scroll-jump__ring-progress {
  stroke: var(--accent);
  /* 禁止 dash 过渡：平滑滚动驱动弧；reduced-motion 直跳由 scroll behavior 保证 */
  transition: none;
}

.app-scroll-jump__capsule {
  display: inline-flex;
  box-sizing: border-box;
  align-items: stretch;
  width: 73px;
  height: 40px;
  overflow: hidden;
  pointer-events: auto;
  border: 1px solid var(--border);
  border-radius: var(--radius-full);
  background: var(--surface-raised);
  box-shadow: var(--shadow-popover-sm);
}

.app-scroll-jump__seg {
  display: inline-flex;
  justify-content: center;
  align-items: center;
  box-sizing: border-box;
  width: 36px;
  height: 100%;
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
  .app-scroll-jump__seg {
    transition: none;
  }
}

.app-scroll-jump__seg:hover:not(:disabled) {
  color: var(--accent-hover);
  background: color-mix(
    in srgb,
    var(--accent) calc(var(--state-hover-opacity) * 100%),
    transparent
  );
}

.app-scroll-jump__seg:active:not(:disabled) {
  color: var(--accent-hover);
  background: color-mix(
    in srgb,
    var(--accent) calc(var(--state-pressed-opacity) * 100%),
    transparent
  );
}

.app-scroll-jump__seg:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: -2px;
  z-index: 1;
}

.app-scroll-jump__seg:disabled {
  filter: var(--disabled-filter);
  cursor: not-allowed;
}

.app-scroll-jump__divider {
  flex: 0 0 auto;
  width: 1px;
  margin-block: var(--space-2xs);
  background: var(--border);
}
</style>

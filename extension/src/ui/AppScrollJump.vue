<script setup lang="ts">
/**
 * 长滚动面一键到顶/到底：右下角竖排悬浮胶囊（上置顶 / 下置底）。
 * 显隐 / 贴边禁用：目标容器 `@container scroll-state`。
 * 进度环：JS `resolveScrollProgress`（贴边阈值归 0/1；progress=0 不挂 path，防 round linecap 端帽圆点）。
 * 点击仍走 JS scrollTo；官网 WebsiteScrollJump 全量 JS 状态机。
 */
import { computed, onMounted, onUnmounted, ref, watch, type CSSProperties } from 'vue'

import {
  SCROLL_JUMP_RING_PATH_D,
  SCROLL_JUMP_RING_VIEWBOX
} from '@yiveno/design-tokens/scroll-jump-geometry'
import { t } from '@/infrastructure/i18n/t'
import { releaseFocusFromSubtree } from '@/ui/a11y-release-focus'
import {
  SCROLL_JUMP_RING_PATH_LENGTH,
  SCROLL_JUMP_SCROLLER_CLASS,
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
     * 组件须为该目标的 DOM 子孙（document → 在 html 下即可），以便 scroll-state 查询命中。
     * 视觉定位一律 fixed 贴视口右下空白，不压内容列。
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

const topLabel = computed(() => t('ui_scroll_to_top'))
const bottomLabel = computed(() => t('ui_scroll_to_bottom'))

const scrollProgress = ref(0)
/** 不可滚时 inert：opacity0 仍可 Tab 进按钮（幽灵焦点），须同步退出焦点序。 */
const jumpInert = ref(true)
const hostEl = ref<HTMLElement | null>(null)

const ringDashLength = computed(() =>
  resolveScrollProgressDashLength(scrollProgress.value, SCROLL_JUMP_RING_PATH_LENGTH)
)
const ringDasharray = computed(() => `${ringDashLength.value} ${SCROLL_JUMP_RING_PATH_LENGTH}`)

const hostStyle = computed((): CSSProperties => ({
  position: 'fixed',
  right: props.insetRight,
  bottom: props.insetBottom
}))

let markedScroller: HTMLElement | null = null
let unbindTarget: (() => void) | null = null
let resizeObserver: ResizeObserver | null = null
let progressRafId = 0

function unmarkScroller(): void {
  if (!markedScroller) {
    return
  }
  markedScroller.classList.remove(SCROLL_JUMP_SCROLLER_CLASS)
  markedScroller = null
}

/** 给目标挂 scroll-state 容器类（幂等；换 target 时卸旧挂新）。 */
function markScroller(target: AppScrollJumpTarget | null): void {
  unmarkScroller()
  if (target == null) {
    return
  }
  const el = target === 'document' ? document.documentElement : target
  el.classList.add(SCROLL_JUMP_SCROLLER_CLASS)
  markedScroller = el
}

function syncProgress(): void {
  const geometry = readAppScrollJumpGeometry(props.target)
  if (!geometry) {
    scrollProgress.value = 0
    setJumpInert(true)
    return
  }
  scrollProgress.value = resolveScrollProgress(geometry)
  setJumpInert(!resolveAppScrollJumpMetrics(geometry).canScroll)
}

/** 切 inert 前：若焦点在胶囊内，先移出（对齐 a11y-hidden-focus 契约）。 */
function setJumpInert(next: boolean): void {
  if (next && !jumpInert.value && hostEl.value) {
    releaseFocusFromSubtree(hostEl.value, null)
  }
  jumpInert.value = next
}

function scheduleSyncProgress(): void {
  if (progressRafId !== 0) {
    return
  }
  progressRafId = requestAnimationFrame(() => {
    progressRafId = 0
    syncProgress()
  })
}

function bindTargetListeners(target: AppScrollJumpTarget | null): () => void {
  if (target == null) {
    return () => undefined
  }
  if (target === 'document') {
    window.addEventListener('scroll', scheduleSyncProgress, { passive: true })
    window.addEventListener('resize', scheduleSyncProgress, { passive: true })
    return () => {
      window.removeEventListener('scroll', scheduleSyncProgress)
      window.removeEventListener('resize', scheduleSyncProgress)
    }
  }
  target.addEventListener('scroll', scheduleSyncProgress, { passive: true })
  return () => {
    target.removeEventListener('scroll', scheduleSyncProgress)
  }
}

function teardownProgressObservers(): void {
  unbindTarget?.()
  unbindTarget = null
  resizeObserver?.disconnect()
  resizeObserver = null
  if (progressRafId !== 0) {
    cancelAnimationFrame(progressRafId)
    progressRafId = 0
  }
}

function bindContentObservers(target: AppScrollJumpTarget): void {
  if (typeof ResizeObserver === 'undefined') {
    return
  }
  resizeObserver = new ResizeObserver(() => {
    scheduleSyncProgress()
  })
  if (target === 'document') {
    resizeObserver.observe(document.documentElement)
    if (document.body) {
      resizeObserver.observe(document.body)
    }
    return
  }
  resizeObserver.observe(target)
  for (const child of target.children) {
    if (child instanceof Element) {
      resizeObserver.observe(child)
    }
  }
}

function setupProgressObservers(target: AppScrollJumpTarget | null): void {
  teardownProgressObservers()
  unbindTarget = bindTargetListeners(target)
  if (target != null) {
    bindContentObservers(target)
  }
  syncProgress()
}

watch(
  () => props.target,
  target => {
    markScroller(target)
    setupProgressObservers(target)
  }
)

onMounted(() => {
  markScroller(props.target)
  setupProgressObservers(props.target)
})

onUnmounted(() => {
  unmarkScroller()
  teardownProgressObservers()
})

function handleJumpTop(): void {
  scrollAppJumpTargetToTop(props.target)
  emit('jumpTop')
  requestAnimationFrame(() => {
    syncProgress()
  })
}

function handleJumpBottom(): void {
  scrollAppJumpTargetToBottom(props.target)
  emit('jumpBottom')
  requestAnimationFrame(() => {
    syncProgress()
  })
}
</script>

<template>
  <!--
    常驻挂载：显隐 / 贴边禁用由 @container scroll-state 驱动（不可滚 → opacity0 + pointer-events none）。
    环 progress：JS 占比；0 不挂 path（round linecap 零弧长仍画端帽圆点）。
  -->
  <div
    ref="hostEl"
    class="scroll-jump app-scroll-jump"
    :style="hostStyle"
    :inert="jumpInert || undefined"
    data-testid="app-scroll-jump"
  >
    <div class="scroll-jump__shell" data-testid="app-scroll-jump-shell">
      <svg
        class="scroll-jump__ring"
        :viewBox="SCROLL_JUMP_RING_VIEWBOX"
        fill="none"
        aria-hidden="true"
        focusable="false"
        data-testid="app-scroll-jump-ring"
      >
        <path class="scroll-jump__ring-track" pathLength="100" :d="SCROLL_JUMP_RING_PATH_D" />
        <path
          v-if="ringDashLength > 0"
          class="scroll-jump__ring-progress"
          pathLength="100"
          :d="SCROLL_JUMP_RING_PATH_D"
          :stroke-dasharray="ringDasharray"
          stroke-dashoffset="0"
          data-testid="app-scroll-jump-ring-progress"
        />
      </svg>
      <div class="scroll-jump__capsule" role="group" :aria-label="t('ui_scroll_jump_group')">
        <button
          type="button"
          class="scroll-jump__seg scroll-jump__seg--top"
          :title="topLabel"
          :aria-label="topLabel"
          data-testid="app-scroll-jump-top"
          @click="handleJumpTop"
        >
          <AppIcon name="chevrons_up" size="18px" />
        </button>
        <span class="scroll-jump__divider" aria-hidden="true" />
        <button
          type="button"
          class="scroll-jump__seg scroll-jump__seg--bottom"
          :title="bottomLabel"
          :aria-label="bottomLabel"
          data-testid="app-scroll-jump-bottom"
          @click="handleJumpBottom"
        >
          <AppIcon name="chevrons_down" size="18px" />
        </button>
      </div>
    </div>
  </div>
</template>

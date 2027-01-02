<script setup lang="ts">
/**
 * 长滚动面一键到顶/到底：右下角竖排悬浮胶囊（上置顶 / 下置底）。
 * 显隐 / 贴边禁用：目标容器 `@container scroll-state`。
 * 进度环：JS `resolveScrollProgress`（贴边阈值归 0/1；progress=0 不挂 path，防 round linecap 端帽圆点）。
 * 点击仍走 JS scrollTo；官网 WebsiteScrollJump 全量 JS 状态机。
 */
import { computed, nextTick, onMounted, onUnmounted, ref, watch, type CSSProperties } from 'vue'

import {
  SCROLL_JUMP_RING_PATH_D,
  SCROLL_JUMP_RING_VIEWBOX
} from '@yiveno/design-tokens/scroll-jump-geometry'
import { t } from '@/infrastructure/i18n/t'
import { releaseFocusFromSubtree } from '@/ui/a11y-release-focus'
import {
  SCROLL_JUMP_RING_PATH_LENGTH,
  SCROLL_JUMP_SCROLLER_CLASS,
  isUserScrollAbortKey,
  readAppScrollJumpGeometry,
  resolveAppScrollJumpMetrics,
  resolveScrollProgress,
  resolveScrollProgressDashLength,
  runPaginatedJumpToBottom,
  scrollAppJumpTargetToTopSmooth,
  scrollAppJumpTargetToTrueBottom,
  scrollAppJumpTargetToTrueBottomSmooth,
  type AppScrollJumpTarget,
  type ScrollJumpBottomProgress
} from '@/ui/app-scroll-jump'
import AppIcon from '@/ui/icons/AppIcon.vue'
import { useAppToast } from '@/ui/use-app-toast'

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
    /** 分页/无限滚动列表是否仍有未加载页；为 true 时置底先循环续载再滚到真底部 */
    hasMore?: boolean
    /** 已加载条数（用于续载进度与停滞保护） */
    loadedCount?: number
    /** 总条数（已知正整数时显示 已加载/总数；未知/null 仅显示不定态） */
    totalCount?: number | null
    /** 外部既有 loadMore 通道是否正忙 */
    loadingMore?: boolean
    /** 外部既有 loadMore 通道最近一次错误文案 */
    loadMoreError?: string
    /** 列表上下文键（如 tab/查询切换）；变化时中止进行中的置底续载 */
    resetKey?: string | number | undefined
    /** 复用既有分页 loadMore 通道加载下一页 */
    loadMorePage?: (() => Promise<void> | void) | undefined
    /** 尾部直达回调：直接加载全集尾页窗口，替代全集顺序翻页 */
    jumpToTailPage?: (() => Promise<void> | void) | undefined
    /** 尾部窗口上方是否仍有未加载的前置页；为 true 时置顶优先回跳头部窗口 */
    hasPrev?: boolean
    /** 头部直达回调：从尾部窗口一键回到顶部首屏 */
    jumpToHeadPage?: (() => Promise<void> | void) | undefined
  }>(),
  {
    insetBottom: 'var(--space-lg)',
    insetRight: 'var(--space-md)',
    hasMore: false,
    hasPrev: false,
    totalCount: null,
    loadingMore: false,
    loadMoreError: ''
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
/** 分页置底续载进行中：置底按钮禁用（icon 不消失）+ 展示进度 tips。 */
const loadingToBottom = ref(false)
/** 尾部窗口回跳顶部进行中：置顶按钮禁用 + 展示进度 tips。 */
const loadingToTop = ref(false)

const toast = useAppToast()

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
let bottomLoadAbort: AbortController | null = null
let progressToastId: number | null = null
let unbindManualAbortListeners: (() => void) | null = null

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

function dismissProgressToast(): void {
  if (progressToastId !== null) {
    toast.dismiss(progressToastId)
    progressToastId = null
  }
}

function teardownManualAbortListeners(): void {
  unbindManualAbortListeners?.()
  unbindManualAbortListeners = null
}

/** 中止进行中的置底续载循环（用户手动滚动 / 切 tab / 换 target / 点置顶 / 卸载）。 */
function abortBottomLoad(): void {
  if (bottomLoadAbort) {
    bottomLoadAbort.abort()
    bottomLoadAbort = null
  }
  teardownManualAbortListeners()
  dismissProgressToast()
  loadingToBottom.value = false
  loadingToTop.value = false
}

function isEventInsideJumpHost(event: Event): boolean {
  return Boolean(
    hostEl.value && event.target instanceof Node && hostEl.value.contains(event.target)
  )
}

/** 续载期间监听用户主动滚动意图：滚轮、触摸、拖动滚动条/列表点击、方向/翻页键（点击胶囊本身不中止）。 */
function bindManualAbortListeners(target: AppScrollJumpTarget | null): void {
  teardownManualAbortListeners()
  if (target == null) {
    return
  }
  const scrollEventHost: EventTarget = target === 'document' ? window : target
  const onWheel = (): void => abortBottomLoad()
  const onTouchStart = (event: Event): void => {
    if (isEventInsideJumpHost(event)) {
      return
    }
    abortBottomLoad()
  }
  const onPointerDown = (event: Event): void => {
    if (isEventInsideJumpHost(event)) {
      return
    }
    abortBottomLoad()
  }
  const onKeyDown = (event: KeyboardEvent): void => {
    if (isUserScrollAbortKey(event.key)) {
      abortBottomLoad()
    }
  }
  scrollEventHost.addEventListener('wheel', onWheel, { passive: true })
  scrollEventHost.addEventListener('touchstart', onTouchStart, { passive: true })
  scrollEventHost.addEventListener('pointerdown', onPointerDown, { passive: true })
  window.addEventListener('keydown', onKeyDown)
  unbindManualAbortListeners = () => {
    scrollEventHost.removeEventListener('wheel', onWheel)
    scrollEventHost.removeEventListener('touchstart', onTouchStart)
    scrollEventHost.removeEventListener('pointerdown', onPointerDown)
    window.removeEventListener('keydown', onKeyDown)
  }
}

function waitForLoadingMoreIdle(signal: AbortSignal): Promise<void> {
  if (!props.loadingMore || signal.aborted) {
    return Promise.resolve()
  }
  return new Promise<void>(resolve => {
    let stopWatch: (() => void) | null = null
    const finish = () => {
      stopWatch?.()
      stopWatch = null
      signal.removeEventListener('abort', finish)
      resolve()
    }
    signal.addEventListener('abort', finish, { once: true })
    stopWatch = watch(
      () => props.loadingMore,
      busy => {
        if (!busy) {
          finish()
        }
      },
      { immediate: true }
    )
  })
}

function showBottomLoadProgressToast(progress: ScrollJumpBottomProgress): void {
  const message =
    progress.mode === 'counted'
      ? t('ui_scroll_to_bottom_progress_counted', [String(progress.loaded), String(progress.total)])
      : t('ui_scroll_to_bottom_progress_indeterminate')
  progressToastId = toast.progress(message)
}

watch(
  () => props.target,
  target => {
    abortBottomLoad()
    markScroller(target)
    setupProgressObservers(target)
  }
)

watch(
  () => props.resetKey,
  () => {
    abortBottomLoad()
  }
)

onMounted(() => {
  markScroller(props.target)
  setupProgressObservers(props.target)
})

onUnmounted(() => {
  abortBottomLoad()
  unmarkScroller()
  teardownProgressObservers()
})

async function waitForVirtualLayoutSettle(): Promise<void> {
  await nextTick()
  await new Promise<void>(resolve => {
    requestAnimationFrame(() => resolve())
  })
  await nextTick()
  await new Promise<void>(resolve => {
    requestAnimationFrame(() => resolve())
  })
  await nextTick()
}

async function handleJumpTop(): Promise<void> {
  if (loadingToTop.value) {
    return
  }
  abortBottomLoad()
  const controller = new AbortController()
  bottomLoadAbort = controller
  bindManualAbortListeners(props.target)
  const needsHeadJump = Boolean(props.hasPrev && props.jumpToHeadPage)
  if (needsHeadJump) {
    loadingToTop.value = true
    showBottomLoadProgressToast({ mode: 'indeterminate' })
  }
  try {
    if (needsHeadJump) {
      await props.jumpToHeadPage?.()
      if (controller.signal.aborted) {
        return
      }
      await waitForVirtualLayoutSettle()
      if (controller.signal.aborted) {
        return
      }
    }
    const reached = await scrollAppJumpTargetToTopSmooth(props.target, {
      signal: controller.signal,
      waitForLayout: waitForVirtualLayoutSettle
    })
    if (reached && !controller.signal.aborted) {
      emit('jumpTop')
    }
  } finally {
    if (bottomLoadAbort === controller) {
      bottomLoadAbort = null
      teardownManualAbortListeners()
      dismissProgressToast()
      loadingToTop.value = false
    }
    requestAnimationFrame(() => {
      syncProgress()
    })
  }
}

async function handleJumpBottom(): Promise<void> {
  if (loadingToBottom.value) {
    return
  }
  // 点置底中止进行中的置顶或前一次置底平滑段
  abortBottomLoad()
  if (props.hasMore && props.jumpToTailPage) {
    const controller = new AbortController()
    bottomLoadAbort = controller
    loadingToBottom.value = true
    bindManualAbortListeners(props.target)
    showBottomLoadProgressToast({ mode: 'indeterminate' })
    try {
      await props.jumpToTailPage()
      if (controller.signal.aborted) {
        return
      }
      const errorText = props.loadMoreError?.trim()
      if (errorText) {
        if (bottomLoadAbort === controller) {
          bottomLoadAbort = null
        }
        teardownManualAbortListeners()
        dismissProgressToast()
        loadingToBottom.value = false
        toast.error(errorText)
        await scrollAppJumpTargetToTrueBottom(props.target, {
          waitForLayout: waitForVirtualLayoutSettle
        })
        requestAnimationFrame(() => {
          syncProgress()
        })
        return
      }
      await waitForVirtualLayoutSettle()
      if (controller.signal.aborted) {
        return
      }
      const reached = await scrollAppJumpTargetToTrueBottomSmooth(props.target, {
        signal: controller.signal,
        waitForLayout: waitForVirtualLayoutSettle
      })
      if (bottomLoadAbort === controller) {
        bottomLoadAbort = null
      }
      teardownManualAbortListeners()
      dismissProgressToast()
      loadingToBottom.value = false
      if (!reached || controller.signal.aborted) {
        return
      }
      emit('jumpBottom')
      requestAnimationFrame(() => {
        syncProgress()
      })
    } catch {
      if (controller.signal.aborted) {
        return
      }
      if (bottomLoadAbort === controller) {
        bottomLoadAbort = null
      }
      teardownManualAbortListeners()
      dismissProgressToast()
      loadingToBottom.value = false
      toast.error(props.loadMoreError?.trim() || t('ui_scroll_to_bottom_load_failed'))
      await scrollAppJumpTargetToTrueBottom(props.target, {
        waitForLayout: waitForVirtualLayoutSettle
      })
      requestAnimationFrame(() => {
        syncProgress()
      })
    } finally {
      if (bottomLoadAbort === controller) {
        bottomLoadAbort = null
        teardownManualAbortListeners()
        dismissProgressToast()
        loadingToBottom.value = false
      }
    }
    return
  }
  if (!props.hasMore || !props.loadMorePage) {
    const controller = new AbortController()
    bottomLoadAbort = controller
    bindManualAbortListeners(props.target)
    try {
      const reached = await scrollAppJumpTargetToTrueBottomSmooth(props.target, {
        signal: controller.signal,
        waitForLayout: waitForVirtualLayoutSettle
      })
      if (reached && !controller.signal.aborted) {
        emit('jumpBottom')
      }
    } finally {
      if (bottomLoadAbort === controller) {
        bottomLoadAbort = null
        teardownManualAbortListeners()
      }
      requestAnimationFrame(() => {
        syncProgress()
      })
    }
    return
  }

  const controller = new AbortController()
  bottomLoadAbort = controller
  loadingToBottom.value = true
  bindManualAbortListeners(props.target)

  try {
    const outcome = await runPaginatedJumpToBottom({
      signal: controller.signal,
      hasMore: () => props.hasMore,
      isLoadingMore: () => props.loadingMore,
      waitForIdle: () => waitForLoadingMoreIdle(controller.signal),
      loadNextPage: () => props.loadMorePage?.(),
      getLoadedCount: () => props.loadedCount,
      getTotalCount: () => props.totalCount,
      getLoadError: () => props.loadMoreError,
      onProgress: showBottomLoadProgressToast
    })

    if (outcome === 'aborted' || controller.signal.aborted) {
      if (bottomLoadAbort === controller) {
        bottomLoadAbort = null
      }
      teardownManualAbortListeners()
      dismissProgressToast()
      loadingToBottom.value = false
      return
    }

    if (outcome === 'failed') {
      if (bottomLoadAbort === controller) {
        bottomLoadAbort = null
      }
      teardownManualAbortListeners()
      dismissProgressToast()
      loadingToBottom.value = false
      const errorText = props.loadMoreError?.trim() || t('ui_scroll_to_bottom_load_failed')
      toast.error(errorText)
      await scrollAppJumpTargetToTrueBottom(props.target, {
        waitForLayout: waitForVirtualLayoutSettle
      })
      requestAnimationFrame(() => {
        syncProgress()
      })
      return
    }

    await waitForVirtualLayoutSettle()
    if (controller.signal.aborted) {
      return
    }
    const reached = await scrollAppJumpTargetToTrueBottomSmooth(props.target, {
      signal: controller.signal,
      waitForLayout: waitForVirtualLayoutSettle
    })
    if (bottomLoadAbort === controller) {
      bottomLoadAbort = null
    }
    teardownManualAbortListeners()
    dismissProgressToast()
    loadingToBottom.value = false
    if (!reached || controller.signal.aborted) {
      return
    }
    emit('jumpBottom')
    requestAnimationFrame(() => {
      syncProgress()
    })
  } finally {
    if (bottomLoadAbort === controller) {
      bottomLoadAbort = null
      teardownManualAbortListeners()
      dismissProgressToast()
      loadingToBottom.value = false
    }
  }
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
          :disabled="loadingToTop"
          :aria-busy="loadingToTop ? 'true' : undefined"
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
          :disabled="loadingToBottom"
          :aria-busy="loadingToBottom ? 'true' : undefined"
          data-testid="app-scroll-jump-bottom"
          @click="handleJumpBottom"
        >
          <AppIcon name="chevrons_down" size="18px" />
        </button>
      </div>
    </div>
  </div>
</template>

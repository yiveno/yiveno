<script setup lang="ts">
/**
 * 长滚动面一键到顶/到底：右下角竖排悬浮胶囊（上置顶 / 下置底）。
 * 显隐 / 贴边禁用：目标容器 `@container scroll-state`；进度环：`animation-timeline` 命名轴。
 * 点击仍走 JS scrollTo；官网 WebsiteScrollJump 保持原 JS 量测不动。
 */
import { computed, onMounted, onUnmounted, watch, type CSSProperties } from 'vue'

import {
  SCROLL_JUMP_RING_PATH_D,
  SCROLL_JUMP_RING_VIEWBOX
} from '@yiveno/design-tokens/scroll-jump-geometry'
import { t } from '@/infrastructure/i18n/t'
import {
  SCROLL_JUMP_SCROLLER_CLASS,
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

const hostStyle = computed((): CSSProperties => ({
  position: 'fixed',
  right: props.insetRight,
  bottom: props.insetBottom
}))

let markedScroller: HTMLElement | null = null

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

watch(
  () => props.target,
  target => {
    markScroller(target)
  }
)

onMounted(() => {
  markScroller(props.target)
})

onUnmounted(() => {
  unmarkScroller()
})

function handleJumpTop(): void {
  scrollAppJumpTargetToTop(props.target)
  emit('jumpTop')
}

function handleJumpBottom(): void {
  scrollAppJumpTargetToBottom(props.target)
  emit('jumpBottom')
}
</script>

<template>
  <!--
    常驻挂载：显隐 / 贴边禁用由 @container scroll-state 驱动（不可滚 → opacity0 + pointer-events none）。
    环 progress 常挂；animation-timeline 在 0% 时 dashoffset 满隐，无 round linecap 端帽圆点。
  -->
  <div class="scroll-jump app-scroll-jump" :style="hostStyle" data-testid="app-scroll-jump">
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
          class="scroll-jump__ring-progress"
          pathLength="100"
          :d="SCROLL_JUMP_RING_PATH_D"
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

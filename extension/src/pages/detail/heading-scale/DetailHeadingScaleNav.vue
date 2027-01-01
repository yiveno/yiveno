<script setup lang="ts">
/**
 * 详情标题刻度导航：宽屏右侧 fixed 刻度轨；悬停单刻度左侧出标题；IO 高亮当前段。
 * 动效：刻度间距/加粗 / 标题淡入 / 平滑跳转 + 落点高亮；总开关关或 RM → 直达。
 * 零 CLS：不改阅读栏宽。窄屏 / 碎纸 / 回程 隐藏 + inert。无外边框。
 */
import { computed, nextTick, onMounted, onUnmounted, ref, watch, type CSSProperties } from 'vue'

import { t } from '@/infrastructure/i18n/t'
import { releaseFocusFromSubtree } from '@/ui/a11y-release-focus'
import { interfaceAnimationEnabled } from '@/ui/interface-animation'
import {
  HEADING_SCALE_INSET_BOTTOM_PX,
  HEADING_SCALE_MIN_WIDTH_PX,
  type HeadingScaleItem
} from '@/pages/detail/heading-scale/heading-scale'
import {
  HEADING_SCALE_LABEL_ENTER_MS,
  HEADING_SCALE_LABEL_LEAVE_MS,
  HEADING_SCALE_LANDING_CLASS,
  HEADING_SCALE_LANDING_FLASH_MS,
  HEADING_SCALE_TICK_HOVER_MS,
  easeOutCubic,
  resolveHeadingScaleScrollDurationMs,
  shouldAnimateHeadingScale
} from '@/pages/detail/heading-scale/heading-scale-motion'

defineOptions({ name: 'DetailHeadingScaleNav' })

const props = defineProps<{
  items: readonly HeadingScaleItem[]
  /** shredActive / deleteReturning → 同步隐藏 + inert */
  suppressed?: boolean
  /** 弹窗打开 → 收起悬停标题 / 热态 */
  collapseExpanded?: boolean
}>()

const hostEl = ref<HTMLElement | null>(null)
const hoveredIdx = ref<number | null>(null)
const activeIdx = ref(0)
const wideEnough = ref(
  typeof window !== 'undefined' ? window.innerWidth >= HEADING_SCALE_MIN_WIDTH_PX : true
)

const navInert = computed(
  () => Boolean(props.suppressed) || !wideEnough.value || props.items.length === 0
)

const navHidden = computed(() => navInert.value)

const motionEnabled = computed(() => shouldAnimateHeadingScale(interfaceAnimationEnabled()))

const ariaLabel = computed(() => t('detail_heading_scale_nav_aria'))

const hostStyle = computed((): CSSProperties => ({
  position: 'fixed',
  // 与 AppScrollJump 同右缘 inset；轨宽=scroll-jump shell，刻度居中对齐胶囊竖轴
  right: 'var(--space-md)',
  top: 'var(--space-xl)',
  bottom: `${HEADING_SCALE_INSET_BOTTOM_PX}px`,
  width: 'var(--scroll-jump-shell-width)',
  maxHeight: `calc(100vh - var(--space-xl) - ${HEADING_SCALE_INSET_BOTTOM_PX}px)`,
  zIndex: 'calc(var(--z-base) + 5)',
  ['--heading-scale-label-enter-ms' as string]: `${HEADING_SCALE_LABEL_ENTER_MS}ms`,
  ['--heading-scale-label-leave-ms' as string]: `${HEADING_SCALE_LABEL_LEAVE_MS}ms`,
  ['--heading-scale-tick-hover-ms' as string]: `${HEADING_SCALE_TICK_HOVER_MS}ms`
}))

let mediaQuery: MediaQueryList | null = null
let observer: IntersectionObserver | null = null
let lastActiveIdx = 0
let scrollRafId = 0
let landingFlashTimer: ReturnType<typeof setTimeout> | null = null
let landingFlashEl: HTMLElement | null = null

function clearHoverPreview(): void {
  hoveredIdx.value = null
}

function setNavInertFocusSafe(nextInert: boolean, prevInert: boolean): void {
  if (nextInert && !prevInert && hostEl.value) {
    releaseFocusFromSubtree(hostEl.value, null)
  }
}

watch(navInert, (next, prev) => {
  setNavInertFocusSafe(next, prev)
  if (next) {
    clearHoverPreview()
  }
})

watch(
  () => props.collapseExpanded,
  open => {
    if (open) {
      clearHoverPreview()
    }
  }
)

watch(
  () => props.items,
  () => {
    activeIdx.value = 0
    lastActiveIdx = 0
    clearHoverPreview()
    void nextTick(() => {
      bindObserver()
    })
  }
)

function onMediaChange(): void {
  wideEnough.value = window.innerWidth >= HEADING_SCALE_MIN_WIDTH_PX
}

function bindObserver(): void {
  observer?.disconnect()
  observer = null
  if (typeof IntersectionObserver === 'undefined' || props.items.length === 0) {
    return
  }
  const nodes: Element[] = []
  for (const item of props.items) {
    const el = document.querySelector(`[data-heading-idx="${item.idx}"]`)
    if (el) {
      nodes.push(el)
    }
  }
  if (nodes.length === 0) {
    return
  }
  observer = new IntersectionObserver(
    entries => {
      const visible = entries
        .filter(e => e.isIntersecting)
        .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)
      if (visible.length > 0) {
        const idxAttr = visible[0]?.target.getAttribute('data-heading-idx')
        const idx = idxAttr == null ? NaN : Number(idxAttr)
        if (Number.isFinite(idx)) {
          activeIdx.value = idx
          lastActiveIdx = idx
        }
        return
      }
      // 末段保持：无一相交时保留最后激活
      activeIdx.value = lastActiveIdx
    },
    {
      root: null,
      rootMargin: '-20% 0px -55% 0px',
      threshold: [0, 0.25, 0.5, 1]
    }
  )
  for (const node of nodes) {
    observer.observe(node)
  }
}

function cancelScrollAnimation(): void {
  if (scrollRafId !== 0) {
    cancelAnimationFrame(scrollRafId)
    scrollRafId = 0
  }
}

function clearLandingFlash(): void {
  if (landingFlashTimer != null) {
    clearTimeout(landingFlashTimer)
    landingFlashTimer = null
  }
  if (landingFlashEl) {
    landingFlashEl.classList.remove(HEADING_SCALE_LANDING_CLASS)
    landingFlashEl = null
  }
}

function flashLanding(el: HTMLElement): void {
  clearLandingFlash()
  landingFlashEl = el
  el.classList.add(HEADING_SCALE_LANDING_CLASS)
  landingFlashTimer = setTimeout(() => {
    el.classList.remove(HEADING_SCALE_LANDING_CLASS)
    if (landingFlashEl === el) {
      landingFlashEl = null
    }
    landingFlashTimer = null
  }, HEADING_SCALE_LANDING_FLASH_MS)
}

function animateScrollToElement(el: HTMLElement): Promise<void> {
  cancelScrollAnimation()
  const top = el.getBoundingClientRect().top
  const distance = top
  const duration = resolveHeadingScaleScrollDurationMs(distance)
  if (duration <= 0 || Math.abs(distance) < 1) {
    el.scrollIntoView({ behavior: 'auto', block: 'start' })
    return Promise.resolve()
  }

  const startY = window.scrollY
  const targetY = startY + distance
  const startTs = performance.now()

  return new Promise(resolve => {
    const step = (now: number) => {
      const progress = Math.min(1, (now - startTs) / duration)
      const y = startY + (targetY - startY) * easeOutCubic(progress)
      window.scrollTo({ top: y, behavior: 'auto' })
      if (progress < 1) {
        scrollRafId = requestAnimationFrame(step)
        return
      }
      scrollRafId = 0
      el.scrollIntoView({ behavior: 'auto', block: 'start' })
      resolve()
    }
    scrollRafId = requestAnimationFrame(step)
  })
}

async function jumpTo(idx: number): Promise<void> {
  const el = document.querySelector(`[data-heading-idx="${idx}"]`)
  if (!(el instanceof HTMLElement)) {
    return
  }
  activeIdx.value = idx
  lastActiveIdx = idx

  if (!motionEnabled.value) {
    cancelScrollAnimation()
    clearLandingFlash()
    el.scrollIntoView({ behavior: 'auto', block: 'start' })
    return
  }

  await animateScrollToElement(el)
  flashLanding(el)
}

function onTickEnter(idx: number): void {
  if (navInert.value || props.collapseExpanded) {
    return
  }
  hoveredIdx.value = idx
}

function onTickFocus(idx: number): void {
  if (navInert.value || props.collapseExpanded) {
    return
  }
  hoveredIdx.value = idx
}

function onTickBlur(idx: number): void {
  // 仅键盘失焦清预览；鼠标在刻度间移动靠轨 leave，避免间距闪缩
  if (hoveredIdx.value === idx) {
    hoveredIdx.value = null
  }
}

function onRailLeave(): void {
  clearHoverPreview()
}

onMounted(() => {
  mediaQuery = window.matchMedia(`(min-width: ${HEADING_SCALE_MIN_WIDTH_PX}px)`)
  wideEnough.value = mediaQuery.matches
  mediaQuery.addEventListener('change', onMediaChange)
  void nextTick(() => {
    bindObserver()
  })
})

onUnmounted(() => {
  mediaQuery?.removeEventListener('change', onMediaChange)
  observer?.disconnect()
  observer = null
  cancelScrollAnimation()
  clearLandingFlash()
})
</script>

<template>
  <nav
    v-if="items.length > 0"
    ref="hostEl"
    class="detail-heading-scale"
    :class="{
      'detail-heading-scale--hidden': navHidden,
      'detail-heading-scale--quiet': Boolean(collapseExpanded) && !navInert,
      'detail-heading-scale--motion-off': !motionEnabled
    }"
    :style="hostStyle"
    :aria-label="ariaLabel"
    :aria-hidden="navHidden ? 'true' : undefined"
    :inert="navInert || undefined"
    data-testid="detail-heading-scale"
    data-label-enter-ms="120"
    data-label-leave-ms="90"
    data-tick-hover-ms="150"
    data-scroll-max-ms="600"
    data-landing-flash-ms="800"
    @mouseleave="onRailLeave"
  >
    <div
      class="detail-heading-scale__rail"
      data-testid="detail-heading-scale-capsule"
      role="presentation"
    >
      <button
        v-for="item in items"
        :key="item.idx"
        type="button"
        class="detail-heading-scale__tick"
        :class="[
          `detail-heading-scale__tick--tier-${item.tickTier}`,
          {
            'detail-heading-scale__tick--active': activeIdx === item.idx,
            'detail-heading-scale__tick--preview': hoveredIdx === item.idx
          }
        ]"
        :aria-label="item.text"
        :aria-current="activeIdx === item.idx ? 'true' : undefined"
        @mouseenter="onTickEnter(item.idx)"
        @focus="onTickFocus(item.idx)"
        @blur="onTickBlur(item.idx)"
        @click="void jumpTo(item.idx)"
      >
        <span
          class="detail-heading-scale__tick-label"
          data-testid="detail-heading-scale-tick-label"
          aria-hidden="true"
          >{{ item.text }}</span
        >
        <span class="detail-heading-scale__tick-bar" aria-hidden="true" />
      </button>
    </div>
  </nav>
</template>

<style scoped>
.detail-heading-scale {
  display: flex;
  flex-direction: row;
  align-items: stretch;
  justify-content: flex-end;
  pointer-events: none;
}

.detail-heading-scale--hidden {
  visibility: hidden;
}

.detail-heading-scale__rail {
  pointer-events: auto;
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  gap: var(--space-2xs);
  box-sizing: border-box;
  width: 100%;
  padding: var(--space-xs) 0;

  /* 无外边框；透明底，避免胶囊描边 */
  border: 0;
  background: transparent;
  cursor: default;
}

.detail-heading-scale__tick {
  position: relative;
  display: flex;
  justify-content: center;
  align-items: center;
  width: 100%;
  min-height: 10px;
  margin-block: 0;
  padding: 0;
  border: 0;
  background: transparent;
  cursor: pointer;

  /* layout-transition 白名单：仅当前悬停刻度须真实拉开上下间距 */
  transition: margin-block var(--heading-scale-tick-hover-ms) var(--motion-easing-standard);
}

/* 仅当前悬停刻度拉开上下间距；其余间距不变 */
.detail-heading-scale__tick--preview {
  margin-block: var(--space-xs);
}

.detail-heading-scale__tick:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
  border-radius: 2px;
}

.detail-heading-scale__tick-label {
  position: absolute;
  right: calc(100% + var(--space-xs));
  z-index: var(--z-dropdown);
  box-sizing: border-box;
  max-width: min(280px, 40vw);
  padding: var(--space-2xs) var(--space-xs);
  border-radius: var(--radius-sm);
  background: var(--surface);
  color: var(--on-surface);
  font-size: var(--text-meta);
  line-height: var(--leading-snug, 1.35);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  pointer-events: none;
  opacity: 0;
  transform-origin: right center;
  transition: opacity var(--heading-scale-label-leave-ms) var(--motion-easing-standard);
}

.detail-heading-scale__tick--preview .detail-heading-scale__tick-label {
  opacity: 1;
  transition-duration: var(--heading-scale-label-enter-ms);
}

.detail-heading-scale--quiet .detail-heading-scale__tick-label {
  opacity: 0;
}

.detail-heading-scale__tick-bar {
  display: block;
  height: 2px;
  border-radius: 1px;
  background: var(--on-surface-muted);
  opacity: 0.55;

  /* layout-transition 白名单：悬停选中态须真实加粗 height（非 scale 冒充） */
  transition:
    height var(--heading-scale-tick-hover-ms) var(--motion-easing-standard),
    opacity var(--heading-scale-tick-hover-ms) var(--motion-easing-standard),
    background var(--heading-scale-tick-hover-ms) var(--motion-easing-standard);
}

.detail-heading-scale__tick--tier-0 .detail-heading-scale__tick-bar {
  width: 22px;
}

.detail-heading-scale__tick--tier-1 .detail-heading-scale__tick-bar {
  width: 14px;
}

.detail-heading-scale__tick--tier-2 .detail-heading-scale__tick-bar {
  width: 8px;
}

.detail-heading-scale__tick--active .detail-heading-scale__tick-bar {
  background: var(--accent);
  opacity: 1;
}

.detail-heading-scale__tick--preview .detail-heading-scale__tick-bar {
  height: 4px;
  background: var(--accent);
  opacity: 1;
}

.detail-heading-scale--motion-off .detail-heading-scale__tick,
.detail-heading-scale--motion-off .detail-heading-scale__tick-bar,
.detail-heading-scale--motion-off .detail-heading-scale__tick-label {
  transition: none;
}

@media (prefers-reduced-motion: reduce) {
  .detail-heading-scale__tick,
  .detail-heading-scale__tick-bar,
  .detail-heading-scale__tick-label {
    transition: none;
  }
}
</style>

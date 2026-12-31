<script setup lang="ts">
/**
 * 详情标题刻度导航：宽屏右侧 fixed 胶囊；悬停展开标题列表；IO 高亮当前段。
 * 动效：弹窗进出 / 刻度 hover / 平滑跳转 + 落点高亮；总开关关或 RM → 直显直达。
 * 零 CLS：不改阅读栏宽。窄屏 / 碎纸 / 回程 隐藏 + inert。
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
  HEADING_SCALE_HOVER_INTENT_MS,
  HEADING_SCALE_LANDING_CLASS,
  HEADING_SCALE_LANDING_FLASH_MS,
  HEADING_SCALE_PANEL_ENTER_MS,
  HEADING_SCALE_PANEL_LEAVE_MS,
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
  /** 弹窗打开 → 收起展开态 */
  collapseExpanded?: boolean
}>()

const hostEl = ref<HTMLElement | null>(null)
const expanded = ref(false)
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
  right: 'var(--space-md)',
  top: 'var(--space-xl)',
  bottom: `${HEADING_SCALE_INSET_BOTTOM_PX}px`,
  maxHeight: `calc(100vh - var(--space-xl) - ${HEADING_SCALE_INSET_BOTTOM_PX}px)`,
  zIndex: 'calc(var(--z-base) + 5)',
  // 契约/样式可读时长常量
  ['--heading-scale-panel-enter-ms' as string]: `${HEADING_SCALE_PANEL_ENTER_MS}ms`,
  ['--heading-scale-panel-leave-ms' as string]: `${HEADING_SCALE_PANEL_LEAVE_MS}ms`,
  ['--heading-scale-tick-hover-ms' as string]: `${HEADING_SCALE_TICK_HOVER_MS}ms`
}))

let mediaQuery: MediaQueryList | null = null
let observer: IntersectionObserver | null = null
let lastActiveIdx = 0
let hoverIntentTimer: ReturnType<typeof setTimeout> | null = null
let scrollRafId = 0
let landingFlashTimer: ReturnType<typeof setTimeout> | null = null
let landingFlashEl: HTMLElement | null = null

function clearHoverIntentTimer(): void {
  if (hoverIntentTimer != null) {
    clearTimeout(hoverIntentTimer)
    hoverIntentTimer = null
  }
}

function setNavInertFocusSafe(nextInert: boolean, prevInert: boolean): void {
  if (nextInert && !prevInert && hostEl.value) {
    releaseFocusFromSubtree(hostEl.value, null)
  }
}

function collapseExpandedNow(): void {
  clearHoverIntentTimer()
  expanded.value = false
}

watch(navInert, (next, prev) => {
  setNavInertFocusSafe(next, prev)
  if (next) {
    collapseExpandedNow()
  }
})

watch(
  () => props.collapseExpanded,
  open => {
    if (open) {
      collapseExpandedNow()
    }
  }
)

watch(
  () => props.items,
  () => {
    activeIdx.value = 0
    lastActiveIdx = 0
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
      // 校正亚像素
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
    // 直达分支：瞬时滚动、无落点高亮
    cancelScrollAnimation()
    clearLandingFlash()
    el.scrollIntoView({ behavior: 'auto', block: 'start' })
    return
  }

  await animateScrollToElement(el)
  flashLanding(el)
}

function onEnter(): void {
  if (navInert.value) {
    return
  }
  clearHoverIntentTimer()
  if (!motionEnabled.value) {
    expanded.value = true
    return
  }
  hoverIntentTimer = setTimeout(() => {
    hoverIntentTimer = null
    if (!navInert.value) {
      expanded.value = true
    }
  }, HEADING_SCALE_HOVER_INTENT_MS)
}

function onLeave(): void {
  // 移出弹窗与刻度整区才收起（宿主含两者，间隙已消）
  clearHoverIntentTimer()
  expanded.value = false
}

function onFocusIn(): void {
  // 键盘进区：无意图延迟，立即展开
  if (navInert.value) {
    return
  }
  clearHoverIntentTimer()
  expanded.value = true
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
  clearHoverIntentTimer()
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
      'detail-heading-scale--expanded': expanded && !navInert,
      'detail-heading-scale--motion-off': !motionEnabled
    }"
    :style="hostStyle"
    :aria-label="ariaLabel"
    :aria-hidden="navHidden ? 'true' : undefined"
    :inert="navInert || undefined"
    data-testid="detail-heading-scale"
    data-hover-intent-ms="80"
    data-panel-enter-ms="180"
    data-panel-leave-ms="120"
    data-tick-hover-ms="150"
    data-scroll-max-ms="600"
    data-landing-flash-ms="800"
    @mouseenter="onEnter"
    @mouseleave="onLeave"
    @focusin="onFocusIn"
  >
    <!-- 先 panel 后 capsule：flex-end 下胶囊贴右缘，列表在其左，间隙=0 -->
    <Transition name="detail-heading-scale-panel" :css="motionEnabled">
      <div
        v-if="expanded && !navInert"
        class="detail-heading-scale__panel"
        data-testid="detail-heading-scale-panel"
        role="list"
      >
        <button
          v-for="item in items"
          :key="'p-' + item.idx"
          type="button"
          class="detail-heading-scale__row"
          :class="{ 'detail-heading-scale__row--active': activeIdx === item.idx }"
          role="listitem"
          :aria-current="activeIdx === item.idx ? 'true' : undefined"
          @click="void jumpTo(item.idx)"
        >
          <span
            class="detail-heading-scale__row-tick"
            :class="`detail-heading-scale__row-tick--tier-${item.tickTier}`"
            aria-hidden="true"
          />
          <span class="detail-heading-scale__row-text">{{ item.text }}</span>
        </button>
      </div>
    </Transition>

    <div class="detail-heading-scale__capsule" data-testid="detail-heading-scale-capsule">
      <button
        v-for="item in items"
        :key="item.idx"
        type="button"
        class="detail-heading-scale__tick"
        :class="[
          `detail-heading-scale__tick--tier-${item.tickTier}`,
          { 'detail-heading-scale__tick--active': activeIdx === item.idx }
        ]"
        :title="item.text"
        :aria-label="item.text"
        :aria-current="activeIdx === item.idx ? 'true' : undefined"
        @click="void jumpTo(item.idx)"
      >
        <span class="detail-heading-scale__tick-bar" aria-hidden="true" />
      </button>
    </div>
  </nav>
</template>

<style scoped>
.detail-heading-scale {
  /* 弹窗与刻度相邻无间隙断区（gap=0） */
  display: flex;
  flex-direction: row;
  align-items: stretch;
  justify-content: flex-end;
  gap: 0;
  pointer-events: none;
}

.detail-heading-scale--hidden {
  visibility: hidden;
}

.detail-heading-scale__capsule,
.detail-heading-scale__panel {
  pointer-events: auto;
}

.detail-heading-scale__capsule {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: var(--space-2xs);
  box-sizing: border-box;
  padding: var(--space-xs);
  border: 1px solid var(--border);
  border-radius: var(--radius-full);
  background: color-mix(in srgb, var(--surface) 92%, transparent);
}

.detail-heading-scale__tick {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  width: 28px;
  height: 10px;
  padding: 0;
  border: 0;
  background: transparent;
  cursor: pointer;
}

.detail-heading-scale__tick:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
  border-radius: 2px;
}

.detail-heading-scale__tick-bar {
  position: relative;
  display: block;
  height: 2px;
  border-radius: 1px;
  background: var(--on-surface-muted);
  opacity: 0.55;
  transition:
    opacity var(--heading-scale-tick-hover-ms) var(--motion-easing-standard),
    background var(--heading-scale-tick-hover-ms) var(--motion-easing-standard);
}

/* 加长延伸段：几何常驻，仅 opacity 过渡（禁 hover 改 width/transform） */
.detail-heading-scale__tick-bar::after {
  position: absolute;
  top: 0;
  right: 100%;
  width: 35%;
  height: 100%;
  border-radius: inherit;
  background: inherit;
  content: '';
  opacity: 0;
  transition: opacity var(--heading-scale-tick-hover-ms) var(--motion-easing-standard);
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

.detail-heading-scale__tick--active .detail-heading-scale__tick-bar,
.detail-heading-scale__tick:hover .detail-heading-scale__tick-bar {
  background: var(--accent);
  opacity: 1;
}

.detail-heading-scale__tick--active .detail-heading-scale__tick-bar::after,
.detail-heading-scale__tick:hover .detail-heading-scale__tick-bar::after {
  opacity: 1;
}

.detail-heading-scale__panel {
  z-index: var(--z-dropdown);
  display: flex;
  flex-direction: column;
  gap: 2px;
  box-sizing: border-box;
  max-width: min(280px, 40vw);
  max-height: 100%;
  margin-right: 0;
  overflow: auto;
  padding: var(--space-2xs);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--surface);
  transform-origin: right center;
  scrollbar-gutter: stable;
}

/* 进入：opacity 0→1 + translateX(6px→0) + scale(.98→1)，180ms（token easing） */
.detail-heading-scale-panel-enter-active {
  transition:
    opacity var(--heading-scale-panel-enter-ms) var(--motion-easing-standard),
    transform var(--heading-scale-panel-enter-ms) var(--motion-easing-standard);
}

.detail-heading-scale-panel-leave-active {
  transition:
    opacity var(--heading-scale-panel-leave-ms) var(--motion-easing-standard),
    transform var(--heading-scale-panel-leave-ms) var(--motion-easing-standard);
}

.detail-heading-scale-panel-enter-from,
.detail-heading-scale-panel-leave-to {
  opacity: 0;
  transform: translateX(6px) scale(0.98);
}

.detail-heading-scale-panel-enter-to,
.detail-heading-scale-panel-leave-from {
  opacity: 1;
  transform: translateX(0) scale(1);
}

.detail-heading-scale__row {
  display: flex;
  gap: var(--space-2xs);
  align-items: center;
  width: 100%;
  min-width: 0;
  padding: var(--space-2xs) var(--space-xs);
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--on-surface);
  text-align: left;
  cursor: pointer;
}

.detail-heading-scale__row:hover,
.detail-heading-scale__row--active {
  background: var(--list-selection-fill, color-mix(in srgb, var(--accent) 12%, transparent));
}

.detail-heading-scale__row:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 1px;
}

.detail-heading-scale__row-tick {
  flex: 0 0 auto;
  height: 2px;
  border-radius: 1px;
  background: var(--on-surface-muted);
}

.detail-heading-scale__row-tick--tier-0 {
  width: 16px;
}

.detail-heading-scale__row-tick--tier-1 {
  width: 10px;
}

.detail-heading-scale__row-tick--tier-2 {
  width: 6px;
}

.detail-heading-scale__row--active .detail-heading-scale__row-tick {
  background: var(--accent);
}

.detail-heading-scale__row-text {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  font-size: var(--text-meta);
  line-height: var(--leading-snug, 1.35);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.detail-heading-scale--motion-off .detail-heading-scale__tick-bar {
  transition: none;
}

@media (prefers-reduced-motion: reduce) {
  .detail-heading-scale__tick-bar {
    transition: none;
  }
}
</style>

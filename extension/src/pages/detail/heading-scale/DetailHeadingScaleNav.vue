<script setup lang="ts">
/**
 * 详情标题刻度导航：宽屏右侧 fixed 胶囊；悬停展开标题列表；IO 高亮当前段。
 * 零 CLS：不改阅读栏宽。窄屏 / 碎纸 / 回程 隐藏 + inert。
 */
import { computed, nextTick, onMounted, onUnmounted, ref, watch, type CSSProperties } from 'vue'

import { t } from '@/infrastructure/i18n/t'
import { releaseFocusFromSubtree } from '@/ui/a11y-release-focus'
import {
  HEADING_SCALE_INSET_BOTTOM_PX,
  HEADING_SCALE_MIN_WIDTH_PX,
  type HeadingScaleItem
} from '@/pages/detail/heading-scale/heading-scale'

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

const ariaLabel = computed(() => t('detail_heading_scale_nav_aria'))

const hostStyle = computed((): CSSProperties => ({
  position: 'fixed',
  right: 'var(--space-md)',
  top: 'var(--space-xl)',
  bottom: `${HEADING_SCALE_INSET_BOTTOM_PX}px`,
  maxHeight: `calc(100vh - var(--space-xl) - ${HEADING_SCALE_INSET_BOTTOM_PX}px)`,
  zIndex: 'calc(var(--z-base) + 5)'
}))

let mediaQuery: MediaQueryList | null = null
let observer: IntersectionObserver | null = null
let lastActiveIdx = 0

function setNavInertFocusSafe(nextInert: boolean, prevInert: boolean): void {
  if (nextInert && !prevInert && hostEl.value) {
    releaseFocusFromSubtree(hostEl.value, null)
  }
}

watch(navInert, (next, prev) => {
  setNavInertFocusSafe(next, prev)
  if (next) {
    expanded.value = false
  }
})

watch(
  () => props.collapseExpanded,
  open => {
    if (open) {
      expanded.value = false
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

function jumpTo(idx: number): void {
  const el = document.querySelector(`[data-heading-idx="${idx}"]`)
  if (!(el instanceof HTMLElement)) {
    return
  }
  el.scrollIntoView({ behavior: 'smooth', block: 'start' })
  activeIdx.value = idx
  lastActiveIdx = idx
}

function onEnter(): void {
  if (!navInert.value) {
    expanded.value = true
  }
}

function onLeave(): void {
  expanded.value = false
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
})
</script>

<template>
  <nav
    v-if="items.length > 0"
    ref="hostEl"
    class="detail-heading-scale"
    :class="{
      'detail-heading-scale--hidden': navHidden,
      'detail-heading-scale--expanded': expanded && !navInert
    }"
    :style="hostStyle"
    :aria-label="ariaLabel"
    :aria-hidden="navHidden ? 'true' : undefined"
    :inert="navInert || undefined"
    data-testid="detail-heading-scale"
    @mouseenter="onEnter"
    @mouseleave="onLeave"
    @focusin="onEnter"
  >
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
        @click="jumpTo(item.idx)"
      >
        <span class="detail-heading-scale__tick-bar" aria-hidden="true" />
      </button>
    </div>

    <div
      v-show="expanded && !navInert"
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
        @click="jumpTo(item.idx)"
      >
        <span
          class="detail-heading-scale__row-tick"
          :class="`detail-heading-scale__row-tick--tier-${item.tickTier}`"
          aria-hidden="true"
        />
        <span class="detail-heading-scale__row-text">{{ item.text }}</span>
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
  gap: var(--space-xs);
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
  display: block;
  height: 2px;
  border-radius: 1px;
  background: var(--on-surface-muted);
  opacity: 0.55;
  transition:
    opacity var(--motion-duration-fast) var(--motion-easing-standard),
    background var(--motion-duration-fast) var(--motion-easing-standard);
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

.detail-heading-scale__panel {
  z-index: var(--z-dropdown);
  display: flex;
  flex-direction: column;
  gap: 2px;
  box-sizing: border-box;
  max-width: min(280px, 40vw);
  max-height: 100%;
  overflow: auto;
  padding: var(--space-2xs);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--surface);
  scrollbar-gutter: stable;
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

@media (prefers-reduced-motion: reduce) {
  .detail-heading-scale__tick-bar {
    transition: none;
  }
}
</style>

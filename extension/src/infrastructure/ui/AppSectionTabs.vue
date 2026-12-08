<script setup lang="ts">
/**
 * 页内分区 Tab（侧栏 / 窄屏顶栏 chips）；WAI-ARIA Tabs 模式。
 * 跨页导航用 AppPageHeader nav，不用本组件。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'

import { resolveAppSectionTabIndex } from '@/infrastructure/ui/app-section-tabs-keyboard'

defineOptions({ name: 'AppSectionTabs' })

const props = withDefaults(
  defineProps<{
    items: readonly AppSectionTabItem[]
    /** 当前选中分区 id */
    modelValue: string
    /** tablist 无障碍名称（经 t()） */
    ariaLabel: string
    /** 关联 tabpanel 的 DOM id */
    panelId: string
    /** tab 按钮 id 前缀（父组件 useId()，便于 tabpanel aria-labelledby） */
    idPrefix: string
    /** side=竖排；top=横排；responsive=宽屏竖排、≤640px 横排 */
    layout?: 'side' | 'top' | 'responsive'
  }>(),
  {
    layout: 'responsive'
  }
)

const emit = defineEmits<{
  'update:modelValue': [id: string]
}>()

/** Tab 项：id 与右侧面板切换值一致；label 由父组件经 t() 解析后传入。 */
export interface AppSectionTabItem {
  id: string
  label: string
  /** 组内首项可带分组小标题；非 tab，不进键盘序列。 */
  groupLabel?: string
}

/** 与 CSS `@media (width <= 640px)` 对齐；无 matchMedia 时按宽屏（vertical） */
const NARROW_VIEWPORT_MQ = '(width <= 640px)'
const isNarrowViewport = ref(false)
let narrowMediaQuery: MediaQueryList | null = null

function syncNarrowViewport(matches: boolean): void {
  isNarrowViewport.value = matches
}

function onNarrowMediaChange(event: MediaQueryListEvent): void {
  syncNarrowViewport(event.matches)
}

onMounted(() => {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    syncNarrowViewport(false)
    return
  }
  narrowMediaQuery = window.matchMedia(NARROW_VIEWPORT_MQ)
  syncNarrowViewport(narrowMediaQuery.matches)
  narrowMediaQuery.addEventListener('change', onNarrowMediaChange)
})

onBeforeUnmount(() => {
  narrowMediaQuery?.removeEventListener('change', onNarrowMediaChange)
  narrowMediaQuery = null
})

const tabOrientation = computed<'horizontal' | 'vertical'>(() => {
  if (props.layout === 'top') {
    return 'horizontal'
  }
  if (props.layout === 'side') {
    return 'vertical'
  }
  // responsive：窄屏横排，宽屏竖排；无 matchMedia 回退 vertical
  return isNarrowViewport.value ? 'horizontal' : 'vertical'
})

function tabButtonId(itemId: string): string {
  return `${props.idPrefix}-tab-${itemId}`
}

function selectTab(id: string): void {
  if (id === props.modelValue) {
    return
  }
  emit('update:modelValue', id)
}

/** 窄屏横排时把当前选中 Tab 滚入可视区。 */
function scrollActiveTabIntoView(): void {
  if (tabOrientation.value !== 'horizontal') {
    return
  }
  const active = document.getElementById(tabButtonId(props.modelValue))
  active?.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: 'smooth' })
}

watch(
  () => [props.modelValue, tabOrientation.value] as const,
  async () => {
    await nextTick()
    scrollActiveTabIntoView()
  }
)

/** 方向键 / Home / End 在 tab 间移动焦点与选中态。 */
function onTabKeyDown(event: KeyboardEvent, index: number): void {
  const nextIndex = resolveAppSectionTabIndex({
    key: event.key,
    currentIndex: index,
    lastIndex: props.items.length - 1
  })
  if (nextIndex === null) {
    return
  }

  event.preventDefault()
  const nextItem = props.items[nextIndex]
  if (!nextItem) {
    return
  }
  selectTab(nextItem.id)
  document.getElementById(tabButtonId(nextItem.id))?.focus()
}
</script>

<template>
  <div
    class="app-section-tabs"
    :class="{
      'app-section-tabs--side': layout === 'side',
      'app-section-tabs--top': layout === 'top',
      'app-section-tabs--responsive': layout === 'responsive'
    }"
    role="tablist"
    :aria-label="ariaLabel"
    :aria-orientation="tabOrientation"
  >
    <template v-for="(item, index) in items" :key="item.id">
      <!-- 竖排才渲染分组标题；横排（窄屏 / top）跳过，避免占位干扰横滚 -->
      <div
        v-if="item.groupLabel && tabOrientation === 'vertical'"
        class="app-section-tabs__group-label"
        aria-hidden="true"
      >
        {{ item.groupLabel }}
      </div>
      <button
        :id="tabButtonId(item.id)"
        type="button"
        role="tab"
        class="app-section-tabs__tab"
        :class="{ 'app-section-tabs__tab--active': modelValue === item.id }"
        :aria-selected="modelValue === item.id"
        :aria-controls="panelId"
        :tabindex="modelValue === item.id ? 0 : -1"
        @click="selectTab(item.id)"
        @keydown="onTabKeyDown($event, index)"
      >
        {{ item.label }}
      </button>
    </template>
  </div>
</template>

<style scoped>
.app-section-tabs {
  display: grid;

  /* 父列 stretch 时勿把 auto 行均分拉高（Settings 682px 列 → 每项曾 ~80px） */
  align-content: start;

  /* 侧栏分区列表：项间紧、轨道边距薄，避免 8 项被撑成「大按钮墙」 */
  gap: var(--space-2xs);
  padding: var(--space-2xs);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  background: var(--surface-raised);
}

.app-section-tabs--side,
.app-section-tabs--responsive {
  grid-auto-flow: row;
}

.app-section-tabs--top {
  grid-auto-columns: max-content;
  grid-auto-flow: column;
  overflow-x: auto;

  /* 末端内阴影：提示还可横滚（轻量，无硬编码色） */
  box-shadow: inset -18px 0 14px -14px color-mix(in srgb, var(--on-surface) 22%, transparent);
  scrollbar-width: thin;
}

.app-section-tabs__group-label {
  margin: var(--space-xs) 0 var(--space-2xs);
  padding: 0 var(--space-sm);
  font-size: var(--text-meta);
  font-weight: var(--font-weight-semibold);
  line-height: var(--leading-snug);
  letter-spacing: 0.02em;
  text-transform: uppercase;
  color: var(--on-surface-muted);
  pointer-events: none;
  user-select: none;
}

.app-section-tabs__group-label:first-child {
  margin-top: 0;
}

.app-section-tabs__tab {
  /* 触达 ≥40px；视觉仍跟正文行对齐 */
  min-height: 40px;
  margin: 0;
  padding: var(--space-xs) var(--space-sm);
  border: none;
  border-radius: var(--radius-sm);

  /* font 简写须在 longhand 之前，否则 inherit 会冲掉字号/字重/行高 */
  font: inherit;
  font-size: var(--text-body);
  font-weight: var(--font-weight-medium);
  line-height: var(--leading-snug);
  text-align: left;
  color: var(--on-surface-muted);
  background: transparent;
  cursor: pointer;
  transition:
    background-color var(--motion-duration-fast) var(--motion-easing-standard),
    color var(--motion-duration-fast) var(--motion-easing-standard);
}

.app-section-tabs--top .app-section-tabs__tab {
  text-align: center;
}

.app-section-tabs__tab:hover {
  background: color-mix(in srgb, var(--on-surface) 6%, transparent);
}

.app-section-tabs__tab:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.app-section-tabs__tab--active {
  font-weight: var(--font-weight-semibold);
  color: var(--on-surface);
  background: var(--surface-accent-soft);
}

.app-section-tabs__tab--active:hover {
  background: var(--surface-accent-soft);
}

@media (width <= 640px) {
  .app-section-tabs--responsive {
    grid-auto-columns: max-content;
    grid-auto-flow: column;
    overflow-x: auto;

    /* 末端内阴影：提示还可横滚（轻量，无硬编码色） */
    box-shadow: inset -18px 0 14px -14px color-mix(in srgb, var(--on-surface) 22%, transparent);
    scrollbar-width: thin;
  }

  .app-section-tabs--responsive .app-section-tabs__tab {
    text-align: center;
    white-space: nowrap;
  }
}
</style>

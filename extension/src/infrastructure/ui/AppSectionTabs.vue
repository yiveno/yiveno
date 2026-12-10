<script setup lang="ts">
/**
 * 页内分区 Tab（侧栏 / 窄屏顶栏 chips）；WAI-ARIA Tabs 模式。
 * 跨页导航用 AppPageHeader nav，不用本组件。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'

import { resolveAppSectionTabIndex } from '@/infrastructure/ui/app-section-tabs-keyboard'
import AppIcon from '@/infrastructure/ui/icons/AppIcon.vue'
import type { AppIconName } from '@/infrastructure/ui/icons/icon-paths'
import { resolveScrollBehavior } from '@/infrastructure/ui/prefers-reduced-motion'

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
    /**
     * 外观：card=带边框圆角抬升面（默认，Vault / Getting Started）；
     * plain=纯导航列无卡片壳（Settings 左栏）。
     */
    appearance?: 'card' | 'plain'
  }>(),
  {
    layout: 'responsive',
    appearance: 'card'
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
  /** 可选装饰图标（纯视觉；可达名仍为 label）。 */
  icon?: AppIconName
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

/** 竖排 18px / 窄屏横排 16px（仅图标尺寸硬编码，见任务约定）。 */
const iconSizePx = computed(() => (tabOrientation.value === 'horizontal' ? 16 : 18))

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
  active?.scrollIntoView({
    inline: 'nearest',
    block: 'nearest',
    behavior: resolveScrollBehavior('smooth')
  })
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
      'app-section-tabs--responsive': layout === 'responsive',
      'app-section-tabs--plain': appearance === 'plain',
      'app-section-tabs--card': appearance === 'card'
    }"
    role="tablist"
    :aria-label="ariaLabel"
    :aria-orientation="tabOrientation"
  >
    <!-- display:contents 包装：避开 vue2/vue3 v-for key 规则互斥，布局仍由子节点参与 grid -->
    <div v-for="(item, index) in items" :key="item.id" class="app-section-tabs__item">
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
        <AppIcon
          v-if="item.icon"
          class="app-section-tabs__icon"
          :name="item.icon"
          :size="iconSizePx"
        />
        <span class="app-section-tabs__label">{{ item.label }}</span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.app-section-tabs {
  display: grid;

  /* 父列 stretch 时勿把 auto 行均分拉高（Settings 682px 列 → 每项曾 ~80px） */
  align-content: start;

  /* 侧栏分区列表：项间紧；水平 padding 0 → 胶囊左缘与页标题同对齐轴（§6.3） */
  gap: var(--space-2xs);
  padding: var(--space-2xs) 0;
}

/* 默认卡片壳：Vault / Getting Started 等保持既有抬升面 */
.app-section-tabs--card {
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  background: var(--surface-raised);
}

/* 纯导航列：无边框无底色（Settings 左栏）；水平仍贴齐对齐轴 */
.app-section-tabs--plain {
  padding: 0;
  border: none;
  border-radius: 0;
  background: transparent;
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

.app-section-tabs__item {
  display: contents;
}

.app-section-tabs__group-label {
  /* 组前 ≥ 2× 行间 gap（gap=2xs=4 → 至少 xs=8）；首组归零 */
  margin: var(--space-sm) 0 var(--space-2xs);

  /*
   * 对齐轴（§6.3）：分组标题左缘 = 菜单图标左缘
   * （与 tab 水平内边距 --space-sm 同值；图标在 padding 之后）
   */
  padding: 0 var(--space-sm);
  font-size: var(--text-caption);
  font-weight: var(--font-weight-semibold);
  line-height: var(--leading-snug);
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--on-surface-muted);
  user-select: none;
  pointer-events: none;
}

/*
 * Settings 左栏 plain：压缩组距以一屏装下 13 项（§6.3）；
 * 仍用 medium + muted 与子项 body/semibold 拉开总类 vs 子类；宽 176 不变。
 */
.app-section-tabs--plain .app-section-tabs__group-label {
  margin: var(--space-sm) 0 var(--space-2xs);
  font-weight: var(--font-weight-medium);
  letter-spacing: 0.06em;
  color: var(--on-surface-muted);
}

/* contents 包装后 :first-child 相对 wrapper；改用首项选择器 */
.app-section-tabs__item:first-child .app-section-tabs__group-label {
  margin-top: 0;
}

.app-section-tabs__tab {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: var(--space-xs);

  /* 触达 ≥36px；垂直内边距压到 2xs，视觉更紧仍守热区 */
  min-height: 36px;
  margin: 0;
  padding: var(--space-2xs) var(--space-sm);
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

/* 导航 icon 常态 accent；标签字色仍跟 tab（批 V6） */
.app-section-tabs__icon {
  flex-shrink: 0;
  color: var(--accent);
}

.app-section-tabs__label {
  min-width: 0;
}

.app-section-tabs--top .app-section-tabs__tab {
  text-align: center;
}

/* hover：中性 chrome 浅底；与选中 accent-soft + 左缘条一眼可分（§6.3） */
.app-section-tabs__tab:hover {
  background: var(--surface-chrome);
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

/*
 * 选中竖条：独立伪元素，避开 border-radius 对 inset 阴影的弯钩裁切
 * （金库 card / 设置 plain 共用）
 */
.app-section-tabs__tab--active::before {
  position: absolute;
  top: var(--space-2xs);
  bottom: var(--space-2xs);
  left: 0;
  width: var(--space-2xs);
  border-radius: 0 var(--radius-xs) var(--radius-xs) 0;
  background: var(--accent);
  pointer-events: none;
  content: '';
}

.app-section-tabs__tab--active:hover {
  background: var(--surface-accent-soft);
}

.app-section-tabs__tab--active:focus-visible {
  outline-color: var(--accent);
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

  .app-section-tabs--responsive.app-section-tabs--plain {
    /* 窄屏横滚仍可无卡片壳；末端阴影保留提示 */
    padding: var(--space-2xs) 0;
  }

  .app-section-tabs--responsive .app-section-tabs__tab {
    text-align: center;
    white-space: nowrap;
  }
}

@media (prefers-reduced-motion: reduce) {
  .app-section-tabs__tab {
    transition: none;
  }
}
</style>

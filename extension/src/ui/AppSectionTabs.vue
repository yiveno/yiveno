<script setup lang="ts">
/**
 * 页内分区 Tab（侧栏 / 窄屏顶栏 chips）；WAI-ARIA Tabs 模式。
 * 跨页导航用 AppPageHeader nav，不用本组件。
 * 选中框：绝对定位指示层 transform 平移（竖排上下 / 横排左右）；减动效直落。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'

import { resolveAppSectionTabIndex } from '@/ui/app-section-tabs-keyboard'
import { resolveListSelectionAccentPillVars } from '@/ui/list-selection-accent-pill'
import AppOutlinedGroupLabel from '@/ui/AppOutlinedGroupLabel.vue'
import AppIcon from '@/ui/icons/AppIcon.vue'
import type { AppIconName } from '@/ui/icons/icon-paths'
import { resolveScrollBehavior } from '@/ui/prefers-reduced-motion'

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

const rootRef = ref<HTMLElement | null>(null)
const tabButtonRefs = ref<Array<HTMLButtonElement | null>>([])
/** 首帧量完几何后再开 transition，避免挂载时从 0 滑入 */
const indicatorReady = ref(false)
const indicatorStyle = ref<Record<string, string>>({
  width: '0px',
  height: '0px',
  transform: 'translate(0px, 0px)'
})

function setTabButtonRef(el: unknown, index: number): void {
  if (el instanceof HTMLButtonElement) {
    tabButtonRefs.value[index] = el
  } else if (el == null) {
    tabButtonRefs.value[index] = null
  }
}

const selectedIndex = computed(() =>
  Math.max(
    0,
    props.items.findIndex(item => item.id === props.modelValue)
  )
)

/** 按 groupLabel 切开的导航组（全局 index 供键盘 / 指示层对齐）。 */
type SectionTabGroup = {
  label?: string
  entries: Array<{ item: AppSectionTabItem; index: number }>
}

const tabGroups = computed((): SectionTabGroup[] => {
  const groups: SectionTabGroup[] = []
  for (let index = 0; index < props.items.length; index++) {
    const item = props.items[index]!
    if (item.groupLabel || groups.length === 0) {
      groups.push({
        ...(item.groupLabel ? { label: item.groupLabel } : {}),
        entries: [{ item, index }]
      })
    } else {
      groups[groups.length - 1]!.entries.push({ item, index })
    }
  }
  return groups
})

/**
 * Settings 左栏 plain + 竖排 + 有分组标题 → Material outlined 描边容器。
 * card / 横排保持扁平行（Vault 等不受影响）。
 */
const showOutlinedGroups = computed(
  () =>
    props.appearance === 'plain' &&
    tabOrientation.value === 'vertical' &&
    props.items.some(item => Boolean(item.groupLabel))
)

/**
 * plain 描边组：指示层左右贴内壁；末项/单项向下贴底。
 * 不上延进组顶 padding（嵌边标题区）：避免选中底色从标题字下透出/染色。
 * 不改 tab 内容盒。
 */
function resolveOutlinedIndicatorStyle(
  rootRect: DOMRect,
  button: HTMLButtonElement,
  group: Element
): Record<string, string> {
  const groupRect = group.getBoundingClientRect()
  const groupStyle = getComputedStyle(group)
  const borderLeft = Number.parseFloat(groupStyle.borderLeftWidth) || 0
  const borderRight = Number.parseFloat(groupStyle.borderRightWidth) || 0
  const borderBottom = Number.parseFloat(groupStyle.borderBottomWidth) || 0
  const tabs = [...group.querySelectorAll<HTMLButtonElement>('.app-section-tabs__tab')]
  const isLast = tabs[tabs.length - 1] === button
  const isOnly = tabs.length === 1
  const buttonRect = button.getBoundingClientRect()

  const innerLeft = groupRect.left + borderLeft
  const innerWidth = groupRect.width - borderLeft - borderRight
  const innerBottom = groupRect.bottom - borderBottom

  // 上界 = 内容盒顶（不进入标题区）；下界末项贴组底
  const top = buttonRect.top
  let bottom = buttonRect.bottom
  if (isLast || isOnly) {
    bottom = innerBottom
  }

  const radius = groupStyle.borderRadius.split(/\s+/)[0] || '0px'
  // 仅贴底时吃组底角；首项不上延故顶角直角（不进标题区）
  let borderRadius = '0'
  if (isLast || isOnly) {
    borderRadius = `0 0 ${radius} ${radius}`
  }

  return {
    width: `${Math.round(innerWidth)}px`,
    height: `${Math.round(bottom - top)}px`,
    transform: `translate(${Math.round(innerLeft - rootRect.left)}px, ${Math.round(top - rootRect.top)}px)`,
    borderRadius,
    ...resolveListSelectionAccentPillVars(top, buttonRect)
  }
}

/**
 * card 竖排（Vault 等）：指示层左右贴根内壁；短条仍相对内容盒。
 * 与 Settings 描边组同一套共享指示层视觉（list-selection.css）。
 */
function resolveCardTrackIndicatorStyle(
  root: HTMLElement,
  rootRect: DOMRect,
  button: HTMLButtonElement
): Record<string, string> {
  const rootStyle = getComputedStyle(root)
  const padLeft = Number.parseFloat(rootStyle.paddingLeft) || 0
  const padRight = Number.parseFloat(rootStyle.paddingRight) || 0
  const buttonRect = button.getBoundingClientRect()
  const innerLeft = rootRect.left + padLeft
  const innerWidth = rootRect.width - padLeft - padRight
  return {
    width: `${Math.round(innerWidth)}px`,
    height: `${Math.round(buttonRect.height)}px`,
    transform: `translate(${Math.round(innerLeft - rootRect.left)}px, ${Math.round(buttonRect.top - rootRect.top)}px)`,
    borderRadius: 'var(--list-selection-indicator-radius)',
    ...resolveListSelectionAccentPillVars(buttonRect.top, buttonRect)
  }
}

/** 按选中 tab 几何写指示框（相对 tablist 根；仅 transform/宽高/圆角，零重排）。 */
function syncIndicator(): void {
  const root = rootRef.value
  const button = tabButtonRefs.value[selectedIndex.value]
  if (!root || !button) {
    return
  }
  const rootRect = root.getBoundingClientRect()
  const group = showOutlinedGroups.value ? button.closest('.app-section-tabs__group') : null
  if (group) {
    indicatorStyle.value = resolveOutlinedIndicatorStyle(rootRect, button, group)
    return
  }
  // Vault 等 card 竖排：左右贴轨，与 Settings 共享选中标识
  if (props.appearance === 'card' && tabOrientation.value === 'vertical') {
    indicatorStyle.value = resolveCardTrackIndicatorStyle(root, rootRect, button)
    return
  }
  const buttonRect = button.getBoundingClientRect()
  // 横排等：指示层 = 内容盒；短条仍按内容盒居中
  indicatorStyle.value = {
    width: `${Math.round(buttonRect.width)}px`,
    height: `${Math.round(buttonRect.height)}px`,
    transform: `translate(${Math.round(buttonRect.left - rootRect.left)}px, ${Math.round(buttonRect.top - rootRect.top)}px)`,
    borderRadius: 'var(--list-selection-indicator-radius)',
    ...resolveListSelectionAccentPillVars(buttonRect.top, buttonRect)
  }
}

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
    syncIndicator()
  }
)

watch(
  () => props.items,
  async () => {
    await nextTick()
    syncIndicator()
  },
  { deep: true }
)

let resizeObserver: ResizeObserver | null = null

onMounted(async () => {
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    narrowMediaQuery = window.matchMedia(NARROW_VIEWPORT_MQ)
    syncNarrowViewport(narrowMediaQuery.matches)
    narrowMediaQuery.addEventListener('change', onNarrowMediaChange)
  } else {
    syncNarrowViewport(false)
  }

  await nextTick()
  syncIndicator()
  // 下一帧再开过渡，避免首帧 width 0→实宽动画
  requestAnimationFrame(() => {
    indicatorReady.value = true
  })
  if (typeof ResizeObserver === 'function' && rootRef.value) {
    resizeObserver = new ResizeObserver(() => {
      syncIndicator()
    })
    resizeObserver.observe(rootRef.value)
  }
})

onBeforeUnmount(() => {
  narrowMediaQuery?.removeEventListener('change', onNarrowMediaChange)
  narrowMediaQuery = null
  resizeObserver?.disconnect()
  resizeObserver = null
})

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
    ref="rootRef"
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
    <!-- 选中框：共享 list-selection 指示层；transform 平移；不进 tab 序列 -->
    <div
      class="app-section-tabs__indicator list-selection-indicator"
      :class="{ 'list-selection-indicator--ready': indicatorReady }"
      :style="indicatorStyle"
      aria-hidden="true"
    />
    <!-- Settings plain 竖排：描边分组容器；label 嵌上边框（同源 app-outlined-group） -->
    <template v-if="showOutlinedGroups">
      <div
        v-for="(group, groupIndex) in tabGroups"
        :key="group.label ?? `group-${groupIndex}`"
        class="app-section-tabs__group app-outlined-group"
      >
        <AppOutlinedGroupLabel v-if="group.label" tag="div" aria-hidden="true">
          {{ group.label }}
        </AppOutlinedGroupLabel>
        <button
          v-for="{ item, index } in group.entries"
          :id="tabButtonId(item.id)"
          :key="item.id"
          :ref="el => setTabButtonRef(el, index)"
          type="button"
          role="tab"
          class="app-section-tabs__tab list-selection-item"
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
    </template>
    <!-- card / 横排：扁平行；display:contents 包装避开 v-for key 互斥 -->
    <template v-else>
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
          :ref="el => setTabButtonRef(el, index)"
          type="button"
          role="tab"
          class="app-section-tabs__tab list-selection-item"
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
    </template>
  </div>
</template>

<style src="./app-outlined-group.css"></style>

<style scoped>
/* list-selection.css 经 styles/extension-ui.css 全局 @import；勿再用 style src */
.app-section-tabs {
  position: relative;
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

/* 纯导航列：无整轨卡片壳（Settings 左栏）；组间用描边容器分区 */
.app-section-tabs--plain {
  /* 组间距 token > 组内行距（2xs）；防相邻嵌边 label 互压 */
  gap: var(--app-outlined-group-gap);

  /* 首组 label 半高顶距：sticky + overflow 不裁 */
  padding: var(--app-outlined-group-label-overhang) 0 0;
  border: none;
  border-radius: 0;
  background: transparent;
}

/*
 * 组内布局：描边壳来自 .app-outlined-group。
 * 内容盒恒定（同高、上下 padding 相等）；贴边只走底色层（指示层 / tab::after）。
 * 顶 padding = 嵌边 label 清空气（不进 tab 盒）；底 0 → 末项底色可贴底。
 */
.app-section-tabs--plain .app-section-tabs__group {
  display: grid;
  gap: 0;
  padding: var(--space-sm) 0 0;
}

/* 组内 tab：直角内容盒；底色由 ::after / 指示层承担，禁止改 padding 拉高 */
.app-section-tabs--plain .app-section-tabs__group .app-section-tabs__tab {
  width: 100%;
  border-radius: 0;
  background: transparent;
}

/*
 * hover 底色层：绝对定位不占流；左右贴齐内容盒宽（指示层另扩满组宽）。
 * 禁上延进组顶 padding（标题区）；末项/单项仅底角 = 组 --radius-lg。
 */
.app-section-tabs--plain .app-section-tabs__group .app-section-tabs__tab::after {
  position: absolute;
  inset: 0;
  z-index: -1;
  pointer-events: none;
  content: '';
  transition: background-color var(--motion-duration-fast) var(--motion-easing-standard);
}

.app-section-tabs--plain .app-section-tabs__group .app-section-tabs__tab:hover {
  background: transparent;
}

.app-section-tabs--plain .app-section-tabs__group .app-section-tabs__tab:hover::after {
  background: var(--surface-chrome);
}

.app-section-tabs--plain .app-section-tabs__group .app-section-tabs__tab--active:hover::after {
  background: transparent;
}

/* 末项 / 单项：底色可贴组底；顶不进标题区 */
.app-section-tabs--plain .app-section-tabs__group .app-section-tabs__tab:last-of-type::after {
  border-end-start-radius: var(--radius-lg);
  border-end-end-radius: var(--radius-lg);
}

.app-section-tabs--plain .app-section-tabs__group .app-section-tabs__tab:only-of-type::after {
  border-radius: 0 0 var(--radius-lg) var(--radius-lg);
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
  /* 组前 ≥ 2× 行间 gap（gap=2xs=4 → 至少 xs=8）；首组归零；card 扁平行 */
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

/* plain 描边组：同源 label 再加导航组大写字距 */
.app-section-tabs--plain :deep(.app-outlined-group__label) {
  text-transform: uppercase;
  letter-spacing: 0.06em;
}

/* contents 包装后 :first-child 相对 wrapper；改用首项选择器（card 扁平行） */
.app-section-tabs__item:first-child .app-section-tabs__group-label {
  margin-top: 0;
}

/* 选中指示层：list-selection.css（.list-selection-indicator）；此处不重复底色/短条 */

.app-section-tabs__tab {
  position: relative;
  z-index: 1;
  display: inline-flex;
  align-items: center;
  gap: var(--space-xs);

  /* 行高/padding 只吃共享 token，禁止表面另写数值 */
  min-height: var(--list-selection-row-min-height);
  margin: 0;
  padding: var(--list-selection-row-pad-block) var(--list-selection-row-pad-inline);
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

/* hover：中性 chrome 浅底；与选中指示层一眼可分（§6.3） */
.app-section-tabs__tab:hover {
  background: var(--surface-chrome);
}

/* 焦点=选中：outline 由 .list-selection-item（list-selection.css）统一关掉 */

/* 选中仅改字重/字色；底与左缘条由共享指示层承担（滑动不跳位） */
.app-section-tabs__tab--active {
  font-weight: var(--font-weight-semibold);
  color: var(--on-surface);
  background: transparent;
}

.app-section-tabs--plain .app-section-tabs__group .app-section-tabs__tab--active:hover,
.app-section-tabs__tab--active:hover {
  background: transparent;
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

  .app-section-tabs--plain .app-section-tabs__group .app-section-tabs__tab::after {
    transition: none;
  }
}
</style>

<script setup lang="ts">
/**
 * 页内分区 Tab（侧栏 / 窄屏顶栏 chips）；WAI-ARIA Tabs 模式。
 * 跨页导航用 AppPageHeader nav，不用本组件。
 * 选中标识：共享指示层 + CSS anchor（贴选中行盒滑动）；禁 JS 量测。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'

import { resolveAppSectionTabIndex } from '@/ui/app-section-tabs-keyboard'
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
    /** 覆盖默认 tab icon 尺寸（Vault 侧栏类型 tab 固定 16px）。 */
    tabIconSizePx?: number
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

/** 按 groupLabel 切开的导航组（全局 index 供键盘对齐）。 */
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

/** 竖排 18px / 窄屏横排 16px；`tabIconSizePx` 可覆盖（Vault 类型 tab）。 */
const iconSizePx = computed(() => {
  if (props.tabIconSizePx != null) {
    return props.tabIconSizePx
  }
  return tabOrientation.value === 'horizontal' ? 16 : 18
})

/**
 * 本实例锚名（dashed-ident），避免同页多 tablist 抢同一 anchor-name。
 * 只写入 CSS 变量；定位几何仍全在 list-selection.css。
 */
const selectionAnchorVarStyle = computed(() => ({
  '--list-selection-anchor-name': `--list-selection-${props.idPrefix}`
}))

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

onMounted(() => {
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    narrowMediaQuery = window.matchMedia(NARROW_VIEWPORT_MQ)
    syncNarrowViewport(narrowMediaQuery.matches)
    narrowMediaQuery.addEventListener('change', onNarrowMediaChange)
  } else {
    syncNarrowViewport(false)
  }
})

onBeforeUnmount(() => {
  narrowMediaQuery?.removeEventListener('change', onNarrowMediaChange)
  narrowMediaQuery = null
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
    class="app-section-tabs"
    :class="{
      'app-section-tabs--side': layout === 'side',
      'app-section-tabs--top': layout === 'top',
      'app-section-tabs--responsive': layout === 'responsive',
      'app-section-tabs--plain': appearance === 'plain',
      'app-section-tabs--card': appearance === 'card'
    }"
    :style="selectionAnchorVarStyle"
    role="tablist"
    :aria-label="ariaLabel"
    :aria-orientation="tabOrientation"
  >
    <!-- 选中框：共享 list-selection 指示层；CSS anchor 贴选中行；不进 tab 序列 -->
    <div class="app-section-tabs__indicator list-selection-indicator" aria-hidden="true" />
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
          type="button"
          role="tab"
          class="app-section-tabs__tab list-selection-item"
          :class="{
            'app-section-tabs__tab--active': modelValue === item.id,
            'list-selection-item--selected': modelValue === item.id
          }"
          :aria-selected="modelValue === item.id"
          :aria-controls="panelId"
          :tabindex="modelValue === item.id ? 0 : -1"
          @click="selectTab(item.id)"
          @keydown="onTabKeyDown($event, index)"
        >
          <span v-if="item.icon" class="app-section-tabs__icon-slot list-selection-item__icon">
            <AppIcon class="app-section-tabs__icon" :name="item.icon" :size="iconSizePx" />
          </span>
          <!--
            字重 sizer：选中 semibold 与未选 medium 叠同格，行盒取 semibold 度量；
            避免字重切换改变 flex 交叉轴中心，导致 icon 相对文字光学下偏（零位移）。
          -->
          <span class="app-section-tabs__label">
            <span class="app-section-tabs__label-sizer" aria-hidden="true">{{ item.label }}</span>
            <span class="app-section-tabs__label-text">{{ item.label }}</span>
          </span>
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
          type="button"
          role="tab"
          class="app-section-tabs__tab list-selection-item"
          :class="{
            'app-section-tabs__tab--active': modelValue === item.id,
            'list-selection-item--selected': modelValue === item.id
          }"
          :aria-selected="modelValue === item.id"
          :aria-controls="panelId"
          :tabindex="modelValue === item.id ? 0 : -1"
          @click="selectTab(item.id)"
          @keydown="onTabKeyDown($event, index)"
        >
          <span v-if="item.icon" class="app-section-tabs__icon-slot list-selection-item__icon">
            <AppIcon class="app-section-tabs__icon" :name="item.icon" :size="iconSizePx" />
          </span>
          <span class="app-section-tabs__label">
            <span class="app-section-tabs__label-sizer" aria-hidden="true">{{ item.label }}</span>
            <span class="app-section-tabs__label-text">{{ item.label }}</span>
          </span>
        </button>
      </div>
    </template>
  </div>
</template>

<style src="./app-outlined-group.css"></style>

<style scoped>
/*
 * list-selection.css 经 styles/extension-ui.css 全局 @import；勿再用 style src。
 * 宿主可覆写：--app-section-tabs-font-size（Getting Started 缩到 meta）。
 */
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
  /* 组水平内距：选中底不贴边裁切；与嵌边 label 同轴算式共用 */
  --app-section-tabs-group-pad-inline: calc(var(--space-2xs) + var(--space-3xs));

  /*
   * §6.3：嵌边 label 文字左缘 = icon 左缘
   * = 组水平 pad + 行水平 pad（icon 在行 padding 之后）
   */
  --app-outlined-group-label-inset-inline: calc(
    var(--app-section-tabs-group-pad-inline) + var(--list-selection-row-pad-inline)
  );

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
 * 内容盒恒定；选中底在指示层（anchor 贴行盒），组壳不参与定位。
 */
.app-section-tabs--plain .app-section-tabs__group {
  display: grid;
  gap: 0;
  padding: var(--space-sm) var(--app-section-tabs-group-pad-inline)
    var(--app-section-tabs-group-pad-inline);
}

/* 组内 tab：宽贴组内壁；圆角跟行盒（指示层同 token，不写 plain/card 分支几何） */
.app-section-tabs--plain .app-section-tabs__group .app-section-tabs__tab {
  width: 100%;
}

.app-section-tabs--side,
.app-section-tabs--responsive {
  grid-auto-flow: row;
}

.app-section-tabs--top {
  grid-auto-columns: max-content;
  grid-auto-flow: column;
  overflow-x: auto;
  overscroll-behavior: contain;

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
   * （与 tab 水平内边距 --list-selection-row-pad-inline 同值；图标在 padding 之后）
   */
  padding: 0 var(--list-selection-row-pad-inline);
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
 * plain 描边组：同源 label 再加导航组大写字距。
 * 经 CSS 变量交给 app-outlined-group（禁 :deep 穿透子组件）。
 */
.app-section-tabs--plain {
  --app-outlined-group-label-text-transform: uppercase;
  --app-outlined-group-label-letter-spacing: 0.06em;
}

/* contents 包装后 :first-child 相对 wrapper；改用首项选择器（card 扁平行） */
.app-section-tabs__item:first-child .app-section-tabs__group-label {
  margin-top: 0;
}

.app-section-tabs__tab {
  position: relative;
  z-index: calc(var(--z-base) + 1);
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
  font-size: var(--app-section-tabs-font-size, var(--text-body));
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

/* 类型 / 导航 icon：未选灰、选中 accent；槽位固定 16px 宽（Vault tab）。 */
.app-section-tabs__icon-slot {
  display: inline-flex;
  flex-shrink: 0;
  justify-content: center;
  align-items: center;
  width: 16px;
}

.app-section-tabs__icon {
  color: var(--on-surface-muted);
}

.app-section-tabs__tab--active .app-section-tabs__icon,
.app-section-tabs__tab.list-selection-item--selected .app-section-tabs__icon {
  color: var(--accent);
}

/*
 * 标签双层同格：sizer 恒 semibold 锁宽高；可见层继承 tab 字重（medium↔semibold）。
 * 选中/未选/hover 切换零位移，icon 与文字光学中心不随字重漂移。
 */
.app-section-tabs__label {
  display: inline-grid;
  min-width: 0;
  justify-items: start;
}

.app-section-tabs__label-sizer,
.app-section-tabs__label-text {
  grid-area: 1 / 1;
  min-width: 0;
  max-width: 100%;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.app-section-tabs__label-sizer {
  font-weight: var(--font-weight-semibold);
  visibility: hidden;
  user-select: none;
  pointer-events: none;
}

.app-section-tabs__label-text {
  font-weight: inherit;
}

.app-section-tabs--top .app-section-tabs__tab {
  text-align: center;
}

/* hover：中性 chrome；选中行透明，底色只走指示层（不叠冲边） */
.app-section-tabs__tab:hover {
  background: var(--surface-chrome);
}

/* 焦点=选中：outline 由 .list-selection-item（list-selection.css）统一关掉 */

/* 选中字重/字色；底+短条由共享指示层（anchor）承担 */
.app-section-tabs__tab--active {
  font-weight: var(--font-weight-semibold);
  color: var(--on-surface);
}

.app-section-tabs__tab.list-selection-item--selected:hover,
.app-section-tabs__tab--active:hover {
  background: transparent;
}

@media (width <= 640px) {
  .app-section-tabs--responsive {
    grid-auto-columns: max-content;
    grid-auto-flow: column;
    overflow-x: auto;
    overscroll-behavior: contain;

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

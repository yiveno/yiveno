<script setup lang="ts">
import { computed, markRaw, nextTick, onMounted, onUnmounted, shallowRef, watch } from 'vue'

import type {
  BookmarkVaultIndex,
  BookmarkVaultVisibleRow
} from '@/core/memory/bookmark-vault-index'
import {
  buildBookmarkVaultNodeMap,
  collectAllFolderIdsFromIndex,
  collectDefaultExpandedFolderIdsFromIndex,
  flattenBookmarkVaultVisibleRows,
  isBookmarkVaultTreeFullyCollapsed,
  isBookmarkVaultTreeFullyExpanded
} from '@/core/memory/bookmark-vault-index'
import { extractDomainFromUrl } from '@/core/memory/payload'
import { flattenBookmarkVaultSearchVisibleRows } from '@/core/memory/bookmark-vault-tree-search'
import {
  buildBookmarkVaultRowMetrics,
  resolveBookmarkVaultVisibleSlice
} from '@/core/memory/bookmark-vault-virtual-list'
import { t } from '@/infrastructure/i18n/t'
import AppIconButton from '@/infrastructure/ui/AppIconButton.vue'
import AppIcon from '@/infrastructure/ui/icons/AppIcon.vue'
import {
  readBookmarkVaultTreeExpandedSession,
  schedulePersistBookmarkVaultTreeExpanded
} from '@/pages/vault/bookmark-vault-tree-expanded'
import { resolveBookmarkVaultTreeArrowKey } from '@/pages/vault/bookmark-vault-tree-keyboard'
import { buildBookmarkVaultRowMemoDeps } from '@/pages/vault/bookmark-vault-tree-row-memo'
import BookmarkVaultTreeRow from '@/pages/vault/BookmarkVaultTreeRow.vue'
import type { AutoExtractIndexEntry } from '@/pages/vault/vault-auto-extract-index'
import { resolveAutoExtractEntryForUrl } from '@/pages/vault/vault-auto-extract-index'
import VaultItemHoverDetailCard from '@/pages/vault/VaultItemHoverDetailCard.vue'
import {
  buildVaultHoverDetailFields,
  resolveBookmarkFolderPath,
  type VaultHoverDetailFields
} from '@/pages/vault/vault-item-hover-detail'
import { useVaultItemHoverDetail } from '@/pages/vault/use-vault-item-hover-detail'
import { createVaultVirtualScrollHandler } from '@/pages/vault/use-vault-virtual-scroll'

defineOptions({ name: 'BookmarkVaultTree' })

const props = withDefaults(
  defineProps<{
    index: BookmarkVaultIndex
    /** 全库搜索词；空=完整树 + 用户展开态 */
    query?: string
    /**
     * 外壳是否把树表面当作可见（保活宿主 v-show）。
     * 隐藏时须收起 Teleport 悬浮卡，否则切平铺/检索后卡片仍留在 body。
     */
    surfaceActive?: boolean
    /** 全量导入完成后才展示「未同步」 */
    showUnsyncedFlags?: boolean
    /** detail export 多选 id 集合 */
    selectedDetailExportIds?: Set<string>
    /** 为 true 时书签行进入 detail export 多选（点行切换） */
    showDetailExportSelection?: boolean
    /** 多选 revision，配合 v-memo 减少无关行重绘。 */
    detailExportSelectionRevision?: number
    /** 本 owner auto_extract URL 索引（徽标）。 */
    autoExtractIndex?: ReadonlyMap<string, AutoExtractIndexEntry>
    /** 搜索高亮词项；空则不高亮。 */
    highlightTerms?: readonly string[]
  }>(),
  {
    query: '',
    surfaceActive: true,
    highlightTerms: () => []
  }
)

const emit = defineEmits<{
  editNote: [
    payload: {
      memoryItemId: string
      title: string
      note: string
    }
  ]
  openBookmark: [
    payload: {
      url: string
      navigate: boolean
      memoryItemId?: string
    }
  ]
  toggleDetailExportSelection: [memoryItemId: string]
  /** 过滤后可见行数（含文件夹行）；父组件用于搜索无命中空态 */
  visibleRowCountChange: [count: number]
}>()

const VIRTUAL_OVERSCAN = 8

const expandedFolderIds = shallowRef<Set<string> | null>(null)
const scrollContainerRef = shallowRef<HTMLElement | null>(null)
const scrollTop = shallowRef(0)
const viewportHeight = shallowRef(480)
/** 树 roving tabindex 当前焦点行 chromeId；空则首行 tabindex=0。 */
const treeFocusChromeId = shallowRef<string | null>(null)

const nodeById = computed(() => buildBookmarkVaultNodeMap(props.index))

const activeSearchQuery = computed(() => props.query.trim())

const visibleRows = computed(() => {
  if (activeSearchQuery.value) {
    return flattenBookmarkVaultSearchVisibleRows(
      props.index,
      nodeById.value,
      activeSearchQuery.value
    )
  }
  return flattenBookmarkVaultVisibleRows(props.index, nodeById.value, expandedFolderIds.value)
})

watch(
  () => visibleRows.value.length,
  count => {
    emit('visibleRowCountChange', count)
  },
  { immediate: true }
)

const rowMetrics = computed(() => buildBookmarkVaultRowMetrics(visibleRows.value))

const visibleSlice = computed(() =>
  resolveBookmarkVaultVisibleSlice(
    rowMetrics.value,
    visibleRows.value.length,
    scrollTop.value,
    viewportHeight.value,
    VIRTUAL_OVERSCAN
  )
)

const renderedRows = computed(() =>
  visibleRows.value.slice(visibleSlice.value.start, visibleSlice.value.end)
)

let resizeObserver: ResizeObserver | null = null

onMounted(async () => {
  expandedFolderIds.value = await readBookmarkVaultTreeExpandedSession()

  const container = scrollContainerRef.value
  if (!container) {
    return
  }

  viewportHeight.value = container.clientHeight
  resizeObserver = new ResizeObserver(entries => {
    const entry = entries[0]
    if (entry) {
      viewportHeight.value = entry.contentRect.height
    }
  })
  resizeObserver.observe(container)
})

onUnmounted(() => {
  resizeObserver?.disconnect()
  resizeObserver = null
})

watch(
  () => props.index,
  rawIndex => {
    markRaw(rawIndex)
  },
  { immediate: true }
)

function isFolderExpanded(chromeId: string, depth: number): boolean {
  const expanded = expandedFolderIds.value
  if (expanded === null) {
    return depth < 1
  }
  return expanded.has(chromeId)
}

function toggleFolder(chromeId: string, depth: number): void {
  const node = nodeById.value.get(chromeId)
  if (!node || node.kind !== 'folder') {
    return
  }

  let next = expandedFolderIds.value
  if (next === null) {
    next = collectDefaultExpandedFolderIdsFromIndex(props.index, nodeById.value)
  }

  const currentlyExpanded = isFolderExpanded(chromeId, depth)
  if (currentlyExpanded) {
    next.delete(chromeId)
  } else {
    next.add(chromeId)
  }

  expandedFolderIds.value = new Set(next)
  schedulePersistBookmarkVaultTreeExpanded(expandedFolderIds.value)
}

function setFolderExpanded(chromeId: string, depth: number, expanded: boolean): void {
  const currentlyExpanded = isFolderExpanded(chromeId, depth)
  if (currentlyExpanded === expanded) {
    return
  }
  toggleFolder(chromeId, depth)
}

const allFolderIds = computed(() => collectAllFolderIdsFromIndex(props.index))

const defaultExpandedFolderIds = computed(() =>
  collectDefaultExpandedFolderIdsFromIndex(props.index, nodeById.value)
)

/** 全部已展开 → 展开钮 disabled；全部已收起 → 收起钮 disabled。 */
const expandAllDisabled = computed(() =>
  isBookmarkVaultTreeFullyExpanded(
    expandedFolderIds.value,
    allFolderIds.value,
    defaultExpandedFolderIds.value
  )
)

const collapseAllDisabled = computed(() =>
  isBookmarkVaultTreeFullyCollapsed(expandedFolderIds.value, allFolderIds.value)
)

/**
 * 一键全部展开：一次写入全量 folder id Set。
 * 可见行变多仍只经虚拟列表切片渲染，不挂全量 DOM。
 */
function expandAllFolders(): void {
  if (expandAllDisabled.value) {
    return
  }
  expandedFolderIds.value = new Set(allFolderIds.value)
  schedulePersistBookmarkVaultTreeExpanded(expandedFolderIds.value)
}

/** 一键全部收起：空 Set；不碰 detail export 选中与树焦点 id。 */
function collapseAllFolders(): void {
  if (collapseAllDisabled.value) {
    return
  }
  expandedFolderIds.value = new Set()
  schedulePersistBookmarkVaultTreeExpanded(expandedFolderIds.value)
}

function treeRowTabIndex(chromeId: string): 0 | -1 {
  const focused = treeFocusChromeId.value
  if (focused === null) {
    const first = visibleRows.value[0]
    return first && first.chromeId === chromeId ? 0 : -1
  }
  return focused === chromeId ? 0 : -1
}

function onTreeRowFocus(chromeId: string): void {
  treeFocusChromeId.value = chromeId
}

async function focusTreeRow(chromeId: string): Promise<void> {
  treeFocusChromeId.value = chromeId
  const index = visibleRows.value.findIndex(row => row.chromeId === chromeId)
  if (index >= 0) {
    const metrics = rowMetrics.value
    const top = metrics.offsets[index] ?? 0
    const container = scrollContainerRef.value
    if (container) {
      const rowBottom = top + (metrics.heights[index] ?? 0)
      if (top < container.scrollTop) {
        container.scrollTop = top
      } else if (rowBottom > container.scrollTop + container.clientHeight) {
        container.scrollTop = Math.max(0, rowBottom - container.clientHeight)
      }
    }
  }
  await nextTick()
  const escape =
    typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
      ? CSS.escape(chromeId)
      : chromeId.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
  const el = scrollContainerRef.value?.querySelector<HTMLElement>(
    `[role="treeitem"][data-tree-chrome-id="${escape}"]`
  )
  el?.focus()
}

function onTreeKeydown(event: KeyboardEvent): void {
  if (
    event.key !== 'ArrowDown' &&
    event.key !== 'ArrowUp' &&
    event.key !== 'ArrowRight' &&
    event.key !== 'ArrowLeft'
  ) {
    return
  }
  const action = resolveBookmarkVaultTreeArrowKey({
    key: event.key,
    focusedChromeId: treeFocusChromeId.value,
    rows: visibleRows.value
  })
  if (action.type === 'none') {
    return
  }
  event.preventDefault()
  event.stopPropagation()
  if (action.type === 'focus') {
    void focusTreeRow(action.chromeId)
    return
  }
  if (action.type === 'expand') {
    setFolderExpanded(action.chromeId, action.depth, true)
    return
  }
  if (action.type === 'collapse') {
    setFolderExpanded(action.chromeId, action.depth, false)
  }
}

watch(
  () => visibleRows.value.map(row => row.chromeId).join('\0'),
  () => {
    const focused = treeFocusChromeId.value
    if (focused && !visibleRows.value.some(row => row.chromeId === focused)) {
      treeFocusChromeId.value = visibleRows.value[0]?.chromeId ?? null
    }
  }
)

const handleScroll = createVaultVirtualScrollHandler(scrollTop)

const {
  hoverVisible,
  hoverActiveCardId,
  hoverFields,
  hoverPlacement,
  onCardPointerEnter,
  onCardPointerLeave,
  onCardFocusIn,
  onCardFocusOut,
  dismissHover
} = useVaultItemHoverDetail({
  isDisabled: () => props.showDetailExportSelection === true
})

watch(
  () => props.showDetailExportSelection === true,
  active => {
    if (active) {
      dismissHover()
    }
  }
)

watch(
  () => props.surfaceActive,
  active => {
    if (!active) {
      dismissHover()
    }
  }
)

function bookmarkExtractHref(row: (typeof renderedRows.value)[number]): string | null {
  if (row.kind !== 'bookmark' || !props.autoExtractIndex) {
    return null
  }
  return resolveAutoExtractEntryForUrl(props.autoExtractIndex, row.url)?.href ?? null
}

function buildHoverFieldsForBookmarkRow(
  row: BookmarkVaultVisibleRow
): VaultHoverDetailFields | null {
  if (row.kind !== 'bookmark') {
    return null
  }
  let domain: string | null = null
  if (row.url) {
    try {
      domain = extractDomainFromUrl(row.url)
    } catch {
      domain = null
    }
  }
  const folderPath = resolveBookmarkFolderPath(
    nodeById.value,
    row.chromeId,
    t('vault_folder_unnamed')
  )
  return buildVaultHoverDetailFields({
    kind: 'bookmark',
    title: row.title,
    note: row.note ?? null,
    url: row.url ?? null,
    domain,
    folderPath,
    savedAtIso: row.savedAt ?? null,
    updatedAtIso: null,
    chromeOnly: !row.memoryItemId
  })
}

const highlightTermsMemoKey = computed(() => (props.highlightTerms ?? []).join('\0'))

function bookmarkRowMemoDeps(row: (typeof renderedRows.value)[number]): unknown[] {
  const exportSelected =
    row.kind === 'bookmark' && row.memoryItemId
      ? props.selectedDetailExportIds?.has(row.memoryItemId) === true
      : false
  return buildBookmarkVaultRowMemoDeps(row, {
    showDetailExportSelection: props.showDetailExportSelection === true,
    detailExportSelectionRevision: props.detailExportSelectionRevision ?? 0,
    exportSelected,
    showUnsyncedFlags: props.showUnsyncedFlags === true,
    extractedHref: bookmarkExtractHref(row),
    hoverFocusActive: hoverActiveCardId.value === row.chromeId,
    highlightTermsKey: highlightTermsMemoKey.value,
    treeTabIndex: treeRowTabIndex(row.chromeId)
  })
}
</script>

<template>
  <div class="bookmark-tree">
    <div
      class="bookmark-tree-toolbar"
      role="toolbar"
      :aria-label="t('vault_bookmark_tree_toolbar_aria')"
    >
      <AppIconButton
        type="button"
        :title="t('vault_bookmark_tree_expand_all_aria')"
        :aria-label="t('vault_bookmark_tree_expand_all_aria')"
        :disabled="expandAllDisabled"
        data-testid="bookmark-tree-expand-all"
        @mousedown.prevent
        @click="expandAllFolders"
      >
        <AppIcon name="unfold_vertical" size="20px" />
      </AppIconButton>
      <AppIconButton
        type="button"
        :title="t('vault_bookmark_tree_collapse_all_aria')"
        :aria-label="t('vault_bookmark_tree_collapse_all_aria')"
        :disabled="collapseAllDisabled"
        data-testid="bookmark-tree-collapse-all"
        @mousedown.prevent
        @click="collapseAllFolders"
      >
        <AppIcon name="fold_vertical" size="20px" />
      </AppIconButton>
    </div>
    <div
      ref="scrollContainerRef"
      class="bookmark-tree-scroll"
      :class="{ 'bookmark-tree-scroll--hover-focus': hoverVisible }"
      role="tree"
      :aria-label="t('vault_bookmark_tree_aria')"
      @scroll="handleScroll"
      @keydown="onTreeKeydown"
    >
      <div class="bookmark-tree-spacer" :style="{ height: `${rowMetrics.totalHeight}px` }">
        <div
          class="bookmark-tree-window"
          :style="{ transform: `translateY(${visibleSlice.paddingTop}px)` }"
        >
          <BookmarkVaultTreeRow
            v-for="row in renderedRows"
            :key="`${row.kind}-${row.chromeId}`"
            v-memo="bookmarkRowMemoDeps(row)"
            :row="row"
            :show-unsynced-flags="showUnsyncedFlags"
            :show-detail-export-selection="showDetailExportSelection === true"
            :detail-export-selected="
              row.kind === 'bookmark' && row.memoryItemId
                ? selectedDetailExportIds?.has(row.memoryItemId) === true
                : false
            "
            :detail-export-selection-disabled="row.kind === 'bookmark' && !row.memoryItemId"
            :extracted-detail-href="bookmarkExtractHref(row)"
            :hover-detail-fields="buildHoverFieldsForBookmarkRow(row)"
            :hover-focus-active="hoverActiveCardId === row.chromeId"
            :highlight-terms="highlightTerms"
            :tree-tab-index="treeRowTabIndex(row.chromeId)"
            :data-tree-chrome-id="row.chromeId"
            @toggle-folder="toggleFolder"
            @edit-note="$emit('editNote', $event)"
            @open-bookmark="$emit('openBookmark', $event)"
            @toggle-detail-export-selection="$emit('toggleDetailExportSelection', $event)"
            @hover-enter="onCardPointerEnter($event.cardId, $event.anchorEl, $event.fields)"
            @hover-leave="onCardPointerLeave"
            @hover-focus-in="onCardFocusIn($event.cardId, $event.anchorEl, $event.fields)"
            @hover-focus-out="onCardFocusOut($event.cardId, $event.relatedTarget, $event.cardRoot)"
            @tree-focus="onTreeRowFocus"
          />
        </div>
      </div>
      <VaultItemHoverDetailCard
        :visible="hoverVisible"
        :fields="hoverFields"
        :placement="hoverPlacement"
        :highlight-terms="highlightTerms"
      />
    </div>
  </div>
</template>

<style scoped>
.bookmark-tree {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
}

.bookmark-tree-toolbar {
  display: flex;
  flex-shrink: 0;
  justify-content: flex-end;
  align-items: center;
  gap: var(--space-2xs);
  padding: 0 var(--space-2xs) var(--space-2xs);
}

.bookmark-tree-scroll {
  --vault-list-row-gap: var(--space-xs);

  flex: 1;
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
  /* P1：整树节点文本禁选；查找输入在页头工具栏，不在本容器内 */
  user-select: none;
}

/* 悬浮详情可见：其余行降对比；换卡时父级类保持，不闪 */
.bookmark-tree-scroll--hover-focus .tree-row:not(.tree-row--hover-active) {
  opacity: 0.82;
  transition: opacity var(--motion-duration-short) var(--motion-easing-standard);
}

.bookmark-tree-scroll--hover-focus .tree-row--hover-active {
  opacity: 1;
  transition: opacity var(--motion-duration-short) var(--motion-easing-standard);
}

@media (prefers-reduced-motion: reduce) {
  .bookmark-tree-scroll--hover-focus .tree-row:not(.tree-row--hover-active),
  .bookmark-tree-scroll--hover-focus .tree-row--hover-active {
    transition: none;
  }
}

.bookmark-tree-spacer {
  position: relative;
  width: 100%;
}

.bookmark-tree-window {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
}
</style>

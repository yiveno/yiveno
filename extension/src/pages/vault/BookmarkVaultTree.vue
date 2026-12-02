<script setup lang="ts">
import { computed, markRaw, onMounted, onUnmounted, shallowRef, watch } from 'vue'

import type { BookmarkVaultIndex } from '@/core/memory/bookmark-vault-index'
import {
  buildBookmarkVaultNodeMap,
  collectDefaultExpandedFolderIdsFromIndex,
  flattenBookmarkVaultVisibleRows
} from '@/core/memory/bookmark-vault-index'
import { flattenBookmarkVaultSearchVisibleRows } from '@/core/memory/bookmark-vault-tree-search'
import {
  buildBookmarkVaultRowMetrics,
  resolveBookmarkVaultVisibleSlice
} from '@/core/memory/bookmark-vault-virtual-list'
import {
  readBookmarkVaultTreeExpandedSession,
  schedulePersistBookmarkVaultTreeExpanded
} from '@/pages/vault/bookmark-vault-tree-expanded'
import { buildBookmarkVaultRowMemoDeps } from '@/pages/vault/bookmark-vault-tree-row-memo'
import BookmarkVaultTreeRow from '@/pages/vault/BookmarkVaultTreeRow.vue'
import type { AutoExtractIndexEntry } from '@/pages/vault/vault-auto-extract-index'
import { resolveAutoExtractEntryForUrl } from '@/pages/vault/vault-auto-extract-index'
import { createVaultVirtualScrollHandler } from '@/pages/vault/use-vault-virtual-scroll'

defineOptions({ name: 'BookmarkVaultTree' })

const props = withDefaults(
  defineProps<{
    index: BookmarkVaultIndex
    /** 全库搜索词；空=完整树 + 用户展开态 */
    query?: string
    /** 全量导入完成后才展示「未同步」 */
    showUnsyncedFlags?: boolean
    /** detail export 多选 id 集合 */
    selectedDetailExportIds?: Set<string>
    /** 为 true 时书签行进入 detail export 多选（点行切换） */
    showDetailExportSelection?: boolean
    /** 多选 revision，配合 v-memo 减少无关行重绘。 */
    detailExportSelectionRevision?: number
    /** 正在删除的 MemoryItem id */
    deletingId?: string | null | undefined
    /** 本 owner auto_extract URL 索引（徽标）。 */
    autoExtractIndex?: ReadonlyMap<string, AutoExtractIndexEntry>
  }>(),
  {
    query: ''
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
  deleteBookmark: [memoryItemId: string]
  /** 过滤后可见行数（含文件夹行）；父组件用于搜索无命中空态 */
  visibleRowCountChange: [count: number]
}>()

const VIRTUAL_OVERSCAN = 8

const expandedFolderIds = shallowRef<Set<string> | null>(null)
const scrollContainerRef = shallowRef<HTMLElement | null>(null)
const scrollTop = shallowRef(0)
const viewportHeight = shallowRef(480)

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

const handleScroll = createVaultVirtualScrollHandler(scrollTop)

function bookmarkExtractHref(row: (typeof renderedRows.value)[number]): string | null {
  if (row.kind !== 'bookmark' || !props.autoExtractIndex) {
    return null
  }
  return resolveAutoExtractEntryForUrl(props.autoExtractIndex, row.url)?.href ?? null
}

function bookmarkRowMemoDeps(row: (typeof renderedRows.value)[number]): unknown[] {
  const exportSelected =
    row.kind === 'bookmark' && row.memoryItemId
      ? props.selectedDetailExportIds?.has(row.memoryItemId) === true
      : false
  return buildBookmarkVaultRowMemoDeps(row, {
    showDetailExportSelection: props.showDetailExportSelection === true,
    detailExportSelectionRevision: props.detailExportSelectionRevision ?? 0,
    exportSelected,
    deletingId: props.deletingId ?? null,
    showUnsyncedFlags: props.showUnsyncedFlags === true,
    extractedHref: bookmarkExtractHref(row)
  })
}
</script>

<template>
  <div ref="scrollContainerRef" class="bookmark-tree-scroll" role="list" @scroll="handleScroll">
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
          :deleting-id="deletingId"
          :extracted-detail-href="bookmarkExtractHref(row)"
          @toggle-folder="toggleFolder"
          @edit-note="$emit('editNote', $event)"
          @open-bookmark="$emit('openBookmark', $event)"
          @toggle-detail-export-selection="$emit('toggleDetailExportSelection', $event)"
          @delete-bookmark="$emit('deleteBookmark', $event)"
        />
      </div>
    </div>
  </div>
</template>

<style scoped>
.bookmark-tree-scroll {
  --vault-list-row-gap: var(--space-xs);

  flex: 1;
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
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

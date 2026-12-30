<script setup lang="ts">
import {
  computed,
  nextTick,
  onMounted,
  onUnmounted,
  shallowRef,
  watch,
  type ComponentPublicInstance
} from 'vue'

import { useBookmarkOgPreviewVirtualList } from '@/pages/vault/use-bookmark-og-preview-virtual-list'

import type { BookmarkVaultIndexNode } from '@/core/memory/bookmark-vault-index'
import {
  buildExcerptVaultRowMetrics,
  EXCERPT_VAULT_TITLED_ROW_HEIGHT,
  excerptVaultRowUsesTitledHeight,
  getExcerptVaultRowStrideForRow
} from '@/core/memory/vault-excerpt-virtual-list'
import { resolveBookmarkVaultVisibleSlice } from '@/core/memory/bookmark-vault-virtual-list'
import { isOpenableExternalSourceUrl } from '@/infrastructure/browser/active-tab-reader'
import { t } from '@/infrastructure/i18n/t'
import AppIconButton from '@/ui/AppIconButton.vue'
import AppMicroConfirm from '@/ui/AppMicroConfirm.vue'
import AppScrollJump from '@/ui/AppScrollJump.vue'
import AppSkeleton from '@/ui/AppSkeleton.vue'
import AppVaultItemCard from '@/ui/AppVaultItemCard.vue'
import AppIcon from '@/ui/icons/AppIcon.vue'
import TypeCard from '@/ui/TypeCard.vue'
import { triggerMicroConfirm } from '@/ui/use-micro-confirm'
import { resolveMemoryCloudSyncVisualState } from '@/core/memory/memory-cloud-sync-visual'
import type { MemoryCloudSyncContext } from '@/pages/shared/use-memory-cloud-sync-context'
import {
  resolveAutoExtractEntryForUrl,
  type AutoExtractIndexEntry
} from '@/pages/vault/vault-auto-extract-index'
import { buildVaultCardActivateAriaLabel } from '@/pages/vault/vault-card-activate-aria-label'
import type { ExcerptVaultListRow } from '@/pages/vault/vault-excerpt-list-rows'
import {
  isVaultLoadSentinelInRange,
  VAULT_FLAT_LIST_LOAD_ROOT_MARGIN_PX
} from '@/pages/vault/vault-flat-list-infinite'
import VaultItemHoverDetailCard from '@/pages/vault/VaultItemHoverDetailCard.vue'
import {
  buildVaultHoverDetailFields,
  resolveBookmarkFolderPath,
  resolveChromeIdForVaultFolderPath,
  type VaultHoverDetailFields
} from '@/pages/vault/vault-item-hover-detail'
import {
  useVaultItemHoverDetail,
  vaultHoverDetailAnchorName
} from '@/pages/vault/use-vault-item-hover-detail'
import { createVaultVirtualScrollHandler } from '@/pages/vault/use-vault-virtual-scroll'
import { isVaultBatchSelectableItem } from '@/pages/vault/vault-batch-selection'

defineOptions({ name: 'ExcerptVaultList' })

const props = withDefaults(
  defineProps<{
    rows: readonly ExcerptVaultListRow[]
    detailExportMode: boolean
    selectedDetailExportIds: Set<string>
    /** 多选变更时递增，配合 v-memo 避免无关行重绘。 */
    detailExportSelectionRevision: number
    /** 本 owner auto_extract URL 索引（徽标）。 */
    autoExtractIndex?: ReadonlyMap<string, AutoExtractIndexEntry>
    /** 书签索引节点表（文件夹路径现算；可空）。 */
    bookmarkNodeById?: ReadonlyMap<string, BookmarkVaultIndexNode> | null
    /** 尚有未加载条目 → 启用底部哨兵预取。 */
    hasMore?: boolean
    /** loadMore 进行中（忙碌守卫由父级维护）。 */
    loadingMore?: boolean
    /** 加载更多失败文案；非空时尾部行内重试。 */
    loadingMoreError?: string
    /** 已加载全部 → 显示到底文案。 */
    showEndNote?: boolean
    /**
     * 混排时 aria 名前置类型标签（type_label_*）；几何上三 tab 一致，类型靠卡面 paint。
     */
    announceItemType?: boolean
    /** 列表 aria-label（随 Tab；缺省回退摘录以免空名）。 */
    listAriaLabel?: string
    /** 搜索高亮词项；空则不高亮（与入选同一口径）。 */
    highlightTerms?: readonly string[]
    /** 条目云同步水位 + runtime；null 不渲染云朵。 */
    cloudSyncContext?: MemoryCloudSyncContext | null
  }>(),
  {
    hasMore: false,
    loadingMore: false,
    loadingMoreError: '',
    showEndNote: false,
    announceItemType: false,
    listAriaLabel: '',
    highlightTerms: () => [],
    cloudSyncContext: null
  }
)

const emit = defineEmits<{
  activate: [event: MouseEvent | KeyboardEvent, row: ExcerptVaultListRow]
  /** 平铺书签标题链：只记 openCount（原生 a 已开原页） */
  openBookmark: [
    payload: {
      url: string
      navigate: boolean
      memoryItemId?: string
    }
  ]
  /** 摘录悬停工具条删除请求（交父级打开确认弹窗 + 碎纸仪式） */
  requestDelete: [row: ExcerptVaultListRow]
  loadMore: []
}>()

const VIRTUAL_OVERSCAN = 8

const scrollContainerRef = shallowRef<HTMLElement | null>(null)
const scrollTop = shallowRef(0)
const viewportHeight = shallowRef(480)
/** Highlight 卡片内容定高：实测 stride 缓存（id → px，含底部 gap）。 */
const measuredRowStrides = shallowRef<Map<string, number>>(new Map())
const observedRowElById = new Map<string, HTMLElement>()
let rowHeightObserver: ResizeObserver | null = null

const rowMetrics = computed(() => buildExcerptVaultRowMetrics(props.rows, measuredRowStrides.value))

const visibleSlice = computed(() =>
  resolveBookmarkVaultVisibleSlice(
    rowMetrics.value,
    props.rows.length,
    scrollTop.value,
    viewportHeight.value,
    VIRTUAL_OVERSCAN
  )
)

const renderedRows = computed(() =>
  props.rows.slice(visibleSlice.value.start, visibleSlice.value.end)
)

const visibleBookmarkOgPreviewKeys = computed(() =>
  renderedRows.value.flatMap(row => {
    if (row.kind !== 'bookmark' || row.chromeOnly || !row.ownerId?.trim()) {
      return []
    }
    return [{ ownerId: row.ownerId.trim(), memoryItemId: row.id }]
  })
)

const { previewObjectUrlFor } = useBookmarkOgPreviewVirtualList({
  loadKeys: visibleBookmarkOgPreviewKeys
})

const handleScroll = createVaultVirtualScrollHandler(scrollTop)

const {
  hoverPreviewId,
  hoverInterestDelay,
  hoverVisible,
  hoverActiveCardId,
  hoverFields,
  hoverAnchorName,
  onCardInterest,
  onCardLoseInterest,
  dismissHover
} = useVaultItemHoverDetail({
  isDisabled: () => props.detailExportMode
})

watch(
  () => props.detailExportMode,
  active => {
    if (active) {
      dismissHover()
    }
  }
)

/** 行集变化（检索空结果 / 换页）时收起；卡片已从 DOM 移除但 Teleport 悬浮层仍在。 */
watch(
  () => props.rows.map(row => row.id).join('\0'),
  () => {
    dismissHover()
  }
)

let resizeObserver: ResizeObserver | null = null
/** 底部预取哨兵（无缝 loadMore）。 */
const loadSentinelRef = shallowRef<HTMLElement | null>(null)
let loadMoreObserver: IntersectionObserver | null = null

/** 有余量且非忙碌、无失败挂起时向上抛 loadMore（失败须点行内重试）。 */
function tryEmitLoadMore(): void {
  if (!props.hasMore || props.loadingMore || props.loadingMoreError) {
    return
  }
  emit('loadMore')
}

function disconnectLoadMoreObserver(): void {
  loadMoreObserver?.disconnect()
  loadMoreObserver = null
}

/** 绑定 IO：root = 列表滚动容器；rootMargin ≈ 600px。 */
function bindLoadMoreObserver(): void {
  disconnectLoadMoreObserver()
  const root = scrollContainerRef.value
  const sentinel = loadSentinelRef.value
  if (!props.hasMore || !root || !sentinel) {
    return
  }
  loadMoreObserver = new IntersectionObserver(
    entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        tryEmitLoadMore()
      }
    },
    {
      root,
      rootMargin: `${VAULT_FLAT_LIST_LOAD_ROOT_MARGIN_PX}px`,
      threshold: 0
    }
  )
  loadMoreObserver.observe(sentinel)
}

/**
 * 一轮 loadMore 结束后：若哨兵仍在外扩可视区内，再触发一次
 *（IO 对持续相交不会重复回调）。
 */
function maybeLoadMoreAfterBusy(): void {
  void nextTick(() => {
    const root = scrollContainerRef.value
    const sentinel = loadSentinelRef.value
    if (!root || !sentinel || !props.hasMore || props.loadingMore || props.loadingMoreError) {
      return
    }
    if (
      isVaultLoadSentinelInRange(sentinel.getBoundingClientRect(), root.getBoundingClientRect())
    ) {
      tryEmitLoadMore()
    }
  })
}

watch(
  [() => props.hasMore, loadSentinelRef, scrollContainerRef],
  () => {
    void nextTick(() => {
      bindLoadMoreObserver()
    })
  },
  { flush: 'post' }
)

watch(
  () => props.loadingMore,
  (busy, wasBusy) => {
    if (wasBusy === true && busy === false) {
      maybeLoadMoreAfterBusy()
    }
  }
)

/** 同步单条 Highlight 行实测高，变化 ≥1px 才更新缓存避免循环重排。 */
function recordMeasuredRowHeight(id: string, height: number): void {
  const rounded = Math.round(height)
  if (rounded <= 0) {
    return
  }
  const prev = measuredRowStrides.value.get(id)
  if (prev !== undefined && Math.abs(prev - rounded) < 1) {
    return
  }
  const next = new Map(measuredRowStrides.value)
  next.set(id, rounded)
  measuredRowStrides.value = next
}

/** 绑定 Highlight 虚拟行 DOM 供 ResizeObserver 实测内容高度（书签恒定高不观测）。 */
function bindExcerptRowEl(
  row: ExcerptVaultListRow,
  el: Element | ComponentPublicInstance | null
): void {
  if (row.kind !== 'text_excerpt') {
    return
  }
  const prev = observedRowElById.get(row.id)
  const htmlEl = el instanceof HTMLElement ? el : null
  if (prev === htmlEl) {
    return
  }
  if (prev) {
    rowHeightObserver?.unobserve(prev)
    observedRowElById.delete(row.id)
  }
  if (htmlEl) {
    observedRowElById.set(row.id, htmlEl)
    rowHeightObserver?.observe(htmlEl)
    const initialHeight = htmlEl.getBoundingClientRect().height
    if (initialHeight > 0) {
      recordMeasuredRowHeight(row.id, initialHeight)
    }
  }
}

onMounted(() => {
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

  if (typeof ResizeObserver !== 'undefined') {
    rowHeightObserver = new ResizeObserver(entries => {
      for (const entry of entries) {
        const target = entry.target as HTMLElement
        const id = target.dataset.memoryItemId
        if (!id) continue
        const boxHeight =
          entry.borderBoxSize?.[0]?.blockSize ?? target.getBoundingClientRect().height
        if (boxHeight > 0) {
          recordMeasuredRowHeight(id, boxHeight)
        }
      }
    })
    for (const el of observedRowElById.values()) {
      rowHeightObserver.observe(el)
    }
  }

  void nextTick(() => {
    bindLoadMoreObserver()
  })
})

onUnmounted(() => {
  resizeObserver?.disconnect()
  resizeObserver = null
  rowHeightObserver?.disconnect()
  rowHeightObserver = null
  observedRowElById.clear()
  disconnectLoadMoreObserver()
})

/** 书签行保持固定 stride；Highlight 暖纸卡由内容定高，不写内联固定高度。 */
function excerptRowStyle(row: ExcerptVaultListRow): Record<string, string> {
  if (row.kind === 'bookmark') {
    return { height: `${getExcerptVaultRowStrideForRow(row)}px` }
  }
  return {}
}

function copyConfirmChannel(id: string): string {
  return `vault:highlight-copy:${id}`
}

async function handleCopyExcerpt(row: ExcerptVaultListRow): Promise<void> {
  const text = row.excerpt?.trim()
  if (!text) {
    return
  }
  const channel = copyConfirmChannel(row.id)
  try {
    await navigator.clipboard.writeText(text)
    triggerMicroConfirm(channel, 'success', {
      label: t('micro_confirm_copied'),
      labelIcon: 'content_copy',
      confetti: true,
      announce: t('micro_confirm_copied')
    })
  } catch {
    triggerMicroConfirm(channel, 'error', {
      label: t('micro_confirm_copy_failed'),
      labelIcon: 'circle_alert',
      announce: t('detail_copy_original_failed')
    })
  }
}

function handleOpenExcerptSource(row: ExcerptVaultListRow): void {
  if (!row.sourceUrl || !isOpenableExternalSourceUrl(row.sourceUrl)) {
    return
  }
  window.open(row.sourceUrl, '_blank', 'noopener,noreferrer')
}

function isDetailExportSelected(id: string): boolean {
  return props.selectedDetailExportIds.has(id)
}

function buildHoverFieldsForRow(row: ExcerptVaultListRow): VaultHoverDetailFields {
  let folderPath: string | null = null
  if (row.kind === 'bookmark' && props.bookmarkNodeById) {
    const chromeId = resolveChromeIdForVaultFolderPath(props.bookmarkNodeById, {
      chromeBookmarkId: row.chromeBookmarkId ?? null,
      memoryItemId: row.chromeOnly ? null : row.id
    })
    if (chromeId) {
      folderPath = resolveBookmarkFolderPath(
        props.bookmarkNodeById,
        chromeId,
        t('vault_folder_unnamed')
      )
    }
  }
  return buildVaultHoverDetailFields({
    kind: row.kind === 'bookmark' ? 'bookmark' : 'text_excerpt',
    title: row.title,
    excerpt: row.excerpt,
    note: row.note,
    url: row.sourceUrl ?? null,
    domain: row.domain ?? null,
    sourceTitle: row.kind === 'text_excerpt' ? (row.sourceLabel ?? row.pageTitle ?? null) : null,
    folderPath,
    savedAtIso: row.savedAt,
    updatedAtIso: row.chromeOnly ? null : row.updatedAt,
    regionPreviewMemoryItemId: row.kind === 'text_excerpt' && !row.chromeOnly ? row.id : null,
    chromeOnly: row.chromeOnly === true
  })
}

function handleRowInterest(row: ExcerptVaultListRow): void {
  onCardInterest(row.id, buildHoverFieldsForRow(row))
}

function handleRowLoseInterest(row: ExcerptVaultListRow): void {
  onCardLoseInterest(row.id)
}

function excerptRowHoverStyle(row: ExcerptVaultListRow): Record<string, string> {
  return {
    ...excerptRowStyle(row),
    'anchor-name': vaultHoverDetailAnchorName(row.id),
    'interest-delay': hoverInterestDelay
  }
}

function excerptExtractHref(row: ExcerptVaultListRow): string | null {
  if (row.isAutoExtract) {
    return null
  }
  const index = props.autoExtractIndex
  if (!index) {
    return null
  }
  const entry = resolveAutoExtractEntryForUrl(index, row.sourceUrl)
  if (!entry || entry.id === row.id) {
    return null
  }
  return entry.href
}

function openExtractDetail(event: Event, href: string): void {
  event.preventDefault()
  event.stopPropagation()
  window.open(href, '_blank', 'noopener,noreferrer')
}

/** 平铺书签标题链：入库项记 openCount；chromeOnly 只开链不记账。 */
function handleBookmarkTitleLinkClick(row: ExcerptVaultListRow): void {
  if (row.kind !== 'bookmark' || !row.sourceUrl || row.chromeOnly) {
    return
  }
  emit('openBookmark', {
    url: row.sourceUrl,
    navigate: false,
    memoryItemId: row.id
  })
}

/** 中键（button===1）与 click 同记账；右键不记不拦。 */
function handleBookmarkTitleLinkAuxclick(event: MouseEvent, row: ExcerptVaultListRow): void {
  if (event.button !== 1) {
    return
  }
  handleBookmarkTitleLinkClick(row)
}

function bookmarkTitleLinkAriaLabel(row: ExcerptVaultListRow): string {
  return t('vault_bookmark_title_open_aria', [row.title || row.sourceUrl || ''])
}

/**
 * 卡片可访问名（AUD-05）：摘要≤80 + 来源页名 + 保存时间，总长≤120；
 * 混排时前置类型标签（aria-label 覆盖子节点，不能靠 visually-hidden）。
 */
function activateAriaLabelFor(row: ExcerptVaultListRow): string {
  // 有正式标题时以标题为可访问名；无标题沿用正文/副标题
  const summary = row.title.trim() || row.excerpt || row.subtitle
  const sourceName =
    row.kind === 'text_excerpt'
      ? row.pageTitle || row.domain || row.sourceLabel || null
      : row.domain || row.title || null
  return buildVaultCardActivateAriaLabel({
    summary,
    sourceName,
    savedAtLabel: row.savedAtLabel,
    typePrefix: props.announceItemType
      ? row.kind === 'bookmark'
        ? t('type_label_bookmark')
        : t('type_label_excerpt')
      : null
  })
}

/** 高亮词项序列化进 v-memo（词项变化时行须重绘）。 */
const highlightTermsMemoKey = computed(() => (props.highlightTerms ?? []).join('\0'))

function excerptRowMemoDeps(row: ExcerptVaultListRow): unknown[] {
  return [
    row.id,
    row.note,
    row.latestNote,
    row.noteCount,
    row.excerpt,
    row.title,
    row.domain,
    row.sourceLabel,
    row.pageTitle,
    props.announceItemType,
    props.detailExportMode,
    props.detailExportSelectionRevision,
    isDetailExportSelected(row.id),
    excerptExtractHref(row),
    hoverActiveCardId.value === row.id,
    highlightTermsMemoKey.value
  ]
}

/** 摘录卡云同步三态；书签 / 未开同步 → null。 */
function rowCloudSyncState(row: ExcerptVaultListRow) {
  const ctx = props.cloudSyncContext
  if (!ctx) {
    return null
  }
  return resolveMemoryCloudSyncVisualState({
    itemType: row.kind,
    signedIn: ctx.signedIn,
    syncEnabled: ctx.syncEnabled,
    lastPushedAt: ctx.lastPushedAt,
    updatedAt: row.updatedAt,
    syncRuntime: ctx.syncRuntime
  })
}

/** 页脚文案：域名优先，否则来源说明；摘录无来源时补手动占位。 */
function sourceFooterLabel(row: ExcerptVaultListRow): string | null {
  if (row.domain || row.sourceLabel) {
    return row.domain || row.sourceLabel || null
  }
  if (row.kind === 'text_excerpt') {
    return t('manual_excerpt_source_manual')
  }
  return null
}

/** 摘录无 URL/域名/说明 → 页脚「手动录入」占位（配 keyboard icon，同 favicon 14px）。 */
function isManualSourcePlaceholder(row: ExcerptVaultListRow): boolean {
  return row.kind === 'text_excerpt' && !row.sourceUrl && !row.domain && !row.sourceLabel
}
</script>

<template>
  <div class="excerpt-vault-scroll-host">
    <div
      ref="scrollContainerRef"
      class="excerpt-vault-scroll"
      :class="{ 'excerpt-vault-scroll--hover-focus': hoverVisible }"
      role="list"
      :aria-label="listAriaLabel || t('vault_tab_excerpts')"
      @scroll="handleScroll"
    >
      <div class="excerpt-vault-spacer" :style="{ height: `${rowMetrics.totalHeight}px` }">
        <div
          class="excerpt-vault-window"
          :style="{ transform: `translateY(${visibleSlice.paddingTop}px)` }"
        >
          <div
            v-for="row in renderedRows"
            :key="row.id"
            :ref="el => bindExcerptRowEl(row, el)"
            v-memo="excerptRowMemoDeps(row)"
            class="excerpt-vault-item"
            :class="{
              'excerpt-vault-item--hover-active': hoverActiveCardId === row.id,
              'excerpt-vault-item--titled': excerptVaultRowUsesTitledHeight(row)
            }"
            :data-memory-item-id="row.id"
            role="listitem"
            :interestfor="detailExportMode ? undefined : hoverPreviewId"
            :style="excerptRowHoverStyle(row)"
            @interest="handleRowInterest(row)"
            @loseinterest="handleRowLoseInterest(row)"
          >
            <AppVaultItemCard
              :href="row.href"
              :activate-aria-label="activateAriaLabelFor(row)"
              :detail-export-active="
                detailExportMode &&
                isVaultBatchSelectableItem({ kind: row.kind, chromeOnly: row.chromeOnly })
              "
              :detail-export-selected="isDetailExportSelected(row.id)"
              :hover-focus-active="hoverActiveCardId === row.id"
              :item-kind="row.kind === 'bookmark' ? 'bookmark' : 'text_excerpt'"
              :fill-height="row.kind === 'bookmark'"
              @activate="emit('activate', $event, row)"
            >
              <template #title>
                <TypeCard
                  v-if="row.kind === 'bookmark' || (row.kind === 'text_excerpt' && row.excerpt)"
                  :type="row.kind"
                  mode="library"
                  :title="row.kind === 'bookmark' ? row.title || row.sourceUrl || '' : row.title"
                  :body="row.excerpt ?? ''"
                  :page-url="row.sourceUrl"
                  :preview-object-url="row.kind === 'bookmark' ? previewObjectUrlFor(row.id) : null"
                  :owner-id="row.kind === 'bookmark' ? row.ownerId : undefined"
                  :memory-item-id="row.kind === 'bookmark' && !row.chromeOnly ? row.id : undefined"
                  :title-href="row.kind === 'bookmark' ? row.sourceUrl : undefined"
                  :domain="row.domain || row.sourceLabel || ''"
                  :formal-title="row.kind === 'text_excerpt' ? row.title : undefined"
                  :latest-note="
                    row.kind === 'text_excerpt' ? (row.latestNote ?? row.note) : undefined
                  "
                  :note-count="row.kind === 'text_excerpt' ? row.noteCount : undefined"
                  :is-manual-source="
                    row.kind === 'text_excerpt' ? isManualSourcePlaceholder(row) : undefined
                  "
                  :origin-label="
                    row.kind === 'text_excerpt'
                      ? sourceFooterLabel(row) ||
                        (isManualSourcePlaceholder(row) ? t('manual_excerpt_source_manual') : '')
                      : undefined
                  "
                  :saved-at-label="row.savedAtLabel"
                  :saved-at-datetime="row.savedAt"
                  :saved-at-title="row.savedAtTitle"
                  :cloud-sync-state="row.kind === 'text_excerpt' ? rowCloudSyncState(row) : null"
                  :detail-export-active="
                    detailExportMode &&
                    isVaultBatchSelectableItem({ kind: row.kind, chromeOnly: row.chromeOnly })
                  "
                  :detail-export-selected="isDetailExportSelected(row.id)"
                  :title-link-aria-label="
                    row.kind === 'bookmark' ? bookmarkTitleLinkAriaLabel(row) : undefined
                  "
                  :highlight-terms="highlightTerms"
                  @title-link-click="
                    () => {
                      if (row.kind === 'bookmark') handleBookmarkTitleLinkClick(row)
                    }
                  "
                  @title-link-auxclick="
                    (event: MouseEvent) => {
                      if (row.kind === 'bookmark') handleBookmarkTitleLinkAuxclick(event, row)
                    }
                  "
                >
                  <template
                    v-if="row.kind === 'bookmark' && excerptExtractHref(row)"
                    #titleTrailing
                  >
                    <button
                      type="button"
                      class="lib-item-flag lib-item-flag--button ui-focus-ring--radius-2px"
                      :title="t('vault_extracted_badge')"
                      :aria-label="t('vault_extracted_badge')"
                      @click="openExtractDetail($event, excerptExtractHref(row)!)"
                    >
                      <AppIcon name="sparkles" size="14px" />
                      {{ t('vault_extracted_badge') }}
                    </button>
                  </template>
                </TypeCard>
              </template>
              <template v-if="row.kind === 'text_excerpt' && excerptExtractHref(row)" #badge>
                <button
                  type="button"
                  class="lib-item-flag lib-item-flag--button ui-focus-ring--radius-2px"
                  :title="t('vault_extracted_badge')"
                  :aria-label="t('vault_extracted_badge')"
                  @click="openExtractDetail($event, excerptExtractHref(row)!)"
                >
                  <AppIcon name="sparkles" size="14px" />
                  {{ t('vault_extracted_badge') }}
                </button>
              </template>
              <template v-if="row.kind === 'text_excerpt'" #actions>
                <button
                  v-if="row.excerpt"
                  type="button"
                  class="excerpt-card-act-btn"
                  data-testid="excerpt-action-copy"
                  :title="t('detail_copy_original')"
                  :aria-label="t('detail_copy_original')"
                  @click="handleCopyExcerpt(row)"
                >
                  <AppMicroConfirm
                    :channel="copyConfirmChannel(row.id)"
                    size="14px"
                    label-align="end"
                  >
                    <AppIcon name="content_copy" size="14px" />
                  </AppMicroConfirm>
                </button>
                <button
                  v-if="row.sourceUrl && isOpenableExternalSourceUrl(row.sourceUrl)"
                  type="button"
                  class="excerpt-card-act-btn"
                  data-testid="excerpt-action-open"
                  :title="t('detail_open_source')"
                  :aria-label="t('detail_open_source')"
                  @click="handleOpenExcerptSource(row)"
                >
                  <AppIcon name="open_in_new" size="14px" />
                </button>
                <button
                  type="button"
                  class="excerpt-card-act-btn excerpt-card-act-btn--danger"
                  data-testid="excerpt-action-delete"
                  :title="t('vault_delete_excerpt_aria')"
                  :aria-label="t('vault_delete_excerpt_aria')"
                  @click="emit('requestDelete', row)"
                >
                  <AppIcon name="delete" size="14px" />
                </button>
              </template>
            </AppVaultItemCard>
          </div>
        </div>
      </div>
      <!-- 无缝预取哨兵：须在滚动容器内，root=本列表 -->
      <div
        v-if="hasMore"
        ref="loadSentinelRef"
        class="excerpt-vault-load-sentinel"
        aria-hidden="true"
      />
      <!--
      尾槽定高（= 行高）：骨架 / 失败 / 到底只填充，互切不推挤（CLS 批2）。
      无三者时不挂空槽。
    -->
      <div
        v-if="loadingMore || loadingMoreError || showEndNote"
        class="excerpt-vault-tail"
        data-testid="excerpt-vault-tail"
        :style="{ minHeight: `${EXCERPT_VAULT_TITLED_ROW_HEIGHT}px` }"
      >
        <template v-if="loadingMore">
          <p class="ui-visually-hidden excerpt-vault-visually-hidden" role="status">
            {{ t('vault_loading') }}
          </p>
          <ul class="excerpt-vault-load-more-skel" aria-hidden="true">
            <li
              class="excerpt-vault-load-more-skel__card"
              :style="{ height: `${EXCERPT_VAULT_TITLED_ROW_HEIGHT}px` }"
            >
              <div
                class="excerpt-vault-load-more-skel__main excerpt-vault-load-more-skel__main--titled"
              >
                <AppSkeleton width="92%" height="14px" />
                <AppSkeleton width="62%" height="14px" />
              </div>
              <div class="excerpt-vault-load-more-skel__footer">
                <div class="excerpt-vault-load-more-skel__origin">
                  <AppSkeleton width="14px" height="14px" radius="var(--radius-xs)" />
                  <AppSkeleton width="26%" height="12px" />
                </div>
                <AppSkeleton width="56px" height="12px" />
              </div>
            </li>
          </ul>
        </template>
        <div v-else-if="loadingMoreError" class="excerpt-vault-load-more-error" role="alert">
          <p class="excerpt-vault-load-status">{{ loadingMoreError }}</p>
          <AppIconButton
            type="button"
            :title="t('vault_retry')"
            :aria-label="t('vault_retry')"
            @click="emit('loadMore')"
          >
            <AppIcon name="refresh" size="20px" />
          </AppIconButton>
        </div>
        <p
          v-else-if="showEndNote"
          class="excerpt-vault-load-status"
          data-testid="excerpt-vault-load-status"
          role="status"
        >
          {{ t('vault_list_end') }}
        </p>
      </div>
      <VaultItemHoverDetailCard
        :preview-id="hoverPreviewId"
        :anchor-name="hoverAnchorName"
        :visible="hoverVisible"
        :fields="hoverFields"
        :highlight-terms="highlightTerms"
      />
      <!-- 须在滚动容器内：scroll-state / 命名 timeline 只命中子孙 -->
      <AppScrollJump :target="scrollContainerRef" />
    </div>
  </div>
</template>

<style scoped>
.excerpt-vault-scroll-host {
  position: relative;
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
}

.excerpt-vault-scroll {
  --vault-list-row-gap: var(--space-xs);

  flex: 1;
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;

  /* 内层真滚动：对称 gutter；外层 panel 在 --inner-scroll 时已取消 gutter */
  scrollbar-gutter: stable both-edges;
}

/* 悬浮详情可见：其余卡降对比；换卡时父级类保持，不闪 */
.excerpt-vault-scroll--hover-focus .excerpt-vault-item:not(.excerpt-vault-item--hover-active) {
  opacity: 0.82;
  transition: opacity var(--motion-duration-short) var(--motion-easing-standard);
}

.excerpt-vault-scroll--hover-focus .excerpt-vault-item--hover-active {
  opacity: 1;
  transition: opacity var(--motion-duration-short) var(--motion-easing-standard);
}

@media (prefers-reduced-motion: reduce) {
  .excerpt-vault-scroll--hover-focus .excerpt-vault-item:not(.excerpt-vault-item--hover-active),
  .excerpt-vault-scroll--hover-focus .excerpt-vault-item--hover-active {
    transition: none;
  }
}

.excerpt-vault-spacer {
  position: relative;
  width: 100%;
}

.excerpt-vault-window {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
}

.excerpt-vault-item {
  box-sizing: border-box;
  min-width: 0;

  /* 与书签树 .tree-row 一致：stride 含 gap，padding 留缝，卡片不填满间距 */
  padding-bottom: var(--vault-list-row-gap, var(--space-xs));
  content-visibility: auto;

  /* 书签文档卡：stride = 96+8 */
  contain-intrinsic-size: auto 104px;
}

.excerpt-vault-item--titled {
  /* 暖纸摘录卡内容定高：未实测前估高 100 + gap 8 */
  contain-intrinsic-size: auto 108px;
}

/* 暖纸摘录卡悬停工具条按钮（preview.html 方案 B 正本：26px 方钮、零位移） */
.excerpt-card-act-btn {
  --excerpt-act-btn-size: 26px;
  --excerpt-act-btn-radius: 6px;

  display: inline-flex;
  justify-content: center;
  align-items: center;
  width: var(--excerpt-act-btn-size);
  height: var(--excerpt-act-btn-size);
  padding: 0;
  border: none;
  border-radius: var(--excerpt-act-btn-radius);
  color: var(--accent);
  background: transparent;
  cursor: pointer;
  transition:
    background var(--motion-duration-fast) var(--motion-easing-standard),
    color var(--motion-duration-fast) var(--motion-easing-standard);
}

.excerpt-card-act-btn:hover {
  color: var(--accent-hover);
  background: var(--surface-chrome);
}

.excerpt-card-act-btn--danger {
  color: var(--on-surface-muted);
}

.excerpt-card-act-btn--danger:hover {
  color: var(--danger);
  background: color-mix(in srgb, var(--danger) 12%, transparent);
}

.excerpt-card-act-btn:focus-visible {
  outline: none;
  box-shadow: inset 0 0 0 2px var(--focus-ring);
}

@media (prefers-reduced-motion: reduce) {
  .excerpt-card-act-btn {
    transition: none;
  }
}

.excerpt-vault-load-sentinel {
  flex-shrink: 0;
  width: 100%;
  height: 1px;
  pointer-events: none;
}

/* 尾槽：骨架/失败/到底同盒；inline 同步 EXCERPT_VAULT_TITLED_ROW_HEIGHT */
.excerpt-vault-tail {
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
  justify-content: center;
  box-sizing: border-box;
  width: 100%;
  min-height: 100px;
}

/* DEF-20：加载更多骨架间距与真实列表一致（padding-bottom gap，禁额外 margin-top） */
.excerpt-vault-load-more-skel {
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
  gap: 0;
  margin: 0;
  padding: 0;
  list-style: none;
}

.excerpt-vault-load-more-skel__card {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: var(--space-xs);
  box-sizing: border-box;
  margin: 0;
  padding: var(--space-sm);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  background: var(--surface);
}

.excerpt-vault-load-more-skel__main {
  display: flex;
  align-items: center;
  gap: var(--space-2xs);
}

.excerpt-vault-load-more-skel__footer {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: var(--space-sm);
  min-width: 0;
}

.excerpt-vault-load-more-skel__origin {
  display: flex;
  flex: 1 1 auto;
  align-items: center;
  gap: var(--space-2xs);
  min-width: 0;
}

.excerpt-vault-load-more-skel__main--titled {
  flex-direction: column;
  justify-content: flex-start;
  align-items: stretch;
  gap: var(--space-xs);
  min-height: calc(var(--text-body) * var(--leading-snug) * 2);
}

.excerpt-vault-load-more-error {
  display: flex;
  flex-shrink: 0;
  justify-content: center;
  align-items: center;
  gap: var(--space-sm);
  margin: 0;
  padding: 0;
}

.excerpt-vault-load-status {
  flex-shrink: 0;
  margin: 0;
  padding: 0;
  font-size: var(--text-meta);
  line-height: var(--leading-snug);
  text-align: center;
  color: var(--on-surface-muted);
}

.excerpt-vault-load-more-error .excerpt-vault-load-status {
  margin: 0;
  padding: 0;
  text-align: start;
}
</style>

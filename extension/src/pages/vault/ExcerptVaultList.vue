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

import {
  buildExcerptVaultRowMetrics,
  EXCERPT_VAULT_TITLED_ROW_HEIGHT,
  excerptVaultRowContentFingerprint,
  excerptVaultRowUsesTitledHeight,
  getExcerptVaultRowStride,
  getExcerptVaultRowStrideForRow,
  shouldAcceptExcerptMeasuredStride
} from '@/core/memory/vault-excerpt-virtual-list'
import { resolveBookmarkVaultVisibleSlice } from '@/core/memory/bookmark-vault-virtual-list'
import { isOpenableExternalSourceUrl } from '@/infrastructure/browser/active-tab-reader'
import { t } from '@/infrastructure/i18n/t'
import AppButton from '@/ui/AppButton.vue'
import AppMicroConfirm from '@/ui/AppMicroConfirm.vue'
import AppScrollJump from '@/ui/AppScrollJump.vue'
import AppSkeleton from '@/ui/AppSkeleton.vue'
import AppVaultItemCard from '@/ui/AppVaultItemCard.vue'
import AppIcon from '@/ui/icons/AppIcon.vue'
import TypeCard from '@/ui/TypeCard.vue'
import { triggerMicroConfirm } from '@/ui/use-micro-confirm'
import { resolveMemoryCloudSyncVisualState } from '@/core/memory/memory-cloud-sync-visual'
import {
  resolveDetailCaptureKindIcon,
  resolveDetailCaptureKindLabelKey
} from '@/pages/detail/detail-excerpt-header-meta'
import type { MemoryCloudSyncContext } from '@/pages/shared/use-memory-cloud-sync-context'
import type { AutoExtractIndexEntry } from '@/pages/vault/vault-auto-extract-index'
import { buildVaultCardActivateAriaLabel } from '@/pages/vault/vault-card-activate-aria-label'
import type { ExcerptVaultListRow } from '@/pages/vault/vault-excerpt-list-rows'
import type { AppIconName } from '@/ui/icons/icon-paths'
import {
  isVaultLoadSentinelInRange,
  VAULT_FLAT_LIST_LOAD_ROOT_MARGIN_PX
} from '@/pages/vault/vault-flat-list-infinite'
import { createVaultVirtualScrollHandler } from '@/pages/vault/use-vault-virtual-scroll'
import { isVaultBatchSelectableItem } from '@/pages/vault/vault-batch-selection'

defineOptions({ name: 'ExcerptVaultList' })

const props = withDefaults(
  defineProps<{
    rows: readonly ExcerptVaultListRow[]
    detailExportMode: boolean
    /** Set 或带 isRowSelected 的选中查找（all-matching 需按行水位判定）。 */
    selectedDetailExportIds:
      | Set<string>
      | {
          has: (id: string) => boolean
          isRowSelected?: (row: { id: string; savedAt?: string }) => boolean
        }
    /**
     * 多选变更 revision（父级仍递增下发；本列表 v-memo 只跟本行选中布尔，
     * 避免全局 revision 逼全部可见行重绘触发高度缓存反馈环）。
     */
    detailExportSelectionRevision: number
    /** 本 owner auto_extract URL 索引（徽标）。 */
    autoExtractIndex?: ReadonlyMap<string, AutoExtractIndexEntry>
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
    /** 列表全集总数（已知正整数时供置底续载展示 已加载/总数；未知传 null）。 */
    totalCount?: number | null
    /** 列表视图上下文键（tab / query 变化时中止置底续载）。 */
    listResetKey?: string
    /** 置底续载复用的异步分页回调（与 loadMore 同通道）。 */
    loadMorePage?: (() => Promise<void> | void) | undefined
    /** 尾部窗口上方虚拟占位条数（>0 表示当前为尾部窗口，向上滚动按游标接续）。 */
    topPlaceholderCount?: number
    /** 窗口上方是否仍有未加载的前置页。 */
    hasPrev?: boolean
    /** 向上接续请求中。 */
    loadingPrev?: boolean
    /** 向上接续失败文案；非空时顶部行内重试。 */
    loadingPrevError?: string
    /** 尾部直达回调（置底按钮单次直达全集尾页）。 */
    jumpToTailPage?: (() => Promise<void> | void) | undefined
    /** 头部直达回调（尾部窗口下点置顶回跳首屏）。 */
    jumpToHeadPage?: (() => Promise<void> | void) | undefined
  }>(),
  {
    hasMore: false,
    loadingMore: false,
    loadingMoreError: '',
    showEndNote: false,
    announceItemType: false,
    listAriaLabel: '',
    highlightTerms: () => [],
    cloudSyncContext: null,
    totalCount: null,
    listResetKey: '',
    loadMorePage: undefined,
    topPlaceholderCount: 0,
    hasPrev: false,
    loadingPrev: false,
    loadingPrevError: '',
    jumpToTailPage: undefined,
    jumpToHeadPage: undefined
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
  loadPrev: []
}>()

const VIRTUAL_OVERSCAN = 8

const scrollContainerRef = shallowRef<HTMLElement | null>(null)
const scrollTop = shallowRef(0)
const viewportHeight = shallowRef(480)
/** Highlight 卡片内容定高：实测 stride 缓存（id → px，含底部 gap）。 */
const measuredRowStrides = shallowRef<Map<string, number>>(new Map())
/** 内容指纹：仅内容变才清缓存重测；选中态不进指纹。 */
const measuredContentFingerprintById = new Map<string, string>()
const observedRowElById = new Map<string, HTMLElement>()
let rowHeightObserver: ResizeObserver | null = null

const rowMetrics = computed(() => buildExcerptVaultRowMetrics(props.rows, measuredRowStrides.value))

/** 内容变 → 丢掉该行实测，允许重测；选中 revision 不触发。 */
watch(
  () => props.rows,
  rows => {
    const alive = new Set<string>()
    let changed = false
    const nextMeasured = new Map(measuredRowStrides.value)
    for (const row of rows) {
      if (row.kind !== 'text_excerpt') {
        continue
      }
      alive.add(row.id)
      const fingerprint = excerptVaultRowContentFingerprint(row)
      const prevFp = measuredContentFingerprintById.get(row.id)
      if (prevFp !== undefined && prevFp !== fingerprint) {
        measuredContentFingerprintById.delete(row.id)
        if (nextMeasured.delete(row.id)) {
          changed = true
        }
      }
      measuredContentFingerprintById.set(row.id, fingerprint)
    }
    for (const id of [...measuredContentFingerprintById.keys()]) {
      if (!alive.has(id)) {
        measuredContentFingerprintById.delete(id)
        if (nextMeasured.delete(id)) {
          changed = true
        }
      }
    }
    for (const id of [...nextMeasured.keys()]) {
      if (!alive.has(id)) {
        nextMeasured.delete(id)
        changed = true
      }
    }
    if (changed) {
      measuredRowStrides.value = nextMeasured
    }
  },
  { immediate: true }
)

/** 尾部窗口上方虚拟占位高度（px）；0 表示锚定列表头部。 */
const topPlaceholderHeight = computed(
  () => Math.max(0, props.topPlaceholderCount) * getExcerptVaultRowStride(true)
)

const totalSpacerHeight = computed(() => topPlaceholderHeight.value + rowMetrics.value.totalHeight)

const localScrollTop = computed(() => Math.max(0, scrollTop.value - topPlaceholderHeight.value))

const visibleSlice = computed(() =>
  resolveBookmarkVaultVisibleSlice(
    rowMetrics.value,
    props.rows.length,
    localScrollTop.value,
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

const baseHandleScroll = createVaultVirtualScrollHandler(scrollTop)

function tryEmitLoadPrev(): void {
  if (!props.hasPrev || props.loadingPrev || props.loadingPrevError) {
    return
  }
  emit('loadPrev')
}

function maybeTriggerLoadPrev(): void {
  const container = scrollContainerRef.value
  if (!container || !props.hasPrev || props.loadingPrev || props.loadingPrevError) {
    return
  }
  if (container.scrollTop <= topPlaceholderHeight.value + VAULT_FLAT_LIST_LOAD_ROOT_MARGIN_PX) {
    tryEmitLoadPrev()
  }
}

function handleScroll(event: Event): void {
  baseHandleScroll(event)
  maybeTriggerLoadPrev()
}

/** 向上前插页时锚定原先首条卡片的视口相对位置，防止滚动跳动。 */
watch(
  [() => props.rows, topPlaceholderHeight],
  ([nextRows, nextTopHeight], [prevRows, oldTopHeight]) => {
    const anchorId = prevRows?.[0]?.id ?? null
    if (!anchorId || nextRows.length === 0 || nextRows[0]?.id === anchorId) {
      return
    }
    const anchorIndex = nextRows.findIndex(row => row.id === anchorId)
    if (anchorIndex <= 0) {
      return
    }
    const newAnchorOffset = rowMetrics.value.offsets[anchorIndex] ?? 0
    const delta = nextTopHeight + newAnchorOffset - oldTopHeight
    if (delta === 0) {
      return
    }
    void nextTick(() => {
      const container = scrollContainerRef.value
      if (!container) {
        return
      }
      const nextScrollTop = Math.max(0, container.scrollTop + delta)
      container.scrollTop = nextScrollTop
      scrollTop.value = nextScrollTop
    })
  }
)

watch(
  () => props.loadingPrev,
  (busy, wasBusy) => {
    if (wasBusy === true && busy === false) {
      void nextTick(() => {
        maybeTriggerLoadPrev()
      })
    }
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

/** 同步单条 Highlight 行实测高；拒绝 CV 估高回落，断选中→重测→scroll 反馈环。 */
function recordMeasuredRowHeight(id: string, height: number): void {
  const rounded = Math.round(height)
  const prev = measuredRowStrides.value.get(id)
  if (!shouldAcceptExcerptMeasuredStride(prev, rounded)) {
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

/**
 * 书签行恒定 stride；Highlight 暖纸卡 DOM 由内容定高，不写内联固定高度。
 * 实测 stride 只喂 spacer / visibleSlice（拒 CV 估高回落），避免钉高 + overflow:hidden 裁批注。
 */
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

function isDetailExportSelected(row: { id: string; savedAt?: string }): boolean {
  const sel = props.selectedDetailExportIds
  if ('isRowSelected' in sel && typeof sel.isRowSelected === 'function') {
    return sel.isRowSelected({
      id: row.id,
      ...(row.savedAt ? { savedAt: row.savedAt } : {})
    })
  }
  return sel.has(row.id)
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
    // 只跟本行选中布尔：全局 revision 会逼全部可见行重绘 → RO 改缓存 → 滚动爆闪
    isDetailExportSelected(row),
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

/** 页脚可见文案：仅域名/来源说明；录入方式走纯 icon，禁可见「手动录入」等。 */
function sourceFooterLabel(row: ExcerptVaultListRow): string | null {
  return row.domain || row.sourceLabel || null
}

/** 无出处（无 URL/域名/说明）→ 与旧手动占位同条件。 */
function isEmptyProvenance(row: ExcerptVaultListRow): boolean {
  return !row.sourceUrl && !row.domain && !row.sourceLabel
}

/**
 * 摘录录入方式纯 icon。
 * 非 selection 的 captureKind 优先；无出处保 keyboard 占位等高。
 */
function sourceOriginIcon(row: ExcerptVaultListRow): AppIconName | undefined {
  if (row.kind !== 'text_excerpt') {
    return undefined
  }
  if (row.captureKind && row.captureKind !== 'selection') {
    return resolveDetailCaptureKindIcon(row.captureKind) ?? undefined
  }
  if (isEmptyProvenance(row)) {
    return 'keyboard'
  }
  return resolveDetailCaptureKindIcon(row.captureKind ?? 'selection') ?? 'highlighter'
}

/** 录入方式 title/aria；与 Detail 同源 detail_capture_kind_*。 */
function sourceOriginIconLabel(row: ExcerptVaultListRow): string | undefined {
  if (row.kind !== 'text_excerpt') {
    return undefined
  }
  if (row.captureKind && row.captureKind !== 'selection') {
    const key = resolveDetailCaptureKindLabelKey(row.captureKind)
    return key ? t(key) : undefined
  }
  if (isEmptyProvenance(row)) {
    return t('detail_capture_kind_manual')
  }
  const key = resolveDetailCaptureKindLabelKey(row.captureKind ?? 'selection')
  return key ? t(key) : undefined
}
</script>

<template>
  <div class="excerpt-vault-scroll-host">
    <div
      ref="scrollContainerRef"
      class="excerpt-vault-scroll"
      role="list"
      :aria-label="listAriaLabel || t('vault_tab_excerpts')"
      @scroll="handleScroll"
    >
      <div class="excerpt-vault-spacer" :style="{ height: `${totalSpacerHeight}px` }">
        <div
          v-if="loadingPrev || loadingPrevError"
          class="excerpt-vault-head-status"
          data-testid="excerpt-vault-head-status"
          :style="{
            transform: `translateY(${Math.max(0, topPlaceholderHeight - EXCERPT_VAULT_TITLED_ROW_HEIGHT)}px)`
          }"
        >
          <p v-if="loadingPrev" class="excerpt-vault-load-status" role="status">
            {{ t('vault_loading') }}
          </p>
          <div v-else-if="loadingPrevError" class="excerpt-vault-load-more-error" role="alert">
            <p class="excerpt-vault-load-status">{{ loadingPrevError }}</p>
            <AppButton
              type="button"
              variant="outlined"
              :title="t('vault_retry')"
              :aria-label="t('vault_retry')"
              @click="emit('loadPrev')"
            >
              <AppIcon name="refresh" size="18px" />
              <span>{{ t('vault_retry') }}</span>
            </AppButton>
          </div>
        </div>
        <div
          class="excerpt-vault-window"
          :style="{ transform: `translateY(${topPlaceholderHeight + visibleSlice.paddingTop}px)` }"
        >
          <div
            v-for="row in renderedRows"
            :key="row.id"
            :ref="el => bindExcerptRowEl(row, el)"
            v-memo="excerptRowMemoDeps(row)"
            class="excerpt-vault-item"
            :class="{
              'excerpt-vault-item--titled': excerptVaultRowUsesTitledHeight(row)
            }"
            :data-memory-item-id="row.id"
            role="listitem"
            :style="excerptRowStyle(row)"
          >
            <AppVaultItemCard
              :href="row.href"
              :activate-aria-label="activateAriaLabelFor(row)"
              :detail-export-active="
                detailExportMode &&
                isVaultBatchSelectableItem({ kind: row.kind, chromeOnly: row.chromeOnly })
              "
              :detail-export-selected="isDetailExportSelected(row)"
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
                    row.kind === 'text_excerpt'
                      ? row.captureKind === 'manual' || isEmptyProvenance(row)
                      : undefined
                  "
                  :origin-icon="row.kind === 'text_excerpt' ? sourceOriginIcon(row) : undefined"
                  :origin-icon-label="
                    row.kind === 'text_excerpt' ? sourceOriginIconLabel(row) : undefined
                  "
                  :origin-label="
                    row.kind === 'text_excerpt' ? sourceFooterLabel(row) || undefined : undefined
                  "
                  :saved-at-label="row.savedAtLabel"
                  :saved-at-datetime="row.savedAt"
                  :saved-at-title="row.savedAtTitle"
                  :cloud-sync-state="row.kind === 'text_excerpt' ? rowCloudSyncState(row) : null"
                  :detail-export-active="
                    detailExportMode &&
                    isVaultBatchSelectableItem({ kind: row.kind, chromeOnly: row.chromeOnly })
                  "
                  :detail-export-selected="isDetailExportSelected(row)"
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
                />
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
                  <AppMicroConfirm :channel="copyConfirmChannel(row.id)" size="14px">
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
          <AppButton
            type="button"
            variant="outlined"
            :title="t('vault_retry')"
            :aria-label="t('vault_retry')"
            @click="emit('loadMore')"
          >
            <AppIcon name="refresh" size="18px" />
            <span>{{ t('vault_retry') }}</span>
          </AppButton>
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
      <!-- 须在滚动容器内：scroll-state / 命名 timeline 只命中子孙 -->
      <AppScrollJump
        :target="scrollContainerRef"
        :has-more="hasMore"
        :has-prev="hasPrev"
        :loaded-count="rows.length"
        :total-count="totalCount ?? null"
        :loading-more="loadingMore"
        :load-more-error="loadingMoreError"
        :reset-key="listResetKey"
        :load-more-page="loadMorePage"
        :jump-to-tail-page="jumpToTailPage"
        :jump-to-head-page="jumpToHeadPage"
      />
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

.excerpt-vault-spacer {
  position: relative;
  width: 100%;
}

.excerpt-vault-head-status {
  position: absolute;
  top: 0;
  left: 0;
  display: flex;
  flex-direction: column;
  justify-content: center;
  box-sizing: border-box;
  width: 100%;
  min-height: 100px;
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

  /*
   * 卡间间距统一：stride 含 gap，仅用 padding-bottom 留缝（= --space-xs = 8px），
   * 禁额外 margin / 行壳 min-height 撑缝。
   */
  margin: 0;
  padding-bottom: var(--vault-list-row-gap, var(--space-xs));
  content-visibility: auto;

  /* 书签文档卡：stride = 96+8 */
  contain-intrinsic-size: auto 104px;

  /* 禁浏览器滚动锚定：选中重绘时勿因高度抖动改 scrollTop */
  overflow-anchor: none;
}

.excerpt-vault-item--titled {
  /* 暖纸摘录卡内容定高：未实测前估高 100 + gap 8 */
  contain-intrinsic-size: auto 108px;
}

/* 暖纸摘录卡悬停工具条按钮（preview.html 方案 B 正本：26px 方钮、零位移，吃赭黄身份色） */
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
  color: var(--asset-highlight);
  background: transparent;
  cursor: pointer;
  transition:
    background var(--motion-duration-fast) var(--motion-easing-standard),
    color var(--motion-duration-fast) var(--motion-easing-standard);
}

.excerpt-card-act-btn:hover:not(:disabled) {
  color: var(--asset-highlight-hover);
  background: var(--asset-highlight-bg-hover);
}

.excerpt-card-act-btn:active:not(:disabled) {
  color: var(--asset-highlight-hover);
  background: color-mix(
    in srgb,
    var(--asset-highlight) calc(var(--state-pressed-opacity) * 100%),
    transparent
  );
}

.excerpt-card-act-btn--danger {
  color: var(--asset-highlight-meta-muted);
}

.excerpt-card-act-btn--danger:hover:not(:disabled) {
  color: var(--danger);
  background: color-mix(
    in srgb,
    var(--danger) calc(var(--state-hover-opacity) * 100%),
    transparent
  );
}

.excerpt-card-act-btn--danger:active:not(:disabled) {
  color: var(--danger);
  background: color-mix(
    in srgb,
    var(--danger) calc(var(--state-pressed-opacity) * 100%),
    transparent
  );
}

.excerpt-card-act-btn:disabled {
  filter: var(--disabled-filter);
  cursor: not-allowed;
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

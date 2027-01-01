<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import AppButton from '@/ui/AppButton.vue'
import AppButtonGroup from '@/ui/AppButtonGroup.vue'
import AppEmptyState from '@/ui/AppEmptyState.vue'
import AppIconButton from '@/ui/AppIconButton.vue'
import AppConfirmModal from '@/ui/AppConfirmModal.vue'
import AppInlineEditable from '@/ui/AppInlineEditable.vue'
import DetailShredderRitual from '@/ui/DetailShredderRitual.vue'
import type { DetailShredSheetInput } from '@/ui/delete-shredder-detail-play'
import { DETAIL_DELETE_AUTO_RETURN_DELAY_MS } from '@/ui/delete-shredder-ritual-physics'
import { interfaceAnimationEnabled } from '@/ui/interface-animation'
import '@/ui/delete-shredder-ritual.css'

import { MANUAL_TEXT_EXCERPT_TITLE_MAX_LENGTH } from '@/core/capture/manual-text-excerpt'
import {
  BOOKMARK_NOTE_CLIENT_MAX,
  EXCERPT_NOTE_CLIENT_MAX
} from '@/core/memory/bookmark-note-annotation'
import {
  isFormalExcerptTitleSource,
  isManualExcerptTitlePending
} from '@/core/memory/manual-excerpt-title'
import type {
  BookmarkMemoryItem,
  MemoryItem,
  TextExcerptMemoryItem
} from '@/core/memory/memory-item'
import { resolveTextExcerptSource } from '@/core/memory/text-excerpt-source'
import { getUILanguage, t } from '@/infrastructure/i18n/t'
import { tMemoryError } from '@/infrastructure/i18n/memory-error'
import {
  callBackground,
  deleteMemoryItem,
  getMemoryItem,
  listAutoExtractIndex,
  listMemoryItems,
  listNoteEntries,
  recordMemoryOpen,
  updateMemoryTitle
} from '@/infrastructure/messaging/background-client'
import type { GetBookmarkVaultTreeResponse } from '@/core/messaging/import-messages'
import { formatNoteTimelineCreatedAt } from '@/pages/detail/format-note-timeline-created-at'
import { isNoteEntryAlive } from '@/core/memory/note-entry'
import { isOpenableExternalSourceUrl } from '@/infrastructure/browser/active-tab-reader'
import {
  openExtensionVaultPage,
  returnToExtensionVaultAfterDelete,
  returnToExtensionVaultAndCloseCurrent
} from '@/infrastructure/browser/extension-pages'
import { writeDetailDeleteSuccessNotice } from '@/infrastructure/storage/detail-delete-notice-storage'
import { formatRelativeTime } from '@/core/i18n/format-relative-time'
import { resolveMemoryCloudSyncVisualState } from '@/core/memory/memory-cloud-sync-visual'
import AppPageHeader from '@/ui/AppPageHeader.vue'
import AppVaultItemFavicon from '@/ui/AppVaultItemFavicon.vue'
import { useBookmarkOgPreviewCard } from '@/ui/use-bookmark-og-preview-card'
import {
  handlePageHeaderOpenProbeConsole,
  handlePageHeaderSignIn
} from '@/pages/shared/page-header-auth-actions'
import AppScrollJump from '@/ui/AppScrollJump.vue'
import MemoryTypeIcon from '@/ui/MemoryTypeIcon.vue'
import AppToastHost from '@/ui/AppToastHost.vue'
import { useAppToast } from '@/ui/use-app-toast'
import AppMicroConfirm from '@/ui/AppMicroConfirm.vue'
import { triggerMicroConfirm } from '@/ui/use-micro-confirm'
import MemoryCloudSyncIcon from '@/ui/MemoryCloudSyncIcon.vue'
import AppIcon from '@/ui/icons/AppIcon.vue'
import { detectMarkdown } from '@/core/excerpt-format/detect-markdown'
import {
  formatBookmarkDisplayUrl,
  resolveBookmarkFolderPath,
  resolveBookmarkSummaryDisplay,
  selectSameSiteBookmarks,
  type SameSiteBookmarkEntry
} from '@/pages/detail/detail-bookmark-context'
import {
  resolveDetailCaptureKindIcon,
  resolveDetailCaptureKindLabelKey,
  shouldShowDetailMetaUpdatedAt
} from '@/pages/detail/detail-excerpt-header-meta'
import { useMemoryCloudSyncContext } from '@/pages/shared/use-memory-cloud-sync-context'
import { readDetailSkeletonKindFromLocation } from '@/pages/detail/detail-skeleton-kind'
import DetailNoteTimeline from '@/pages/detail/DetailNoteTimeline.vue'
import DetailHeadingScaleNav from '@/pages/detail/heading-scale/DetailHeadingScaleNav.vue'
import type { HeadingScaleItem } from '@/pages/detail/heading-scale/heading-scale'
import ExcerptMarkdownView from '@/pages/detail/excerpt-markdown/ExcerptMarkdownView.vue'
import ExcerptPlainView from '@/pages/detail/excerpt-markdown/ExcerptPlainView.vue'
import {
  buildAutoExtractUrlIndex,
  resolveAutoExtractEntryForUrl,
  type AutoExtractIndexEntry
} from '@/pages/vault/vault-auto-extract-index'

defineOptions({ name: 'DetailPage' })

type DetailViewState = 'loading' | 'ready' | 'not_found' | 'wrong_type' | 'error' | 'missing_id'

const viewState = ref<DetailViewState>('loading')
/** 首帧骨架壳：仅 URL type，禁猜 IDB（DEF-22） */
const detailSkeletonKind = ref(readDetailSkeletonKindFromLocation())
const errorMessage = ref('')
const item = ref<MemoryItem | null>(null)
const deleting = ref(false)
const deleteConfirmOpen = ref(false)
const deleteConfirmError = ref('')
const vaultOpenError = ref('')
/** 确认框批注条数（打开确认时拉取） */
const deleteNotesCount = ref(0)
const deleteNotesForShred = ref<{ time: string; text: string }[]>([])
/** 详情碎纸仪式 */
const shredActive = ref(false)
const shredApiOutcome = ref<'pending' | 'success' | 'failure'>('pending')
const shredSheet = ref<DetailShredSheetInput | null>(null)
/** 碎完短暂停留准备返回重点本：保持阅读区安静留白，不回闪旧内容、不展示已删除停留页 */
const deleteReturning = ref(false)
let autoReturnTimer = 0

const { error: showToastError } = useAppToast()
const { cloudSyncContext, refreshCloudSyncContext } = useMemoryCloudSyncContext()

const excerpt = computed((): TextExcerptMemoryItem | null => {
  const current = item.value
  return current?.type === 'text_excerpt' ? current : null
})

const bookmark = computed((): BookmarkMemoryItem | null => {
  const current = item.value
  return current?.type === 'bookmark' ? current : null
})

/** 时间轴新写上限：书签 5000 / 摘录 500。 */
const noteClientCap = computed(() =>
  bookmark.value ? BOOKMARK_NOTE_CLIENT_MAX : EXCERPT_NOTE_CLIENT_MAX
)

const autoExtractEntry = ref<AutoExtractIndexEntry | null>(null)
/** 书签同 URL 自动提炼摘录（书签自身无 clues.summary 时兜底提供正文摘要）。 */
const bookmarkAutoExtractItem = ref<TextExcerptMemoryItem | null>(null)
/** 书签来源文件夹路径（来自 Chrome 书签树索引；缺省不占位）。 */
const bookmarkFolderPath = ref<string[]>([])
/** 同站其他收藏列表（缺省不渲染附栏）。 */
const sameSiteBookmarks = ref<SameSiteBookmarkEntry[]>([])
/** 书签 OG 图加载失败兜底（回退页头紧凑 Favicon，不占大位）。 */
const bookmarkOgBroken = ref(false)
/** 并发加载世代计数器，防切条目竞态回写。 */
let bookmarkContextGen = 0

const bookmarkOgPreviewUrl = useBookmarkOgPreviewCard({
  enabled: computed(() => viewState.value === 'ready' && Boolean(bookmark.value)),
  ownerId: computed(() => bookmark.value?.ownerId),
  memoryItemId: computed(() => bookmark.value?.id)
})

watch(bookmarkOgPreviewUrl, () => {
  bookmarkOgBroken.value = false
})

/** 有可用 OG 图才展示顶部 16:9 大图；无图或加载失败退回页头 Favicon。 */
const showBookmarkOgPreview = computed(() =>
  Boolean(bookmark.value && bookmarkOgPreviewUrl.value && !bookmarkOgBroken.value)
)

/** 书签正文摘要（优先自身 clues.summary，其次同 URL 自动提炼摘录）。 */
const bookmarkSummary = computed(() => {
  const current = bookmark.value
  if (!current) {
    return null
  }
  return resolveBookmarkSummaryDisplay(current, bookmarkAutoExtractItem.value)
})

/** 书签精简展示 URL（主操作条右侧轻提示）。 */
const bookmarkDisplayUrl = computed(() => {
  const current = bookmark.value
  if (!current) {
    return ''
  }
  return formatBookmarkDisplayUrl(current.payload.url)
})

const showExtractedBadge = computed(() => {
  const current = excerpt.value
  if (!current || current.payload.origin === 'auto_extract') {
    return false
  }
  const entry = autoExtractEntry.value
  return Boolean(entry && entry.id !== current.id)
})

/** 正文是否按 Markdown 排版（显示层；不改 selectedText）。 */
const excerptLooksMarkdown = computed(() => {
  const current = excerpt.value
  if (!current) {
    return false
  }
  return detectMarkdown(current.payload.selectedText, current.clues.captureEntry)
})

/** formatted = 排版；original = 原文 pre-wrap。仅 Markdown 时出现切换。 */
const excerptViewMode = ref<'formatted' | 'original'>('formatted')

/** 排版态标题刻度项（≥3）；书签/原文/不足时为空。 */
const headingScaleItems = ref<HeadingScaleItem[]>([])

const EXCERPT_VIEW_MODES = ['formatted', 'original'] as const

watch(excerptLooksMarkdown, looks => {
  if (!looks) {
    excerptViewMode.value = 'formatted'
    headingScaleItems.value = []
  }
})

watch(excerptViewMode, mode => {
  if (mode !== 'formatted') {
    headingScaleItems.value = []
  }
})

function onHeadingScaleItems(items: HeadingScaleItem[]): void {
  if (excerptViewMode.value !== 'formatted') {
    headingScaleItems.value = []
    return
  }
  headingScaleItems.value = items
}

/** 摘录视图双钮：方向键切换选中并移焦；首尾停住。 */
function onExcerptModeKeydown(
  event: KeyboardEvent,
  mode: (typeof EXCERPT_VIEW_MODES)[number]
): void {
  const index = EXCERPT_VIEW_MODES.indexOf(mode)
  if (index < 0) {
    return
  }
  let next = index
  if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
    next = Math.min(index + 1, EXCERPT_VIEW_MODES.length - 1)
  } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
    next = Math.max(index - 1, 0)
  } else {
    return
  }
  if (next === index) {
    return
  }
  event.preventDefault()
  excerptViewMode.value = EXCERPT_VIEW_MODES[next]!
  const group = (event.currentTarget as HTMLElement | null)?.closest('.detail-excerpt-mode')
  const buttons = group?.querySelectorAll<HTMLButtonElement>('.detail-excerpt-mode__btn')
  buttons?.[next]?.focus()
}

async function copySelectedTextOriginal(): Promise<void> {
  const text = excerpt.value?.payload.selectedText
  if (!text) {
    return
  }
  try {
    await navigator.clipboard.writeText(text)
    triggerMicroConfirm('detail:copy-original', 'success', {
      label: t('micro_confirm_copied'),
      confetti: true,
      announce: t('detail_copy_original_done')
    })
  } catch {
    triggerMicroConfirm('detail:copy-original', 'error', {
      label: t('micro_confirm_copy_failed'),
      labelIcon: 'circle_alert',
      announce: t('detail_copy_original_failed')
    })
    showToastError(t('detail_copy_original_failed'))
  }
}

/** Getting Started 等扩展页出处：可存库，但不展示「打开原文」。 */
const showOpenSource = computed(() => {
  const url = excerpt.value?.payload.sourceUrl
  return Boolean(url && isOpenableExternalSourceUrl(url))
})

/** 摘录页头创建时间：相对主文案 + 绝对悬停。 */
const createdAtLabels = computed(() => {
  const raw = excerpt.value?.createdAt
  if (!raw) {
    return null
  }
  return formatRelativeTime(raw, { t, locale: getUILanguage() })
})

/** 摘录页头最后编辑：与创建同刻则不展示（去重）。 */
const updatedAtLabels = computed(() => {
  const current = excerpt.value
  if (!current || !shouldShowDetailMetaUpdatedAt(current.createdAt, current.updatedAt)) {
    return null
  }
  return formatRelativeTime(current.updatedAt, { t, locale: getUILanguage() })
})

/** 书签收藏时刻 ISO：payload.chromeCreatedAt 优先，否则 createdAt。 */
const bookmarkSavedAtIso = computed(() => {
  const current = bookmark.value
  if (!current) {
    return null
  }
  return current.payload.chromeCreatedAt?.trim() || current.createdAt || null
})

/** 书签页头收藏时间：与重点详情对齐，相对主文案 + 绝对悬停。 */
const bookmarkSavedAtLabels = computed(() => {
  const raw = bookmarkSavedAtIso.value
  if (!raw) {
    return null
  }
  return formatRelativeTime(raw, { t, locale: getUILanguage() })
})

/** 书签页头最近打开时刻 ISO；未打开不占位。 */
const bookmarkLastOpenedAtIso = computed(() => {
  const raw = bookmark.value?.clues.lastOpenedAt?.trim()
  return raw && raw.length > 0 ? raw : null
})

/** 书签页头最近打开时间：与重点详情对齐，相对主文案 + 绝对悬停。 */
const bookmarkLastOpenedAtLabels = computed(() => {
  const raw = bookmarkLastOpenedAtIso.value
  if (!raw) {
    return null
  }
  return formatRelativeTime(raw, { t, locale: getUILanguage() })
})

/** 书签打开次数痕迹：openCount>0 才显示（最近打开时间已独立配 history icon 展示）。 */
const bookmarkOpenTraceLabel = computed(() => {
  const count = bookmark.value?.clues.openCount ?? 0
  if (count <= 0) {
    return null
  }
  return t('detail_bookmark_open_count', [String(count)])
})

/** 录入方式 title/aria key；缺省不占位。 */
const excerptCaptureKindLabelKey = computed(() =>
  resolveDetailCaptureKindLabelKey(excerptSource.value?.kind ?? null)
)

/** 录入方式纯 icon；与 label key 成对。 */
const excerptCaptureKindIcon = computed(() =>
  resolveDetailCaptureKindIcon(excerptSource.value?.kind ?? null)
)

/** 摘录页头云同步三态；不适用（未登录/未开同步/非摘录）→ null。 */
const excerptCloudSyncState = computed(() => {
  const current = excerpt.value
  const ctx = cloudSyncContext.value
  if (!current || !ctx) {
    return null
  }
  return resolveMemoryCloudSyncVisualState({
    itemType: current.type,
    signedIn: ctx.signedIn,
    syncEnabled: ctx.syncEnabled,
    lastPushedAt: ctx.lastPushedAt,
    updatedAt: current.updatedAt,
    syncRuntime: ctx.syncRuntime
  })
})

/** enrichment tags；空数组不渲染标签行。 */
const excerptTags = computed(() => {
  const tags = excerpt.value?.clues.tags ?? []
  return tags.map(tag => tag.trim()).filter(tag => tag.length > 0)
})

/** 来源行：优先 sourceLabel，否则可开 URL 时用域名/页名。 */
const excerptSourceDisplay = computed(() => {
  const source = excerptSource.value
  if (!source) {
    return null
  }
  const label = source.sourceLabel?.trim() || source.provenanceLabel.trim()
  if (!label) {
    return null
  }
  const href =
    source.sourceUrl && isOpenableExternalSourceUrl(source.sourceUrl) ? source.sourceUrl : undefined
  return { label, href }
})

const locatingSource = ref(false)

/** 详情页来源旁「回到原文位置」：新标签打开原页并在页内定位高亮划词原文。 */
async function locateExcerptInSource(): Promise<void> {
  const current = excerpt.value
  const href = excerptSourceDisplay.value?.href
  if (!current || !href || locatingSource.value) {
    return
  }
  locatingSource.value = true
  try {
    const response = await callBackground('OPEN_SOURCE_AND_LOCATE_EXCERPT', {
      url: href,
      selectedText: current.payload.selectedText,
      ...(current.payload.contextBefore ? { contextBefore: current.payload.contextBefore } : {}),
      ...(current.payload.contextAfter ? { contextAfter: current.payload.contextAfter } : {})
    })
    if (!response.ok) {
      showToastError(t('detail_locate_source_failed'))
    }
  } catch {
    showToastError(t('detail_locate_source_failed'))
  } finally {
    locatingSource.value = false
  }
}

/**
 * 页头是否走摘录改版壳：ready 摘录、或 loading 且非书签骨架。
 */
const showExcerptPageHeader = computed(() => {
  if (viewState.value === 'ready' && excerpt.value) {
    return true
  }
  if (viewState.value === 'loading' && detailSkeletonKind.value !== 'bookmark') {
    return true
  }
  return false
})

/**
 * 页头是否走书签青玉档案页壳（方案 A 骨架：外置大标题 + 域名/时间/打开记录 + 文件夹路径）。
 * ready 书签、或 loading 且书签骨架走本壳；异常空态仍用固定页头。
 */
const showBookmarkPageHeader = computed(() => {
  if (viewState.value === 'ready' && bookmark.value) {
    return true
  }
  if (viewState.value === 'loading' && detailSkeletonKind.value === 'bookmark') {
    return true
  }
  return false
})

/** 同站其他收藏列表使用的紧凑日期（月日或年月日）。 */
function formatBookmarkShortDate(raw: string): string {
  const date = new Date(raw)
  if (Number.isNaN(date.getTime())) {
    return ''
  }
  const sameYear = date.getFullYear() === new Date().getFullYear()
  return date.toLocaleDateString(getUILanguage(), {
    ...(sameYear ? {} : { year: 'numeric' }),
    month: 'short',
    day: 'numeric'
  })
}

async function copyBookmarkUrl(): Promise<void> {
  const url = bookmark.value?.payload.url
  if (!url) {
    return
  }
  try {
    await navigator.clipboard.writeText(url)
    triggerMicroConfirm('detail:copy-bookmark-url', 'success', {
      label: t('micro_confirm_copied'),
      announce: t('detail_bookmark_copy_link_done')
    })
  } catch {
    triggerMicroConfirm('detail:copy-bookmark-url', 'error', {
      label: t('micro_confirm_copy_failed'),
      labelIcon: 'circle_alert',
      announce: t('detail_bookmark_copy_link_failed')
    })
    showToastError(t('detail_bookmark_copy_link_failed'))
  }
}

async function refreshBookmarkContext(current: BookmarkMemoryItem): Promise<void> {
  const gen = ++bookmarkContextGen
  bookmarkFolderPath.value = []
  sameSiteBookmarks.value = []
  bookmarkAutoExtractItem.value = null
  bookmarkOgBroken.value = false

  const detailPageUrl = chrome.runtime.getURL('detail.html')

  // 1. 来源文件夹路径（来自书签树索引；无权限或未命中静默降级不占位）
  const folderTask = (async () => {
    try {
      const response = (await callBackground(
        'GET_BOOKMARK_VAULT_TREE',
        {}
      )) as GetBookmarkVaultTreeResponse
      if (gen !== bookmarkContextGen) {
        return
      }
      if (response.ok && 'index' in response) {
        bookmarkFolderPath.value = resolveBookmarkFolderPath(response.index, {
          id: current.id,
          chromeBookmarkId: current.payload.chromeBookmarkId,
          url: current.payload.url
        })
      }
    } catch {
      // 忽略：无书签树权限或读失败时不展示文件夹路径
    }
  })()

  // 2. 同站其他收藏（本机已入库书签按域名归集）
  const sameSiteTask = (async () => {
    const domain = current.payload.domain.trim()
    if (!domain) {
      return
    }
    try {
      const response = await listMemoryItems({
        type: 'bookmark',
        query: domain,
        limit: 50
      })
      if (gen !== bookmarkContextGen) {
        return
      }
      if (response.ok && 'items' in response) {
        sameSiteBookmarks.value = selectSameSiteBookmarks(response.items, current, detailPageUrl)
      }
    } catch {
      // 忽略：同站附栏非关键路径，失败不阻塞详情
    }
  })()

  // 3. 正文摘要兜底：自身无 clues.summary 时查同 URL 自动提炼摘录
  const summaryTask = (async () => {
    if (current.clues.summary?.trim()) {
      return
    }
    try {
      const indexResp = await listAutoExtractIndex()
      if (gen !== bookmarkContextGen || !indexResp.ok || !('entries' in indexResp)) {
        return
      }
      const index = buildAutoExtractUrlIndex(indexResp.entries, detailPageUrl)
      const matched = resolveAutoExtractEntryForUrl(index, current.payload.url)
      if (!matched) {
        return
      }
      const detailResp = await getMemoryItem({ id: matched.id })
      if (gen !== bookmarkContextGen) {
        return
      }
      if (detailResp.ok && 'item' in detailResp && detailResp.item.type === 'text_excerpt') {
        bookmarkAutoExtractItem.value = detailResp.item
      }
    } catch {
      // 忽略：无提炼摘录时降级为诚实索引提示
    }
  })()

  await Promise.all([folderTask, sameSiteTask, summaryTask])
}

async function openTagInVault(tag: string): Promise<void> {
  const query = tag.trim()
  if (!query) {
    return
  }
  vaultOpenError.value = ''
  try {
    await openExtensionVaultPage({ query })
  } catch {
    vaultOpenError.value = t('error_open_vault')
  }
}

function readMemoryIdFromLocation(): string | null {
  const id = new URLSearchParams(window.location.search).get('id')?.trim()
  return id && id.length > 0 ? id : null
}

async function handleOpenVault() {
  vaultOpenError.value = ''
  try {
    await openExtensionVaultPage()
  } catch {
    vaultOpenError.value = t('error_open_vault')
  }
}

/** 读完关闭：回重点本并关当前详情标签；无确认弹窗 */
async function closeDetailPage(): Promise<void> {
  vaultOpenError.value = ''
  try {
    await returnToExtensionVaultAndCloseCurrent()
  } catch {
    vaultOpenError.value = t('error_open_vault')
  }
}

async function loadDetail() {
  const id = readMemoryIdFromLocation()
  if (!id) {
    viewState.value = 'missing_id'
    return
  }

  viewState.value = 'loading'
  errorMessage.value = ''
  item.value = null

  try {
    const response = await getMemoryItem({ id })
    if (!response.ok) {
      viewState.value = response.errorCode === 'MEMORY_NOT_FOUND' ? 'not_found' : 'error'
      errorMessage.value = tMemoryError(response.errorCode)
      return
    }

    if (!('item' in response)) {
      viewState.value = 'error'
      errorMessage.value = t('detail_invalid_response')
      return
    }

    item.value = response.item
    if (response.item.type === 'bookmark') {
      // 进书签详情本身不记 openCount；点「打开原文」才记
      viewState.value = 'ready'
      autoExtractEntry.value = null
      void refreshBookmarkContext(response.item)
    } else if (response.item.type === 'text_excerpt') {
      viewState.value = 'ready'
      bookmarkContextGen += 1
      bookmarkFolderPath.value = []
      sameSiteBookmarks.value = []
      bookmarkAutoExtractItem.value = null
      void refreshDetailAutoExtractBadge(response.item)
      void refreshCloudSyncContext()
      void refreshDeleteNotesSnapshot(response.item.id)
      void recordMemoryOpen({ id: response.item.id }).catch(() => {
        // 忽略：打开记录失败不影响详情展示
      })
    } else {
      // 未知类型才 wrong_type
      viewState.value = 'wrong_type'
      autoExtractEntry.value = null
    }
  } catch {
    viewState.value = 'error'
    errorMessage.value = t('detail_load_failed')
  }
}

async function refreshDetailAutoExtractBadge(current: TextExcerptMemoryItem): Promise<void> {
  if (current.payload.origin === 'auto_extract' || !current.payload.sourceUrl) {
    autoExtractEntry.value = null
    return
  }
  try {
    const response = await listAutoExtractIndex()
    if (!response.ok || !('entries' in response)) {
      autoExtractEntry.value = null
      return
    }
    const index = buildAutoExtractUrlIndex(response.entries, chrome.runtime.getURL('detail.html'))
    autoExtractEntry.value = resolveAutoExtractEntryForUrl(index, current.payload.sourceUrl)
  } catch {
    autoExtractEntry.value = null
  }
}

const excerptSource = computed(() => {
  const current = excerpt.value
  return current ? resolveTextExcerptSource(current) : null
})

/** 手动摘录：正式标题仅 llm/user；derived/缺省显示生成中占位。 */
const isManualExcerpt = computed(() => excerptSource.value?.kind === 'manual')

/** 手动摘录标题仍待生成（derived / 缺省 titleSource）。 */
const isManualTitlePending = computed(() => {
  const current = excerpt.value
  return Boolean(current && isManualExcerptTitlePending(current))
})

/**
 * 标题行可见文案：
 * - 手动 + 正式来源 → clues.title
 * - 手动 + 待生成 → 空（模板用占位文案，禁露派生截断）
 * - 网页划重点 + 正式来源（user/llm）且 clues.title 非空 → clues.title
 * - 网页划重点未自定义 → pageTitle（不动 payload.pageTitle 原文证据）
 */
const excerptHeaderTitle = computed(() => {
  const current = excerpt.value
  if (!current) {
    return ''
  }
  if (isManualExcerpt.value) {
    if (isFormalExcerptTitleSource(current.clues.titleSource)) {
      return current.clues.title?.trim() ?? ''
    }
    return ''
  }
  if (isFormalExcerptTitleSource(current.clues.titleSource)) {
    const formalTitle = current.clues.title?.trim()
    if (formalTitle) {
      return formalTitle
    }
  }
  return current.payload.pageTitle.trim()
})

const titleEditing = ref(false)
const titleDraft = ref('')
const titleSaving = ref(false)
const titleError = ref('')
const titleEditInputId = 'detail-excerpt-title-edit'

function beginEditExcerptTitle(): void {
  if (!excerpt.value || titleSaving.value) {
    return
  }
  // 待生成时编辑框从空开始，不预填派生截断
  titleDraft.value = isManualTitlePending.value ? '' : excerptHeaderTitle.value
  titleError.value = ''
  titleEditing.value = true
}

function onExcerptTitleDraftInput(value: string): void {
  titleDraft.value = value
  if (titleError.value) {
    titleError.value = ''
  }
}

function cancelEditExcerptTitle(): void {
  if (titleSaving.value) {
    return
  }
  titleEditing.value = false
  titleDraft.value = ''
  titleError.value = ''
}

async function saveEditExcerptTitle(): Promise<void> {
  const current = excerpt.value
  if (!current || titleSaving.value) {
    return
  }
  const next = titleDraft.value.trim()
  // 空标题不保存，回退原值
  if (!next) {
    cancelEditExcerptTitle()
    return
  }
  if (next === excerptHeaderTitle.value) {
    cancelEditExcerptTitle()
    return
  }
  titleSaving.value = true
  titleError.value = ''
  try {
    const response = await updateMemoryTitle({ id: current.id, title: next })
    if (!response.ok || !('item' in response) || !response.item) {
      // 失败留在编辑态、保留草稿、原地红边+浮文（禁 toast 双报）
      titleError.value = t('detail_excerpt_title_save_failed')
      return
    }
    item.value = response.item
    titleEditing.value = false
    titleDraft.value = ''
    titleError.value = ''
    void nextTick(() => {
      triggerMicroConfirm('detail:rename-title', 'success', {
        label: t('micro_confirm_saved'),
        labelIcon: 'check',
        announce: t('detail_save_excerpt_title')
      })
    })
  } catch {
    titleError.value = t('detail_excerpt_title_save_failed')
  } finally {
    titleSaving.value = false
  }
}

function openExtractDetail(): void {
  const href = autoExtractEntry.value?.href
  if (!href) {
    return
  }
  window.open(href, '_blank', 'noopener,noreferrer')
}

const deleteConfirmBody = computed(() => t('detail_delete_confirm'))

const deleteConfirmNotesCallout = computed(() => {
  if (deleteNotesCount.value < 1) return ''
  return t('detail_delete_confirm_notes', [String(deleteNotesCount.value)])
})

async function refreshDeleteNotesSnapshot(memoryItemId: string): Promise<void> {
  try {
    const response = await listNoteEntries({ memoryItemId })
    if (!response.ok || !('noteEntries' in response)) {
      deleteNotesCount.value = 0
      deleteNotesForShred.value = []
      return
    }
    const alive = response.noteEntries.filter(isNoteEntryAlive)
    deleteNotesCount.value = alive.length
    deleteNotesForShred.value = alive.map(entry => ({
      time: formatNoteTimelineCreatedAt(entry.createdAt),
      text: entry.body
    }))
  } catch {
    deleteNotesCount.value = 0
    deleteNotesForShred.value = []
  }
}

function buildDetailShredSheet(current: TextExcerptMemoryItem): DetailShredSheetInput {
  const title = excerptHeaderTitle.value.trim() || current.payload.pageTitle.trim() || current.id
  const source = resolveTextExcerptSource(current)
  const sourceLabel = [
    createdAtLabels.value?.relative,
    excerptCaptureKindLabelKey.value ? t(excerptCaptureKindLabelKey.value) : '',
    source?.sourceLabel || source?.domain || current.payload.pageTitle
  ]
    .filter(Boolean)
    .join(' · ')
  // 真实按自然换行分段；禁止模拟拼接假文本
  const bodyTexts = current.payload.selectedText
    .split(/\n+/)
    .map(segment => segment.trim())
    .filter(segment => segment.length > 0)
  return {
    title,
    sourceLabel,
    bodyTexts: bodyTexts.length > 0 ? bodyTexts : [current.payload.selectedText],
    notes: deleteNotesForShred.value
  }
}

function openDeleteConfirm() {
  if (deleting.value || shredActive.value || !excerpt.value) {
    return
  }
  deleteConfirmError.value = ''
  void refreshDeleteNotesSnapshot(excerpt.value.id)
  deleteConfirmOpen.value = true
}

function closeDeleteConfirm() {
  if (deleting.value || shredActive.value) {
    return
  }
  deleteConfirmOpen.value = false
  deleteConfirmError.value = ''
}

function clearAutoReturnTimer(): void {
  if (autoReturnTimer) {
    window.clearTimeout(autoReturnTimer)
    autoReturnTimer = 0
  }
}

async function performReturnToVaultAfterDelete(): Promise<void> {
  vaultOpenError.value = ''
  try {
    await writeDetailDeleteSuccessNotice()
  } catch {
    // 忽略：写入重点本提示标记失败不阻塞返回
  }
  try {
    await returnToExtensionVaultAfterDelete()
  } catch {
    vaultOpenError.value = t('error_open_vault')
  }
}

function finishShredSuccess(instant: boolean): void {
  clearAutoReturnTimer()
  shredActive.value = false
  shredSheet.value = null
  deleteReturning.value = true
  deleting.value = false
  if (instant) {
    void performReturnToVaultAfterDelete()
    return
  }
  autoReturnTimer = window.setTimeout(() => {
    autoReturnTimer = 0
    void performReturnToVaultAfterDelete()
  }, DETAIL_DELETE_AUTO_RETURN_DELAY_MS)
}

function finishShredRestored(): void {
  clearAutoReturnTimer()
  shredActive.value = false
  shredSheet.value = null
  deleteReturning.value = false
  deleting.value = false
  if (!errorMessage.value) {
    errorMessage.value = t('detail_delete_failed')
  }
  void nextTick(() => {
    document
      .querySelector<HTMLButtonElement>('[data-testid="detail-delete"]')
      ?.focus({ preventScroll: true })
  })
}

async function confirmDelete() {
  const current = excerpt.value
  if (!current || deleting.value || shredActive.value || deleteReturning.value) {
    return
  }

  deleting.value = true
  deleteConfirmError.value = ''
  errorMessage.value = ''
  // 成功前不关确认窗：失败切重试 + 原因贴钮旁（禁提前关）

  shredApiOutcome.value = 'pending'
  const playRitual = interfaceAnimationEnabled()

  try {
    const response = await deleteMemoryItem({ id: current.id })
    if (!response.ok) {
      shredApiOutcome.value = 'failure'
      const msg = tMemoryError(response.errorCode)
      deleteConfirmError.value = msg
      // 页级红错不与弹窗双报；弹窗内已有 error+重试
      return
    }
    shredApiOutcome.value = 'success'
    deleteConfirmOpen.value = false
    if (playRitual) {
      shredSheet.value = buildDetailShredSheet(current)
      shredActive.value = true
    } else {
      shredSheet.value = null
      // 动画总开关关 / RM：删除成功后直接返回重点本
      finishShredSuccess(true)
    }
    // 有仪式：等 DetailShredderRitual @done 后停留约 600ms 自动返回
  } catch {
    shredApiOutcome.value = 'failure'
    deleteConfirmError.value = t('detail_delete_failed')
  } finally {
    if (deleteConfirmOpen.value) {
      deleting.value = false
    }
  }
}

function handleDelete() {
  openDeleteConfirm()
}

function onShredDone(): void {
  if (shredApiOutcome.value === 'failure') {
    finishShredRestored()
    return
  }
  finishShredSuccess(false)
}

function onShredRestored(): void {
  finishShredRestored()
}

function onShredSkip(): void {
  if (shredApiOutcome.value === 'success') {
    finishShredSuccess(true)
  } else if (shredApiOutcome.value === 'failure') {
    finishShredRestored()
  }
  // pending：等 API；跳过只收动画，outcome 到了再收尾由组件处理
}

/** 时间轴变更后重读条目，刷新兼容投影（clues.note）及删除批注快照。 */
async function onNoteTimelineChanged(): Promise<void> {
  const current = item.value
  if (!current) {
    return
  }
  if (current.type === 'text_excerpt') {
    void refreshDeleteNotesSnapshot(current.id)
  }
  try {
    const response = await getMemoryItem({ id: current.id })
    if (response.ok && 'item' in response && response.item) {
      item.value = response.item
    }
  } catch {
    // 忽略：投影刷新失败不影响时间轴本体
  }
}

/** 书签详情：先记 openCount，再开原页新标签。 */
function openBookmarkOriginal(): void {
  const current = bookmark.value
  if (!current) {
    return
  }
  void recordMemoryOpen({ id: current.id }).catch(() => {
    // 忽略：打开记录失败不影响导航
  })
  window.open(current.payload.url, '_blank', 'noopener,noreferrer')
}

onMounted(() => {
  void loadDetail()
})

onBeforeUnmount(() => {
  clearAutoReturnTimer()
})
</script>

<template>
  <AppToastHost />
  <AppScrollJump target="document" />
  <DetailHeadingScaleNav
    v-if="headingScaleItems.length > 0"
    :items="headingScaleItems"
    :suppressed="shredActive || deleteReturning"
    :collapse-expanded="deleteConfirmOpen"
  />
  <main class="detail-shell">
    <!-- 顶栏与金库/设置同宽外层；阅读栏另居中，切页 Logo/右上图标零横跳 -->
    <header class="detail-chrome-header">
      <AppPageHeader
        class="detail-header-top"
        @navigate-error="showToastError"
        @sign-in="() => handlePageHeaderSignIn(showToastError)"
        @open-probe-console="() => handlePageHeaderOpenProbeConsole(showToastError)"
      />
    </header>

    <div
      class="detail-reading"
      :class="{
        'detail-reading--excerpt': showExcerptPageHeader,
        'detail-reading--bookmark': showBookmarkPageHeader
      }"
    >
      <header class="detail-header">
        <!-- 摘录改版页头：大标题=摘录标题；删除居右；二级信息单行缺项不占位 -->
        <template v-if="showExcerptPageHeader">
          <div
            class="detail-header-title-row"
            :class="{ 'detail-content--returning': deleteReturning }"
          >
            <template v-if="viewState === 'ready' && excerpt">
              <AppInlineEditable
                class="detail-title ui-page-title detail-title-inline"
                :class="{ 'detail-title--pending': isManualTitlePending && !titleEditing }"
                :display-value="isManualTitlePending ? '' : excerptHeaderTitle"
                :placeholder="isManualTitlePending ? t('detail_excerpt_title_generating') : ''"
                :is-placeholder="isManualTitlePending"
                :editing="titleEditing"
                :draft="titleDraft"
                :saving="titleSaving"
                :error="titleError"
                :maxlength="MANUAL_TEXT_EXCERPT_TITLE_MAX_LENGTH"
                :wrap-display="true"
                :aria-label="t('detail_edit_excerpt_title')"
                :display-title="
                  !isManualTitlePending && excerptHeaderTitle
                    ? excerptHeaderTitle
                    : t('detail_edit_excerpt_title')
                "
                confirm-channel="detail:rename-title"
                :editor-id="titleEditInputId"
                display-test-id="detail-title-inline-trigger"
                editor-test-id="detail-title-inline-edit"
                error-test-id="detail-title-inline-error"
                confirm-test-id="detail-title-inline-confirm"
                role="heading"
                aria-level="1"
                :aria-busy="isManualTitlePending && !titleEditing ? 'true' : undefined"
                @start="beginEditExcerptTitle"
                @update:draft="onExcerptTitleDraftInput"
                @commit="saveEditExcerptTitle"
                @cancel="cancelEditExcerptTitle"
              />
            </template>
            <template v-else>
              <h1
                class="detail-title ui-page-title"
                :title="
                  viewState === 'ready' && excerptHeaderTitle ? excerptHeaderTitle : undefined
                "
              >
                <template v-if="viewState === 'loading'">&nbsp;</template>
                <template v-else>{{ excerptHeaderTitle || '\u00a0' }}</template>
              </h1>
            </template>
            <div
              class="detail-title-actions"
              :class="{ 'detail-title-actions--shredding': shredActive }"
            >
              <AppIconButton
                type="button"
                class="detail-delete"
                tone="danger"
                data-testid="detail-delete"
                :title="deleting ? t('detail_deleting') : t('detail_delete')"
                :aria-label="deleting ? t('detail_deleting') : t('detail_delete')"
                :disabled="viewState !== 'ready' || deleting"
                @click="handleDelete"
              >
                <AppIcon name="delete" size="18px" />
              </AppIconButton>
            </div>
          </div>

          <p
            v-if="viewState === 'ready' && excerpt"
            class="detail-header-meta"
            :class="{ 'detail-content--returning': deleteReturning }"
            :aria-label="t('detail_header_meta_aria')"
          >
            <MemoryTypeIcon
              class="detail-header-meta__type"
              target="text_excerpt"
              :label="t('type_label_excerpt')"
            />
            <span
              v-if="createdAtLabels && excerpt"
              class="detail-header-meta__item detail-header-meta__time"
              data-testid="detail-meta-created-at"
              :title="createdAtLabels.absolute"
            >
              <span
                class="detail-header-meta__time-icon"
                role="img"
                :title="t('detail_meta_created_at_icon')"
                :aria-label="t('detail_meta_created_at_icon')"
              >
                <AppIcon name="calendar_plus" size="12px" />
              </span>
              <time :datetime="excerpt.createdAt">{{ createdAtLabels.relative }}</time>
            </span>
            <span
              v-if="updatedAtLabels && excerpt"
              class="detail-header-meta__item detail-header-meta__time"
              data-testid="detail-meta-updated-at"
              :title="updatedAtLabels.absolute"
            >
              <span
                class="detail-header-meta__time-icon"
                role="img"
                :title="t('detail_meta_updated_at_icon')"
                :aria-label="t('detail_meta_updated_at_icon')"
              >
                <AppIcon name="history" size="12px" />
              </span>
              <time :datetime="excerpt.updatedAt">{{ updatedAtLabels.relative }}</time>
            </span>
            <span
              v-if="excerptCaptureKindIcon && excerptCaptureKindLabelKey"
              class="detail-header-meta__item detail-header-meta__capture-kind"
              data-testid="detail-meta-capture-kind"
              role="img"
              :title="t(excerptCaptureKindLabelKey)"
              :aria-label="t(excerptCaptureKindLabelKey)"
            >
              <AppIcon :name="excerptCaptureKindIcon" size="12px" />
            </span>
            <span
              v-if="excerptSourceDisplay?.href"
              class="detail-header-meta__item detail-header-meta__source"
            >
              <a
                class="detail-header-meta__link"
                :href="excerptSourceDisplay.href"
                target="_blank"
                rel="noopener noreferrer"
                :title="excerptSourceDisplay.label"
                >{{ excerptSourceDisplay.label }}</a
              >
              <AppIconButton
                type="button"
                class="detail-locate-source"
                data-testid="detail-locate-source"
                :title="t('detail_locate_source')"
                :aria-label="t('detail_locate_source')"
                :disabled="locatingSource"
                @click="locateExcerptInSource"
              >
                <AppIcon name="locate_fixed" size="14px" />
              </AppIconButton>
            </span>
            <span
              v-else-if="excerptSourceDisplay"
              class="detail-header-meta__item"
              :title="excerptSourceDisplay.label"
              >{{ excerptSourceDisplay.label }}</span
            >
            <button
              v-if="showExtractedBadge"
              type="button"
              class="detail-header-meta__item detail-extracted-badge"
              :title="t('vault_extracted_badge')"
              :aria-label="t('vault_extracted_badge')"
              @click="openExtractDetail"
            >
              <AppIcon name="sparkles" size="12px" />
              {{ t('vault_extracted_badge') }}
            </button>
            <MemoryCloudSyncIcon
              v-if="excerptCloudSyncState"
              class="detail-header-meta__sync"
              :state="excerptCloudSyncState"
            />
          </p>
          <p
            v-else-if="viewState === 'loading'"
            class="detail-header-meta detail-header-meta--slot"
          >
            <span class="detail-value-slot detail-value-slot--time" />
            <span class="detail-value-slot detail-value-slot--domain" />
          </p>
        </template>

        <!-- 书签青玉档案页头（方案 A 骨架：外置大标题 + 域名/时间/打开记录 + 文件夹路径） -->
        <template v-else-if="showBookmarkPageHeader">
          <div class="detail-header-title-row">
            <span
              v-if="viewState === 'ready' && bookmark && !showBookmarkOgPreview"
              class="detail-bookmark-favicon"
              aria-hidden="true"
            >
              <AppVaultItemFavicon
                :page-url="bookmark.payload.url"
                fallback-icon="bookmark"
                :size="20"
              />
            </span>
            <h1
              class="detail-title ui-page-title"
              :title="
                viewState === 'ready' && bookmark
                  ? bookmark.payload.title.trim() || undefined
                  : undefined
              "
            >
              <template v-if="viewState === 'loading'">&nbsp;</template>
              <template v-else-if="bookmark">{{
                bookmark.payload.title.trim() || '\u00a0'
              }}</template>
            </h1>
          </div>

          <p v-if="viewState === 'ready' && bookmark" class="detail-header-meta">
            <MemoryTypeIcon
              class="detail-header-meta__type"
              target="bookmark"
              :label="t('type_label_bookmark')"
            />
            <span
              v-if="bookmarkSavedAtLabels && bookmarkSavedAtIso"
              class="detail-header-meta__item detail-header-meta__time"
              data-testid="detail-bookmark-meta-saved-at"
              :title="bookmarkSavedAtLabels.absolute"
            >
              <span
                class="detail-header-meta__time-icon"
                role="img"
                :title="t('detail_meta_saved_at_icon')"
                :aria-label="t('detail_meta_saved_at_icon')"
              >
                <AppIcon name="calendar_plus" size="12px" />
              </span>
              <time :datetime="bookmarkSavedAtIso">{{ bookmarkSavedAtLabels.relative }}</time>
            </span>
            <span
              v-if="bookmarkLastOpenedAtLabels && bookmarkLastOpenedAtIso"
              class="detail-header-meta__item detail-header-meta__time"
              data-testid="detail-bookmark-meta-last-opened-at"
              :title="bookmarkLastOpenedAtLabels.absolute"
            >
              <span
                class="detail-header-meta__time-icon"
                role="img"
                :title="t('detail_meta_last_opened_at_icon')"
                :aria-label="t('detail_meta_last_opened_at_icon')"
              >
                <AppIcon name="history" size="12px" />
              </span>
              <time :datetime="bookmarkLastOpenedAtIso">{{
                bookmarkLastOpenedAtLabels.relative
              }}</time>
            </span>
            <span
              v-if="bookmarkOpenTraceLabel"
              class="detail-header-meta__item detail-bookmark-open-trace"
              :title="bookmarkOpenTraceLabel"
              >{{ bookmarkOpenTraceLabel }}</span
            >
            <a
              v-if="bookmark.payload.domain"
              class="detail-header-meta__item detail-header-meta__link"
              :href="bookmark.payload.url"
              target="_blank"
              rel="noopener noreferrer"
              :title="bookmark.payload.domain"
              @click.prevent="openBookmarkOriginal"
              >{{ bookmark.payload.domain }}</a
            >
          </p>
          <p
            v-else-if="viewState === 'loading'"
            class="detail-header-meta detail-header-meta--slot"
          >
            <MemoryTypeIcon
              class="detail-header-meta__type"
              target="bookmark"
              :label="t('type_label_bookmark')"
            />
            <span class="detail-value-slot detail-value-slot--domain" />
            <span class="detail-value-slot detail-value-slot--time" />
          </p>

          <nav
            v-if="viewState === 'ready' && bookmark && bookmarkFolderPath.length > 0"
            class="detail-bookmark-folder"
            :aria-label="t('detail_bookmark_folder_aria')"
          >
            <AppIcon
              name="folder"
              size="12px"
              class="detail-bookmark-folder__icon"
              aria-hidden="true"
            />
            <span
              v-for="(segment, idx) in bookmarkFolderPath"
              :key="`${idx}-${segment}`"
              class="detail-bookmark-folder__entry"
            >
              <span v-if="idx > 0" class="detail-bookmark-folder__sep" aria-hidden="true">/</span>
              <span
                :class="
                  idx === bookmarkFolderPath.length - 1
                    ? 'detail-bookmark-folder__leaf'
                    : 'detail-bookmark-folder__segment'
                "
                >{{ segment }}</span
              >
            </span>
          </nav>
        </template>

        <!-- 异常空态：固定页头标题；副标题旧槽已退役 -->
        <template v-else>
          <h1 class="detail-title ui-page-title">{{ t('detail_title') }}</h1>
        </template>

        <!-- 仅 ready 态在页头报错；异常空态各自槽位已有 vaultOpenError -->
        <p v-if="vaultOpenError && viewState === 'ready'" class="detail-action-error" role="alert">
          {{ vaultOpenError }}
        </p>
      </header>

      <template v-if="viewState === 'loading'">
        <p class="ui-visually-hidden detail-visually-hidden" role="status">
          {{ t('detail_loading') }}
        </p>
        <!--
          DEF-22：type=bookmark 骨架镜像 ready。
          摘录：页头标题/二级行已同几何占位；禁再挂短正文/工具栏假壳（88px 体 + 常驻
          Markdown 双钮会在 ready 换真高 / 非 MD 卸钮时下推附注，且撑出文档滚动条
          → 无 gutter 时整壳横移，cls-probe 归因 main.detail-shell）。
        -->
        <article
          v-if="detailSkeletonKind === 'bookmark'"
          class="detail-article detail-article--bookmark detail-pending detail-pending--bookmark"
          aria-hidden="true"
        >
          <div class="detail-bookmark-body">
            <p class="detail-bookmark-index-only ui-muted-meta">
              <AppIcon
                name="info"
                size="16px"
                class="detail-bookmark-index-only__icon"
                aria-hidden="true"
              />
              <span>{{ t('detail_bookmark_index_only') }}</span>
            </p>

            <div class="detail-actions detail-actions--bookmark-primary">
              <AppButtonGroup class="detail-actions-primary">
                <AppButton type="button" variant="filled" disabled>
                  <AppIcon name="open_in_new" size="18px" />
                  {{ t('detail_open_bookmark') }}
                </AppButton>
                <AppButton
                  type="button"
                  variant="outlined"
                  class="detail-bookmark-copy-btn"
                  disabled
                >
                  <AppIcon name="content_copy" size="16px" />
                  {{ t('detail_bookmark_copy_link') }}
                </AppButton>
              </AppButtonGroup>
            </div>

            <section class="detail-note" :aria-label="t('detail_note_label')">
              <div class="detail-note-head">
                <h2 class="detail-note-label">{{ t('detail_note_label') }}</h2>
                <!-- DEF-21：与 ready AppIconButton 同几何，禁标题行跳 -->
                <AppIconButton
                  type="button"
                  :title="t('detail_note_add_aria')"
                  :aria-label="t('detail_note_add_aria')"
                  disabled
                >
                  <AppIcon name="message_square_plus" size="18px" />
                </AppIconButton>
              </div>
              <div class="detail-value-slot detail-value-slot--note" />
            </section>
          </div>
        </article>
      </template>

      <AppEmptyState
        v-else-if="viewState === 'missing_id'"
        icon="circle_alert"
        role="alert"
        :title="t('detail_missing_id_title')"
        :description="t('detail_missing_id_body')"
      >
        <template #action>
          <AppButton
            type="button"
            data-testid="detail-missing-id-open-vault"
            :title="t('detail_open_vault')"
            :aria-label="t('detail_open_vault')"
            variant="outlined"
            @click="handleOpenVault"
          >
            <AppIcon name="library_books" size="18px" />
            {{ t('detail_open_vault') }}
          </AppButton>
          <p v-if="vaultOpenError" class="detail-action-error" role="alert">{{ vaultOpenError }}</p>
        </template>
      </AppEmptyState>

      <AppEmptyState
        v-else-if="viewState === 'not_found'"
        icon="search_x"
        role="alert"
        :title="t('detail_not_found_title')"
        :description="errorMessage || t('detail_not_found_body')"
      >
        <template #action>
          <AppButtonGroup>
            <AppButton
              type="button"
              variant="outlined"
              data-testid="detail-not-found-retry"
              :title="t('detail_retry')"
              :aria-label="t('detail_retry')"
              @click="loadDetail"
            >
              <AppIcon name="refresh" size="18px" />
              <span>{{ t('detail_retry') }}</span>
            </AppButton>
            <AppButton
              type="button"
              data-testid="detail-not-found-open-vault"
              :title="t('detail_open_vault')"
              :aria-label="t('detail_open_vault')"
              variant="outlined"
              @click="handleOpenVault"
            >
              <AppIcon name="library_books" size="18px" />
              {{ t('detail_open_vault') }}
            </AppButton>
          </AppButtonGroup>
          <p v-if="vaultOpenError" class="detail-action-error" role="alert">{{ vaultOpenError }}</p>
        </template>
      </AppEmptyState>

      <AppEmptyState
        v-else-if="viewState === 'error'"
        icon="circle_alert"
        role="alert"
        :title="t('detail_error_title')"
        :description="errorMessage"
      >
        <template #action>
          <AppButton
            type="button"
            variant="outlined"
            data-testid="detail-error-retry"
            :title="t('detail_retry')"
            :aria-label="t('detail_retry')"
            @click="loadDetail"
          >
            <AppIcon name="refresh" size="18px" />
            <span>{{ t('detail_retry') }}</span>
          </AppButton>
        </template>
      </AppEmptyState>

      <AppEmptyState
        v-else-if="viewState === 'wrong_type' && item"
        icon="circle_alert"
        :title="t('detail_wrong_type_title')"
        :description="t('detail_wrong_type_body')"
      />

      <template v-else-if="viewState === 'ready' && bookmark">
        <article class="detail-article detail-article--bookmark">
          <!-- ① OG 预览图大图：有才显；无图由页头紧凑 Favicon 兜底，不占大位 -->
          <figure v-if="showBookmarkOgPreview" class="detail-bookmark-og">
            <img
              class="detail-bookmark-og__img"
              :src="bookmarkOgPreviewUrl!"
              :alt="bookmark.payload.title"
              loading="eager"
              decoding="async"
              @error="bookmarkOgBroken = true"
            />
          </figure>

          <div class="detail-bookmark-body">
            <!-- ② 提炼正文摘要一段；无摘要退回诚实索引提示（内容定高） -->
            <section
              v-if="bookmarkSummary"
              class="detail-bookmark-summary"
              :aria-label="t('detail_bookmark_summary_label')"
            >
              <div class="detail-bookmark-summary__head">
                <h2 class="detail-bookmark-summary__label">
                  <AppIcon name="note" size="14px" aria-hidden="true" />
                  <span>{{ t('detail_bookmark_summary_label') }}</span>
                </h2>
                <span class="detail-bookmark-summary__hint">{{
                  t('detail_bookmark_summary_from_page')
                }}</span>
              </div>
              <p class="detail-bookmark-summary__text">{{ bookmarkSummary.text }}</p>
            </section>
            <p v-else class="detail-bookmark-index-only ui-muted-meta">
              <AppIcon
                name="info"
                size="16px"
                class="detail-bookmark-index-only__icon"
                aria-hidden="true"
              />
              <span>{{ t('detail_bookmark_index_only') }}</span>
            </p>

            <!-- 吸收方案 B 主按钮前移：置摘要紧下方、批注上方，看懂即刻直达原文 -->
            <div class="detail-actions detail-actions--bookmark-primary">
              <AppButtonGroup class="detail-actions-primary">
                <AppButton
                  type="button"
                  :title="t('detail_open_bookmark')"
                  :aria-label="t('detail_open_bookmark')"
                  variant="filled"
                  @click="openBookmarkOriginal"
                >
                  <AppIcon name="open_in_new" size="18px" />
                  {{ t('detail_open_bookmark') }}
                </AppButton>
                <AppButton
                  type="button"
                  variant="outlined"
                  class="detail-bookmark-copy-btn"
                  :title="t('detail_bookmark_copy_link')"
                  :aria-label="t('detail_bookmark_copy_link')"
                  @click="copyBookmarkUrl"
                >
                  <AppMicroConfirm channel="detail:copy-bookmark-url" size="16px">
                    <AppIcon name="content_copy" size="16px" />
                  </AppMicroConfirm>
                  {{ t('detail_bookmark_copy_link') }}
                </AppButton>
              </AppButtonGroup>
              <span
                v-if="bookmarkDisplayUrl"
                class="detail-bookmark-url-hint"
                :title="bookmark.payload.url"
                >{{ bookmarkDisplayUrl }}</span
              >
            </div>

            <DetailNoteTimeline
              :memory-item-id="bookmark.id"
              :client-max="noteClientCap"
              :context-title="bookmark.payload.title"
              @changed="onNoteTimelineChanged"
            />

            <p v-if="errorMessage" class="detail-inline-error" role="alert">{{ errorMessage }}</p>
          </div>
        </article>

        <!-- ④ 同站其他收藏（方案 A 置卡外次级附栏，缺省不占位） -->
        <section
          v-if="sameSiteBookmarks.length > 0"
          class="detail-bookmark-related"
          :aria-label="t('detail_bookmark_same_site_title')"
        >
          <div class="detail-bookmark-related__head">
            <h2 class="detail-bookmark-related__title">
              <AppIcon name="globe" size="14px" aria-hidden="true" />
              <span>{{ t('detail_bookmark_same_site_title') }}</span>
            </h2>
            <span class="detail-bookmark-related__meta">
              {{ bookmark.payload.domain }} ·
              {{ t('detail_bookmark_same_site_count', [String(sameSiteBookmarks.length)]) }}
            </span>
          </div>
          <ul class="detail-bookmark-related__list">
            <li v-for="entry in sameSiteBookmarks" :key="entry.id">
              <a class="detail-bookmark-related__link" :href="entry.href" :title="entry.title">
                <AppIcon
                  name="bookmark"
                  size="14px"
                  class="detail-bookmark-related__icon"
                  aria-hidden="true"
                />
                <span class="detail-bookmark-related__item-title">{{ entry.title }}</span>
                <time
                  v-if="formatBookmarkShortDate(entry.savedAt)"
                  class="detail-bookmark-related__date"
                  :datetime="entry.savedAt"
                  >{{ formatBookmarkShortDate(entry.savedAt) }}</time
                >
                <AppIcon
                  name="chevron_right"
                  size="14px"
                  class="detail-bookmark-related__arrow"
                  aria-hidden="true"
                />
              </a>
            </li>
          </ul>
        </section>
      </template>

      <article
        v-else-if="viewState === 'ready' && excerpt"
        class="detail-article detail-article--excerpt"
        :class="{
          'detail-article--shredding': shredActive,
          'detail-content--returning': deleteReturning
        }"
      >
        <!-- 标题/删除已外移页头；卡片内正文直接起 -->
        <p v-if="excerpt.payload.contextBefore" class="detail-context">
          …{{ excerpt.payload.contextBefore }}
        </p>

        <div v-if="excerptLooksMarkdown" class="detail-excerpt-toolbar">
          <div
            class="detail-excerpt-mode"
            role="group"
            :aria-label="t('detail_excerpt_view_mode_aria')"
          >
            <button
              type="button"
              class="detail-excerpt-mode__btn list-selection-item"
              :class="{ 'list-selection-item--selected': excerptViewMode === 'formatted' }"
              :aria-pressed="excerptViewMode === 'formatted'"
              :tabindex="excerptViewMode === 'formatted' ? 0 : -1"
              @click="excerptViewMode = 'formatted'"
              @keydown="onExcerptModeKeydown($event, 'formatted')"
            >
              <span class="detail-excerpt-mode__icon" aria-hidden="true">
                <AppIcon name="eye" size="16px" />
              </span>
              {{ t('detail_excerpt_view_formatted') }}
            </button>
            <button
              type="button"
              class="detail-excerpt-mode__btn list-selection-item"
              :class="{ 'list-selection-item--selected': excerptViewMode === 'original' }"
              :aria-pressed="excerptViewMode === 'original'"
              :tabindex="excerptViewMode === 'original' ? 0 : -1"
              @click="excerptViewMode = 'original'"
              @keydown="onExcerptModeKeydown($event, 'original')"
            >
              <span class="detail-excerpt-mode__icon" aria-hidden="true">
                <AppIcon name="code" size="16px" />
              </span>
              {{ t('detail_excerpt_view_original') }}
            </button>
          </div>
        </div>

        <div class="detail-excerpt-body">
          <pre
            v-if="excerptLooksMarkdown && excerptViewMode === 'original'"
            class="detail-excerpt-original"
            >{{ excerpt.payload.selectedText }}</pre>
          <ExcerptMarkdownView
            v-else-if="excerptLooksMarkdown"
            :source="excerpt.payload.selectedText"
            :owner-id="excerpt.ownerId"
            :memory-item-id="excerpt.id"
            @heading-scale-items="onHeadingScaleItems"
          />
          <ExcerptPlainView v-else :source="excerpt.payload.selectedText" />
        </div>

        <p v-if="excerpt.payload.contextAfter" class="detail-context">
          {{ excerpt.payload.contextAfter }}…
        </p>

        <!-- 复制 + 关闭：正文下居左纯 icon -->
        <div class="detail-excerpt-copy-row">
          <AppIconButton
            type="button"
            class="detail-copy"
            :title="t('detail_copy_original')"
            :aria-label="t('detail_copy_original')"
            @click="copySelectedTextOriginal"
          >
            <AppMicroConfirm channel="detail:copy-original" size="18px">
              <AppIcon name="content_copy" size="18px" />
            </AppMicroConfirm>
          </AppIconButton>
          <AppIconButton
            type="button"
            class="detail-close"
            :title="t('common_close')"
            :aria-label="t('common_close')"
            @click="closeDetailPage"
          >
            <AppIcon name="close" size="18px" />
          </AppIconButton>
        </div>

        <DetailNoteTimeline
          :memory-item-id="excerpt.id"
          :client-max="noteClientCap"
          :context-title="excerptHeaderTitle || excerpt.payload.pageTitle"
          @changed="onNoteTimelineChanged"
        />

        <div v-if="excerptTags.length > 0" class="detail-tags" role="list">
          <button
            v-for="tag in excerptTags"
            :key="tag"
            type="button"
            class="detail-tag-chip"
            role="listitem"
            :title="t('detail_tag_open_vault_aria', [tag])"
            :aria-label="t('detail_tag_open_vault_aria', [tag])"
            @click="openTagInVault(tag)"
          >
            {{ tag }}
          </button>
        </div>

        <p v-if="errorMessage" class="detail-inline-error" role="alert">{{ errorMessage }}</p>

        <!-- 无原文链不占底栏；来源亦在页头二级行链接呈现 -->
        <div v-if="showOpenSource" class="detail-actions">
          <div class="detail-actions-primary">
            <AppButton
              :href="excerpt.payload.sourceUrl"
              target="_blank"
              rel="noopener noreferrer"
              :title="t('detail_open_source')"
              :aria-label="t('detail_open_source')"
              variant="filled"
            >
              <AppIcon name="open_in_new" size="18px" />
              {{ t('detail_open_source') }}
            </AppButton>
          </div>
        </div>
      </article>

      <DetailShredderRitual
        v-if="shredSheet"
        :active="shredActive"
        :api-outcome="shredApiOutcome"
        :sheet="shredSheet"
        :skip-label="t('detail_delete_shred_skip')"
        :has-notes="deleteNotesCount > 0"
        @done="onShredDone"
        @restored="onShredRestored"
        @skip="onShredSkip"
      />
    </div>

    <AppConfirmModal
      :open="deleteConfirmOpen"
      :title="t('detail_delete')"
      :body="deleteConfirmBody"
      :cancel-label="t('common_cancel')"
      :confirm-label="t('detail_delete')"
      :confirm-loading-label="t('detail_deleting')"
      confirm-tone="danger"
      confirm-icon="delete"
      :error="deleteConfirmError || undefined"
      :loading="deleting"
      @close="closeDeleteConfirm"
      @confirm="confirmDelete"
    >
      <p
        v-if="deleteConfirmNotesCallout"
        class="detail-delete-notes-callout"
        data-testid="detail-delete-notes-callout"
        role="note"
      >
        {{ deleteConfirmNotesCallout }}
      </p>
    </AppConfirmModal>
  </main>
</template>

<style scoped>
/*
 * 文档滚动页（detail.html）：首帧预留双侧 gutter。
 * loading→ready 正文变高后出现视口滚动条时，禁挤窄居中壳导致 main.detail-shell 整壳横移（CLS）。
 */
:global(html) {
  scrollbar-gutter: stable both-edges;
}

.detail-shell {
  box-sizing: border-box;
  width: 100%;

  /* 与金库/设置同宽外层，顶栏 Logo/右上图标切页零横跳 */
  max-width: 960px;

  /* 页面自然滚动：正文超出可滚到底；禁整页 overflow 隐藏或视口高锁死 */
  min-height: 100vh;
  margin: 0 auto;
  padding: var(--page-shell-padding-top) var(--page-shell-padding-x)
    var(--page-shell-padding-bottom);
  color: var(--on-surface);
}

.detail-chrome-header {
  position: relative;
  z-index: calc(var(--z-sticky) + 14);
  margin-bottom: var(--space-2xs);
}

.detail-header-top {
  margin-bottom: 0;
}

/* 返回链 + 标题 + 阅读卡：单栏阅读宽居中 */
.detail-reading {
  position: relative;
  box-sizing: border-box;
  width: 100%;
  max-width: 720px;
  margin: 0 auto;
}

/* 碎纸全程真实整页内容保持可见、零偏移零缩放，仅禁交互并淡出右上操作钮 */
.detail-article--shredding {
  pointer-events: none;
}

/* 碎完短暂停留准备自动返回重点本：保持阅读区安静留白不回闪 */
.detail-content--returning {
  visibility: hidden;
  pointer-events: none;
}

.detail-title-actions--shredding {
  opacity: 0;
  pointer-events: none;
  transition: opacity var(--motion-duration-fast) var(--motion-easing-standard);
}

.detail-delete-notes-callout {
  margin: 0;
  padding: var(--space-xs) var(--space-dsr-skip-pad-x);
  border-radius: var(--radius);
  border: 1px solid var(--dsr-fail-outline);
  background: var(--dsr-fail-bg);
  color: var(--danger);
  font-size: var(--text-dsr-skip);
  line-height: 1.45;
}

.detail-header {
  margin-bottom: var(--space-lg);
}

/* 摘录页头：标题可换行；编辑/删除同尺并排居右 */
.detail-header-title-row {
  display: flex;
  align-items: flex-start;
  gap: var(--space-xs);
  min-width: 0;
  min-height: 40px;
}

.detail-header-title-row .detail-title {
  flex: 1 1 auto;
  min-width: 0;

  /* 与「标题生成中…」同行高零跳 */
  min-height: calc(var(--text-title) * var(--leading-snug));
  margin: 0;
  font-size: var(--text-title);
  line-height: var(--leading-snug);

  /* 自然换行；禁 overflow 裁首字（叠 ui-page-title text-box-trim 会吃左侧字形） */
  white-space: normal;
  overflow: visible;
  overflow-wrap: anywhere;
  text-box-trim: none;
  text-box-edge: auto;
}

.detail-header-title-row .detail-title--pending {
  color: color-mix(in srgb, var(--on-surface-muted) 72%, transparent);
}

.detail-header-title-row .detail-title-inline {
  --inline-edit-font-size: var(--text-title);
  --inline-edit-font-weight: var(--font-weight-semibold);
  --inline-edit-line-height: var(--leading-snug);
  --inline-edit-padding-y: 0;
  --inline-edit-padding-x: var(--space-2xs);
  --inline-edit-border: var(--asset-highlight-control-border);
  --inline-edit-border-hover: var(--asset-highlight-border-hover);
  --inline-edit-focus-ring: var(--asset-highlight);
  --inline-edit-hover-bg: var(--asset-highlight-bg-hover);
  --inline-edit-pencil-color: var(--asset-highlight);
  --inline-edit-placeholder-color: color-mix(in srgb, var(--on-surface-muted) 72%, transparent);

  flex: 1 1 auto;
  min-width: 0;
}

.detail-title-actions {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: var(--space-xs);
}

.detail-header-title-row .detail-title-edit,
.detail-header-title-row .detail-delete {
  flex-shrink: 0;
}

/* 二级信息：次级色；缺项不占位；窄宽换行不挤压时间 */
.detail-header-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-xs);
  min-width: 0;
  min-height: calc(var(--text-meta) * var(--leading-snug));
  margin: var(--space-2xs) 0 0;
  font-size: var(--text-meta);
  line-height: var(--leading-snug);
  color: var(--on-surface-muted);
}

.detail-header-meta--slot {
  gap: var(--space-sm);
}

.detail-header-meta__item {
  flex: 0 1 auto;
  min-width: 0;
  max-width: 100%;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.detail-header-meta__time {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  gap: var(--space-3xs);
  overflow: visible;
  text-overflow: clip;
}

.detail-header-meta__time-icon {
  display: inline-flex;
  flex-shrink: 0;
  color: inherit;
}

/* 录入方式纯 icon：无可见文案；title/aria 同源 detail_capture_kind_* */
.detail-header-meta__capture-kind {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  overflow: visible;
  text-overflow: clip;
  color: inherit;
}

.detail-header-meta__item + .detail-header-meta__item::before {
  margin-right: var(--space-xs);
  color: var(--on-surface-muted);
  content: '·';
}

.detail-header-meta__source {
  display: inline-flex;
  align-items: center;
  gap: var(--space-3xs);
  overflow: visible;
}

.detail-header-meta__source .detail-header-meta__link {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

.detail-locate-source {
  flex-shrink: 0;
  width: 24px;
  height: 24px;
  min-width: 24px;
  min-height: 24px;
}

.detail-header-meta__link {
  text-decoration: none;
  color: var(--asset-highlight);
}

/* 云同步态固定在行末；三态同几何，切换不跳 */
.detail-header-meta__sync {
  margin-left: auto;
}

.detail-header-meta__link:hover {
  text-decoration: underline;
}

.detail-action-error {
  width: 100%;
  margin: 0;
  font-size: var(--text-meta);
  line-height: var(--leading-snug);
  text-align: center;
  color: var(--danger);
}

.detail-value-slot {
  display: inline-block;
  border-radius: var(--radius-xs);
  background: color-mix(in srgb, var(--on-surface) 8%, var(--surface));
  vertical-align: middle;
}

.detail-value-slot--page {
  width: 38%;
  min-width: 7rem;
  height: 12px;
}

.detail-value-slot--domain {
  width: 5.5rem;
  height: 12px;
}

.detail-value-slot--time {
  width: 6rem;
  height: 12px;
}

.detail-value-slot--note {
  display: block;
  width: 100%;

  /* 与 .detail-note-empty 缺省行同几何（禁定死 48px 推挤） */
  height: calc(var(--text-meta) * var(--leading-relaxed));
  min-height: calc(var(--text-meta) * var(--leading-relaxed));
  border-radius: var(--radius-sm);
}

.detail-article {
  display: grid;
  gap: var(--space-md);
  padding: var(--space-md);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  background: var(--surface-card);
}

/* DEF-23：标题行 + 元信息行分栈；标题单行定高禁折行跳 */
.detail-meta-stack {
  display: grid;
  gap: var(--space-2xs);
  min-width: 0;
}

.detail-page-row {
  min-width: 0;
  min-height: calc(var(--text-caption) * var(--leading-snug));
}

.detail-page-row--with-edit {
  display: flex;
  align-items: center;
  gap: var(--space-2xs);
  min-height: 40px;
}

.detail-page-row--with-edit .detail-page {
  flex: 1 1 auto;
  min-width: 0;
}

.detail-title-edit-input {
  flex: 1 1 auto;
  min-width: 0;
}

.detail-title-edit {
  flex-shrink: 0;
}

/* 元信息左 + 删除右（与「文本摘录」同行居右） */
.detail-meta-bar {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: var(--space-xs);
  min-width: 0;
  min-height: 40px;
}

.detail-meta {
  display: flex;
  flex-wrap: wrap;
  flex: 1 1 auto;
  align-items: center;
  gap: var(--space-xs) var(--space-sm);
  min-width: 0;
  min-height: calc(var(--text-caption) * var(--leading-snug));
  font-size: var(--text-caption);
  color: var(--on-surface-muted);
}

.detail-type {
  font-weight: var(--font-weight-semibold);
  color: var(--asset-bookmark);
}

.detail-type--icon,
.detail-header-meta__type {
  flex-shrink: 0;
}

.detail-page,
.detail-source-label,
.detail-source-manual {
  display: block;
  max-width: 100%;

  /* 与占位「标题生成中…」同行高：字号/行高恒定，态切换零跳位 */
  min-height: calc(var(--text-caption) * var(--leading-snug));
  font-size: var(--text-caption);
  line-height: var(--leading-snug);
  white-space: nowrap;
  color: var(--on-surface-muted);
  overflow: hidden;
  text-overflow: ellipsis;
}

/* 待生成占位：同几何，略淡以区分正式标题 */
.detail-page--title-pending {
  color: color-mix(in srgb, var(--on-surface-muted) 72%, transparent);
}

.detail-value-slot--extract {
  display: inline-block;
  min-width: 4.5rem;
  min-height: 1.25em;
}

.detail-context {
  margin: 0;
  font-size: var(--text-meta);
  line-height: var(--leading-relaxed);
  white-space: pre-wrap;
  color: var(--on-surface-muted);
  overflow-wrap: anywhere;
}

.detail-excerpt-toolbar {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-start;
  align-items: center;
  gap: var(--space-sm);
  min-height: 40px;
}

.detail-excerpt-copy-row {
  display: flex;
  justify-content: flex-start;
  align-items: center;
  gap: var(--space-2xs);
  min-height: 40px;
}

.detail-copy,
.detail-close {
  flex-shrink: 0;
}

.detail-excerpt-mode {
  display: inline-flex;
  align-items: stretch;
  gap: var(--space-2xs);
  box-sizing: border-box;
  min-height: 40px;
  padding: var(--space-2xs);
  border-radius: var(--radius-sm);
  background: var(--surface-raised);
}

.detail-excerpt-mode__btn {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2xs);
  margin: 0;
  padding: 0 var(--space-sm);
  border: 0;
  border-radius: var(--radius-xs);
  font: inherit;
  font-size: var(--text-caption);
  font-weight: var(--font-weight-medium);
  color: var(--on-surface-muted);
  background: transparent;
  cursor: pointer;
}

.detail-excerpt-mode__btn[aria-pressed='true'],
.detail-excerpt-mode__btn.list-selection-item--selected {
  color: var(--on-surface);
  background: var(--list-selection-fill);
  box-shadow: none;
}

/* 焦点 outline：list-selection-item */

.detail-excerpt-body {
  min-width: 0;
  margin: 0;
}

.detail-excerpt-original {
  margin: 0;
  padding: 0;
  border: 0;
  font: inherit;
  font-size: var(--text-reading-body);
  line-height: 1.7;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  color: var(--on-surface);
  background: transparent;
}

.detail-note {
  display: grid;
  gap: var(--space-xs);
  padding: var(--space-sm) var(--space-md);
  border-radius: var(--radius-lg);
  background: var(--surface-raised);
}

.detail-note-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: var(--space-xs);
  min-width: 0;

  /* DEF-21：与 AppIconButton 热区同高，loading/ready 零跳 */
  min-height: 40px;
}

.detail-note-label {
  margin: 0;
  font-size: var(--text-caption);
  font-weight: var(--font-weight-semibold);
  color: var(--on-surface-muted);
}

.detail-note-body {
  margin: 0;
  font-size: var(--text-body);
  line-height: var(--leading-relaxed);
  white-space: pre-wrap;
  color: var(--on-surface);
}

.detail-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: var(--space-sm);
  min-height: 2.5rem;

  /* 与卡片 gap 同档；禁再叠 margin 造成附注下空白偏大 */
  margin-top: 0;
}

.detail-actions-primary {
  display: flex;
  flex-wrap: wrap;
  flex: 1 1 auto;
  align-items: center;
  gap: var(--space-sm);
  min-height: 2.5rem;
}

.detail-inline-error {
  margin: 0;
  font-size: var(--text-meta);
  line-height: var(--leading-snug);
  color: var(--danger);
}

.detail-delete {
  flex-shrink: 0;
}

/* 打开次数痕迹：进 detail-header-meta 同行自然排布，不推远后续域名 */
.detail-bookmark-open-trace {
  flex: 0 1 auto;
  min-width: 0;
  max-width: 100%;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.detail-tags {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2xs);
  min-width: 0;
}

.detail-tag-chip {
  display: inline-flex;
  align-items: center;
  max-width: 100%;
  margin: 0;
  padding: var(--space-2xs) var(--space-xs);
  border: 1px solid var(--border);
  border-radius: var(--radius-full);
  font-size: var(--text-meta);
  line-height: var(--leading-snug);
  white-space: nowrap;
  color: var(--on-surface-muted);
  background: var(--surface-raised);
  cursor: pointer;
  overflow: hidden;
  text-overflow: ellipsis;
  font: inherit;
}

.detail-tag-chip:hover {
  border-color: var(--asset-highlight-border-hover);
  color: var(--on-surface);
}

.detail-tag-chip:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.detail-header-meta .detail-extracted-badge {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2xs);
  margin: 0;
  padding: 0;
  border: none;
  font: inherit;
  font-size: inherit;
  font-weight: var(--font-weight-semibold);
  line-height: inherit;
  color: var(--asset-highlight);
  background: transparent;
  cursor: pointer;
}

.detail-header-meta .detail-extracted-badge:hover {
  text-decoration: underline;
}

/* 可点徽章无选中态 → 补系统焦点环（非「焦点即选中」豁免面） */
.detail-header-meta .detail-extracted-badge:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.detail-excerpt-mode__icon {
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
  color: currentColor;
}

/* 书签详情青玉色阶：独立于设置重点色，与书签列表卡同源 --asset-bookmark-* */
.detail-reading--bookmark {
  --app-icon-button-color: var(--asset-bookmark);
  --app-icon-button-hover-color: var(--asset-bookmark-hover);
  --app-icon-button-hover-bg: var(--asset-bookmark-bg-hover);
  --app-icon-button-active-bg: var(--asset-bookmark-selected-bg);
  --app-button-filled-bg: var(--asset-bookmark);
  --app-button-filled-hover-bg: var(--asset-bookmark-hover);
  --app-button-filled-color: var(--asset-bookmark-on);
  --app-button-outlined-border: var(--asset-bookmark-border);
  --app-button-outlined-border-hover: var(--asset-bookmark-border-hover);
  --app-button-outlined-color: var(--asset-bookmark);
  --app-button-outlined-hover-color: var(--asset-bookmark-hover);
  --app-button-outlined-hover-bg: var(--asset-bookmark-bg-hover);
  --app-button-outlined-active-bg: var(--asset-bookmark-selected-bg);
  --app-button-focus-ring: color-mix(in srgb, var(--asset-bookmark) 70%, transparent);
  --memory-type-icon-color: var(--asset-bookmark);
}

.detail-reading--bookmark .detail-header-meta {
  color: var(--asset-bookmark-meta-muted);
}

.detail-reading--bookmark .detail-header-meta__item + .detail-header-meta__item::before {
  color: var(--asset-bookmark-meta-muted);
}

.detail-reading--bookmark .detail-header-meta__link {
  color: var(--asset-bookmark);
}

.detail-reading--bookmark .detail-header-meta__link:focus-visible {
  border-radius: var(--radius-xs);
  outline: 2px solid color-mix(in srgb, var(--asset-bookmark) 70%, transparent);
  outline-offset: 2px;
}

/* 无 OG 图态：页头左侧紧凑青玉 Favicon 兜底托盘（36×36，不占大位） */
.detail-bookmark-favicon {
  display: inline-flex;
  flex-shrink: 0;
  justify-content: center;
  align-items: center;
  width: 36px;
  height: 36px;
  border: 1px solid var(--asset-bookmark-border);
  border-radius: var(--radius-sm);
  color: var(--asset-bookmark);
  background: var(--asset-bookmark-preview-bg);
}

/* 来源文件夹路径面包屑：缺省不挂载；青玉嵌槽轻收 */
.detail-bookmark-folder {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2xs);
  max-width: 100%;
  margin-top: var(--space-xs);
  padding: var(--space-3xs) var(--space-xs);
  border: 1px solid var(--asset-bookmark-note-border);
  border-radius: var(--radius-xs);
  font-size: var(--text-caption);
  line-height: var(--leading-snug);
  color: var(--asset-bookmark-meta-muted);
  background: var(--asset-bookmark-note-bg);
}

.detail-bookmark-folder__icon {
  flex-shrink: 0;
  color: var(--asset-bookmark);
}

.detail-bookmark-folder__entry {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2xs);
}

.detail-bookmark-folder__sep {
  opacity: 0.55;
}

.detail-bookmark-folder__leaf {
  font-weight: var(--font-weight-medium);
  color: var(--asset-bookmark-note-text);
}

.detail-article--bookmark {
  --detail-note-bg-override: var(--asset-bookmark-note-bg);
  --detail-note-border-override: var(--asset-bookmark-note-border);
  --detail-note-muted-override: var(--asset-bookmark-meta-muted);
  --detail-note-accent-override: var(--asset-bookmark);
  --detail-note-count-opacity: 1;
  --detail-note-text-override: var(--asset-bookmark-note-text);
  --detail-note-line-override: color-mix(in srgb, var(--asset-bookmark) 32%, transparent);
  --detail-note-control-border-override: var(--asset-bookmark-control-border);
  --detail-note-border-hover-override: var(--asset-bookmark-border-hover);

  gap: 0;
  padding: 0;
  border-color: var(--asset-bookmark-border);
  background: var(--asset-bookmark-bg);
  box-shadow: var(--shadow-card-xs-soft);
}

/* 通栏 16:9 OG 大图：仅自身 overflow:hidden（不给 .detail-article 加 overflow） */
.detail-bookmark-og {
  width: 100%;
  margin: 0;
  aspect-ratio: 16 / 9;
  border-bottom: 1px solid var(--asset-bookmark-border);
  border-radius: var(--radius-lg) var(--radius-lg) 0 0;
  background: var(--asset-bookmark-preview-bg);
  overflow: hidden;
}

.detail-bookmark-og__img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.detail-bookmark-body {
  display: grid;
  gap: var(--space-md);
  min-width: 0;
  padding: var(--space-md);
}

.detail-bookmark-summary {
  display: grid;
  gap: var(--space-xs);
  min-width: 0;
}

.detail-bookmark-summary__head {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: var(--space-xs);
}

.detail-bookmark-summary__label {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2xs);
  margin: 0;
  font-size: var(--text-caption);
  font-weight: var(--font-weight-semibold);
  color: var(--asset-bookmark);
}

.detail-bookmark-summary__hint {
  font-size: var(--text-caption);
  color: var(--asset-bookmark-meta-muted);
}

.detail-bookmark-summary__text {
  margin: 0;
  font-size: var(--text-reading-body);
  line-height: 1.72;
  color: var(--on-surface);
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}

/* 无摘要兜底：内容定高，不写 min-height / height */
.detail-bookmark-index-only {
  display: flex;
  align-items: flex-start;
  gap: var(--space-xs);
  margin: 0;
  padding: var(--space-sm);
  border: 1px dashed var(--asset-bookmark-border);
  border-radius: var(--radius-sm);
  font-size: var(--text-meta);
  color: var(--asset-bookmark-meta-muted);
  background: color-mix(in srgb, var(--asset-bookmark-note-bg) 55%, transparent);
}

.detail-bookmark-index-only__icon {
  flex-shrink: 0;
  margin-top: var(--space-3xs);
  color: var(--asset-bookmark);
}

.detail-actions--bookmark-primary {
  align-items: center;
}

.detail-bookmark-copy-btn {
  min-width: 108px;
}

.detail-bookmark-url-hint {
  flex: 0 1 240px;
  min-width: 0;
  font-size: var(--text-caption);
  color: var(--asset-bookmark-meta-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.detail-article--bookmark .detail-note {
  border: 1px solid var(--asset-bookmark-note-border);
  background: var(--asset-bookmark-note-bg);
}

.detail-article--bookmark .detail-note-label {
  color: var(--asset-bookmark-meta-muted);
}

/* 同站其他收藏（方案 A 置卡外次级附栏；flex 列 + 全链路 min-width:0 锁死宽度防长标题撑飞右栏） */
.detail-bookmark-related {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
  min-width: 0;
  max-width: 100%;
  margin-top: var(--space-md);
  padding: var(--space-sm) var(--space-md);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  background: var(--surface-raised);
}

.detail-bookmark-related__head {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: var(--space-xs);
  min-width: 0;
  padding: 0 var(--space-2xs);
}

.detail-bookmark-related__title {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2xs);
  margin: 0;
  font-size: var(--text-caption);
  font-weight: var(--font-weight-semibold);
  color: var(--asset-bookmark-meta-muted);
}

.detail-bookmark-related__meta {
  min-width: 0;
  max-width: 100%;
  font-size: var(--text-caption);
  font-weight: var(--font-weight-medium);
  color: var(--asset-bookmark);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.detail-bookmark-related__list {
  display: flex;
  flex-direction: column;
  gap: var(--space-2xs);
  min-width: 0;
  margin: 0;
  padding: 0;
  list-style: none;
}

.detail-bookmark-related__list > li {
  min-width: 0;
  max-width: 100%;
}

.detail-bookmark-related__link {
  display: flex;
  box-sizing: border-box;
  align-items: center;
  gap: var(--space-xs);
  width: 100%;
  min-width: 0;
  max-width: 100%;
  padding: var(--space-xs) var(--space-sm);
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  text-decoration: none;
  color: var(--on-surface);
  transition:
    background-color var(--motion-duration-fast) var(--motion-easing-standard),
    border-color var(--motion-duration-fast) var(--motion-easing-standard);
}

.detail-bookmark-related__link:hover {
  border-color: var(--asset-bookmark-border);
  background: var(--asset-bookmark-bg-hover);
}

.detail-bookmark-related__link:focus-visible {
  outline: 2px solid color-mix(in srgb, var(--asset-bookmark) 70%, transparent);
  outline-offset: 2px;
}

.detail-bookmark-related__icon {
  flex-shrink: 0;
  color: var(--asset-bookmark);
}

.detail-bookmark-related__item-title {
  flex: 1 1 0;
  min-width: 0;
  font-size: var(--text-meta);
  font-weight: var(--font-weight-medium);
  line-height: var(--leading-snug);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.detail-bookmark-related__date {
  flex-shrink: 0;
  font-size: var(--text-caption);
  color: var(--asset-bookmark-meta-muted);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.detail-bookmark-related__arrow {
  flex-shrink: 0;
  color: var(--asset-bookmark-meta-muted);
}

@media (width <= 480px) {
  .detail-bookmark-body {
    padding: var(--space-sm);
  }

  .detail-actions--bookmark-primary {
    flex-direction: column;
    align-items: stretch;
  }

  .detail-actions--bookmark-primary .detail-actions-primary {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
  }

  .detail-bookmark-url-hint {
    flex: none;
    max-width: 100%;
  }

  .detail-bookmark-related {
    padding: var(--space-sm);
  }
}

@media (prefers-reduced-motion: reduce) {
  .detail-bookmark-related__link {
    transition: none;
  }
}

/* 划重点详情暖纸色阶：页头操作、类型图标与云同步对齐重点本暖纸卡（--asset-highlight-*） */
.detail-reading--excerpt {
  --app-icon-button-color: var(--asset-highlight);
  --app-icon-button-hover-color: var(--asset-highlight-hover);
  --app-icon-button-hover-bg: var(--asset-highlight-bg-hover);
  --app-icon-button-active-bg: var(--asset-highlight-selected-bg);
  --memory-type-icon-color: var(--asset-highlight);
  --cloud-sync-muted: var(--asset-highlight-meta-muted);
  --cloud-sync-unsynced: var(--asset-highlight);
}

.detail-reading--excerpt .detail-header-meta {
  color: var(--asset-highlight-meta-muted);
}

.detail-reading--excerpt .detail-header-meta__item + .detail-header-meta__item::before {
  color: var(--asset-highlight-meta-muted);
}

.detail-reading--excerpt .detail-header-meta__link,
.detail-reading--excerpt .detail-header-meta .detail-extracted-badge {
  color: var(--asset-highlight);
}

/* 划重点详情暖纸阅读卡：100% 复用 --asset-highlight-* token，与重点本暖纸卡一脉相承 */
.detail-article--excerpt {
  --detail-excerpt-rail-width: 3px;
  --detail-excerpt-rail-indent: 14px;
  --detail-excerpt-mode-pad: 3px;
  --detail-excerpt-mode-btn-pad-x: 11px;
  --detail-excerpt-mode-btn-radius: 6px;
  --detail-note-bg-override: var(--asset-highlight-note-bg);
  --detail-note-border-override: var(--asset-highlight-note-border);
  --detail-note-muted-override: var(--asset-highlight-meta-muted);
  --detail-note-accent-override: var(--asset-highlight);
  --detail-note-count-opacity: 1;
  --detail-note-text-override: var(--asset-highlight-note-text);
  --detail-note-line-override: color-mix(in srgb, var(--asset-highlight-rail) 38%, transparent);
  --detail-note-control-border-override: var(--asset-highlight-control-border);
  --detail-note-border-hover-override: var(--asset-highlight-border-hover);
  --ex-md-surface: var(--asset-highlight-note-bg);
  --ex-md-border: var(--asset-highlight-note-border);
  --ex-md-quote-border: var(--asset-highlight-rail);
  --ex-md-quote-bg: var(--asset-highlight-note-bg);
  --ex-md-quote-color: var(--asset-highlight-note-text);
  --ex-md-marker-color: var(--asset-highlight);
  --ex-md-link-color: var(--asset-highlight);
  --ex-md-link-hover: var(--asset-highlight-hover);

  border-color: var(--asset-highlight-border);
  background: var(--asset-highlight-bg);
  box-shadow: var(--shadow-card-xs-soft);
}

.detail-article--excerpt .detail-context {
  padding-left: var(--detail-excerpt-rail-indent);
  color: var(--asset-highlight-meta-muted);
}

.detail-article--excerpt .detail-excerpt-mode {
  padding: var(--detail-excerpt-mode-pad);
  border: 1px solid var(--asset-highlight-note-border);
  background: var(--asset-highlight-note-bg);
}

.detail-article--excerpt .detail-excerpt-mode__btn {
  padding: 0 var(--detail-excerpt-mode-btn-pad-x);
  border: 1px solid transparent;
  border-radius: var(--detail-excerpt-mode-btn-radius);
  color: var(--asset-highlight-meta-muted);
}

.detail-article--excerpt .detail-excerpt-mode__btn:hover {
  color: var(--on-surface);
}

.detail-article--excerpt .detail-excerpt-mode__btn[aria-pressed='true'],
.detail-article--excerpt .detail-excerpt-mode__btn.list-selection-item--selected {
  border-color: var(--asset-highlight-border);
  color: var(--on-surface);
  background: var(--asset-highlight-bg);
  box-shadow: var(--shadow-card-xs);
}

.detail-article--excerpt .detail-excerpt-mode__btn[aria-pressed='true'] .detail-excerpt-mode__icon,
.detail-article--excerpt
  .detail-excerpt-mode__btn.list-selection-item--selected
  .detail-excerpt-mode__icon {
  color: var(--asset-highlight);
}

/* 3px 赭黄引文轨只及正文高，不包排版切换条、复制行与批注区 */
.detail-article--excerpt .detail-excerpt-body {
  position: relative;
  padding-left: var(--detail-excerpt-rail-indent);
}

.detail-article--excerpt .detail-excerpt-body::before {
  position: absolute;
  top: var(--space-2xs);
  bottom: var(--space-2xs);
  left: 0;
  width: var(--detail-excerpt-rail-width);
  border-radius: var(--radius-full);
  background: var(--asset-highlight-rail);
  content: '';
  pointer-events: none;
}

.detail-article--excerpt .detail-tag-chip {
  border-color: var(--asset-highlight-note-border);
  color: var(--asset-highlight-note-text);
  background: var(--asset-highlight-note-bg);
}

.detail-article--excerpt .detail-tag-chip:hover {
  border-color: var(--asset-highlight-border-hover);
  color: var(--on-surface);
}
</style>

<script setup lang="ts">
import {
  computed,
  markRaw,
  nextTick,
  onMounted,
  onUnmounted,
  ref,
  shallowRef,
  useId,
  watch
} from 'vue'
import AppButton from '@/infrastructure/ui/AppButton.vue'
import AppIconButton from '@/infrastructure/ui/AppIconButton.vue'
import AppModal from '@/infrastructure/ui/AppModal.vue'
import AppConfirmModal from '@/infrastructure/ui/AppConfirmModal.vue'
import AppSectionTabs from '@/infrastructure/ui/AppSectionTabs.vue'
import AppTextarea from '@/infrastructure/ui/AppTextarea.vue'

import type { BookmarkVaultIndex } from '@/core/memory/bookmark-vault-index'
import {
  buildBookmarkVaultNodeMap,
  computeBookmarkVaultStructureHash,
  patchBookmarkNoteInIndex
} from '@/core/memory/bookmark-vault-index'
import {
  CHROME_BOOKMARK_IMPORT_STORAGE_KEY,
  ChromeBookmarkImportStateSchema,
  getChromeBookmarkImportPercent,
  type ChromeBookmarkImportState
} from '@/core/memory/chrome-bookmark-import-state'
import type { MemoryItem } from '@/core/memory/memory-item'
import {
  collectChromeBookmarkLeavesFromIndex,
  paginateVaultUnionAssets,
  sortVaultAssetsBySavedAt,
  unionMemoryItemsWithChromeBookmarkLeaves
} from '@/core/memory/vault-asset-union'
import {
  buildVaultTypeLocationSearch,
  isVaultBookmarkTreeBrowse,
  VAULT_LIST_LIMIT,
  VAULT_TYPE_FILTERS,
  parseVaultQueryFromLocationSearch,
  parseVaultTypeFromLocationSearch,
  resolveVaultTypeFilter,
  shouldShowVaultListCapNote,
  vaultFilterToListType,
  type VaultTypeFilter
} from '@/core/memory/vault-tabs'
import { tokenizeKeywordQuery } from '@/core/search/keyword-conformance'
import {
  isVaultToolbarSearchExpanded,
  resolveVaultToolbarSearchExpandedOnBlur
} from '@/pages/vault/vault-search-criteria'
import {
  deriveVaultResultView,
  resolveTreeBrowseSessionEntered,
  type VaultResultView
} from '@/pages/vault/vault-result-view'
import { parseChromeBookmarkTreeChangedMessage } from '@/core/messaging/ui-messages'
import { tChromeBookmarkImportError, tImportError } from '@/infrastructure/i18n/background-error'
import { t } from '@/infrastructure/i18n/t'
import { tMemoryError } from '@/infrastructure/i18n/memory-error'
import {
  deleteMemoryItem,
  ensureChromeBookmarksImportedMessage,
  fetchBookmarkVaultTree,
  fetchChromeBookmarkImportStatus,
  fetchUserSettings,
  listMemoryItems,
  recordMemoryOpen,
  searchVaultItems,
  updateMemoryNote
} from '@/infrastructure/messaging/background-client'
import AppAnimatedNumber from '@/infrastructure/ui/AppAnimatedNumber.vue'
import { splitI18nAroundSubstitution } from '@/infrastructure/ui/app-animated-number'
import AppPageHeader from '@/infrastructure/ui/AppPageHeader.vue'
import {
  shouldClearExcerptListLoading,
  shouldSetLoadStateReadyAfterBookmarkTree,
  shouldShowVaultListRefreshing
} from '@/pages/vault/vault-excerpt-list-loading'
import {
  buildBrowseFlatSliceFromUnionCache,
  canSyncApplyBrowseFlatFromUnionCache,
  canSyncShowBookmarkTree,
  filterBrowseUnionToExcerptAssets,
  shouldSetLoadStateLoadingOnPanelLoad
} from '@/pages/vault/vault-panel-tab-switch'
import AppIcon from '@/infrastructure/ui/icons/AppIcon.vue'
import type { AppIconName } from '@/infrastructure/ui/icons/icon-paths'
import ManualExcerptCaptureModal from '@/pages/vault/ManualExcerptCaptureModal.vue'
import { resolveVaultListAriaLabelKey } from '@/pages/vault/vault-list-aria-label'
import { resolveVaultToolbarSearchA11y } from '@/pages/vault/vault-toolbar-search-a11y'
import VaultResultContent from '@/pages/vault/VaultResultContent.vue'
import {
  isVaultBookmarkImportFailed,
  isVaultBookmarkImporting,
  resolveVaultBookmarkRetryBlockedReason
} from '@/pages/vault/vault-bookmark-import-ui'
import {
  buildAutoExtractUrlIndex,
  type AutoExtractIndexEntry
} from '@/pages/vault/vault-auto-extract-index'
import {
  buildExcerptVaultListRows,
  collectBookmarkExportableMemoryIds,
  type ExcerptVaultListRow
} from '@/pages/vault/vault-excerpt-list-rows'
import DetailExportBar from '@/infrastructure/ui/DetailExportBar.vue'
import DetailExportBarDock from '@/infrastructure/ui/DetailExportBarDock.vue'
import AppToastHost from '@/infrastructure/ui/AppToastHost.vue'
import { useAppToast } from '@/infrastructure/ui/use-app-toast'
import {
  copyDetailExportToClipboard,
  downloadDetailExport
} from '@/infrastructure/recall/detail-export-client'
import {
  invertDetailExportSelection,
  selectAllDetailExportItems,
  toggleDetailExportSelection as toggleDetailExportSelectionSet
} from '@/infrastructure/recall/detail-export-selection'
import { MEMORY_VAULT_REVISION_LOCAL_KEY } from '@/infrastructure/storage/memory-vault-revision-storage'

defineOptions({ name: 'VaultPage' })

type LoadState = 'loading' | 'ready' | 'error'

/** Detail export 顶栏批量操作：全选 ↔ 反选。 */
type DetailExportBulkAction = 'selectAll' | 'invert'

/** 书签树静默刷新防抖（Chrome 批量改动时避免连打 getTree）。 */
const BOOKMARK_TREE_REFRESH_DEBOUNCE_MS = 300
/** 金库搜索框防抖：输入停 300ms 后生效。 */
const VAULT_SEARCH_DEBOUNCE_MS = 300
/** 浏览列表固定最新优先（无排序控件）。 */
const VAULT_BROWSE_SORT = 'newest' as const

const activeFilter = ref<VaultTypeFilter>(parseVaultTypeFromLocationSearch(window.location.search))
const loadState = ref<LoadState>('loading')
const errorMessage = ref('')
const items = shallowRef<MemoryItem[]>([])
/**
 * 浏览「全部」混排全集（Memory ∪ 书签树叶子，已去重排序）；
 * 分页从本数组切片，避免只靠 LIST 漏掉未入库书签。
 */
const browseUnionAssets = shallowRef<MemoryItem[]>([])
/** 当前列表 / 检索命中全集总数（可大于已加载条数）。 */
const listTotal = ref(0)
const listRows = shallowRef<ExcerptVaultListRow[]>([])
/** 本 owner auto_extract 摘录 URL 索引（徽标；批量一次，禁止逐卡查库）。 */
const autoExtractIndex = shallowRef<ReadonlyMap<string, AutoExtractIndexEntry>>(new Map())
/** 「加载更多」busy（防连点）。 */
const loadingMoreExcerpts = ref(false)
/** Omnibox / 深链预填的查找词。 */
const initialVaultQuery = parseVaultQueryFromLocationSearch(window.location.search)
/** 搜索框即时输入；切筛选不清空。 */
const searchText = ref(initialVaultQuery)
/** 防抖后的生效 query（浏览 LIST / Omnibox 检索）。 */
const debouncedQuery = ref(initialVaultQuery)
/** 列表请求竞态守卫：只采纳最新一次请求。 */
let excerptListRequestToken = 0
/** 列表重拉 pending（ready 态下列表保留，仅状态行变化）。 */
const excerptListLoading = ref(false)
let searchDebounceTimer: ReturnType<typeof setTimeout> | null = null
/** 书签树过滤后可见行数（含文件夹）；仅书签浏览态用。 */
const bookmarkVisibleRowCount = ref(0)
/** 本会话是否进过书签树浏览（树保活门闩，只升不降）。 */
const treeBrowseSessionEntered = ref(false)
/** 工具栏查找：用户点开后的展开意图（有字时即使失焦也保持展开）。 */
const searchManuallyExpanded = ref(initialVaultQuery.length > 0)
const vaultSearchInputRef = ref<HTMLInputElement | null>(null)
/** 工具栏查找展开态（图标 ↔ 输入框）。 */
const isSearchUiExpanded = computed(() =>
  isVaultToolbarSearchExpanded(searchText.value, searchManuallyExpanded.value)
)
const vaultToolbarSearchA11y = computed(() =>
  resolveVaultToolbarSearchA11y(isSearchUiExpanded.value)
)
const vaultListAriaLabel = computed(() => t(resolveVaultListAriaLabelKey(activeFilter.value)))
const bookmarkIndex = shallowRef<BookmarkVaultIndex | null>(null)
/** 书签索引节点表（悬浮详情文件夹路径；随 index 重建）。 */
const bookmarkNodeById = computed(() =>
  bookmarkIndex.value ? buildBookmarkVaultNodeMap(bookmarkIndex.value) : null
)
const bookmarkStructureHash = ref('')
const bookmarkSyncReady = ref(false)
/** Chrome 书签导入状态（与树并行拉取；storage 事件驱动刷新）。 */
const bookmarkImportState = ref<ChromeBookmarkImportState | null>(null)
/** 书签导入失败后点「重新导入」busy。 */
const retryingBookmarkImport = ref(false)
const deletingId = ref<string | null>(null)
let bookmarkTreeRefreshTimer: ReturnType<typeof setTimeout> | null = null
let bookmarkTreeRefreshInFlight = false
let bookmarkTreeRefreshQueued = false

const NOTE_MAX_LENGTH = 500
const noteEditorOpen = ref(false)
const noteEditorSaving = ref(false)
const noteEditorError = ref('')
const noteEditorMemoryId = ref<string | null>(null)
const noteEditorTitle = ref('')
const noteEditorDraft = ref('')
const deleteConfirmOpen = ref(false)
const pendingDeleteId = ref<string | null>(null)
const deleteConfirmError = ref('')

const selectedDetailExportIds = shallowRef<Set<string>>(new Set())
/** detail export 多选 revision：配合子列表 v-memo，避免整表重绘。 */
const detailExportSelectionRevision = ref(0)
const bookmarkExportableIds = shallowRef<string[]>([])
/** Detail export 多选模式：点 Export 后才显示勾选框。 */
const detailExportMode = ref(false)
/** 手动存摘录表单显隐。 */
const manualExcerptModalOpen = ref(false)
const detailExportBulkAction = ref<DetailExportBulkAction>('selectAll')
const detailExportExporting = ref(false)

const { success: showToastSuccess, error: showToastError } = useAppToast()

const detailExportSelectedCount = computed(() => selectedDetailExportIds.value.size)
const showDetailExportBar = computed(() => detailExportMode.value)

/** 可导出条目 id（平铺态排除未导入的 chromeOnly 书签）。 */
const exportableDetailExportIds = computed(() => {
  if (showingBookmarkTreeBrowse.value) {
    return bookmarkExportableIds.value
  }
  return listRows.value.filter(row => !row.chromeOnly).map(row => row.id)
})

/** 导出钮可用：树浏览按书签计数；平铺按可导出条目（排除 chromeOnly）。 */
const hasExportableVaultItems = computed(() => {
  if (showingBookmarkTreeBrowse.value) {
    return (bookmarkIndex.value?.bookmarkCount ?? 0) > 0
  }
  return exportableDetailExportIds.value.length > 0
})

function rebuildListRows(): void {
  listRows.value = buildExcerptVaultListRows(items.value)
}

/** 分页拉本 owner 摘录并建成 auto_extract URL 索引（失败静默保留旧索引）。 */
async function refreshAutoExtractIndex(): Promise<void> {
  try {
    const pageSize = 500
    const collected: MemoryItem[] = []
    let offset = 0
    for (;;) {
      const response = await listMemoryItems({
        type: 'text_excerpt',
        limit: pageSize,
        offset
      })
      if (!response.ok || !('items' in response)) {
        return
      }
      collected.push(...response.items)
      if (response.items.length < pageSize || collected.length >= response.total) {
        break
      }
      offset += response.items.length
    }
    const detailPageUrl = chrome.runtime.getURL('detail.html')
    autoExtractIndex.value = buildAutoExtractUrlIndex(collected, detailPageUrl)
  } catch {
    // 忽略：徽标索引失败不影响列表本身
  }
}

const hasActiveVaultQuery = computed(() => debouncedQuery.value.trim().length > 0)

/** 搜索高亮词项：与 keyword-conformance 入选同一分词口径；无查询/空词项 → 空数组。 */
const vaultHighlightTerms = computed(() => tokenizeKeywordQuery(debouncedQuery.value))

/** 书签树仅在「书签筛选 + 无 query」浏览态使用；搜索态一律平铺命中集。 */
const showingBookmarkTreeBrowse = computed(
  () => isVaultBookmarkTreeBrowse(activeFilter.value) && !hasActiveVaultQuery.value
)

/** ready 时恒显示总数（含搜索无结果的 0）；loading 另用同高空槽，避免总数行出现时面板头跳高。 */
const showAssetTotal = computed(() => loadState.value === 'ready')

/** ready 时导出钮恒占位；无可导出条目时 disabled（不卸载）。 */
const showVaultExportHeaderButton = computed(() => loadState.value === 'ready')

/** 拆分 vault_asset_total 前后缀用的哨兵（不出现在正式文案里）。 */
const ASSET_TOTAL_SENTINEL = '\uE000'

/** 读屏用终值整句（不播报滚动中间值）。 */
const assetTotalAriaLabel = computed(() => {
  if (!showAssetTotal.value) {
    return ''
  }
  return t('vault_asset_total', [String(listTotal.value)])
})

/** 视觉：按占位拆前后缀，中间槽位交给 AppAnimatedNumber。 */
const assetTotalParts = computed(() => {
  if (!showAssetTotal.value) {
    return { prefix: '', suffix: '' }
  }
  return splitI18nAroundSubstitution(
    t('vault_asset_total', [ASSET_TOTAL_SENTINEL]),
    ASSET_TOTAL_SENTINEL
  )
})

function scheduleVaultSearchDebounce(nextText: string): void {
  if (searchDebounceTimer !== null) {
    clearTimeout(searchDebounceTimer)
  }
  searchDebounceTimer = setTimeout(() => {
    searchDebounceTimer = null
    debouncedQuery.value = nextText.trim()
  }, VAULT_SEARCH_DEBOUNCE_MS)
}

function onVaultSearchInput(event: Event): void {
  const target = event.target
  if (!(target instanceof HTMLInputElement)) {
    return
  }
  searchText.value = target.value
  scheduleVaultSearchDebounce(target.value)
}

/** 点击查找图标 → 展开输入框并聚焦。 */
function expandVaultToolbarSearch(): void {
  searchManuallyExpanded.value = true
  void nextTick(() => {
    vaultSearchInputRef.value?.focus()
  })
}

/** 输入为空时失焦 → 收回图标；有字保持展开。 */
function onVaultSearchInputBlur(): void {
  searchManuallyExpanded.value = resolveVaultToolbarSearchExpandedOnBlur(searchText.value)
}

/** Esc：清空查询并收回图标。 */
function onVaultSearchEscapeKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape' || !isSearchUiExpanded.value) {
    return
  }
  event.preventDefault()
  clearVaultQuery()
}

/** 清空查询（收回展开；清除钮另走 keep-focus）。 */
function clearVaultQuery(): void {
  searchText.value = ''
  if (searchDebounceTimer !== null) {
    clearTimeout(searchDebounceTimer)
    searchDebounceTimer = null
  }
  debouncedQuery.value = ''
  searchManuallyExpanded.value = false
}

/** 展开态内清除：清空查询并保持聚焦（仍展开）。 */
function clearVaultQueryKeepFocus(): void {
  searchText.value = ''
  if (searchDebounceTimer !== null) {
    clearTimeout(searchDebounceTimer)
    searchDebounceTimer = null
  }
  debouncedQuery.value = ''
  searchManuallyExpanded.value = true
  void nextTick(() => {
    vaultSearchInputRef.value?.focus()
  })
}

function handleBookmarkVisibleRowCountChange(count: number): void {
  bookmarkVisibleRowCount.value = count
}

/** 浏览态 LIST payload（全部不传 type；搜索态不走此路径）。 */
function buildBrowseListPayload(limit: number, offset: number) {
  const type = vaultFilterToListType(activeFilter.value)
  return {
    ...(type ? { type } : {}),
    limit,
    offset,
    sort: VAULT_BROWSE_SORT
  }
}

/** 搜索态 SEARCH_VAULT_ITEMS payload（类型筛选作用于命中集）。 */
function buildSearchVaultPayload(limit: number, offset: number) {
  const type = vaultFilterToListType(activeFilter.value)
  return {
    query: debouncedQuery.value.trim(),
    ...(type ? { type } : {}),
    limit,
    offset
  }
}

const bookmarkImporting = computed(() =>
  isVaultBookmarkImporting(bookmarkImportState.value?.status)
)

const isBookmarkImportFailed = computed(() =>
  isVaultBookmarkImportFailed(bookmarkImportState.value?.status)
)

const bookmarkImportFailedReason = computed(() => {
  const errorCode = bookmarkImportState.value?.errorCode
  return tChromeBookmarkImportError(errorCode ?? 'BOOKMARK_IMPORT_FAILED')
})

const bookmarkImportPercent = computed(() => {
  const state = bookmarkImportState.value
  if (!state) {
    return undefined
  }
  if (!state.totalCount || state.totalCount <= 0) {
    return state.status === 'completed' ? 1 : undefined
  }
  return getChromeBookmarkImportPercent(state) / 100
})

const bookmarkImportDetailLine = computed(() => {
  const state = bookmarkImportState.value
  if (!state) {
    return t('vault_bookmark_import_progress_indeterminate')
  }
  if (state.totalCount && state.totalCount > 0) {
    return t('vault_bookmark_import_progress_detail', [
      String(state.importedCount),
      String(state.totalCount)
    ])
  }
  return t('vault_bookmark_import_progress_indeterminate')
})

const showBookmarkImportWaiting = computed(
  () => bookmarkImporting.value && (!bookmarkIndex.value || bookmarkIndex.value.bookmarkCount === 0)
)

const showBookmarkImportProgress = computed(
  () =>
    bookmarkImporting.value &&
    !bookmarkSyncReady.value &&
    (bookmarkIndex.value?.bookmarkCount ?? 0) > 0
)

const showBookmarkImportFailedEmpty = computed(
  () =>
    isBookmarkImportFailed.value &&
    (!bookmarkIndex.value || bookmarkIndex.value.bookmarkCount === 0)
)

const showBookmarkImportFailedBanner = computed(
  () => isBookmarkImportFailed.value && (bookmarkIndex.value?.bookmarkCount ?? 0) > 0
)

function bumpDetailExportSelectionRevision(): void {
  detailExportSelectionRevision.value += 1
}

const detailExportHeaderIcon = computed((): AppIconName => {
  if (!detailExportMode.value) {
    return 'download'
  }
  return detailExportBulkAction.value === 'selectAll' ? 'list_checks' : 'flip_vertical'
})

/** 悬浮提示：说明按钮具体用途。 */
const detailExportHeaderTitle = computed(() => {
  if (!detailExportMode.value) {
    if (!hasExportableVaultItems.value) {
      return t('detail_export_unavailable_hint')
    }
    return t('detail_export_start_hint')
  }
  return detailExportBulkAction.value === 'selectAll'
    ? t('detail_export_select_all_hint')
    : t('detail_export_invert_selection_hint')
})

const detailExportHeaderAriaLabel = computed(() => {
  if (!detailExportMode.value) {
    if (!hasExportableVaultItems.value) {
      return t('detail_export_unavailable_hint')
    }
    return t('detail_export_start')
  }
  return detailExportBulkAction.value === 'selectAll'
    ? t('detail_export_select_all')
    : t('detail_export_invert_selection')
})

function enterDetailExportMode(): void {
  detailExportMode.value = true
  detailExportBulkAction.value = 'selectAll'
}

function exitDetailExportMode(): void {
  detailExportMode.value = false
  detailExportBulkAction.value = 'selectAll'
  selectedDetailExportIds.value = new Set()
  bumpDetailExportSelectionRevision()
}

function handleDetailExportHeaderAction(): void {
  if (!detailExportMode.value) {
    enterDetailExportMode()
    return
  }

  const ids = exportableDetailExportIds.value
  if (detailExportBulkAction.value === 'selectAll') {
    selectedDetailExportIds.value = selectAllDetailExportItems(ids)
    detailExportBulkAction.value = 'invert'
    bumpDetailExportSelectionRevision()
    return
  }

  selectedDetailExportIds.value = invertDetailExportSelection(ids, selectedDetailExportIds.value)
  detailExportBulkAction.value = 'selectAll'
  bumpDetailExportSelectionRevision()
}

const activeFilterDef = computed(() => resolveVaultTypeFilter(activeFilter.value))
const activeTab = computed(() => {
  const def = activeFilterDef.value
  return {
    filter: def.filter,
    label: t(def.labelKey),
    emptyTitle: t(def.emptyTitleKey),
    emptyBody: t(def.emptyBodyKey)
  }
})

const vaultSectionTabsId = useId()
const vaultPanelId = `${vaultSectionTabsId}-panel`
const vaultActiveTabId = computed(() => `${vaultSectionTabsId}-tab-${activeFilter.value}`)
const vaultTypeTabItems = computed(() =>
  VAULT_TYPE_FILTERS.map(tab => ({
    id: tab.filter,
    label: t(tab.labelKey)
  }))
)

const vaultResultView = computed((): VaultResultView =>
  deriveVaultResultView({
    loadState: loadState.value,
    errorMessage: errorMessage.value,
    showingBookmarkTreeBrowse: showingBookmarkTreeBrowse.value,
    listRows: listRows.value,
    listTotal: listTotal.value,
    hasActiveVaultQuery: hasActiveVaultQuery.value,
    emptyTitle: activeTab.value.emptyTitle,
    emptyBody: activeTab.value.emptyBody,
    listRefreshing: shouldShowVaultListRefreshing({
      excerptListLoading: excerptListLoading.value,
      loadState: loadState.value,
      listRowCount: listRows.value.length
    }),
    bookmarkIndex: bookmarkIndex.value,
    showBookmarkImportWaiting: showBookmarkImportWaiting.value,
    showBookmarkImportFailedEmpty: showBookmarkImportFailedEmpty.value,
    showBookmarkImportProgress: showBookmarkImportProgress.value,
    showBookmarkImportFailedBanner: showBookmarkImportFailedBanner.value,
    bookmarkImportDetailLine: bookmarkImportDetailLine.value,
    bookmarkImportPercent: bookmarkImportPercent.value,
    bookmarkImportFailedReason: bookmarkImportFailedReason.value,
    bookmarkSyncReady: bookmarkSyncReady.value
  })
)

/** 列表由子组件内部滚动时，外层 panel 不再叠第二层 overflow。 */
const vaultPanelUsesInnerScroll = computed(() => {
  if (loadState.value !== 'ready') {
    return false
  }
  if (showingBookmarkTreeBrowse.value) {
    return (bookmarkIndex.value?.bookmarkCount ?? 0) > 0
  }
  return listRows.value.length > 0
})

function handleToggleDetailExportSelection(id: string): void {
  selectedDetailExportIds.value = toggleDetailExportSelectionSet(selectedDetailExportIds.value, id)
  bumpDetailExportSelectionRevision()
}

function handleVaultRowActivate(
  event: MouseEvent | KeyboardEvent,
  row: { id: string; href: string; chromeOnly?: boolean }
): void {
  if (detailExportMode.value) {
    event.preventDefault()
    // 合成树条目不可导出
    if (row.chromeOnly) {
      return
    }
    handleToggleDetailExportSelection(row.id)
    return
  }
  event.preventDefault()
  window.open(row.href, '_blank', 'noopener,noreferrer')
}

function clearDetailExportSelection(): void {
  exitDetailExportMode()
}

async function runDetailExportAction(
  format: 'json' | 'markdown',
  channel: 'copy' | 'download'
): Promise<void> {
  if (detailExportExporting.value) {
    return
  }
  detailExportExporting.value = true
  try {
    const ids = [...selectedDetailExportIds.value]
    const result =
      channel === 'copy'
        ? await copyDetailExportToClipboard(ids, format)
        : await downloadDetailExport(ids, format)
    if (!result.ok) {
      showToastError(tMemoryError(result.errorCode))
      return
    }
    showToastSuccess(
      channel === 'copy' ? t('detail_export_copy_success') : t('detail_export_download_success')
    )
  } catch {
    showToastError(t('error_detail_export_operation_failed'))
  } finally {
    detailExportExporting.value = false
  }
}

/**
 * 拉取书签树。
 * @param options.silent 为 true 时不切到 loading（SW 推送 / 页签回前台刷新）。
 */
async function refreshBookmarkImportState(): Promise<void> {
  try {
    const importRes = await fetchChromeBookmarkImportStatus()
    if (importRes.ok) {
      bookmarkImportState.value = importRes.state
    }
  } catch {
    // 忽略：导入状态探测失败不打断树浏览
  }
}

async function loadBookmarkTree(options: { silent?: boolean } = {}) {
  if (!options.silent) {
    loadState.value = 'loading'
  }
  const [response] = await Promise.all([
    fetchBookmarkVaultTree({
      clientHash: bookmarkStructureHash.value || undefined
    }),
    refreshBookmarkImportState()
  ])
  if (!response.ok) {
    if (!options.silent || loadState.value !== 'ready') {
      loadState.value = 'error'
      errorMessage.value = tImportError(response.errorCode)
    }
    if (!options.silent) {
      bookmarkIndex.value = null
      bookmarkStructureHash.value = ''
      bookmarkSyncReady.value = false
      bookmarkExportableIds.value = []
    }
    return
  }

  if ('unchanged' in response && response.unchanged) {
    bookmarkSyncReady.value = response.syncReady
    // 从「全部/摘录」切到书签树时可能命中 unchanged：仍须用已缓存索引刷新页头总数
    if (showingBookmarkTreeBrowse.value && bookmarkIndex.value) {
      listTotal.value = bookmarkIndex.value.bookmarkCount
    }
    // silent：首屏平铺仍等摘录/并集；勿因树先返回就切 ready 拆掉骨架
    if (shouldSetLoadStateReadyAfterBookmarkTree(Boolean(options.silent))) {
      loadState.value = 'ready'
    }
    errorMessage.value = ''
    return
  }

  if (!('index' in response)) {
    if (!options.silent || loadState.value !== 'ready') {
      loadState.value = 'error'
      errorMessage.value = t('vault_invalid_response')
    }
    return
  }

  bookmarkIndex.value = markRaw(response.index)
  bookmarkStructureHash.value = response.structureHash
  bookmarkSyncReady.value = response.syncReady
  bookmarkExportableIds.value = collectBookmarkExportableMemoryIds(response.index.nodes)
  if (showingBookmarkTreeBrowse.value) {
    listTotal.value = response.index.bookmarkCount
  }
  // silent：同上，ready 由 loadFlatAssetList 在列表就绪后置位
  if (shouldSetLoadStateReadyAfterBookmarkTree(Boolean(options.silent))) {
    loadState.value = 'ready'
  }
  errorMessage.value = ''
}

/** 全部混排 / 书签树 / 搜索都可能依赖书签索引；无 query 的摘录筛选不拉树。 */
function needsBookmarkIndexForCurrentView(): boolean {
  if (hasActiveVaultQuery.value) {
    return true
  }
  return activeFilter.value === 'all' || activeFilter.value === 'bookmark'
}

/** 防抖重拉书签树（混排 / 书签树浏览依赖索引）。 */
function scheduleBookmarkTreeRefresh(): void {
  if (!needsBookmarkIndexForCurrentView()) {
    return
  }
  if (bookmarkTreeRefreshTimer !== null) {
    clearTimeout(bookmarkTreeRefreshTimer)
  }
  bookmarkTreeRefreshTimer = setTimeout(() => {
    bookmarkTreeRefreshTimer = null
    void runSilentBookmarkTreeRefresh()
  }, BOOKMARK_TREE_REFRESH_DEBOUNCE_MS)
}

async function runSilentBookmarkTreeRefresh(): Promise<void> {
  if (!needsBookmarkIndexForCurrentView()) {
    return
  }
  if (bookmarkTreeRefreshInFlight) {
    bookmarkTreeRefreshQueued = true
    return
  }
  bookmarkTreeRefreshInFlight = true
  try {
    await loadBookmarkTree({ silent: true })
    // 浏览「全部」混排依赖树叶子；树变更后重算并集（搜索走 SW，不在此刷）
    if (activeFilter.value === 'all' && !hasActiveVaultQuery.value) {
      void refreshBrowseUnionFromLoadedSources()
    }
  } catch {
    // 静默刷新失败保留旧树，避免打断浏览
  } finally {
    bookmarkTreeRefreshInFlight = false
    if (bookmarkTreeRefreshQueued) {
      bookmarkTreeRefreshQueued = false
      scheduleBookmarkTreeRefresh()
    }
  }
}

function handleUiPushMessage(message: unknown): void {
  if (!parseChromeBookmarkTreeChangedMessage(message)) {
    return
  }
  scheduleBookmarkTreeRefresh()
}

/**
 * 可见时静默对齐当前面板（资产流重拉 / 书签树防抖刷新）。
 * 划存后切回 Vault、或页仍开着时靠 revision 信号；勿只刷书签树。
 */
function refreshVisibleVaultPanel(): void {
  if (document.visibilityState !== 'visible') {
    return
  }
  void refreshAutoExtractIndex()
  if (showingBookmarkTreeBrowse.value) {
    scheduleBookmarkTreeRefresh()
    return
  }
  void refreshFlatListSilent()
}

function openManualExcerptModal(): void {
  if (detailExportMode.value) {
    return
  }
  manualExcerptModalOpen.value = true
}

function closeManualExcerptModal(): void {
  manualExcerptModalOpen.value = false
}

/** 手动摘录保存成功：toast + 静默刷新列表，保留当前查询与 tab。 */
function handleManualExcerptSaved(): void {
  showToastSuccess(t('manual_excerpt_saved'))
  void refreshAutoExtractIndex()
  void refreshFlatListSilent()
}

/** 拉齐书签索引（全部混排 / 搜索依赖；失败不抛，保留旧索引）。 */
async function ensureBookmarkIndexLoaded(options: { silent?: boolean } = {}): Promise<void> {
  if (bookmarkIndex.value) {
    return
  }
  await loadBookmarkTree({ silent: options.silent ?? true })
}

/** 分页拉全量 Memory（浏览并集用；不带 query）。 */
async function listAllMemoryItemsForBrowseUnion(): Promise<MemoryItem[]> {
  const pageSize = 500
  const collected: MemoryItem[] = []
  let offset = 0
  for (;;) {
    const type = vaultFilterToListType(activeFilter.value)
    const response = await listMemoryItems({
      ...(type ? { type } : {}),
      limit: pageSize,
      offset,
      sort: VAULT_BROWSE_SORT
    })
    if (!response.ok || !('items' in response)) {
      throw new Error(response.ok ? 'invalid_list' : response.errorCode)
    }
    collected.push(...response.items)
    if (response.items.length < pageSize || collected.length >= response.total) {
      break
    }
    offset += response.items.length
  }
  return collected
}

/** 用当前 bookmarkIndex + Memory 重算浏览全部并集并刷新首屏切片。 */
async function refreshBrowseUnionFromLoadedSources(): Promise<void> {
  if (activeFilter.value !== 'all' || hasActiveVaultQuery.value) {
    return
  }
  const requestToken = ++excerptListRequestToken
  try {
    const memoryItems = await listAllMemoryItemsForBrowseUnion()
    if (requestToken !== excerptListRequestToken) {
      return
    }
    const leaves = collectChromeBookmarkLeavesFromIndex(bookmarkIndex.value)
    const unioned = sortVaultAssetsBySavedAt(
      unionMemoryItemsWithChromeBookmarkLeaves(memoryItems, leaves),
      VAULT_BROWSE_SORT
    )
    browseUnionAssets.value = unioned
    listTotal.value = unioned.length
    items.value = paginateVaultUnionAssets(
      unioned,
      0,
      Math.max(VAULT_LIST_LIMIT, items.value.length)
    )
    rebuildListRows()
  } catch {
    // 忽略：并集静默刷新失败不打断浏览
  }
}

/** 平铺列表静默重拉：不闪 loading，失败保留旧列表；窗口同步到已加载条数。 */
async function refreshFlatListSilent(): Promise<void> {
  if (showingBookmarkTreeBrowse.value) {
    return
  }
  const requestToken = ++excerptListRequestToken
  try {
    if (hasActiveVaultQuery.value) {
      const response = await searchVaultItems(
        buildSearchVaultPayload(Math.max(VAULT_LIST_LIMIT, items.value.length), 0)
      )
      if (requestToken !== excerptListRequestToken) {
        return
      }
      if (!response.ok || !('items' in response)) {
        return
      }
      browseUnionAssets.value = []
      items.value = response.items
      listTotal.value = response.total
      rebuildListRows()
    } else if (activeFilter.value === 'all') {
      await ensureBookmarkIndexLoaded({ silent: true })
      if (requestToken !== excerptListRequestToken) {
        return
      }
      await refreshBrowseUnionFromLoadedSources()
    } else {
      const response = await listMemoryItems(
        buildBrowseListPayload(Math.max(VAULT_LIST_LIMIT, items.value.length), 0)
      )
      if (requestToken !== excerptListRequestToken) {
        return
      }
      if (!response.ok || !('items' in response)) {
        return
      }
      // 保留并集缓存，避免切 tab 再闪异步重查
      items.value = response.items
      listTotal.value = response.total
      rebuildListRows()
    }
    if (loadState.value !== 'ready') {
      loadState.value = 'ready'
    }
    errorMessage.value = ''
  } catch {
    // 忽略：静默刷新失败不打断浏览
  }
}

/** 「加载更多」：offset 分页追加；busy 中连点直接返回。 */
async function loadMoreExcerpts(): Promise<void> {
  if (loadingMoreExcerpts.value || showingBookmarkTreeBrowse.value) {
    return
  }
  if (!shouldShowVaultListCapNote(listTotal.value, listRows.value.length)) {
    return
  }
  loadingMoreExcerpts.value = true
  const requestToken = ++excerptListRequestToken
  try {
    if (hasActiveVaultQuery.value) {
      const response = await searchVaultItems(
        buildSearchVaultPayload(VAULT_LIST_LIMIT, listRows.value.length)
      )
      if (requestToken !== excerptListRequestToken) {
        return
      }
      if (!response.ok) {
        showToastError(tMemoryError(response.errorCode))
        return
      }
      if (!('items' in response)) {
        showToastError(t('vault_invalid_response'))
        return
      }
      items.value = [...items.value, ...response.items]
      listTotal.value = response.total
      rebuildListRows()
      return
    }

    if (activeFilter.value === 'all' && browseUnionAssets.value.length > 0) {
      const next = paginateVaultUnionAssets(
        browseUnionAssets.value,
        listRows.value.length,
        VAULT_LIST_LIMIT
      )
      items.value = [...items.value, ...next]
      listTotal.value = browseUnionAssets.value.length
      rebuildListRows()
      return
    }

    // 摘录 tab：并集已在时继续从缓存切片，口径与首屏同步派生一致
    if (activeFilter.value === 'text_excerpt' && browseUnionAssets.value.length > 0) {
      const excerpts = filterBrowseUnionToExcerptAssets(browseUnionAssets.value)
      const next = paginateVaultUnionAssets(excerpts, listRows.value.length, VAULT_LIST_LIMIT)
      items.value = [...items.value, ...next]
      listTotal.value = excerpts.length
      rebuildListRows()
      return
    }

    const response = await listMemoryItems(
      buildBrowseListPayload(VAULT_LIST_LIMIT, listRows.value.length)
    )
    if (requestToken !== excerptListRequestToken) {
      return
    }
    if (!response.ok) {
      showToastError(tMemoryError(response.errorCode))
      return
    }
    if (!('items' in response)) {
      showToastError(t('vault_invalid_response'))
      return
    }
    items.value = [...items.value, ...response.items]
    listTotal.value = response.total
    rebuildListRows()
  } catch {
    showToastError(tMemoryError('MEMORY_OPERATION_FAILED'))
  } finally {
    loadingMoreExcerpts.value = false
  }
}

/** 书签导入失败后重试：ingest OFF 时只 toast 指路；否则复用 ENSURE。 */
async function retryBookmarkImport(): Promise<void> {
  if (retryingBookmarkImport.value) {
    return
  }
  retryingBookmarkImport.value = true
  try {
    // 读设置失败 → fail-open 仍发 ENSURE；明确 OFF 才拦（ADR-024 不替用户开开关）
    let ingestEnabled: boolean | undefined
    try {
      const settingsResponse = await fetchUserSettings()
      if (settingsResponse.ok) {
        ingestEnabled = settingsResponse.settings.chromeBookmarkIngestEnabled
      }
    } catch {
      ingestEnabled = undefined
    }
    if (resolveVaultBookmarkRetryBlockedReason(ingestEnabled) === 'ingest_off') {
      showToastError(t('vault_bookmark_import_ingest_off'))
      return
    }

    const response = await ensureChromeBookmarksImportedMessage()
    if (!response.ok) {
      showToastError(tImportError(response.errorCode))
      return
    }
    bookmarkImportState.value = response.state
  } catch {
    showToastError(tImportError('IMPORT_STATUS_READ_FAILED'))
  } finally {
    retryingBookmarkImport.value = false
  }
}

function handleDocumentVisibilityChange(): void {
  refreshVisibleVaultPanel()
}

/** 划存 / 删摘录 / 清库 bump 的库修订信号 → 可见时静默对齐列表。 */
function handleVaultRevisionStorageChanged(
  changes: Record<string, chrome.storage.StorageChange>,
  areaName: string
): void {
  if (areaName !== 'local') {
    return
  }
  if (CHROME_BOOKMARK_IMPORT_STORAGE_KEY in changes) {
    const parsed = ChromeBookmarkImportStateSchema.safeParse(
      changes[CHROME_BOOKMARK_IMPORT_STORAGE_KEY]?.newValue
    )
    if (parsed.success) {
      bookmarkImportState.value = parsed.data
    } else {
      void refreshBookmarkImportState()
    }
    if (showingBookmarkTreeBrowse.value) {
      scheduleBookmarkTreeRefresh()
    }
  }
  if (!(MEMORY_VAULT_REVISION_LOCAL_KEY in changes)) {
    return
  }
  refreshVisibleVaultPanel()
}

/** 平铺加载失败：非 ready 才切 error 并清空；ready 保留旧列表。 */
function failFlatAssetListLoad(message: string): void {
  if (loadState.value === 'ready') {
    return
  }
  loadState.value = 'error'
  errorMessage.value = message
  items.value = []
  listTotal.value = 0
  listRows.value = []
  browseUnionAssets.value = []
}

async function loadFlatAssetList() {
  const requestToken = ++excerptListRequestToken
  excerptListLoading.value = true
  try {
    if (hasActiveVaultQuery.value) {
      const response = await searchVaultItems(buildSearchVaultPayload(VAULT_LIST_LIMIT, 0))
      if (requestToken !== excerptListRequestToken) {
        return
      }
      if (!response.ok) {
        failFlatAssetListLoad(tMemoryError(response.errorCode))
        return
      }
      if (!('items' in response)) {
        failFlatAssetListLoad(t('vault_invalid_response'))
        return
      }
      browseUnionAssets.value = []
      items.value = response.items
      listTotal.value = response.total
      rebuildListRows()
      loadState.value = 'ready'
      return
    }

    if (activeFilter.value === 'all') {
      // silent：书签树先完成不得切 ready；并集算完后再置 ready（见 shouldSetLoadStateReadyAfterBookmarkTree）
      await ensureBookmarkIndexLoaded({ silent: true })
      if (requestToken !== excerptListRequestToken) {
        return
      }
      const memoryItems = await listAllMemoryItemsForBrowseUnion()
      if (requestToken !== excerptListRequestToken) {
        return
      }
      const leaves = collectChromeBookmarkLeavesFromIndex(bookmarkIndex.value)
      const unioned = sortVaultAssetsBySavedAt(
        unionMemoryItemsWithChromeBookmarkLeaves(memoryItems, leaves),
        VAULT_BROWSE_SORT
      )
      browseUnionAssets.value = unioned
      listTotal.value = unioned.length
      items.value = paginateVaultUnionAssets(unioned, 0, VAULT_LIST_LIMIT)
      rebuildListRows()
      loadState.value = 'ready'
      errorMessage.value = ''
      return
    }

    const response = await listMemoryItems(buildBrowseListPayload(VAULT_LIST_LIMIT, 0))
    if (requestToken !== excerptListRequestToken) {
      return
    }
    if (!response.ok) {
      failFlatAssetListLoad(tMemoryError(response.errorCode))
      return
    }
    if (!('items' in response)) {
      failFlatAssetListLoad(t('vault_invalid_response'))
      return
    }

    // 摘录 / 单类型浏览：保留并集缓存，供切回「全部」或摘录同步派生
    items.value = response.items
    listTotal.value = response.total
    rebuildListRows()
    loadState.value = 'ready'
  } catch {
    failFlatAssetListLoad(t('vault_load_failed'))
  } finally {
    if (shouldClearExcerptListLoading(requestToken, excerptListRequestToken)) {
      excerptListLoading.value = false
    }
  }
}

/**
 * 浏览态从并集缓存同步替换平铺列表（全部 / 摘录）。
 * 成功则返回 true；调用方再后台静默刷新。
 */
function applyBrowseFlatFromUnionCacheSync(): boolean {
  if (
    !canSyncApplyBrowseFlatFromUnionCache({
      hasActiveVaultQuery: hasActiveVaultQuery.value,
      activeFilter: activeFilter.value,
      browseUnionAssetsLength: browseUnionAssets.value.length
    })
  ) {
    return false
  }
  if (activeFilter.value !== 'all' && activeFilter.value !== 'text_excerpt') {
    return false
  }
  const slice = buildBrowseFlatSliceFromUnionCache({
    activeFilter: activeFilter.value,
    browseUnionAssets: browseUnionAssets.value
  })
  listTotal.value = slice.total
  items.value = slice.items
  rebuildListRows()
  return true
}

async function loadPanel() {
  const keepVisible = !shouldSetLoadStateLoadingOnPanelLoad(loadState.value)
  if (!keepVisible) {
    loadState.value = 'loading'
  }
  errorMessage.value = ''

  try {
    void refreshAutoExtractIndex()
    if (showingBookmarkTreeBrowse.value) {
      if (
        canSyncShowBookmarkTree({
          loadState: keepVisible ? 'ready' : loadState.value,
          showingBookmarkTreeBrowse: true,
          hasBookmarkIndex: Boolean(bookmarkIndex.value)
        })
      ) {
        listTotal.value = bookmarkIndex.value!.bookmarkCount
        void loadBookmarkTree({ silent: true })
        return
      }
      // ready 但树未在：静默拉树，保持旧列表可见直至索引就绪
      await loadBookmarkTree({ silent: keepVisible })
      return
    }
    // 并集已在：同步切平铺，再后台静默刷新（不闪骨架）
    if (keepVisible && applyBrowseFlatFromUnionCacheSync()) {
      void refreshFlatListSilent()
      return
    }
    await loadFlatAssetList()
  } catch {
    if (!keepVisible) {
      loadState.value = 'error'
      errorMessage.value = t('vault_load_failed')
      items.value = []
      listTotal.value = 0
      listRows.value = []
      browseUnionAssets.value = []
      bookmarkIndex.value = null
      bookmarkStructureHash.value = ''
      bookmarkExportableIds.value = []
    }
  }
}

function syncActiveFilterToUrl(filter: VaultTypeFilter) {
  const nextSearch = buildVaultTypeLocationSearch(filter, window.location.search)
  const nextUrl = `${window.location.pathname}${nextSearch}${window.location.hash}`
  const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`
  if (nextUrl !== currentUrl) {
    window.history.replaceState(null, '', nextUrl)
  }
}

function openDeleteConfirm(id: string) {
  if (deletingId.value) {
    return
  }
  pendingDeleteId.value = id
  deleteConfirmError.value = ''
  deleteConfirmOpen.value = true
}

function closeDeleteConfirm() {
  if (deletingId.value) {
    return
  }
  deleteConfirmOpen.value = false
  pendingDeleteId.value = null
  deleteConfirmError.value = ''
}

/** 删除成功（或已不存在）后关确认框；不可走 closeDeleteConfirm（其在 deletingId 占用时会拒关）。 */
function dismissDeleteConfirmAfterSuccess(): void {
  deleteConfirmOpen.value = false
  pendingDeleteId.value = null
  deleteConfirmError.value = ''
}

const deleteConfirmTitle = computed(() => t('vault_delete_excerpt_aria'))

const deleteConfirmBody = computed(() => t('vault_delete_confirm'))

/** 从本地平铺列表静默移除一行（删成功 / NOT_FOUND）。 */
function removeExcerptRowLocally(id: string): void {
  items.value = items.value.filter(item => item.id !== id)
  listTotal.value = Math.max(0, listTotal.value - 1)
  rebuildListRows()
}

async function confirmDeleteMemoryItem() {
  const id = pendingDeleteId.value
  if (!id || deletingId.value) {
    return
  }

  deletingId.value = id
  deleteConfirmError.value = ''
  try {
    const response = await deleteMemoryItem({ id })
    if (!response.ok) {
      // 首点已删成、弹窗未关时再点：服务端 NOT_FOUND；列表已空，应关框而非卡死再报错
      if (response.errorCode === 'MEMORY_NOT_FOUND') {
        removeExcerptRowLocally(id)
        dismissDeleteConfirmAfterSuccess()
        return
      }
      deleteConfirmError.value = tMemoryError(response.errorCode)
      return
    }
    removeExcerptRowLocally(id)
    dismissDeleteConfirmAfterSuccess()
  } catch {
    deleteConfirmError.value = t('vault_delete_failed')
  } finally {
    deletingId.value = null
  }
}

async function handleDeleteExcerpt(id: string) {
  openDeleteConfirm(id)
}

function openNoteEditor(payload: { memoryItemId: string; title: string; note: string }) {
  noteEditorMemoryId.value = payload.memoryItemId
  noteEditorTitle.value = payload.title
  noteEditorDraft.value = payload.note
  noteEditorError.value = ''
  noteEditorOpen.value = true
}

/** 金库打开书签：有 id 则写回行为；navigate 时再开链接。 */
function handleOpenBookmark(payload: {
  url: string
  navigate: boolean
  memoryItemId?: string
}): void {
  if (payload.memoryItemId) {
    void recordMemoryOpen({ id: payload.memoryItemId }).catch(() => {
      // 忽略：打开记录失败不影响导航
    })
  }
  if (payload.navigate) {
    window.open(payload.url, '_blank', 'noopener,noreferrer')
  }
}

function closeNoteEditor() {
  if (noteEditorSaving.value) {
    return
  }
  noteEditorOpen.value = false
  noteEditorMemoryId.value = null
  noteEditorTitle.value = ''
  noteEditorDraft.value = ''
  noteEditorError.value = ''
}

function patchBookmarkNoteInLocalIndex(memoryItemId: string, note: string | null): void {
  if (!bookmarkIndex.value) {
    return
  }
  bookmarkIndex.value = patchBookmarkNoteInIndex(bookmarkIndex.value, memoryItemId, note)
  bookmarkStructureHash.value = computeBookmarkVaultStructureHash(bookmarkIndex.value)
  bookmarkIndex.value = markRaw(bookmarkIndex.value)
}

async function saveNote() {
  const id = noteEditorMemoryId.value
  if (!id || noteEditorSaving.value) {
    return
  }

  noteEditorSaving.value = true
  noteEditorError.value = ''
  try {
    const note = noteEditorDraft.value.trim().slice(0, NOTE_MAX_LENGTH)
    const response = await updateMemoryNote({ id, note })
    if (!response.ok || !('item' in response)) {
      noteEditorError.value = response.ok
        ? t('vault_note_save_failed')
        : tMemoryError(response.errorCode)
      return
    }
    const savedNote = response.item.clues.note?.trim() || null
    patchBookmarkNoteInLocalIndex(id, savedNote)
    items.value = items.value.map(item => (item.id === id ? response.item : item))
    rebuildListRows()
    noteEditorOpen.value = false
    noteEditorMemoryId.value = null
    noteEditorTitle.value = ''
    noteEditorDraft.value = ''
  } catch {
    noteEditorError.value = t('vault_note_save_failed')
  } finally {
    noteEditorSaving.value = false
  }
}

watch(
  activeFilter,
  filter => {
    exitDetailExportMode()
    syncActiveFilterToUrl(filter)
    void loadPanel()
  },
  { immediate: true }
)

/**
 * 须 immediate：URL/首屏已在书签树浏览时 showing 不会从 false→true，
 * 若漏跑则 treeBrowseSessionEntered 一直 false → 宿主可见但树不挂载（空白「共 N 项」）。
 */
watch(
  showingBookmarkTreeBrowse,
  showing => {
    treeBrowseSessionEntered.value = resolveTreeBrowseSessionEntered(
      treeBrowseSessionEntered.value,
      showing
    )
  },
  { immediate: true }
)

/** query 变化：搜索↔浏览切换；书签无 query 回树，其余走平铺。 */
watch(debouncedQuery, () => {
  if (isVaultBookmarkTreeBrowse(activeFilter.value) && !debouncedQuery.value.trim()) {
    void loadPanel()
    return
  }
  if (loadState.value === 'loading') {
    return
  }
  void loadFlatAssetList()
})

onMounted(() => {
  chrome.runtime.onMessage.addListener(handleUiPushMessage)
  chrome.storage.onChanged.addListener(handleVaultRevisionStorageChanged)
  document.addEventListener('visibilitychange', handleDocumentVisibilityChange)
})

onUnmounted(() => {
  chrome.runtime.onMessage.removeListener(handleUiPushMessage)
  chrome.storage.onChanged.removeListener(handleVaultRevisionStorageChanged)
  document.removeEventListener('visibilitychange', handleDocumentVisibilityChange)
  if (bookmarkTreeRefreshTimer !== null) {
    clearTimeout(bookmarkTreeRefreshTimer)
    bookmarkTreeRefreshTimer = null
  }
  if (searchDebounceTimer !== null) {
    clearTimeout(searchDebounceTimer)
    searchDebounceTimer = null
  }
})
</script>

<template>
  <AppToastHost />
  <main class="vault-shell">
    <header class="vault-header">
      <AppPageHeader current="vault" class="vault-header-top" @navigate-error="showToastError" />
      <div class="vault-title-row">
        <h1 class="vault-title">{{ t('vault_title') }}</h1>
        <span class="vault-title-sep" aria-hidden="true">·</span>
        <p class="vault-subtitle">{{ t('vault_subtitle') }}</p>
      </div>
    </header>

    <div class="vault-layout">
      <AppSectionTabs
        v-model="activeFilter"
        :items="vaultTypeTabItems"
        :ariaLabel="t('vault_tabs_aria')"
        :panel-id="vaultPanelId"
        :id-prefix="vaultSectionTabsId"
        layout="side"
        class="vault-tabs"
      />

      <section
        :id="vaultPanelId"
        class="vault-panel surface-panel-white"
        role="tabpanel"
        :aria-labelledby="vaultActiveTabId"
        :aria-label="activeTab.label"
      >
        <header class="vault-panel-header">
          <p
            v-if="showAssetTotal"
            class="vault-asset-total"
            role="status"
            :aria-label="assetTotalAriaLabel"
          >
            <span aria-hidden="true"
              >{{ assetTotalParts.prefix }}<AppAnimatedNumber :value="listTotal" />{{
                assetTotalParts.suffix
              }}</span
            >
          </p>
          <!-- loading：同高空槽，数据到达填充时面板头高度不变 -->
          <p
            v-else-if="loadState === 'loading'"
            class="vault-asset-total vault-asset-total--slot"
            aria-hidden="true"
          />
          <div class="vault-panel-header-actions">
            <div
              class="vault-toolbar-search"
              :class="{ 'vault-toolbar-search--expanded': isSearchUiExpanded }"
            >
              <button
                type="button"
                class="vault-toolbar-search-icon-btn"
                :title="t('vault_search_placeholder')"
                :aria-label="t('vault_search_placeholder')"
                :aria-expanded="isSearchUiExpanded ? 'true' : 'false'"
                :tabindex="isSearchUiExpanded ? -1 : 0"
                @click="expandVaultToolbarSearch"
              >
                <AppIcon name="search" size="22px" />
              </button>
              <input
                ref="vaultSearchInputRef"
                class="vault-toolbar-search-input"
                type="search"
                :value="searchText"
                :placeholder="t('vault_search_placeholder')"
                :aria-label="t('vault_search_placeholder')"
                :tabindex="vaultToolbarSearchA11y.inputTabIndex"
                :aria-hidden="vaultToolbarSearchA11y.inputAriaHidden ? 'true' : undefined"
                :inert="vaultToolbarSearchA11y.inputInert"
                maxlength="200"
                @input="onVaultSearchInput"
                @blur="onVaultSearchInputBlur"
                @keydown="onVaultSearchEscapeKeydown"
              />
              <AppIconButton
                type="button"
                class="vault-toolbar-search-clear"
                :title="t('vault_clear_query')"
                :aria-label="t('vault_clear_query')"
                :tabindex="vaultToolbarSearchA11y.clearTabIndex"
                :aria-hidden="vaultToolbarSearchA11y.clearAriaHidden ? 'true' : undefined"
                :inert="vaultToolbarSearchA11y.clearInert"
                @mousedown.prevent
                @click="clearVaultQueryKeepFocus"
              >
                <AppIcon name="close" size="16px" />
              </AppIconButton>
            </div>
            <!-- 手动摘录入口固定槽：摘录 tab 显示按钮，其它 tab 同尺寸空位，查找/导出不随 tab 挪位 -->
            <div class="vault-manual-excerpt-slot">
              <AppIconButton
                v-if="activeFilter === 'text_excerpt'"
                type="button"
                class="vault-manual-excerpt-btn"
                :disabled="detailExportMode"
                :title="t('manual_excerpt_open_aria')"
                :aria-label="t('manual_excerpt_open_aria')"
                @click="openManualExcerptModal"
              >
                <AppIcon name="edit_note" size="22px" />
              </AppIconButton>
              <span v-else class="vault-manual-excerpt-slot-spacer" aria-hidden="true" />
            </div>
            <AppIconButton
              v-if="showVaultExportHeaderButton"
              type="button"
              class="vault-detail-export-header-btn"
              :disabled="!hasExportableVaultItems"
              :title="detailExportHeaderTitle"
              :aria-label="detailExportHeaderAriaLabel"
              @click="handleDetailExportHeaderAction"
            >
              <AppIcon :name="detailExportHeaderIcon" size="22px" />
            </AppIconButton>
          </div>
        </header>

        <div
          class="vault-panel-body"
          :class="{ 'vault-panel-body--inner-scroll': vaultPanelUsesInnerScroll }"
        >
          <VaultResultContent
            :result="vaultResultView"
            :tree-keepalive-index="bookmarkIndex"
            :tree-browse-session-entered="treeBrowseSessionEntered"
            :detail-export-mode="detailExportMode"
            :selected-detail-export-ids="selectedDetailExportIds"
            :detail-export-selection-revision="detailExportSelectionRevision"
            :deleting-id="deletingId"
            :auto-extract-index="autoExtractIndex"
            :bookmark-node-by-id="bookmarkNodeById"
            :bookmark-sync-ready="bookmarkSyncReady"
            :retrying-bookmark-import="retryingBookmarkImport"
            :loading-more-excerpts="loadingMoreExcerpts"
            :show-type-mark="activeFilter === 'all'"
            :list-aria-label="vaultListAriaLabel"
            :highlight-terms="vaultHighlightTerms"
            @retry="loadPanel"
            @retry-bookmark-import="retryBookmarkImport"
            @load-more="loadMoreExcerpts"
            @activate="handleVaultRowActivate"
            @edit-note="openNoteEditor"
            @delete-excerpt="handleDeleteExcerpt"
            @open-bookmark="handleOpenBookmark"
            @toggle-detail-export-selection="handleToggleDetailExportSelection"
            @visible-row-count-change="handleBookmarkVisibleRowCountChange"
          />
        </div>
      </section>
    </div>

    <AppModal
      :open="noteEditorOpen"
      :title="t('vault_note_dialog_title')"
      :loading="noteEditorSaving"
      @close="closeNoteEditor"
    >
      <p class="vault-note-dialog-target" :title="noteEditorTitle">{{ noteEditorTitle }}</p>
      <AppTextarea
        v-model="noteEditorDraft"
        :maxlength="NOTE_MAX_LENGTH"
        :placeholder="t('selection_toolbar_note_placeholder')"
        :disabled="noteEditorSaving"
      />

      <template v-if="noteEditorError" #error>{{ noteEditorError }}</template>

      <template #actions>
        <AppButton
          type="button"
          :disabled="noteEditorSaving"
          variant="outlined"
          @click="closeNoteEditor"
        >
          {{ t('common_cancel') }}
        </AppButton>
        <AppButton
          type="button"
          variant="filled"
          :busy="noteEditorSaving"
          :busy-label="t('selection_toolbar_note_saving')"
          @click="saveNote"
        >
          {{ t('selection_toolbar_note_save') }}
        </AppButton>
      </template>
    </AppModal>

    <ManualExcerptCaptureModal
      :open="manualExcerptModalOpen"
      @close="closeManualExcerptModal"
      @saved="handleManualExcerptSaved"
    />

    <AppConfirmModal
      :open="deleteConfirmOpen"
      :title="deleteConfirmTitle"
      :body="deleteConfirmBody"
      :cancel-label="t('common_cancel')"
      :confirm-label="deleteConfirmTitle"
      confirm-tone="danger"
      :error="deleteConfirmError || undefined"
      :loading="deletingId !== null"
      :confirm-loading-label="t('detail_deleting')"
      @close="closeDeleteConfirm"
      @confirm="confirmDeleteMemoryItem"
    />

    <DetailExportBarDock :visible="showDetailExportBar" class="vault-detail-export-slot">
      <DetailExportBar
        class="vault-detail-export-bar"
        :selected-count="detailExportSelectedCount"
        :exporting="detailExportExporting"
        @copy-json="runDetailExportAction('json', 'copy')"
        @copy-markdown="runDetailExportAction('markdown', 'copy')"
        @download-json="runDetailExportAction('json', 'download')"
        @download-markdown="runDetailExportAction('markdown', 'download')"
        @clear="clearDetailExportSelection"
      />
    </DetailExportBarDock>
  </main>
</template>

<style scoped>
.vault-shell {
  --vault-detail-export-slot-height: 4.25rem;
  --detail-export-bar-height: var(--vault-detail-export-slot-height);
  --detail-export-bar-wrap: nowrap;

  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  width: 100%;
  max-width: 960px;
  height: 100vh;
  min-height: 100vh;
  margin: 0 auto;
  padding: var(--space-sm) var(--page-shell-padding-x) var(--page-shell-padding-bottom-compact);
  color: var(--on-surface);
  overflow: hidden;
}

.vault-detail-export-slot {
  z-index: 2;
  display: flex;
  flex-shrink: 0;
  align-items: stretch;
  box-sizing: border-box;
  height: var(--vault-detail-export-slot-height);
  min-height: var(--vault-detail-export-slot-height);
  max-height: var(--vault-detail-export-slot-height);
  border-top: 1px solid var(--border);
  background: var(--surface-white);

  /* 向上格式菜单必须溢出 slot 可见；勿改回 hidden（F4：hidden 会裁掉菜单） */
  overflow: visible;
}

.vault-detail-export-bar {
  width: 100%;
  height: var(--vault-detail-export-slot-height);
  min-height: var(--vault-detail-export-slot-height);
  max-height: var(--vault-detail-export-slot-height);
  box-shadow: 0 -4px 16px rgb(0 0 0 / 6%);
}

.vault-header {
  flex-shrink: 0;
  margin-bottom: var(--space-md);
}

.vault-header-top {
  margin-bottom: var(--space-2xs);
}

.vault-asset-total {
  min-height: calc(var(--text-label) * var(--leading-snug));
  margin: 0;
  margin-right: auto;
  font-size: var(--text-label);
  line-height: var(--leading-snug);
  color: var(--on-surface-muted);
}

.vault-asset-total--slot {
  /* 定高占位：与真实总数行同高，无可见文案 */
  visibility: hidden;
}

.vault-title-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-sm);
  margin-bottom: var(--space-xs);
}

.vault-title {
  flex: 0 0 auto;
  margin: 0;
  font-size: var(--text-display);
  font-weight: var(--font-weight-semibold, 600);
  line-height: var(--leading-tight);
}

.vault-title-sep {
  flex: 0 0 auto;
  font-size: var(--text-body);
  line-height: 1;
  color: var(--on-surface-muted);
  user-select: none;
}

.vault-subtitle {
  flex: 0 1 auto;
  margin: 0;
  font-size: var(--text-body);
  line-height: var(--leading-snug);
  color: var(--on-surface-muted);
}

.vault-layout {
  display: grid;
  flex: 1;
  align-items: stretch;
  gap: var(--space-lg);
  grid-template-columns: 160px minmax(0, 1fr);
  min-height: 0;
}

/* 侧栏轨道随内容收缩，勿被右栏高度拉成整列空壳（对齐 Settings） */
.vault-tabs {
  align-self: start;
  align-content: start;
  grid-auto-flow: row;
  width: 100%;
  min-height: 0;
  padding: var(--space-sm);
  border: none;
  border-radius: 0;
  background: var(--surface);
  overflow-y: auto;
}

.vault-panel {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  padding: 0;
  border: none;
  border-radius: var(--radius-lg);
  background: var(--surface-white);
  overflow: hidden;
}

.vault-panel-header {
  display: flex;
  flex-shrink: 0;
  justify-content: flex-end;
  align-items: center;
  gap: var(--space-sm);
  padding: var(--space-sm) var(--space-md);
  border-bottom: 1px solid var(--border);
}

.vault-panel-header-actions {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: var(--space-sm);
  margin-left: auto;
}

.vault-manual-excerpt-slot {
  display: inline-flex;
  flex-shrink: 0;
  justify-content: center;
  align-items: center;
  width: 40px;
  height: 40px;
}

.vault-manual-excerpt-slot-spacer {
  display: block;
  width: 40px;
  height: 40px;
}

/*
 * 查找入口单容器形变：收起=圆形描边（同导出边框）；展开=同容器向左加宽（圆角恒定 --radius-full）、图标留左、输入淡入。
 */
.vault-toolbar-search {
  display: flex;
  align-items: center;
  box-sizing: border-box;
  width: 40px;
  min-width: 40px;
  height: 40px;
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-full);
  color: var(--accent);
  background: transparent;
  transition:
    width 220ms var(--motion-easing-standard),
    min-width 220ms var(--motion-easing-standard),
    background-color 220ms var(--motion-easing-standard);
  overflow: hidden;
}

.vault-toolbar-search:hover {
  background: color-mix(
    in srgb,
    var(--accent) calc(var(--state-hover-opacity) * 100%),
    transparent
  );
}

.vault-toolbar-search--expanded {
  width: min(16rem, 42vw);
  min-width: min(16rem, 42vw);
  color: var(--on-surface-muted);
  background: var(--surface-white);
}

.vault-toolbar-search--expanded:hover {
  background: var(--surface-white);
}

.vault-toolbar-search--expanded:focus-within {
  outline: 2px solid var(--focus-ring);
  outline-offset: 1px;
}

.vault-toolbar-search-icon-btn {
  display: inline-flex;
  flex-shrink: 0;
  justify-content: center;
  align-items: center;
  width: 40px;
  height: 40px;
  margin: 0;
  padding: 0;
  border: none;
  border-radius: inherit;
  color: inherit;
  background: transparent;
  cursor: pointer;
}

.vault-toolbar-search-icon-btn:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 1px;
}

.vault-toolbar-search--expanded .vault-toolbar-search-icon-btn {
  cursor: default;
}

.vault-toolbar-search--expanded .vault-toolbar-search-icon-btn:focus-visible {
  outline: none;
}

.vault-toolbar-search-input {
  flex: 1 1 auto;
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  margin: 0;
  padding: 0;
  border: none;
  border-radius: 0;
  outline: none;
  font-family: inherit;
  font-size: var(--text-body);
  line-height: var(--leading-relaxed);
  color: var(--on-surface);
  background: transparent;
  opacity: 0;
  pointer-events: none;
  transition: opacity 220ms var(--motion-easing-standard);
}

.vault-toolbar-search--expanded .vault-toolbar-search-input {
  opacity: 1;
  pointer-events: auto;
}

.vault-toolbar-search-input::placeholder {
  color: var(--on-surface-muted);
}

/* 隐藏 type=search 原生清除，统一用工具栏清除钮 */
.vault-toolbar-search-input::-webkit-search-cancel-button {
  appearance: none;
}

.vault-toolbar-search-clear {
  flex-shrink: 0;
  width: 32px;
  height: 32px;
  opacity: 0;
  pointer-events: none;
  transition: opacity 220ms var(--motion-easing-standard);
}

.vault-toolbar-search--expanded .vault-toolbar-search-clear {
  opacity: 1;
  pointer-events: auto;
}

.vault-detail-export-header-btn {
  border: 1px solid var(--border-strong);
  color: var(--accent);
}

.vault-detail-export-header-btn:hover:not(:disabled) {
  color: var(--accent);
  background: color-mix(
    in srgb,
    var(--accent) calc(var(--state-hover-opacity) * 100%),
    transparent
  );
}

@media (prefers-reduced-motion: reduce) {
  .vault-toolbar-search,
  .vault-toolbar-search-input,
  .vault-toolbar-search-clear {
    transition: none;
  }
}

.vault-panel-body {
  --vault-list-row-gap: var(--space-xs);

  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  padding: var(--space-md);
  overflow-y: auto;
}

.vault-panel-body--inner-scroll {
  overflow: hidden;
}

.vault-note-dialog-target {
  margin: 0;
  font-size: var(--text-meta);
  line-height: var(--leading-snug);
  white-space: nowrap;
  color: var(--on-surface-muted);
  overflow: hidden;
  text-overflow: ellipsis;
}

@media (width <= 640px) {
  .vault-toolbar-search--expanded {
    width: min(14rem, 55vw);
    min-width: min(14rem, 55vw);
  }

  .vault-layout {
    grid-template-columns: 1fr;
    grid-template-rows: auto minmax(0, 1fr);
  }

  .vault-tabs {
    min-height: auto;
  }
}
</style>

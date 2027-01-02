<script setup lang="ts">
import {
  computed,
  markRaw,
  nextTick,
  onMounted,
  onUnmounted,
  provide,
  ref,
  shallowRef,
  useId,
  watch
} from 'vue'
import { releaseFocusFromSubtree } from '@/ui/a11y-release-focus'
import AppButton from '@/ui/AppButton.vue'
import AppButtonGroup from '@/ui/AppButtonGroup.vue'
import AppIconButton from '@/ui/AppIconButton.vue'
import AppInput from '@/ui/AppInput.vue'
import AppConfirmModal from '@/ui/AppConfirmModal.vue'
import AppLinearProgress from '@/ui/AppLinearProgress.vue'
import AppMenuButton from '@/ui/AppMenuButton.vue'
import AppSectionTabs from '@/ui/AppSectionTabs.vue'
import { resolveMemoryTypeFilterIcon } from '@/ui/icons/memory-type-icons'

import type { BookmarkVaultIndex } from '@/core/memory/bookmark-vault-index'
import { buildBookmarkVaultNodeMap } from '@/core/memory/bookmark-vault-index'
import { extractDomainFromUrl } from '@/core/memory/payload'
import { formatVaultSavedAt } from '@/infrastructure/i18n/format-vault-saved-at'
import { logger } from '@/infrastructure/logging/logger'
import {
  CHROME_BOOKMARK_IMPORT_STORAGE_KEY,
  ChromeBookmarkImportStateSchema,
  getChromeBookmarkImportPercent,
  type ChromeBookmarkImportState
} from '@/core/memory/chrome-bookmark-import-state'
import {
  CHROME_BOOKMARK_SYNC_ACTIVITY_STORAGE_KEY,
  ChromeBookmarkSyncActivitySchema,
  type ChromeBookmarkSyncActivity
} from '@/core/memory/chrome-bookmark-sync-activity'
import type { MemoryItem } from '@/core/memory/memory-item'
import type { MemoryItemNoteSummary } from '@/core/memory/note-entry'
import {
  appendVaultUnionNextPage,
  applyVaultUnionFirstPage,
  applyVaultUnionTailPage,
  canLoadMoreVaultUnionPage,
  canLoadPrevVaultUnionPage,
  createEmptyVaultUnionPaginationState,
  prependVaultUnionPrevPage,
  removeItemsFromVaultUnionState,
  VAULT_UNION_PAGE_LIMIT
} from '@/pages/vault/vault-union-pagination'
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
import { watchAuthSessionStorage } from '@/infrastructure/auth/watch-auth-session-storage'
import {
  tChromeBookmarkImportError,
  tImportError,
  tSettingsError
} from '@/infrastructure/i18n/background-error'
import { t } from '@/infrastructure/i18n/t'
import { tMemoryError } from '@/infrastructure/i18n/memory-error'
import {
  bumpMemoryVaultRevisionSignal,
  countVaultBatchSelection as countVaultBatchSelectionRemote,
  deleteMemoryItem,
  deleteMemoryItemsBatch,
  deleteVaultBatchSelectionChunk,
  ensureChromeBookmarksImportedMessage,
  fetchBookmarkVaultTree,
  fetchChromeBookmarkImportStatus,
  fetchUserSettings,
  listAutoExtractIndex,
  listMemoryItems,
  listVaultUnionPage,
  recordMemoryOpen,
  searchVaultItems,
  setSyncEnabled,
  updateUserSettings
} from '@/infrastructure/messaging/background-client'
import { parseUserSettings, USER_SETTINGS_STORAGE_KEY } from '@/core/settings/user-settings'
import { resolveVaultBookmarkEmptyCopyKind } from '@/pages/vault/vault-bookmark-empty-copy'
import AppAnimatedNumber from '@/ui/AppAnimatedNumber.vue'
import { splitI18nAroundSubstitution } from '@/ui/app-animated-number'
import AppPageHeader from '@/ui/AppPageHeader.vue'
import {
  handlePageHeaderOpenProbeConsole,
  handlePageHeaderSignIn
} from '@/pages/shared/page-header-auth-actions'
import AppScrollJump from '@/ui/AppScrollJump.vue'
import {
  shouldClearExcerptListLoading,
  shouldSetExcerptListLoadingOnFlatReload,
  shouldSetLoadStateReadyAfterBookmarkTree,
  shouldShowVaultListRefreshing
} from '@/pages/vault/vault-excerpt-list-loading'
import {
  canSyncShowBookmarkTree,
  shouldSetLoadStateLoadingOnPanelLoad
} from '@/pages/vault/vault-panel-tab-switch'
import AppIcon from '@/ui/icons/AppIcon.vue'
import ImportHighlightsModal from '@/pages/vault/ImportHighlightsModal.vue'
import ManualExcerptCaptureModal from '@/pages/vault/ManualExcerptCaptureModal.vue'
import { resolveVaultListAriaLabelKey } from '@/pages/vault/vault-list-aria-label'
import { resolveVaultToolbarSearchA11y } from '@/pages/vault/vault-toolbar-search-a11y'
import { useEmptyVaultCloudSyncSurface } from '@/pages/shared/use-empty-vault-cloud-sync-surface'
import { useMemoryCloudSyncContext } from '@/pages/shared/use-memory-cloud-sync-context'
import VaultBookmarkSyncCapsule from '@/pages/vault/VaultBookmarkSyncCapsule.vue'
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
  buildVaultBookmarkDetailHref,
  resolveVaultBookmarkCardActivate
} from '@/pages/vault/vault-bookmark-detail-href'
import {
  buildExcerptVaultListRows,
  collectBookmarkExportableMemoryIds,
  type ExcerptVaultListRow
} from '@/pages/vault/vault-excerpt-list-rows'
import { getDeviceSession } from '@/infrastructure/identity/device-session-service'
import { getCurrentOwnerId } from '@/infrastructure/identity/local-profile-service'
import AppToastHost from '@/ui/AppToastHost.vue'
import ExportParcelRitualHost from '@/ui/ExportParcelRitualHost.vue'
import { useAppToast } from '@/ui/use-app-toast'
import AppMicroConfirm from '@/ui/AppMicroConfirm.vue'
import { triggerMicroConfirm } from '@/ui/use-micro-confirm'
import { resolveSaveCelebrationKind } from '@/core/feedback/micro-confirm'
import {
  buildExportParcelRitualLabel,
  resolveExportParcelRecipientName
} from '@/ui/export-parcel-ritual-meta'
import { prepareExportParcelRitual } from '@/ui/use-export-parcel-ritual'
import { runVaultDeleteShredder } from '@/ui/delete-shredder-vault-orchestrate'
import type { VaultDeleteShredItem } from '@/ui/delete-shredder-vault-orchestrate'
import { interfaceAnimationEnabled } from '@/ui/interface-animation'
import '@/ui/delete-shredder-ritual.css'
import {
  shouldEnterVaultBatchDeleteAbortedState,
  stackVaultBatchDeleteResumeProgress,
  vaultBatchDeleteRemainingCount
} from '@/pages/vault/vault-batch-delete-abort'
import {
  shouldShowVaultBatchDeleteFailCount,
  VAULT_BATCH_DELETE_SUPPRESS_INVENTORY_KEY,
  vaultBatchDeleteProgressRatio
} from '@/pages/vault/vault-batch-delete-progress'
import {
  copyDetailExportToClipboard,
  prepareDetailExport
} from '@/infrastructure/recall/detail-export-client'
import {
  MEMORY_VAULT_REVISION_LOCAL_KEY,
  getMemoryVaultRevision
} from '@/infrastructure/storage/memory-vault-revision-storage'
import {
  consumeDetailDeleteSuccessNotice,
  DETAIL_DELETE_SUCCESS_NOTICE_KEY
} from '@/infrastructure/storage/detail-delete-notice-storage'
import {
  countVaultBatchSelectionByKind,
  isVaultBatchActionEnabled,
  isVaultBatchSelectableItem,
  listVaultBatchSelectableIds,
  shouldClearVaultBatchSelectionOnViewChange,
  shouldExitVaultBatchModeForTab,
  vaultBatchDeleteConfirmPlaceholders,
  type VaultBatchItemKind
} from '@/pages/vault/vault-batch-selection'
import {
  applyVaultBatchSelectAllOrClearMode,
  countVaultBatchSelection,
  createEmptyVaultBatchSelection,
  createVaultBatchFilterDescriptor,
  invertVaultBatchSelection,
  isVaultBatchAllMatchingSelected,
  isVaultBatchRowSelected,
  removeIdsFromVaultBatchSelection,
  serializeVaultBatchAllMatchingSelection,
  shouldWarnVaultBatchCopyLimit,
  toggleVaultBatchSelectionId,
  VAULT_BATCH_COPY_MAX_ITEMS,
  type VaultBatchSelectionState
} from '@/pages/vault/vault-batch-selection-state'
import { shouldDisableVaultBatchSelectAll } from '@/pages/vault/vault-batch-select-all-query'
import {
  formatVaultBatchCountBadge,
  resolveVaultHeaderCountMode,
  resolveVaultToolbarBrowseActions,
  resolveVaultToolbarChromeGroup
} from '@/pages/vault/vault-toolbar-chrome'
import {
  isVaultToolbarBrowseActionDisabled,
  isVaultTreeExpandToggleDisabled,
  shouldClearQueryBeforeTreeExpandToggle,
  shouldShowVaultTreeExpandToggle,
  type VaultTreeExpandToggleState
} from '@/pages/vault/vault-tree-expand-toggle'

defineOptions({ name: 'VaultPage' })

const { cloudSyncContext, refreshCloudSyncContext } = useMemoryCloudSyncContext()

type LoadState = 'loading' | 'ready' | 'error'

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
 * 当前库 owner（书签 bkog 预览懒加载）。
 * 书签树浏览不拉平铺 items → 不可只靠 items[0]；profileOwnerId 兜底。
 */
const profileOwnerId = ref<string | null>(null)
const memoryOwnerId = computed(() => items.value[0]?.ownerId ?? profileOwnerId.value)

async function refreshProfileOwnerId(): Promise<void> {
  try {
    profileOwnerId.value = await getCurrentOwnerId()
  } catch {
    profileOwnerId.value = null
  }
}
/**
 * 浏览「全部」游标分页态（由 SW LIST_VAULT_UNION_PAGE 驱动，首屏只读一页）。
 */
const unionPageState = shallowRef(createEmptyVaultUnionPaginationState(VAULT_BROWSE_SORT))
/** 当前列表 / 检索命中全集总数（可大于已加载条数）。 */
const listTotal = ref(0)
const listRows = shallowRef<ExcerptVaultListRow[]>([])
/** 本 owner auto_extract 摘录 URL 索引（徽标；批量一次，禁止逐卡查库）。 */
const autoExtractIndex = shallowRef<ReadonlyMap<string, AutoExtractIndexEntry>>(new Map())
/** 「加载更多」busy（防连点）。 */
const loadingMoreExcerpts = ref(false)
/** 加载更多失败：列表尾部行内重试（不装成空/到底）。 */
const loadingMoreExcerptsError = ref('')
/** 尾部窗口上方虚拟占位条数（0 = 锚定头部；>0 = 尾部直达窗口）。 */
const windowStartIndex = ref(0)
/** 尾部窗口上方是否仍有更前页可向上接续。 */
const hasPrevExcerpts = ref(false)
/** 向上接续请求中。 */
const loadingPrevExcerpts = ref(false)
/** 向上接续失败文案。 */
const loadingPrevExcerptsError = ref('')
/** 单类型平铺（如 text_excerpt）尾部窗口向上接续游标。 */
const singleTypePrevCursor = shallowRef<{ updatedAt: string; id: string } | null>(null)

function resetTailWindowState(): void {
  windowStartIndex.value = 0
  hasPrevExcerpts.value = false
  loadingPrevExcerptsError.value = ''
  singleTypePrevCursor.value = null
}

function extractUpdatedAtPrevCursor(cursor: unknown): { updatedAt: string; id: string } | null {
  if (
    cursor &&
    typeof cursor === 'object' &&
    'updatedAt' in cursor &&
    'id' in cursor &&
    typeof cursor.updatedAt === 'string' &&
    typeof cursor.id === 'string'
  ) {
    return { updatedAt: cursor.updatedAt, id: cursor.id }
  }
  return null
}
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
/** AppInput 暴露 focus / inputEl，供展开后聚焦与 Escape 路径复用 */
const vaultSearchInputRef = ref<{
  focus: () => void
  inputEl: HTMLInputElement | null
} | null>(null)
/** 工具栏查找壳（折叠挂 aria-hidden/inert 前移焦用） */
const vaultToolbarSearchRef = ref<HTMLElement | null>(null)
/** 查找图标钮：折叠后焦点落点 */
const vaultSearchIconBtnRef = ref<HTMLButtonElement | null>(null)
/** 工具栏查找展开态（图标 ↔ 输入框）。 */
const isSearchUiExpanded = computed(() =>
  isVaultToolbarSearchExpanded(searchText.value, searchManuallyExpanded.value)
)
/** 查找框即时有字（非 debounce）→ 清除钮可点；空字禁用但仍占位 */
const vaultSearchHasQuery = computed(() => searchText.value.trim().length > 0)
const vaultToolbarSearchA11y = computed(() =>
  resolveVaultToolbarSearchA11y(isSearchUiExpanded.value, vaultSearchHasQuery.value)
)
const vaultListAriaLabel = computed(() => t(resolveVaultListAriaLabelKey(activeFilter.value)))
/** 列表视图上下文键：切 tab 或变更搜索词时中止置底续载循环。 */
const vaultListResetKey = computed(() => `${activeFilter.value}:${debouncedQuery.value}`)
const bookmarkIndex = shallowRef<BookmarkVaultIndex | null>(null)
/** 书签索引节点表（悬浮详情文件夹路径；随 index 重建）。 */
const bookmarkNodeById = computed(() =>
  bookmarkIndex.value ? buildBookmarkVaultNodeMap(bookmarkIndex.value) : null
)
const bookmarkStructureHash = ref('')
const bookmarkSyncReady = ref(false)
/**
 * Chrome 书签同步开关；`null`=尚未读到（胶囊定高不预设；空态走事实面）。
 * 与 Settings / storage 订阅同一状态源。
 */
const chromeBookmarkSyncEnabled = ref<boolean | null>(null)
/** 同步开关写入中（与 Settings savingChromeBookmarkSync 同语义）。 */
const bookmarkSyncToggleBusy = ref(false)
/** Chrome 书签导入状态（与树并行拉取；storage 事件驱动刷新）。 */
const bookmarkImportState = ref<ChromeBookmarkImportState | null>(null)
/** 导入状态至少探测过一次（失败亦落定；未落定 → 横幅 unknown）。 */
const bookmarkImportStatusSettled = ref(false)
/** 增量同步活动态（session）；胶囊「同步中」+ 最后同步时间。 */
const bookmarkSyncActivity = ref<ChromeBookmarkSyncActivity | null>(null)
/** 书签导入失败后点「重试同步」busy。 */
const retryingBookmarkImport = ref(false)
let bookmarkTreeRefreshTimer: ReturnType<typeof setTimeout> | null = null
let bookmarkTreeRefreshInFlight = false
let bookmarkTreeRefreshQueued = false

const deleteConfirmOpen = ref(false)
/** 批量删除待确认 id（走既有 DELETE_MEMORY_ITEM）。 */
const pendingDeleteIds = shallowRef<string[]>([])
const deleteConfirmError = ref('')
/** 碎纸进行中（可中止）；与 batchDeleting 重叠时段。 */
const shreddingDelete = ref(false)
/** 批删中止态：明示已粉碎/剩余；可关闭或继续删除剩余。 */
const batchDeleteAborted = ref(false)
/** 中止时的剩余未删数（与失败分计）。 */
const batchDeleteAbortedRemaining = ref(0)
/** 本次碎纸失败 id（原地标红）。 */
const shredFailedIds = shallowRef<Set<string>>(new Set())
let shredAbort: AbortController | null = null
/** all-matching 中止后续删：保留原选中快照。 */
let abortedAllMatchingSelection: ReturnType<typeof serializeVaultBatchAllMatchingSelection> | null =
  null

/** 批量选中：explicit ID 集 / all-matching（描述符+排除集+水位）。 */
const batchSelection = shallowRef<VaultBatchSelectionState>(createEmptyVaultBatchSelection())
/** 操作模式多选 revision：配合子列表 v-memo，避免整表重绘。 */
const detailExportSelectionRevision = ref(0)
const bookmarkExportableIds = shallowRef<string[]>([])
/** 操作模式（批量）：勾选框 + 点卡切换选中；浏览模式点卡打开详情。 */
const detailExportMode = ref(false)
/** 手动存摘录表单显隐。 */
const manualExcerptModalOpen = ref(false)
const importHighlightsModalOpen = ref(false)
const detailExportExporting = ref(false)
/** 批量删除进行中（确认框 loading）。 */
const batchDeleting = ref(false)
/** 批删进度：分母=选中总数；分子=已完成（成功+失败）。 */
const batchDeleteProgressTotal = ref(0)
const batchDeleteProgressDone = ref(0)
const batchDeleteProgressFailCount = ref(0)
/**
 * 多条批删期间抑制媒体条逐条盘点；单条删除保持既有即时盘点。
 * 批末随 vaultRevision 单次 bump 触发统一盘点。
 */
const suppressMediaInventoryDuringBatchDelete = ref(false)
provide(VAULT_BATCH_DELETE_SUPPRESS_INVENTORY_KEY, suppressMediaInventoryDuringBatchDelete)

const batchDeleteProgressRatio = computed(() =>
  vaultBatchDeleteProgressRatio(batchDeleteProgressDone.value, batchDeleteProgressTotal.value)
)
const batchDeleteProgressLabel = computed(() =>
  t('vault_batch_delete_progress', [
    String(batchDeleteProgressDone.value),
    String(batchDeleteProgressTotal.value)
  ])
)
const batchDeleteProgressFailLabel = computed(() =>
  shouldShowVaultBatchDeleteFailCount(batchDeleteProgressFailCount.value)
    ? t('vault_batch_delete_progress_failed', [String(batchDeleteProgressFailCount.value)])
    : ''
)
const batchDeleteProgressRemainingLabel = computed(() =>
  batchDeleteAborted.value && batchDeleteAbortedRemaining.value > 0
    ? t('vault_batch_delete_progress_remaining', [String(batchDeleteAbortedRemaining.value)])
    : ''
)
const batchDeleteProgressInstant = computed(() => !interfaceAnimationEnabled())
const showBatchDeleteProgress = computed(
  () => (batchDeleting.value || batchDeleteAborted.value) && batchDeleteProgressTotal.value > 0
)
/** COUNT / 分块删除进行中（防连点）。 */
const batchSelectAllBusy = ref(false)
/** all-matching 删除确认用的权威选中总数（SW COUNT；未回填前用本地估值）。 */
const pendingDeleteAuthoritativeCount = ref<number | null>(null)

const { error: showToastError, info: showToastInfo } = useAppToast()

/** 空库云拉回失败：入队开同步重试。 */
async function handleRetryCloudPull(): Promise<void> {
  try {
    await setSyncEnabled(true)
    await refreshCloudSyncContext()
  } catch {
    showToastError(t('empty_vault_cloud_failed_body'))
  }
}

const detailExportSelectedCount = computed(() => countVaultBatchSelection(batchSelection.value))

/** 传给列表的选中查找（含 all-matching 行级水位）。 */
const selectedDetailExportIds = computed(() => ({
  has: (id: string) => {
    const row = listRows.value.find(item => item.id === id)
    return isVaultBatchRowSelected(batchSelection.value, {
      id,
      ...(row?.savedAt ? { savedAt: row.savedAt } : {})
    })
  },
  isRowSelected: (row: { id: string; savedAt?: string }) =>
    isVaultBatchRowSelected(batchSelection.value, row)
}))

/** 可导出条目 id（编辑只属摘录；书签树无可选项）。 */
const exportableDetailExportIds = computed(() => {
  if (showingBookmarkTreeBrowse.value) {
    return []
  }
  return listVaultBatchSelectableIds(listRows.value)
})

/** 摘录条目最新存活批注原话 + 总数缓存（随列表/检索响应刷新）。 */
const noteSummaryById = shallowRef<Record<string, MemoryItemNoteSummary>>({})

function mergeNoteSummaries(
  incoming?: Record<string, MemoryItemNoteSummary>,
  replace = false
): void {
  if (replace) {
    noteSummaryById.value = incoming ? { ...incoming } : {}
    return
  }
  if (!incoming || Object.keys(incoming).length === 0) {
    return
  }
  noteSummaryById.value = { ...noteSummaryById.value, ...incoming }
}

function rebuildListRows(): void {
  listRows.value = buildExcerptVaultListRows(items.value, noteSummaryById.value)
}

/** 轻量拉 auto_extract 索引并建成 URL 映射（失败静默保留旧索引）。 */
async function refreshAutoExtractIndex(): Promise<void> {
  try {
    const response = await listAutoExtractIndex()
    if (!response.ok || !('entries' in response)) {
      return
    }
    const detailPageUrl = chrome.runtime.getURL('detail.html')
    autoExtractIndex.value = buildAutoExtractUrlIndex(response.entries, detailPageUrl)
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

/** 浏览「全部」混排态（走 SW LIST_VAULT_UNION_PAGE 游标分页）。 */
const isAllBrowseMode = computed(() => activeFilter.value === 'all' && !hasActiveVaultQuery.value)

/** ready 时恒显示总数（含搜索无结果的 0）；loading 另用同高空槽，避免总数行出现时面板头跳高。 */
const showAssetTotal = computed(() => loadState.value === 'ready')

/** 拆分 vault_asset_total 前后缀用的哨兵（不出现在正式文案里）。 */
const ASSET_TOTAL_SENTINEL = '\uE000'

/** 页头计数模式：浏览=共 N 项；编辑=已选纯数字。 */
const headerCountMode = computed(() => resolveVaultHeaderCountMode(detailExportMode.value))

/** 读屏用终值整句（不播报滚动中间值）；编辑态改播已选。 */
const assetTotalAriaLabel = computed(() => {
  if (!showAssetTotal.value) {
    return ''
  }
  if (headerCountMode.value === 'selected_count') {
    return t('vault_batch_selected_count', [String(detailExportSelectedCount.value)])
  }
  return t('vault_asset_total', [String(listTotal.value)])
})

/** 视觉：按占位拆前后缀，中间槽位交给 AppAnimatedNumber（仅共 N 项态）。 */
const assetTotalParts = computed(() => {
  if (!showAssetTotal.value || headerCountMode.value === 'selected_count') {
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

function onVaultSearchInput(value: string): void {
  searchText.value = value
  scheduleVaultSearchDebounce(value)
}

/** 点击查找图标 → 展开输入框并聚焦。 */
function expandVaultToolbarSearch(): void {
  searchManuallyExpanded.value = true
  void nextTick(() => {
    vaultSearchInputRef.value?.focus()
  })
}

/** 折叠查找壳前：焦点若在壳内（input/清除），先移到图标钮。 */
function releaseVaultToolbarSearchFocusBeforeCollapse(): void {
  releaseFocusFromSubtree(vaultToolbarSearchRef.value, vaultSearchIconBtnRef.value)
}

/** 输入为空时失焦 → 收回图标；有字保持展开。 */
function onVaultSearchInputBlur(): void {
  const next = resolveVaultToolbarSearchExpandedOnBlur(searchText.value)
  if (!next) {
    releaseVaultToolbarSearchFocusBeforeCollapse()
  }
  searchManuallyExpanded.value = next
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
  releaseVaultToolbarSearchFocusBeforeCollapse()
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

/** 胶囊同步中：全量导入中 或 增量活动 syncing。 */
const bookmarkCapsuleSyncing = computed(
  () => bookmarkImporting.value || bookmarkSyncActivity.value?.syncing === true
)

/** tooltip 最后同步：优先增量 lastSyncedAt，否则全量 completedAt；皆无则不编造。 */
const bookmarkCapsuleLastSyncedAt = computed(
  () => bookmarkSyncActivity.value?.lastSyncedAt ?? bookmarkImportState.value?.completedAt ?? null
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

/** 编辑态已选可见字面（页头纯数字；读屏走 assetTotalAriaLabel）。 */
const batchCountBadgeText = computed(() =>
  formatVaultBatchCountBadge(detailExportSelectedCount.value)
)

/** 顶栏 chrome 组：显示 / 编辑整组替换。 */
const toolbarChromeGroup = computed(() => resolveVaultToolbarChromeGroup(detailExportMode.value))

/** 显示组按 tab 露出的操作（搜索恒在；树展开另门控）。 */
const toolbarBrowseActions = computed(() => resolveVaultToolbarBrowseActions(activeFilter.value))

const showToolbarAdd = computed(() => toolbarBrowseActions.value.includes('add'))
const showToolbarImport = computed(
  () => showToolbarAdd.value && activeFilter.value === 'text_excerpt'
)
const showImportHighlightsEmptyCta = computed(
  () =>
    activeFilter.value === 'text_excerpt' &&
    !searchText.value.trim() &&
    !detailExportMode.value &&
    loadState.value === 'ready'
)
const showToolbarEdit = computed(() => toolbarBrowseActions.value.includes('edit'))

const batchActionsEnabled = computed(() =>
  isVaultBatchActionEnabled(detailExportSelectedCount.value)
)

const batchActionsDisabledHint = computed(() => t('vault_batch_actions_disabled_hint'))

/** 全选瞬时匹配数占位：浏览全部用 selectableExcerptCount；其余用 listTotal。 */
const provisionalMatchingSelectableCount = computed(() => {
  if (isAllBrowseMode.value && unionPageState.value.selectableExcerptCount != null) {
    return unionPageState.value.selectableExcerptCount
  }
  return Math.max(0, listTotal.value)
})

const allMatchingSelected = computed(() => isVaultBatchAllMatchingSelected(batchSelection.value))

const batchSelectAllLabel = computed(() =>
  allMatchingSelected.value ? t('vault_batch_deselect_all') : t('vault_batch_select_all')
)

const batchSelectAllHint = computed(() =>
  allMatchingSelected.value ? t('vault_batch_deselect_all_hint') : t('vault_batch_select_all_hint')
)

/** 处理中 = loader；未全选 = list_checks；已全选 = list_x。 */
const batchSelectAllIcon = computed(() => {
  if (batchSelectAllBusy.value) {
    return 'loader_circle' as const
  }
  return allMatchingSelected.value ? ('list_x' as const) : ('list_checks' as const)
})

const batchSelectAllDisabled = computed(() =>
  shouldDisableVaultBatchSelectAll({
    busy: batchSelectAllBusy.value,
    matchingComplete: true,
    matchingCount: provisionalMatchingSelectableCount.value,
    loadedSelectableCount: exportableDetailExportIds.value.length,
    loadedCount: items.value.length,
    listTotal: listTotal.value,
    selectableExcerptCount: isAllBrowseMode.value
      ? unionPageState.value.selectableExcerptCount
      : undefined
  })
)

/** 书签树展开/收起单 icon（仅书签 tab 树浏览；状态由保活树上报）。 */
const treeExpandToggleState = shallowRef<VaultTreeExpandToggleState>({
  action: 'expand',
  icon: 'unfold_vertical',
  disabled: true
})

/** 书签 tab 恒挂树展开钮（有查询也不卸）；禁用看当前展示条数 */
const showTreeExpandToggle = computed(() =>
  shouldShowVaultTreeExpandToggle({ activeFilter: activeFilter.value })
)

/** 当前书签列表展示条数（树浏览=库总量；搜索=命中数；无匹配/未就绪=0） */
const bookmarkDisplayedItemCount = computed(() => listTotal.value)

const treeExpandToggleDisabled = computed(() =>
  isVaultTreeExpandToggleDisabled({ displayedItemCount: bookmarkDisplayedItemCount.value })
)

/** 新增：仅加载中禁用（空库仍可新增） */
const toolbarBrowseActionDisabled = computed(() =>
  isVaultToolbarBrowseActionDisabled({
    loadStateReady: loadState.value === 'ready',
    itemCount: listTotal.value,
    requireItems: false
  })
)

/** 编辑：加载中或当前列表 0 项禁用；搜索态本身不禁用 */
const toolbarBrowseEditDisabled = computed(() =>
  isVaultToolbarBrowseActionDisabled({
    loadStateReady: loadState.value === 'ready',
    itemCount: listTotal.value,
    requireItems: true
  })
)

const treeExpandToggleAria = computed(() =>
  treeExpandToggleState.value.action === 'collapse'
    ? t('vault_bookmark_tree_collapse_all_aria')
    : t('vault_bookmark_tree_expand_all_aria')
)

type VaultResultContentExposed = {
  applyTreeExpandToggle: () => void
}

const vaultResultContentRef = ref<VaultResultContentExposed | null>(null)
/** 非内滚态下 panel-body 自己滚；内滚态 overflow:hidden → 胶囊不挂，避免与列表双挂 */
const vaultPanelBodyRef = ref<HTMLElement | null>(null)

function handleTreeExpandToggleStateChange(state: VaultTreeExpandToggleState): void {
  treeExpandToggleState.value = state
}

/**
 * 树展开点击：当前展示 >0 即可点。
 * 有查询且有匹配 → 先清查询回树浏览再展开/收起；禁止静默无响应。
 */
function handleTreeExpandToggleClick(): void {
  if (treeExpandToggleDisabled.value) {
    return
  }
  const clearFirst = shouldClearQueryBeforeTreeExpandToggle({
    hasQuery: vaultSearchHasQuery.value,
    debouncedQueryActive: debouncedQuery.value.trim().length > 0,
    displayedItemCount: bookmarkDisplayedItemCount.value
  })
  if (clearFirst) {
    clearVaultQuery()
    void nextTick(() => {
      vaultResultContentRef.value?.applyTreeExpandToggle()
    })
    return
  }
  vaultResultContentRef.value?.applyTreeExpandToggle()
}

/** 导出钮（仅编辑态）：所选 N；语义统一为「导出」而非「下载」。 */
const vaultExportMenuLabel = computed(() =>
  t('vault_export_selected', [String(detailExportSelectedCount.value)])
)

const vaultExportMenuHint = computed(() => {
  if (!batchActionsEnabled.value) {
    return batchActionsDisabledHint.value
  }
  return t('vault_export_selected_hint', [String(detailExportSelectedCount.value)])
})

const vaultExportMenuDisabled = computed(() => {
  if (detailExportExporting.value || loadState.value !== 'ready') {
    return true
  }
  return !batchActionsEnabled.value
})

const vaultExportFormatMenuItems = computed(() => [
  {
    id: 'download:markdown',
    label: `${t('vault_export')} · ${t('detail_export_format_markdown')}`
  },
  {
    id: 'download:json',
    label: `${t('vault_export')} · ${t('detail_export_format_json')}`
  }
])

const vaultBatchCopyHint = computed(() => {
  if (!batchActionsEnabled.value) {
    return batchActionsDisabledHint.value
  }
  return t('vault_batch_copy_hint', [String(detailExportSelectedCount.value)])
})

/**
 * 当前选中 id → 类型。
 * 已加载行优先；all-matching / 未加载选中按 text_excerpt（编辑态仅摘录可选）。
 */
const selectedIdToKind = computed(() => {
  const map = new Map<string, VaultBatchItemKind>()
  if (showingBookmarkTreeBrowse.value) {
    for (const id of bookmarkExportableIds.value) {
      map.set(id, 'bookmark')
    }
    return map
  }
  for (const row of listRows.value) {
    if (row.chromeOnly) {
      continue
    }
    if (row.kind === 'bookmark' || row.kind === 'text_excerpt') {
      map.set(row.id, row.kind)
    }
  }
  const state = batchSelection.value
  if (state.mode === 'explicit') {
    for (const id of state.selectedIds) {
      if (!map.has(id)) {
        map.set(id, 'text_excerpt')
      }
    }
  }
  return map
})

const pendingDeleteComposition = computed(() => {
  if (pendingDeleteAuthoritativeCount.value != null) {
    const total = pendingDeleteAuthoritativeCount.value
    return { total, excerpts: total, bookmarks: 0 }
  }
  if (batchSelection.value.mode === 'all-matching' && pendingDeleteIds.value.length === 0) {
    const total = countVaultBatchSelection(batchSelection.value)
    return { total, excerpts: total, bookmarks: 0 }
  }
  return countVaultBatchSelectionByKind(new Set(pendingDeleteIds.value), selectedIdToKind.value)
})

function enterBatchMode(): void {
  detailExportMode.value = true
}

function exitBatchMode(): void {
  detailExportMode.value = false
  batchSelection.value = createEmptyVaultBatchSelection()
  pendingDeleteAuthoritativeCount.value = null
  batchSelectAllBusy.value = false
  bumpDetailExportSelectionRevision()
}

/** 切视图清空选中并轻提示（仅当原先在操作模式）。 */
function clearBatchSelectionForViewChange(): void {
  if (!detailExportMode.value && countVaultBatchSelection(batchSelection.value) === 0) {
    return
  }
  const wasActive =
    detailExportMode.value === true || countVaultBatchSelection(batchSelection.value) > 0
  exitBatchMode()
  if (wasActive) {
    showToastInfo(t('vault_batch_selection_cleared'))
  }
}

/** 全选后异步用 SW COUNT 校正已选数（listTotal 先行）。 */
async function refreshAllMatchingSelectedCount(): Promise<void> {
  const state = batchSelection.value
  if (state.mode !== 'all-matching') {
    return
  }
  try {
    const response = await countVaultBatchSelectionRemote(
      serializeVaultBatchAllMatchingSelection(state)
    )
    if (!response.ok || batchSelection.value.mode !== 'all-matching') {
      return
    }
    batchSelection.value = {
      ...batchSelection.value,
      matchingCountAtSelect: response.count + batchSelection.value.excludedIds.size
    }
    bumpDetailExportSelectionRevision()
  } catch {
    // 占位计数保留；不挡操作
  }
}

async function handleBatchSelectAllOrClear(event?: MouseEvent): Promise<void> {
  if (batchSelectAllBusy.value) {
    return
  }

  const filter = createVaultBatchFilterDescriptor({
    filter: activeFilter.value,
    query: debouncedQuery.value,
    sort: VAULT_BROWSE_SORT
  })
  if (!filter) {
    return
  }

  // Shift+全选 = 反选（带排除集 → 只选排除集；无排除全选 → 清空；explicit → all-matching 排除已选）
  if (event?.shiftKey === true) {
    const vaultRevision = await getMemoryVaultRevision()
    batchSelection.value = invertVaultBatchSelection(batchSelection.value, {
      filter,
      snapshot: {
        vaultRevision,
        capturedAt: new Date().toISOString()
      },
      matchingCountAtSelect: provisionalMatchingSelectableCount.value
    })
    bumpDetailExportSelectionRevision()
    if (batchSelection.value.mode === 'all-matching') {
      void refreshAllMatchingSelectedCount()
    }
    return
  }

  if (isVaultBatchAllMatchingSelected(batchSelection.value)) {
    batchSelection.value = createEmptyVaultBatchSelection()
    bumpDetailExportSelectionRevision()
    return
  }

  // 全选瞬时：只读本机 revision + 切 mode，零 IPC 拉 ID
  const vaultRevision = await getMemoryVaultRevision()
  batchSelection.value = applyVaultBatchSelectAllOrClearMode(batchSelection.value, {
    filter,
    snapshot: {
      vaultRevision,
      capturedAt: new Date().toISOString()
    },
    matchingCountAtSelect: provisionalMatchingSelectableCount.value
  })
  bumpDetailExportSelectionRevision()
  void refreshAllMatchingSelectedCount()
}

function handleVaultExportMenuSelect(id: string): void {
  const [channel, format] = id.split(':')
  if (channel !== 'download' || (format !== 'markdown' && format !== 'json')) {
    return
  }
  void runDetailExportAction(format, 'download')
}

/** 编辑态复制 icon：所选 → 剪贴板（Markdown）；成功走微确认/散花，不叠 tips。 */
function handleVaultBatchCopy(): void {
  if (!batchActionsEnabled.value) {
    return
  }
  void runDetailExportAction('markdown', 'copy')
}

const activeFilterDef = computed(() => resolveVaultTypeFilter(activeFilter.value))
const activeTab = computed(() => {
  const def = activeFilterDef.value
  if (def.filter === 'bookmark') {
    const kind = resolveVaultBookmarkEmptyCopyKind(chromeBookmarkSyncEnabled.value)
    // 开关已并入顶栏同步胶囊；空态不再挂第二处 CTA（emptyShowBookmarkSyncCta 恒 false）。
    if (kind === 'sync_off') {
      return {
        filter: def.filter,
        label: t(def.labelKey),
        emptyTitle: t('vault_empty_bookmarks_title'),
        emptyBody: t('vault_empty_bookmarks_sync_off_body'),
        emptyShowBookmarkSyncCta: false,
        emptyReserveBookmarkActionSlot: true
      }
    }
    return {
      filter: def.filter,
      label: t(def.labelKey),
      emptyTitle: t('vault_empty_bookmarks_title'),
      emptyBody: t('vault_empty_bookmarks_body'),
      emptyShowBookmarkSyncCta: false,
      emptyReserveBookmarkActionSlot: true
    }
  }
  return {
    filter: def.filter,
    label: t(def.labelKey),
    emptyTitle: t(def.emptyTitleKey),
    emptyBody: t(def.emptyBodyKey),
    emptyShowBookmarkSyncCta: false,
    emptyReserveBookmarkActionSlot: false
  }
})

/** 读取书签同步开关；失败保留现值（未知则继续 null）。 */
async function refreshChromeBookmarkSyncEnabled(): Promise<void> {
  try {
    const response = await fetchUserSettings()
    if (response.ok) {
      chromeBookmarkSyncEnabled.value = response.settings.chromeBookmarkSyncEnabled
    }
  } catch {
    // 读失败不猜关/开
  }
}

/** 读取增量同步活动态；失败保留现值。 */
async function refreshChromeBookmarkSyncActivity(): Promise<void> {
  try {
    const result = await chrome.storage.session.get(CHROME_BOOKMARK_SYNC_ACTIVITY_STORAGE_KEY)
    const raw = result[CHROME_BOOKMARK_SYNC_ACTIVITY_STORAGE_KEY]
    if (raw === undefined) {
      bookmarkSyncActivity.value = null
      return
    }
    const parsed = ChromeBookmarkSyncActivitySchema.safeParse(raw)
    bookmarkSyncActivity.value = parsed.success ? parsed.data : null
  } catch {
    // 读失败不猜
  }
}

/**
 * 书签同步开关：与 Settings `handleChromeBookmarkSyncToggle` 同写入路径
 *（`updateUserSettings` → SW ensure）；成功才改本地开关，失败不假开。
 */
async function handleChromeBookmarkSyncToggle(nextValue: boolean): Promise<void> {
  if (bookmarkSyncToggleBusy.value) {
    return
  }
  bookmarkSyncToggleBusy.value = true
  try {
    const response = await updateUserSettings({ chromeBookmarkSyncEnabled: nextValue })
    if (!response.ok) {
      showToastError(tSettingsError(response.errorCode))
      return
    }
    chromeBookmarkSyncEnabled.value = response.settings.chromeBookmarkSyncEnabled
    await refreshBookmarkImportState()
    if (nextValue && activeFilter.value === 'bookmark') {
      void loadBookmarkTree({ silent: true })
    }
  } catch {
    showToastError(t('settings_error_update'))
  } finally {
    bookmarkSyncToggleBusy.value = false
  }
}

/** 设置变更时同步书签开关（他页改开关后金库胶囊实时随变）。 */
function handleUserSettingsStorageChanged(
  changes: Record<string, chrome.storage.StorageChange>,
  areaName: string
): void {
  if (
    areaName !== 'local' ||
    !Object.prototype.hasOwnProperty.call(changes, USER_SETTINGS_STORAGE_KEY)
  ) {
    return
  }
  const next = changes[USER_SETTINGS_STORAGE_KEY]?.newValue
  try {
    chromeBookmarkSyncEnabled.value = parseUserSettings(next).chromeBookmarkSyncEnabled
  } catch {
    // 解析失败不改现值
  }
}

/** session：增量活动态变更 → 胶囊同步中 / 最后同步时间。 */
function handleBookmarkSyncActivityStorageChanged(
  changes: Record<string, chrome.storage.StorageChange>,
  areaName: string
): void {
  if (
    areaName !== 'session' ||
    !Object.prototype.hasOwnProperty.call(changes, CHROME_BOOKMARK_SYNC_ACTIVITY_STORAGE_KEY)
  ) {
    return
  }
  const next = changes[CHROME_BOOKMARK_SYNC_ACTIVITY_STORAGE_KEY]?.newValue
  if (next === undefined) {
    bookmarkSyncActivity.value = null
    return
  }
  const parsed = ChromeBookmarkSyncActivitySchema.safeParse(next)
  if (parsed.success) {
    bookmarkSyncActivity.value = parsed.data
  }
}

const vaultSectionTabsId = useId()
const vaultPanelId = `${vaultSectionTabsId}-panel`
const vaultActiveTabId = computed(() => `${vaultSectionTabsId}-tab-${activeFilter.value}`)
const vaultTypeTabItems = computed(() =>
  VAULT_TYPE_FILTERS.map(tab => ({
    id: tab.filter,
    label: t(tab.labelKey),
    icon: resolveMemoryTypeFilterIcon(tab.filter)
  }))
)

const vaultResultView = computed((): VaultResultView =>
  deriveVaultResultView({
    loadState: loadState.value,
    errorMessage: errorMessage.value,
    showingBookmarkTreeBrowse: showingBookmarkTreeBrowse.value,
    listRows: listRows.value,
    listTotal: listTotal.value,
    hasMoreOverride: isAllBrowseMode.value
      ? canLoadMoreVaultUnionPage(unionPageState.value)
      : windowStartIndex.value > 0
        ? false
        : undefined,
    hasActiveVaultQuery: hasActiveVaultQuery.value,
    emptyTitle: activeTab.value.emptyTitle,
    emptyBody: activeTab.value.emptyBody,
    emptyShowBookmarkSyncCta: activeTab.value.emptyShowBookmarkSyncCta,
    emptyReserveBookmarkActionSlot: activeTab.value.emptyReserveBookmarkActionSlot,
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
    bookmarkSyncReady: bookmarkSyncReady.value,
    bookmarkImportStatusSettled: bookmarkImportStatusSettled.value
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
  batchSelection.value = toggleVaultBatchSelectionId(batchSelection.value, id)
  bumpDetailExportSelectionRevision()
}

function handleVaultRowActivate(
  event: MouseEvent | KeyboardEvent,
  row: {
    id: string
    href: string
    kind?: string
    chromeOnly?: boolean
    sourceUrl?: string
  }
): void {
  if (detailExportMode.value) {
    event.preventDefault()
    if (!isVaultBatchSelectableItem({ kind: row.kind ?? '', chromeOnly: row.chromeOnly })) {
      return
    }
    handleToggleDetailExportSelection(row.id)
    return
  }
  event.preventDefault()
  // 入库书签 → 详情（不记 open）；合成 chromeOnly → 直开原 URL；摘录 → href 详情
  if (row.kind === 'bookmark') {
    const target = resolveVaultBookmarkCardActivate({
      memoryItemId: row.chromeOnly === true ? undefined : row.id,
      url: row.sourceUrl || row.href
    })
    if (target.kind === 'detail') {
      window.open(
        buildVaultBookmarkDetailHref(chrome.runtime.getURL('detail.html'), target.memoryItemId),
        '_blank',
        'noopener,noreferrer'
      )
      return
    }
    window.open(target.url, '_blank', 'noopener,noreferrer')
    return
  }
  window.open(row.href, '_blank', 'noopener,noreferrer')
}

async function runDetailExportAction(
  format: 'json' | 'markdown',
  channel: 'copy' | 'download'
): Promise<void> {
  if (detailExportExporting.value || !detailExportMode.value) {
    return
  }
  const selectedCount = countVaultBatchSelection(batchSelection.value)
  if (selectedCount < 1) {
    return
  }
  if (channel === 'copy' && shouldWarnVaultBatchCopyLimit(selectedCount)) {
    showToastInfo(
      t('vault_batch_copy_limit_hint', [String(selectedCount), String(VAULT_BATCH_COPY_MAX_ITEMS)])
    )
    return
  }
  detailExportExporting.value = true
  try {
    const state = batchSelection.value
    const exportPayload =
      state.mode === 'all-matching'
        ? { selection: serializeVaultBatchAllMatchingSelection(state) }
        : { ids: [...state.selectedIds] }
    if (state.mode === 'explicit' && state.selectedIds.size < 1) {
      return
    }
    if (channel === 'copy') {
      const result = await copyDetailExportToClipboard(exportPayload, format)
      if (!result.ok) {
        const errMsg = tMemoryError(result.errorCode)
        triggerMicroConfirm('vault:batch-copy', 'error', {
          label: t('micro_confirm_copy_failed'),
          labelIcon: 'circle_alert',
          announce: errMsg
        })
        showToastError(errMsg)
        return
      }
      const hasImages = result.imageCount > 0 || result.missingImageCount > 0
      triggerMicroConfirm('vault:batch-copy', 'success', {
        label: t('micro_confirm_copied'),
        confetti: true,
        announce: hasImages
          ? t('detail_export_copy_success_images_omitted')
          : t('detail_export_copy_success')
      })
      return
    }
    // 下载：先组包算摘要开确认中间态；confirm 才真下载（失败不打开）
    const result = await prepareDetailExport(exportPayload, format)
    if (!result.ok) {
      showToastError(tMemoryError(result.errorCode))
      return
    }
    const device = await getDeviceSession()
    const imageCount = result.imageCount
    const missingImageCount = result.missingImageCount
    prepareExportParcelRitual({
      ...buildExportParcelRitualLabel({
        itemCount: result.itemCount,
        byteLength: result.byteLength,
        checksumShort: result.checksumShort,
        exportedAt: result.exportedAt
      }),
      recipientName: resolveExportParcelRecipientName({
        displayName: device?.displayName ?? null,
        email: device?.email ?? null
      }),
      pending: { filename: result.filename, blob: result.blob },
      ...(imageCount > 0 || missingImageCount > 0
        ? {
            onConfirmed: () => {
              showToastInfo(
                t('detail_export_success_with_images', [
                  String(imageCount),
                  String(missingImageCount)
                ])
              )
            }
          }
        : {})
    })
  } catch {
    if (channel === 'copy') {
      triggerMicroConfirm('vault:batch-copy', 'error', {
        label: t('micro_confirm_copy_failed'),
        labelIcon: 'circle_alert',
        announce: t('error_detail_export_operation_failed')
      })
    }
    showToastError(t('error_detail_export_operation_failed'))
  } finally {
    detailExportExporting.value = false
  }
}

/** Esc：操作模式优先退出；否则查找展开时清空查询。 */
function handleVaultDocumentKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape') {
    return
  }
  if (deleteConfirmOpen.value || manualExcerptModalOpen.value) {
    return
  }
  if (detailExportMode.value) {
    event.preventDefault()
    exitBatchMode()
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
  } finally {
    // 成功或失败均落定，避免永久 unknown 卡住树揭示
    bookmarkImportStatusSettled.value = true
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

/** 仅书签树浏览依赖 UI 侧书签索引；全部混排与搜索均由 SW 侧直接读缓存。 */
function needsBookmarkIndexForCurrentView(): boolean {
  return showingBookmarkTreeBrowse.value
}

let allBrowseBookmarkRefreshTimer: ReturnType<typeof setTimeout> | null = null

/** 全部 tab 下收到 Chrome 书签树变更推送：防抖静默重拉首屏游标页（不拉整棵树）。 */
function scheduleAllBrowseBookmarkRefresh(): void {
  if (!isAllBrowseMode.value) {
    return
  }
  if (shreddingDelete.value) {
    deferredVaultRefreshAfterShred = true
    return
  }
  if (allBrowseBookmarkRefreshTimer !== null) {
    clearTimeout(allBrowseBookmarkRefreshTimer)
  }
  allBrowseBookmarkRefreshTimer = setTimeout(() => {
    allBrowseBookmarkRefreshTimer = null
    if (shreddingDelete.value) {
      deferredVaultRefreshAfterShred = true
      return
    }
    if (isAllBrowseMode.value) {
      void refreshFlatListSilent()
    }
  }, BOOKMARK_TREE_REFRESH_DEBOUNCE_MS)
}

/** 防抖重拉书签树（仅书签树浏览）；碎纸仪式进行中推迟，防重绘拆行。 */
function scheduleBookmarkTreeRefresh(): void {
  if (!needsBookmarkIndexForCurrentView()) {
    return
  }
  if (shreddingDelete.value) {
    deferredVaultRefreshAfterShred = true
    return
  }
  if (bookmarkTreeRefreshTimer !== null) {
    clearTimeout(bookmarkTreeRefreshTimer)
  }
  bookmarkTreeRefreshTimer = setTimeout(() => {
    bookmarkTreeRefreshTimer = null
    if (shreddingDelete.value) {
      deferredVaultRefreshAfterShred = true
      return
    }
    void runSilentBookmarkTreeRefresh()
  }, BOOKMARK_TREE_REFRESH_DEBOUNCE_MS)
}

async function runSilentBookmarkTreeRefresh(): Promise<void> {
  if (!needsBookmarkIndexForCurrentView()) {
    return
  }
  if (shreddingDelete.value) {
    deferredVaultRefreshAfterShred = true
    return
  }
  if (bookmarkTreeRefreshInFlight) {
    bookmarkTreeRefreshQueued = true
    return
  }
  bookmarkTreeRefreshInFlight = true
  try {
    await loadBookmarkTree({ silent: true })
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
  if (showingBookmarkTreeBrowse.value) {
    scheduleBookmarkTreeRefresh()
    return
  }
  if (isAllBrowseMode.value) {
    scheduleAllBrowseBookmarkRefresh()
  }
}

/** 碎纸仪式进行中收到 revision：推迟到仪式结束再静默对齐，避免行 DOM 被拆掉叠层消失。 */
let deferredVaultRefreshAfterShred = false

/**
 * 可见时静默对齐当前面板（资产流重拉 / 书签树防抖刷新）。
 * 划存后切回 Vault、或页仍开着时靠 revision 信号；勿只刷书签树。
 */
function refreshVisibleVaultPanel(): void {
  if (document.visibilityState !== 'visible') {
    return
  }
  void refreshAutoExtractIndex()
  if (shreddingDelete.value) {
    deferredVaultRefreshAfterShred = true
    return
  }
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

function openImportHighlightsModal(): void {
  if (detailExportMode.value) {
    return
  }
  importHighlightsModalOpen.value = true
}

function closeImportHighlightsModal(): void {
  importHighlightsModalOpen.value = false
}

function closeManualExcerptModal(): void {
  manualExcerptModalOpen.value = false
}

/** 手动摘录保存成功：首次保存 / 里程碑走散花（L2），常规保存走微确认（L1），静默刷新列表。 */
function handleManualExcerptSaved(): void {
  const previousCount = listTotal.value
  const kind = resolveSaveCelebrationKind(previousCount, previousCount + 1)
  const label =
    kind === 'first_save'
      ? t('micro_confirm_first_saved')
      : kind === 'milestone'
        ? t('micro_confirm_milestone_reached')
        : t('micro_confirm_saved')
  triggerMicroConfirm('vault:manual-save', 'success', {
    label,
    confetti: kind === 'first_save' || kind === 'milestone',
    announce: t('manual_excerpt_saved')
  })
  void refreshAutoExtractIndex()
  void refreshFlatListSilent()
}

/** 导入完成：工具栏导入图标原地变对勾 + 品牌色散花（L2），不再弹旧成功 Toast。 */
function handleImportHighlightsImported(): void {
  triggerMicroConfirm('vault:import-done', 'success', {
    label: t('micro_confirm_imported'),
    labelIcon: 'check',
    confetti: true,
    announce: t('import_done_toast')
  })
  void refreshAutoExtractIndex()
  void refreshFlatListSilent()
}

/** 平铺列表静默重拉：不闪 loading，失败保留旧列表；碎纸仪式中推迟，防覆盖在播行 DOM。 */
async function refreshFlatListSilent(): Promise<void> {
  if (showingBookmarkTreeBrowse.value) {
    return
  }
  if (shreddingDelete.value) {
    deferredVaultRefreshAfterShred = true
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
      if (shreddingDelete.value) {
        deferredVaultRefreshAfterShred = true
        return
      }
      if (!response.ok || !('items' in response)) {
        return
      }
      unionPageState.value = createEmptyVaultUnionPaginationState(VAULT_BROWSE_SORT)
      resetTailWindowState()
      loadingMoreExcerptsError.value = ''
      items.value = response.items
      listTotal.value = response.total
      mergeNoteSummaries(response.noteSummaries, true)
      rebuildListRows()
    } else if (activeFilter.value === 'all') {
      const response = await listVaultUnionPage({
        limit: VAULT_UNION_PAGE_LIMIT,
        cursor: null,
        sort: VAULT_BROWSE_SORT
      })
      if (requestToken !== excerptListRequestToken) {
        return
      }
      if (shreddingDelete.value) {
        deferredVaultRefreshAfterShred = true
        return
      }
      if (!response.ok) {
        return
      }
      const nextState = applyVaultUnionFirstPage(response, VAULT_BROWSE_SORT)
      unionPageState.value = nextState
      resetTailWindowState()
      loadingMoreExcerptsError.value = ''
      items.value = [...nextState.items]
      listTotal.value = nextState.total
      mergeNoteSummaries(response.noteSummaries, true)
      rebuildListRows()
    } else {
      const response = await listMemoryItems(
        buildBrowseListPayload(Math.max(VAULT_LIST_LIMIT, items.value.length), 0)
      )
      if (requestToken !== excerptListRequestToken) {
        return
      }
      if (shreddingDelete.value) {
        deferredVaultRefreshAfterShred = true
        return
      }
      if (!response.ok || !('items' in response)) {
        return
      }
      unionPageState.value = createEmptyVaultUnionPaginationState(VAULT_BROWSE_SORT)
      resetTailWindowState()
      loadingMoreExcerptsError.value = ''
      items.value = response.items
      listTotal.value = response.total
      mergeNoteSummaries(response.noteSummaries, true)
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

/** 进行中的 loadMore 请求 Promise（哨兵与置底循环并发时共享同一请求，避免早退误判停滞）。 */
let loadMoreExcerptsInFlight: Promise<void> | null = null

/** 「加载更多」：全部 tab 走游标续页，其余走 offset 分页追加；并发调用共享在途 Promise；失败写行内重试。 */
async function loadMoreExcerpts(): Promise<void> {
  if (showingBookmarkTreeBrowse.value) {
    return
  }
  if (loadMoreExcerptsInFlight) {
    return loadMoreExcerptsInFlight
  }
  if (loadingMoreExcerpts.value) {
    return
  }
  if (isAllBrowseMode.value) {
    if (!canLoadMoreVaultUnionPage(unionPageState.value)) {
      return
    }
  } else if (!shouldShowVaultListCapNote(listTotal.value, listRows.value.length)) {
    return
  }
  loadingMoreExcerpts.value = true
  loadingMoreExcerptsError.value = ''
  const requestToken = ++excerptListRequestToken
  let task: Promise<void> | null = null
  task = (async () => {
    try {
      if (hasActiveVaultQuery.value) {
        const response = await searchVaultItems(
          buildSearchVaultPayload(VAULT_LIST_LIMIT, listRows.value.length)
        )
        if (requestToken !== excerptListRequestToken) {
          return
        }
        if (!response.ok) {
          loadingMoreExcerptsError.value = tMemoryError(response.errorCode)
          return
        }
        if (!('items' in response)) {
          loadingMoreExcerptsError.value = t('vault_invalid_response')
          return
        }
        items.value = [...items.value, ...response.items]
        listTotal.value = response.total
        mergeNoteSummaries(response.noteSummaries, false)
        rebuildListRows()
        return
      }

      if (isAllBrowseMode.value) {
        const response = await listVaultUnionPage({
          limit: VAULT_UNION_PAGE_LIMIT,
          cursor: unionPageState.value.nextCursor,
          sort: VAULT_BROWSE_SORT
        })
        if (requestToken !== excerptListRequestToken) {
          return
        }
        if (!response.ok) {
          loadingMoreExcerptsError.value = tMemoryError(response.errorCode)
          return
        }
        const nextState = appendVaultUnionNextPage(unionPageState.value, response)
        unionPageState.value = nextState
        items.value = [...nextState.items]
        listTotal.value = nextState.total
        mergeNoteSummaries(response.noteSummaries, false)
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
        loadingMoreExcerptsError.value = tMemoryError(response.errorCode)
        return
      }
      if (!('items' in response)) {
        loadingMoreExcerptsError.value = t('vault_invalid_response')
        return
      }
      items.value = [...items.value, ...response.items]
      listTotal.value = response.total
      mergeNoteSummaries(response.noteSummaries, false)
      rebuildListRows()
    } catch {
      loadingMoreExcerptsError.value = tMemoryError('MEMORY_OPERATION_FAILED')
    }
  })().finally(() => {
    loadingMoreExcerpts.value = false
    if (loadMoreExcerptsInFlight === task) {
      loadMoreExcerptsInFlight = null
    }
  })
  loadMoreExcerptsInFlight = task
  return task
}

let jumpToTailInFlight: Promise<void> | null = null
let loadPrevExcerptsInFlight: Promise<void> | null = null

/** 尾部直达：置底时单次直接查询全集尾页窗口，以顶部虚拟占位保持滚动语义。 */
async function jumpToTailExcerpts(): Promise<void> {
  if (showingBookmarkTreeBrowse.value) {
    return
  }
  if (jumpToTailInFlight) {
    return jumpToTailInFlight
  }
  loadingMoreExcerpts.value = true
  loadingMoreExcerptsError.value = ''
  const requestToken = ++excerptListRequestToken
  let task: Promise<void> | null = null
  task = (async () => {
    try {
      if (hasActiveVaultQuery.value) {
        const response = await searchVaultItems({
          ...buildSearchVaultPayload(VAULT_LIST_LIMIT, 0),
          anchor: 'tail'
        })
        if (requestToken !== excerptListRequestToken) {
          return
        }
        if (!response.ok) {
          loadingMoreExcerptsError.value = tMemoryError(response.errorCode)
          return
        }
        if (!('items' in response)) {
          loadingMoreExcerptsError.value = t('vault_invalid_response')
          return
        }
        unionPageState.value = createEmptyVaultUnionPaginationState(VAULT_BROWSE_SORT)
        singleTypePrevCursor.value = null
        items.value = response.items
        listTotal.value = response.total
        const hasPrev = response.hasPrev === true
        hasPrevExcerpts.value = hasPrev
        const responseWindowStart =
          'windowStartIndex' in response ? response.windowStartIndex : undefined
        windowStartIndex.value =
          responseWindowStart ?? (hasPrev ? Math.max(0, response.total - response.items.length) : 0)
        loadingPrevExcerptsError.value = ''
        mergeNoteSummaries(response.noteSummaries, true)
        rebuildListRows()
        return
      }

      if (isAllBrowseMode.value) {
        const response = await listVaultUnionPage({
          limit: VAULT_UNION_PAGE_LIMIT,
          cursor: null,
          sort: VAULT_BROWSE_SORT,
          direction: 'backward'
        })
        if (requestToken !== excerptListRequestToken) {
          return
        }
        if (!response.ok) {
          loadingMoreExcerptsError.value = tMemoryError(response.errorCode)
          return
        }
        const nextState = applyVaultUnionTailPage(response, VAULT_BROWSE_SORT)
        unionPageState.value = nextState
        singleTypePrevCursor.value = null
        items.value = [...nextState.items]
        listTotal.value = nextState.total
        hasPrevExcerpts.value = nextState.hasPrev
        windowStartIndex.value = nextState.windowStartIndex
        loadingPrevExcerptsError.value = ''
        mergeNoteSummaries(response.noteSummaries, true)
        rebuildListRows()
        return
      }

      const response = await listMemoryItems({
        ...buildBrowseListPayload(VAULT_LIST_LIMIT, 0),
        anchor: 'tail'
      })
      if (requestToken !== excerptListRequestToken) {
        return
      }
      if (!response.ok) {
        loadingMoreExcerptsError.value = tMemoryError(response.errorCode)
        return
      }
      if (!('items' in response)) {
        loadingMoreExcerptsError.value = t('vault_invalid_response')
        return
      }
      unionPageState.value = createEmptyVaultUnionPaginationState(VAULT_BROWSE_SORT)
      singleTypePrevCursor.value = extractUpdatedAtPrevCursor(response.prevCursor)
      items.value = response.items
      listTotal.value = response.total
      const hasPrev = response.hasPrev === true && singleTypePrevCursor.value !== null
      hasPrevExcerpts.value = hasPrev
      windowStartIndex.value = hasPrev ? Math.max(0, response.total - response.items.length) : 0
      loadingPrevExcerptsError.value = ''
      mergeNoteSummaries(response.noteSummaries, true)
      rebuildListRows()
    } catch {
      loadingMoreExcerptsError.value = tMemoryError('MEMORY_OPERATION_FAILED')
    }
  })().finally(() => {
    loadingMoreExcerpts.value = false
    if (jumpToTailInFlight === task) {
      jumpToTailInFlight = null
    }
  })
  jumpToTailInFlight = task
  return task
}

/** 尾部窗口向上滚动接续：按游标前插更前一页，零重复零跳洞。 */
async function loadPrevExcerpts(): Promise<void> {
  if (showingBookmarkTreeBrowse.value || !hasPrevExcerpts.value) {
    return
  }
  if (loadPrevExcerptsInFlight) {
    return loadPrevExcerptsInFlight
  }
  if (loadingPrevExcerpts.value) {
    return
  }
  if (hasActiveVaultQuery.value) {
    if (windowStartIndex.value <= 0) {
      hasPrevExcerpts.value = false
      return
    }
  } else if (isAllBrowseMode.value) {
    if (!canLoadPrevVaultUnionPage(unionPageState.value)) {
      hasPrevExcerpts.value = false
      return
    }
  } else if (singleTypePrevCursor.value === null) {
    hasPrevExcerpts.value = false
    return
  }
  loadingPrevExcerpts.value = true
  loadingPrevExcerptsError.value = ''
  const requestToken = ++excerptListRequestToken
  let task: Promise<void> | null = null
  task = (async () => {
    try {
      if (hasActiveVaultQuery.value) {
        const nextOffset = Math.max(0, windowStartIndex.value - VAULT_LIST_LIMIT)
        const fetchLimit = windowStartIndex.value - nextOffset
        const response = await searchVaultItems(buildSearchVaultPayload(fetchLimit, nextOffset))
        if (requestToken !== excerptListRequestToken) {
          return
        }
        if (!response.ok) {
          loadingPrevExcerptsError.value = tMemoryError(response.errorCode)
          return
        }
        if (!('items' in response)) {
          loadingPrevExcerptsError.value = t('vault_invalid_response')
          return
        }
        const existingIds = new Set(items.value.map(item => item.id))
        const prefix = response.items.filter(item => !existingIds.has(item.id))
        items.value = [...prefix, ...items.value]
        listTotal.value = response.total
        windowStartIndex.value = nextOffset
        hasPrevExcerpts.value = nextOffset > 0
        mergeNoteSummaries(response.noteSummaries, false)
        rebuildListRows()
        return
      }

      if (isAllBrowseMode.value) {
        const response = await listVaultUnionPage({
          limit: VAULT_UNION_PAGE_LIMIT,
          cursor: unionPageState.value.prevCursor,
          sort: VAULT_BROWSE_SORT,
          direction: 'backward'
        })
        if (requestToken !== excerptListRequestToken) {
          return
        }
        if (!response.ok) {
          loadingPrevExcerptsError.value = tMemoryError(response.errorCode)
          return
        }
        const nextState = prependVaultUnionPrevPage(unionPageState.value, response)
        unionPageState.value = nextState
        items.value = [...nextState.items]
        listTotal.value = nextState.total
        hasPrevExcerpts.value = nextState.hasPrev
        windowStartIndex.value = nextState.windowStartIndex
        mergeNoteSummaries(response.noteSummaries, false)
        rebuildListRows()
        return
      }

      const response = await listMemoryItems({
        ...buildBrowseListPayload(VAULT_LIST_LIMIT, 0),
        beforeCursor: singleTypePrevCursor.value
      })
      if (requestToken !== excerptListRequestToken) {
        return
      }
      if (!response.ok) {
        loadingPrevExcerptsError.value = tMemoryError(response.errorCode)
        return
      }
      if (!('items' in response)) {
        loadingPrevExcerptsError.value = t('vault_invalid_response')
        return
      }
      const existingIds = new Set(items.value.map(item => item.id))
      const prefix = response.items.filter(item => !existingIds.has(item.id))
      items.value = [...prefix, ...items.value]
      listTotal.value = response.total
      singleTypePrevCursor.value = extractUpdatedAtPrevCursor(response.prevCursor)
      const nextHasPrev = response.hasPrev === true && singleTypePrevCursor.value !== null
      hasPrevExcerpts.value = nextHasPrev
      windowStartIndex.value = nextHasPrev ? Math.max(0, windowStartIndex.value - prefix.length) : 0
      mergeNoteSummaries(response.noteSummaries, false)
      rebuildListRows()
    } catch {
      loadingPrevExcerptsError.value = tMemoryError('MEMORY_OPERATION_FAILED')
    }
  })().finally(() => {
    loadingPrevExcerpts.value = false
    if (loadPrevExcerptsInFlight === task) {
      loadPrevExcerptsInFlight = null
    }
  })
  loadPrevExcerptsInFlight = task
  return task
}

/** 尾部窗口下点击置顶：直接回到头部首屏窗口。 */
async function jumpToHeadExcerpts(): Promise<void> {
  if (showingBookmarkTreeBrowse.value) {
    return
  }
  await loadFlatAssetList()
}

/** 书签同步失败后重试：sync OFF 时只 toast 指路；否则复用 ENSURE。 */
async function retryBookmarkImport(): Promise<void> {
  if (retryingBookmarkImport.value) {
    return
  }
  retryingBookmarkImport.value = true
  try {
    // 读设置失败 → fail-open 仍发 ENSURE；明确 OFF 才拦（ADR-031 不替用户开开关）
    let syncEnabled: boolean | undefined
    try {
      const settingsResponse = await fetchUserSettings()
      if (settingsResponse.ok) {
        syncEnabled = settingsResponse.settings.chromeBookmarkSyncEnabled
      }
    } catch {
      syncEnabled = undefined
    }
    if (resolveVaultBookmarkRetryBlockedReason(syncEnabled) === 'sync_off') {
      showToastError(t('vault_bookmark_sync_off'))
      return
    }

    const response = await ensureChromeBookmarksImportedMessage()
    if (!response.ok) {
      showToastError(tImportError(response.errorCode))
      return
    }
    bookmarkImportState.value = response.state
    bookmarkImportStatusSettled.value = true
  } catch {
    showToastError(tImportError('IMPORT_STATUS_READ_FAILED'))
  } finally {
    retryingBookmarkImport.value = false
  }
}

/** 防并发重入消费详情删除成功提示标记。 */
let consumingDetailDeleteNotice = false

/**
 * 页面可见时一次性消费详情页删除成功标记。
 * 碎纸仪式已是成功证据，不再叠 tips 报喜。
 */
async function consumePendingDetailDeleteNotice(): Promise<void> {
  if (document.visibilityState !== 'visible' || consumingDetailDeleteNotice) {
    return
  }
  consumingDetailDeleteNotice = true
  try {
    await consumeDetailDeleteSuccessNotice()
  } catch {
    // 忽略：提示标记读取失败不影响重点本正常使用
  } finally {
    consumingDetailDeleteNotice = false
  }
}

/** 详情页在分屏/双窗场景下写入删除成功标记 → 当前重点本已可见时立即提示。 */
function handleDetailDeleteNoticeStorageChanged(
  changes: Record<string, chrome.storage.StorageChange>,
  areaName: string
): void {
  if (areaName !== 'session') {
    return
  }
  if (!(DETAIL_DELETE_SUCCESS_NOTICE_KEY in changes)) {
    return
  }
  if (changes[DETAIL_DELETE_SUCCESS_NOTICE_KEY]?.newValue === undefined) {
    return
  }
  void consumePendingDetailDeleteNotice()
}

function handleDocumentVisibilityChange(): void {
  refreshVisibleVaultPanel()
  void consumePendingDetailDeleteNotice()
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
      bookmarkImportStatusSettled.value = true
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
  unionPageState.value = createEmptyVaultUnionPaginationState(VAULT_BROWSE_SORT)
  resetTailWindowState()
}

async function loadFlatAssetList() {
  const requestToken = ++excerptListRequestToken
  // ready 切 tab / 查询重拉：禁止置 excerptListLoading（避免模糊遮罩）；仅首屏骨架路径置位
  const setExcerptLoading = shouldSetExcerptListLoadingOnFlatReload(loadState.value)
  if (setExcerptLoading) {
    excerptListLoading.value = true
  }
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
      unionPageState.value = createEmptyVaultUnionPaginationState(VAULT_BROWSE_SORT)
      resetTailWindowState()
      loadingMoreExcerptsError.value = ''
      items.value = response.items
      listTotal.value = response.total
      mergeNoteSummaries(response.noteSummaries, true)
      rebuildListRows()
      loadState.value = 'ready'
      return
    }

    if (activeFilter.value === 'all') {
      const response = await listVaultUnionPage({
        limit: VAULT_UNION_PAGE_LIMIT,
        cursor: null,
        sort: VAULT_BROWSE_SORT
      })
      if (requestToken !== excerptListRequestToken) {
        return
      }
      if (!response.ok) {
        failFlatAssetListLoad(tMemoryError(response.errorCode))
        return
      }
      const nextState = applyVaultUnionFirstPage(response, VAULT_BROWSE_SORT)
      unionPageState.value = nextState
      resetTailWindowState()
      loadingMoreExcerptsError.value = ''
      items.value = [...nextState.items]
      listTotal.value = nextState.total
      mergeNoteSummaries(response.noteSummaries, true)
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

    unionPageState.value = createEmptyVaultUnionPaginationState(VAULT_BROWSE_SORT)
    resetTailWindowState()
    loadingMoreExcerptsError.value = ''
    items.value = response.items
    listTotal.value = response.total
    mergeNoteSummaries(response.noteSummaries, true)
    rebuildListRows()
    loadState.value = 'ready'
  } catch {
    failFlatAssetListLoad(t('vault_load_failed'))
  } finally {
    if (setExcerptLoading && shouldClearExcerptListLoading(requestToken, excerptListRequestToken)) {
      excerptListLoading.value = false
    }
  }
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
    // ready：保持当前列表可见，后台静默对齐第一页（零骨架 / 零遮罩 / 零跳位）
    if (keepVisible) {
      loadingMoreExcerptsError.value = ''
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
      unionPageState.value = createEmptyVaultUnionPaginationState(VAULT_BROWSE_SORT)
      bookmarkIndex.value = null
      bookmarkStructureHash.value = ''
      bookmarkExportableIds.value = []
    }
  }
}

/** 空库云同步：runtime 离开 running 时重探，收起同步中空态（云端真 0 条亦同）。 */
const vaultEmptyForCloudSync = computed(() => listTotal.value === 0 && items.value.length === 0)
useEmptyVaultCloudSyncSurface({
  vaultEmpty: vaultEmptyForCloudSync,
  onSyncSettledWhileVaultEmpty: () => {
    void loadPanel()
  }
})

function syncActiveFilterToUrl(filter: VaultTypeFilter) {
  const nextSearch = buildVaultTypeLocationSearch(filter, window.location.search)
  const nextUrl = `${window.location.pathname}${nextSearch}${window.location.hash}`
  const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`
  if (nextUrl !== currentUrl) {
    window.history.replaceState(null, '', nextUrl)
  }
}

async function openBatchDeleteConfirm() {
  if (batchDeleting.value || !batchActionsEnabled.value) {
    return
  }
  const state = batchSelection.value
  if (state.mode === 'all-matching') {
    pendingDeleteIds.value = []
    pendingDeleteAuthoritativeCount.value = countVaultBatchSelection(state)
    deleteConfirmError.value = ''
    deleteConfirmOpen.value = true
    try {
      const response = await countVaultBatchSelectionRemote(
        serializeVaultBatchAllMatchingSelection(state)
      )
      if (response.ok) {
        pendingDeleteAuthoritativeCount.value = response.count
      }
    } catch {
      // 保留 listTotal 占位
    }
    return
  }
  const ids = [...state.selectedIds].filter(id => selectedIdToKind.value.has(id))
  if (ids.length < 1) {
    return
  }
  pendingDeleteAuthoritativeCount.value = null
  pendingDeleteIds.value = ids
  deleteConfirmError.value = ''
  deleteConfirmOpen.value = true
}

/** 单卡悬停工具条删除：复用确认弹窗与碎纸删除流水线。 */
function openSingleDeleteConfirm(row: ExcerptVaultListRow) {
  if (batchDeleting.value || row.chromeOnly) {
    return
  }
  pendingDeleteAuthoritativeCount.value = null
  pendingDeleteIds.value = [row.id]
  deleteConfirmError.value = ''
  deleteConfirmOpen.value = true
}

function closeDeleteConfirm() {
  if (batchDeleting.value) {
    return
  }
  deleteConfirmOpen.value = false
  pendingDeleteIds.value = []
  pendingDeleteAuthoritativeCount.value = null
  deleteConfirmError.value = ''
  shredFailedIds.value = new Set()
  batchDeleteAborted.value = false
  batchDeleteAbortedRemaining.value = 0
  abortedAllMatchingSelection = null
  batchDeleteProgressDone.value = 0
  batchDeleteProgressTotal.value = 0
  batchDeleteProgressFailCount.value = 0
}

/** 删除成功后关确认框；不可走 closeDeleteConfirm（其在 batchDeleting 时会拒关）。 */
function dismissDeleteConfirmAfterSuccess(): void {
  deleteConfirmOpen.value = false
  pendingDeleteIds.value = []
  pendingDeleteAuthoritativeCount.value = null
  deleteConfirmError.value = ''
  batchDeleteAborted.value = false
  batchDeleteAbortedRemaining.value = 0
  abortedAllMatchingSelection = null
  batchDeleteProgressDone.value = 0
  batchDeleteProgressTotal.value = 0
  batchDeleteProgressFailCount.value = 0
}

function enterBatchDeleteAbortedState(input: {
  done: number
  total: number
  failCount: number
  remaining: number
  remainingIds?: readonly string[]
  allMatchingSelection?: ReturnType<typeof serializeVaultBatchAllMatchingSelection> | null
}): void {
  batchDeleteProgressDone.value = input.done
  batchDeleteProgressTotal.value = input.total
  batchDeleteProgressFailCount.value = input.failCount
  batchDeleteAbortedRemaining.value = input.remaining
  batchDeleteAborted.value = true
  deleteConfirmError.value = ''
  if (input.remainingIds && input.remainingIds.length > 0) {
    pendingDeleteIds.value = [...input.remainingIds]
    pendingDeleteAuthoritativeCount.value = null
  }
  abortedAllMatchingSelection = input.allMatchingSelection ?? null
}

const deleteConfirmTitle = computed(() =>
  batchDeleteAborted.value
    ? t('vault_batch_delete_aborted_title')
    : t('vault_batch_delete_confirm_title')
)

const deleteConfirmBody = computed(() => {
  if (batchDeleteAborted.value) {
    return t('vault_batch_delete_aborted_body', [
      String(batchDeleteProgressDone.value),
      String(batchDeleteProgressTotal.value),
      String(batchDeleteAbortedRemaining.value)
    ])
  }
  return t(
    'vault_batch_delete_confirm_body',
    vaultBatchDeleteConfirmPlaceholders(pendingDeleteComposition.value)
  )
})

const deleteConfirmLabel = computed(() =>
  batchDeleteAborted.value ? t('vault_batch_delete_continue') : t('vault_batch_delete')
)

const deleteConfirmCancelLabel = computed(() =>
  batchDeleting.value
    ? t('vault_batch_delete_abort')
    : batchDeleteAborted.value
      ? t('common_close')
      : t('common_cancel')
)

/** 从本地平铺列表静默批量移除多行（O(N) 一次收敛，避免大批量逐条重建数组）。 */
function removeExcerptRowsLocally(ids: readonly string[]): void {
  if (ids.length === 0) {
    return
  }
  const idSet = new Set(ids)
  items.value = items.value.filter(item => !idSet.has(item.id))
  listTotal.value = Math.max(0, listTotal.value - idSet.size)
  rebuildListRows()
  if (isAllBrowseMode.value) {
    unionPageState.value = removeItemsFromVaultUnionState(unionPageState.value, ids)
  }
  const nextSelection = removeIdsFromVaultBatchSelection(batchSelection.value, ids)
  if (nextSelection !== batchSelection.value) {
    batchSelection.value = nextSelection
    bumpDetailExportSelectionRevision()
  }
  if (bookmarkExportableIds.value.some(x => idSet.has(x))) {
    bookmarkExportableIds.value = bookmarkExportableIds.value.filter(x => !idSet.has(x))
  }
}

/** 从本地平铺列表静默移除一行（删成功 / NOT_FOUND）。 */
function removeExcerptRowLocally(id: string): void {
  removeExcerptRowsLocally([id])
}

function findVaultShredRowEls(id: string): { slotEl: HTMLElement; cardEl: HTMLElement } | null {
  const slotEl = document.querySelector<HTMLElement>(`[data-memory-item-id="${CSS.escape(id)}"]`)
  if (!slotEl) return null
  const cardEl =
    slotEl.querySelector<HTMLElement>('.app-vault-item-card') ??
    slotEl.querySelector<HTMLElement>('.tree-folder')
  if (!cardEl) return null
  return { slotEl, cardEl }
}

function getVaultShredScrollRoot(): HTMLElement | null {
  return (
    document.querySelector<HTMLElement>('.excerpt-vault-scroll') ??
    document.querySelector<HTMLElement>('.bookmark-tree-scroll')
  )
}

function buildVaultShredItems(ids: readonly string[]): VaultDeleteShredItem[] {
  const rowById = new Map(listRows.value.map(r => [r.id, r]))
  // 书签树视图下 listRows 不含树行，补建 memoryItemId -> 真实书签节点索引，确保纸条切真实文本
  const bookmarkByMemoryId = new Map<
    string,
    { title: string; url?: string; savedAt?: string; note?: string }
  >()
  if (bookmarkNodeById.value) {
    for (const node of bookmarkNodeById.value.values()) {
      if (node.kind === 'bookmark' && node.memoryItemId) {
        bookmarkByMemoryId.set(node.memoryItemId, {
          title: node.title,
          ...(node.url ? { url: node.url } : {}),
          ...(node.savedAt ? { savedAt: node.savedAt } : {}),
          ...(node.note ? { note: node.note } : {})
        })
      }
    }
  }
  return ids.map(id => {
    const row = rowById.get(id)
    const treeBookmark = bookmarkByMemoryId.get(id)
    const kind = selectedIdToKind.value.get(id)
    const isBookmark = kind === 'bookmark' || row?.kind === 'bookmark' || Boolean(treeBookmark)
    const treeDomain = treeBookmark?.url
      ? (() => {
          try {
            return extractDomainFromUrl(treeBookmark.url)
          } catch {
            return treeBookmark.url
          }
        })()
      : ''
    const treeSavedAt = treeBookmark?.savedAt ? formatVaultSavedAt(treeBookmark.savedAt) : ''
    return {
      id,
      spec: {
        title: row?.title?.trim() || treeBookmark?.title?.trim() || id,
        excerpt: (row?.excerpt ?? row?.subtitle ?? treeBookmark?.note ?? '').trim(),
        kindLabel: isBookmark ? t('type_label_bookmark') : t('type_label_excerpt'),
        domain: (row?.domain || row?.sourceLabel || treeDomain).trim(),
        savedAt: row?.savedAtLabel ?? treeSavedAt,
        isBookmark: Boolean(isBookmark)
      }
    }
  })
}

function markVaultShredFailed(id: string): void {
  const next = new Set(shredFailedIds.value)
  next.add(id)
  shredFailedIds.value = next
  const els = findVaultShredRowEls(id)
  els?.slotEl.classList.add('dsr-row-failed')
  els?.cardEl.classList.remove('app-vault-item-card--selected')
}

/** 中止删除（弹窗取消 / 右上钮 / Esc 同语义）。 */
function abortVaultBatchDelete(): void {
  shredAbort?.abort()
}

function handleShredEscapeKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && shreddingDelete.value) {
    event.preventDefault()
    abortVaultBatchDelete()
  }
}

function focusVaultListAfterShred(): void {
  void nextTick(() => {
    const root = getVaultShredScrollRoot()
    if (root) {
      root.setAttribute('tabindex', '-1')
      root.focus({ preventScroll: true })
      return
    }
    const emptyFocusable = document.querySelector<HTMLElement>(
      '.app-empty-state button, .app-empty-state [href], .vault-shell'
    )
    if (emptyFocusable) {
      if (!emptyFocusable.hasAttribute('tabindex') && emptyFocusable.matches('.vault-shell')) {
        emptyFocusable.setAttribute('tabindex', '-1')
      }
      emptyFocusable.focus({ preventScroll: true })
    }
  })
}

async function confirmDeleteMemoryItem() {
  if (batchDeleting.value) {
    return
  }

  const resuming = batchDeleteAborted.value === true
  const resumeBaseDone = resuming ? batchDeleteProgressDone.value : 0
  const resumeBaseFail = resuming ? batchDeleteProgressFailCount.value : 0
  const resumeOriginalTotal = resuming ? batchDeleteProgressTotal.value : 0

  // all-matching：SW 按描述符分块扫删，回真实进度（中止后续删描述符不变）
  const useAllMatching =
    (batchSelection.value.mode === 'all-matching' && pendingDeleteIds.value.length === 0) ||
    (resuming && abortedAllMatchingSelection != null && pendingDeleteIds.value.length === 0)

  if (useAllMatching) {
    const selectionState =
      batchSelection.value.mode === 'all-matching' ? batchSelection.value : null
    const selection =
      abortedAllMatchingSelection ??
      (selectionState ? serializeVaultBatchAllMatchingSelection(selectionState) : null)
    if (!selection) {
      return
    }
    const totalHint = resuming
      ? resumeOriginalTotal
      : (pendingDeleteAuthoritativeCount.value ??
        (selectionState ? countVaultBatchSelection(selectionState) : 0))
    if (totalHint < 1) {
      return
    }

    batchDeleteAborted.value = false
    batchDeleteAbortedRemaining.value = 0
    batchDeleting.value = true
    shreddingDelete.value = true
    suppressMediaInventoryDuringBatchDelete.value = true
    batchDeleteProgressTotal.value = totalHint
    batchDeleteProgressDone.value = resumeBaseDone
    batchDeleteProgressFailCount.value = resumeBaseFail
    deleteConfirmError.value = ''
    if (!resuming) {
      shredFailedIds.value = new Set()
    }
    shredAbort?.abort()
    shredAbort = new AbortController()
    const signal = shredAbort.signal
    window.addEventListener('keydown', handleShredEscapeKeydown)

    let batchNeedsRevisionBump = false
    let done = resumeBaseDone
    let failCount = resumeBaseFail
    const failedIds: string[] = []
    let browseCursor: { savedAt: string; id: string } | null = null

    try {
      while (!signal.aborted) {
        const response = await deleteVaultBatchSelectionChunk({
          selection,
          browseCursor,
          // 搜索态：SW 内恒 offset 0 重扫；浏览态用 browseCursor
          searchOffset: 0,
          limit: 200,
          suppressVaultRevisionBump: true,
          totalCountHint: totalHint
        })
        if (!response.ok) {
          throw new Error(response.errorCode)
        }
        const removed = [...response.deletedIds, ...response.notFoundIds]
        if (removed.length > 0) {
          batchNeedsRevisionBump = true
          removeExcerptRowsLocally(removed)
        }
        for (const id of response.failedIds) {
          failCount += 1
          failedIds.push(id)
          markVaultShredFailed(id)
        }
        done += response.scannedCount
        const stacked = stackVaultBatchDeleteResumeProgress({
          baseDone: 0,
          baseFail: 0,
          originalTotal: totalHint,
          runDone: done,
          runFail: failCount
        })
        batchDeleteProgressDone.value = stacked.done
        batchDeleteProgressFailCount.value = stacked.failCount
        if (!response.hasMore) {
          break
        }
        browseCursor = response.browseCursor
      }

      const remaining = vaultBatchDeleteRemainingCount(done, totalHint)
      if (
        shouldEnterVaultBatchDeleteAbortedState({
          aborted: signal.aborted,
          remaining
        })
      ) {
        enterBatchDeleteAbortedState({
          done,
          total: totalHint,
          failCount,
          remaining,
          allMatchingSelection: selection
        })
      } else if (failCount > 0) {
        deleteConfirmError.value = t('vault_delete_shred_fail_count', [String(failCount)])
        pendingDeleteIds.value = [...failedIds]
        pendingDeleteAuthoritativeCount.value = null
        abortedAllMatchingSelection = null
        if (failedIds.length > 0) {
          batchSelection.value = {
            mode: 'explicit',
            selectedIds: new Set(failedIds)
          }
          bumpDetailExportSelectionRevision()
        }
      } else {
        dismissDeleteConfirmAfterSuccess()
        exitBatchMode()
      }
      focusVaultListAfterShred()
    } catch (error) {
      logger.warn('Memory', 'all-matching 分块删除异常', {
        total: totalHint,
        error: error instanceof Error ? error.message : String(error)
      })
      deleteConfirmError.value = t('vault_delete_failed')
      batchDeleteAborted.value = false
    } finally {
      window.removeEventListener('keydown', handleShredEscapeKeydown)
      shreddingDelete.value = false
      shredAbort = null
      if (batchNeedsRevisionBump) {
        try {
          await bumpMemoryVaultRevisionSignal()
        } catch {
          // bump 失败不挡关闭
        }
      }
      suppressMediaInventoryDuringBatchDelete.value = false
      batchDeleting.value = false
      if (showingBookmarkTreeBrowse.value) {
        scheduleBookmarkTreeRefresh()
      }
      if (deferredVaultRefreshAfterShred) {
        deferredVaultRefreshAfterShred = false
        refreshVisibleVaultPanel()
      }
    }
    return
  }

  const ids = pendingDeleteIds.value
  if (ids.length < 1) {
    return
  }

  const isMultiBatch = ids.length > 1 || resumeOriginalTotal > 1
  const originalTotal = resuming ? resumeOriginalTotal : ids.length
  batchDeleteAborted.value = false
  batchDeleteAbortedRemaining.value = 0
  abortedAllMatchingSelection = null
  batchDeleting.value = true
  shreddingDelete.value = true
  suppressMediaInventoryDuringBatchDelete.value = isMultiBatch
  batchDeleteProgressTotal.value = originalTotal
  batchDeleteProgressDone.value = resumeBaseDone
  batchDeleteProgressFailCount.value = resumeBaseFail
  deleteConfirmError.value = ''
  if (!resuming) {
    shredFailedIds.value = new Set()
  }
  shredAbort?.abort()
  shredAbort = new AbortController()
  const signal = shredAbort.signal
  window.addEventListener('keydown', handleShredEscapeKeydown)

  let batchNeedsRevisionBump = false

  // 成功前不关确认窗：失败仅在确认框内提示与重试，关框即放弃；碎纸仪式与弹窗 loading 并行
  try {
    const result = await runVaultDeleteShredder(
      buildVaultShredItems(ids),
      {
        deleteOne: async id => {
          try {
            const response = await deleteMemoryItem({
              id,
              ...(isMultiBatch ? { suppressVaultRevisionBump: true } : {})
            })
            if (!response.ok) {
              if (response.errorCode === 'MEMORY_NOT_FOUND') {
                if (isMultiBatch) batchNeedsRevisionBump = true
                return 'not_found'
              }
              logger.warn('Memory', '单条删除失败', {
                id,
                errorCode: response.errorCode,
                error: 'error' in response ? response.error : undefined
              })
              return 'fail'
            }
            if (isMultiBatch) batchNeedsRevisionBump = true
            return 'ok'
          } catch (error) {
            logger.warn('Memory', '单条删除请求异常', {
              id,
              error: error instanceof Error ? error.message : String(error)
            })
            return 'fail'
          }
        },
        deleteBatch: async (chunkIds, totalCountHint) => {
          try {
            const response = await deleteMemoryItemsBatch({
              ids: [...chunkIds],
              ...(isMultiBatch ? { suppressVaultRevisionBump: true } : {}),
              totalCountHint: originalTotal
            })
            if (!response.ok) {
              logger.warn('Memory', '批量删除分块请求失败', {
                chunkSize: chunkIds.length,
                totalCountHint,
                errorCode: response.errorCode,
                error: 'error' in response ? response.error : undefined
              })
              return { deletedIds: [], notFoundIds: [], failedIds: [...chunkIds] }
            }
            if (response.failedIds.length > 0) {
              logger.warn('Memory', '批量删除分块含失败条目', {
                chunkSize: chunkIds.length,
                failedCount: response.failedIds.length,
                sampleFailedIds: response.failedIds.slice(0, 5)
              })
            }
            if (
              isMultiBatch &&
              (response.deletedIds.length > 0 || response.notFoundIds.length > 0)
            ) {
              batchNeedsRevisionBump = true
            }
            return {
              deletedIds: response.deletedIds,
              notFoundIds: response.notFoundIds,
              failedIds: response.failedIds
            }
          } catch (error) {
            logger.warn('Memory', '批量删除分块请求异常', {
              chunkSize: chunkIds.length,
              totalCountHint,
              error: error instanceof Error ? error.message : String(error)
            })
            return { deletedIds: [], notFoundIds: [], failedIds: [...chunkIds] }
          }
        },
        findRowEls: findVaultShredRowEls,
        getScrollRoot: getVaultShredScrollRoot,
        removeLocally: removeExcerptRowLocally,
        removeLocallyBatch: removeExcerptRowsLocally,
        markFailed: markVaultShredFailed,
        onProgress: (runDone, _runTotal, runFail) => {
          const stacked = stackVaultBatchDeleteResumeProgress({
            baseDone: resumeBaseDone,
            baseFail: resumeBaseFail,
            originalTotal,
            runDone,
            runFail
          })
          batchDeleteProgressDone.value = stacked.done
          batchDeleteProgressTotal.value = stacked.total
          batchDeleteProgressFailCount.value = stacked.failCount
        }
      },
      signal
    )

    if (
      shouldEnterVaultBatchDeleteAbortedState({
        aborted: result.aborted,
        remaining: result.remainingIds.length
      })
    ) {
      enterBatchDeleteAbortedState({
        done: batchDeleteProgressDone.value,
        total: originalTotal,
        failCount: batchDeleteProgressFailCount.value,
        remaining: result.remainingIds.length,
        remainingIds: result.remainingIds
      })
      // 续删对象 = 剩余；失败条目仍标红，不并入中止剩余
      pendingDeleteIds.value = [...result.remainingIds]
    } else if (result.failCount === 0 && batchDeleteProgressFailCount.value === 0) {
      dismissDeleteConfirmAfterSuccess()
      exitBatchMode()
    } else {
      const failTotal = batchDeleteProgressFailCount.value
      const failMsg = t('vault_delete_shred_fail_count', [String(failTotal)])
      deleteConfirmError.value = failMsg
      pendingDeleteIds.value = [...result.failedIds]
      batchSelection.value = removeIdsFromVaultBatchSelection(
        batchSelection.value,
        ids.filter(id => !result.failedIds.includes(id))
      )
      bumpDetailExportSelectionRevision()
    }
    focusVaultListAfterShred()
  } catch (error) {
    logger.warn('Memory', '删除编排执行异常', {
      total: ids.length,
      error: error instanceof Error ? error.message : String(error)
    })
    deleteConfirmError.value = t('vault_delete_failed')
    batchDeleteAborted.value = false
  } finally {
    window.removeEventListener('keydown', handleShredEscapeKeydown)
    shreddingDelete.value = false
    shredAbort = null
    if (isMultiBatch && batchNeedsRevisionBump) {
      try {
        await bumpMemoryVaultRevisionSignal()
      } catch {
        // bump 失败不挡关闭；本地列表已收敛
      }
    }
    suppressMediaInventoryDuringBatchDelete.value = false
    batchDeleting.value = false
    if (showingBookmarkTreeBrowse.value) {
      scheduleBookmarkTreeRefresh()
    }
    if (deferredVaultRefreshAfterShred) {
      deferredVaultRefreshAfterShred = false
      refreshVisibleVaultPanel()
    }
  }
}

/**
 * 金库书签打开收口：
 * - navigate false（标题链）：只记 openCount
 * - navigate true（合成书签卡主激活）：直开原 URL，不记
 * 入库书签卡主激活在树行/平铺行本地开详情，不经本函数记账。
 */
function handleOpenBookmark(payload: {
  url: string
  navigate: boolean
  memoryItemId?: string
}): void {
  if (payload.navigate === false) {
    if (payload.memoryItemId) {
      void recordMemoryOpen({ id: payload.memoryItemId }).catch(() => {
        // 忽略：打开记录失败不影响导航
      })
    }
    return
  }
  window.open(payload.url, '_blank', 'noopener,noreferrer')
}

watch(
  activeFilter,
  (filter, previousFilter) => {
    if (
      previousFilter !== undefined &&
      (shouldExitVaultBatchModeForTab(filter) ||
        shouldClearVaultBatchSelectionOnViewChange(
          { filter: previousFilter, query: debouncedQuery.value },
          { filter, query: debouncedQuery.value }
        ))
    ) {
      clearBatchSelectionForViewChange()
    }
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

/** query 变化：清空选中；搜索↔浏览切换；书签无 query 回树，其余走平铺。 */
watch(debouncedQuery, (query, previousQuery) => {
  if (
    previousQuery !== undefined &&
    shouldClearVaultBatchSelectionOnViewChange(
      { filter: activeFilter.value, query: previousQuery },
      { filter: activeFilter.value, query }
    )
  ) {
    clearBatchSelectionForViewChange()
  }
  if (isVaultBookmarkTreeBrowse(activeFilter.value) && !query.trim()) {
    void loadPanel()
    return
  }
  if (loadState.value === 'loading') {
    return
  }
  void loadFlatAssetList()
})

/** 会话变化时取消订阅（换号不得保留旧账号列表内存）。 */
let stopWatchAuthSession: (() => void) | null = null

onMounted(() => {
  chrome.runtime.onMessage.addListener(handleUiPushMessage)
  chrome.storage.onChanged.addListener(handleVaultRevisionStorageChanged)
  chrome.storage.onChanged.addListener(handleUserSettingsStorageChanged)
  chrome.storage.onChanged.addListener(handleBookmarkSyncActivityStorageChanged)
  chrome.storage.onChanged.addListener(handleDetailDeleteNoticeStorageChanged)
  document.addEventListener('visibilitychange', handleDocumentVisibilityChange)
  document.addEventListener('keydown', handleVaultDocumentKeydown)
  void consumePendingDetailDeleteNotice()
  void refreshChromeBookmarkSyncEnabled()
  void refreshChromeBookmarkSyncActivity()
  stopWatchAuthSession = watchAuthSessionStorage(() => {
    // 失效旧账号内存视图后重拉；视觉与文案不变
    items.value = []
    listRows.value = []
    listTotal.value = 0
    unionPageState.value = createEmptyVaultUnionPaginationState(VAULT_BROWSE_SORT)
    resetTailWindowState()
    autoExtractIndex.value = new Map()
    bookmarkIndex.value = null
    void refreshProfileOwnerId()
    void loadPanel()
    void refreshChromeBookmarkSyncEnabled()
    void refreshChromeBookmarkSyncActivity()
  })
  void refreshProfileOwnerId()
})

onUnmounted(() => {
  stopWatchAuthSession?.()
  stopWatchAuthSession = null
  chrome.runtime.onMessage.removeListener(handleUiPushMessage)
  chrome.storage.onChanged.removeListener(handleVaultRevisionStorageChanged)
  chrome.storage.onChanged.removeListener(handleUserSettingsStorageChanged)
  chrome.storage.onChanged.removeListener(handleBookmarkSyncActivityStorageChanged)
  chrome.storage.onChanged.removeListener(handleDetailDeleteNoticeStorageChanged)
  document.removeEventListener('visibilitychange', handleDocumentVisibilityChange)
  document.removeEventListener('keydown', handleVaultDocumentKeydown)
  if (bookmarkTreeRefreshTimer !== null) {
    clearTimeout(bookmarkTreeRefreshTimer)
    bookmarkTreeRefreshTimer = null
  }
  if (allBrowseBookmarkRefreshTimer !== null) {
    clearTimeout(allBrowseBookmarkRefreshTimer)
    allBrowseBookmarkRefreshTimer = null
  }
  if (searchDebounceTimer !== null) {
    clearTimeout(searchDebounceTimer)
    searchDebounceTimer = null
  }
})
</script>

<template>
  <AppToastHost />
  <ExportParcelRitualHost />
  <main class="vault-shell">
    <header class="vault-header">
      <AppPageHeader
        current="vault"
        class="vault-header-top"
        @navigate-error="showToastError"
        @sign-in="() => handlePageHeaderSignIn(showToastError)"
        @open-probe-console="() => handlePageHeaderOpenProbeConsole(showToastError)"
      />
      <h1 class="vault-title ui-page-title">{{ t('vault_title') }}</h1>
      <p class="vault-subtitle">{{ t('vault_subtitle') }}</p>
    </header>

    <div class="vault-layout">
      <AppSectionTabs
        v-model="activeFilter"
        :items="vaultTypeTabItems"
        :ariaLabel="t('vault_tabs_aria')"
        :panel-id="vaultPanelId"
        :id-prefix="vaultSectionTabsId"
        :tab-icon-size-px="16"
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
        <!-- 三段 grid：左计数 | 中胶囊（整行几何中心）| 右搜索+操作；1fr/auto/1fr 使左右等宽 → 胶囊不随左右内容宽偏移 -->
        <header class="vault-panel-header">
          <div class="vault-panel-header-lead">
            <p
              v-if="showAssetTotal"
              class="vault-asset-total"
              role="status"
              aria-live="polite"
              :aria-label="assetTotalAriaLabel"
              :data-testid="
                headerCountMode === 'selected_count' ? 'vault-batch-count-badge' : undefined
              "
            >
              <!-- 编辑态：已选纯数字；浏览态：共 N 项。同槽同高 → 模式切换零跳位 -->
              <span v-if="headerCountMode === 'selected_count'" aria-hidden="true">{{
                batchCountBadgeText
              }}</span>
              <span v-else aria-hidden="true"
                >{{ assetTotalParts.prefix }}<AppAnimatedNumber :value="listTotal" />{{
                  assetTotalParts.suffix
                }}</span
              >
            </p>
            <!-- loading / error：同高空槽，禁 error 塌缩推挤工具栏（§5.6 规则 9） -->
            <p
              v-else
              class="vault-asset-total vault-asset-total--slot"
              data-testid="vault-asset-total-slot"
              aria-hidden="true"
            />
          </div>
          <!-- 中列恒在；非书签 tab 空置不占宽（auto→0），左右 1fr 仍等宽 → 零跳位 -->
          <div class="vault-panel-header-center">
            <VaultBookmarkSyncCapsule
              v-if="activeFilter === 'bookmark'"
              :chrome-bookmark-sync-enabled="chromeBookmarkSyncEnabled"
              :syncing="bookmarkCapsuleSyncing"
              :toggle-busy="bookmarkSyncToggleBusy"
              :last-completed-at="bookmarkCapsuleLastSyncedAt"
              @toggle="handleChromeBookmarkSyncToggle"
            />
          </div>
          <div class="vault-panel-header-actions">
            <!-- 显示组：搜索可收缩；右侧操作组 flex-shrink:0 恒显（展开搜索挤压时搜框让宽，不裁切 icon） -->
            <template v-if="toolbarChromeGroup === 'browse'">
              <div class="vault-toolbar-browse">
                <div
                  ref="vaultToolbarSearchRef"
                  class="vault-toolbar-search"
                  :class="{ 'vault-toolbar-search--expanded': isSearchUiExpanded }"
                >
                  <button
                    ref="vaultSearchIconBtnRef"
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
                  <AppInput
                    ref="vaultSearchInputRef"
                    class="vault-toolbar-search-input"
                    chrome="borderless"
                    type="search"
                    :model-value="searchText"
                    :placeholder="t('vault_search_placeholder')"
                    :aria-label="t('vault_search_placeholder')"
                    :tabindex="vaultToolbarSearchA11y.inputTabIndex"
                    :aria-hidden="vaultToolbarSearchA11y.inputAriaHidden ? 'true' : undefined"
                    :inert="vaultToolbarSearchA11y.inputInert"
                    maxlength="200"
                    @update:model-value="onVaultSearchInput"
                    @blur="onVaultSearchInputBlur"
                    @keydown="onVaultSearchEscapeKeydown"
                  />
                  <!-- 清除：展开态恒挂载；空查询 disabled（--disabled-filter），禁止 v-if 卸掉 -->
                  <AppIconButton
                    type="button"
                    class="vault-toolbar-search-clear"
                    :title="t('vault_clear_query')"
                    :aria-label="t('vault_clear_query')"
                    :disabled="vaultToolbarSearchA11y.clearDisabled"
                    :tabindex="vaultToolbarSearchA11y.clearTabIndex"
                    :aria-hidden="vaultToolbarSearchA11y.clearAriaHidden ? 'true' : undefined"
                    :inert="vaultToolbarSearchA11y.clearInert"
                    @mousedown.prevent
                    @click="clearVaultQueryKeepFocus"
                  >
                    <AppIcon name="close" size="16px" />
                  </AppIconButton>
                </div>
                <!-- 操作组：shrink 0 恒在；有查询/搜壳展开 → disabled 降透明，禁止 v-if 跟查询卸 DOM -->
                <AppButtonGroup class="vault-toolbar-browse-actions" :wrap="false">
                  <AppIconButton
                    v-if="showTreeExpandToggle"
                    type="button"
                    class="vault-tree-expand-toggle"
                    data-testid="vault-tree-expand-toggle"
                    :title="treeExpandToggleAria"
                    :aria-label="treeExpandToggleAria"
                    :disabled="treeExpandToggleDisabled"
                    @mousedown.prevent
                    @click="handleTreeExpandToggleClick"
                  >
                    <AppIcon :name="treeExpandToggleState.icon" size="22px" />
                  </AppIconButton>
                  <AppIconButton
                    v-if="showToolbarAdd"
                    type="button"
                    class="vault-manual-excerpt-btn"
                    :title="t('manual_excerpt_open_aria')"
                    :aria-label="t('manual_excerpt_open_aria')"
                    :disabled="toolbarBrowseActionDisabled"
                    @click="openManualExcerptModal"
                  >
                    <AppMicroConfirm channel="vault:manual-save" size="22px">
                      <AppIcon name="plus" size="22px" />
                    </AppMicroConfirm>
                  </AppIconButton>
                  <AppIconButton
                    v-if="showToolbarImport"
                    type="button"
                    class="vault-import-highlights-btn"
                    data-testid="vault-import-highlights"
                    :title="t('import_open_aria')"
                    :aria-label="t('import_open_aria')"
                    :disabled="toolbarBrowseActionDisabled"
                    @click="openImportHighlightsModal"
                  >
                    <AppMicroConfirm channel="vault:import-done" size="22px">
                      <AppIcon name="file_input" size="22px" />
                    </AppMicroConfirm>
                  </AppIconButton>
                  <AppIconButton
                    v-if="showToolbarEdit"
                    type="button"
                    class="vault-batch-enter-btn"
                    data-testid="vault-batch-enter"
                    :disabled="toolbarBrowseEditDisabled"
                    :title="t('vault_batch_enter_hint')"
                    :aria-label="t('vault_batch_enter_aria')"
                    @click="enterBatchMode"
                  >
                    <AppIcon name="list_checks" size="22px" />
                  </AppIconButton>
                </AppButtonGroup>
              </div>
            </template>

            <!-- 编辑组：退出 → 删除 → 导出 → 复制 → 全选；隐藏搜索与显示组 -->
            <template v-else>
              <AppButtonGroup>
                <AppIconButton
                  type="button"
                  data-testid="vault-batch-exit"
                  :title="t('vault_batch_exit_aria')"
                  :aria-label="t('vault_batch_exit_aria')"
                  @click="exitBatchMode"
                >
                  <AppIcon name="close" size="22px" />
                </AppIconButton>
                <AppIconButton
                  type="button"
                  tone="danger"
                  data-testid="vault-batch-delete"
                  :disabled="!batchActionsEnabled || batchDeleting"
                  :title="batchActionsEnabled ? t('vault_batch_delete') : batchActionsDisabledHint"
                  :aria-label="
                    batchActionsEnabled ? t('vault_batch_delete') : batchActionsDisabledHint
                  "
                  @click="void openBatchDeleteConfirm()"
                >
                  <AppIcon name="delete" size="22px" />
                </AppIconButton>
                <span class="vault-export-menu-wrap" :title="vaultExportMenuHint">
                  <AppMenuButton
                    class="vault-export-menu-btn"
                    :label="vaultExportMenuLabel"
                    icon="download"
                    icon-only
                    variant="outlined"
                    placement="bottom"
                    :items="vaultExportFormatMenuItems"
                    :disabled="vaultExportMenuDisabled"
                    :aria-label="vaultExportMenuHint"
                    data-testid="vault-batch-export"
                    @select="handleVaultExportMenuSelect"
                  />
                </span>
                <AppIconButton
                  type="button"
                  data-testid="vault-batch-copy"
                  :disabled="!batchActionsEnabled || detailExportExporting"
                  :title="vaultBatchCopyHint"
                  :aria-label="
                    batchActionsEnabled ? t('vault_batch_copy') : batchActionsDisabledHint
                  "
                  @click="handleVaultBatchCopy"
                >
                  <AppMicroConfirm channel="vault:batch-copy" size="22px">
                    <AppIcon name="content_copy" size="22px" />
                  </AppMicroConfirm>
                </AppIconButton>
                <AppIconButton
                  type="button"
                  data-testid="vault-batch-select-all"
                  :title="batchSelectAllHint"
                  :aria-label="batchSelectAllLabel"
                  :disabled="batchSelectAllDisabled"
                  :aria-busy="batchSelectAllBusy ? 'true' : undefined"
                  @click="handleBatchSelectAllOrClear"
                >
                  <AppIcon
                    :name="batchSelectAllIcon"
                    size="22px"
                    :class="{ 'vault-batch-select-all-icon--spin': batchSelectAllBusy }"
                  />
                </AppIconButton>
              </AppButtonGroup>
            </template>
          </div>
        </header>

        <div
          ref="vaultPanelBodyRef"
          class="vault-panel-body"
          :class="{ 'vault-panel-body--inner-scroll': vaultPanelUsesInnerScroll }"
        >
          <VaultResultContent
            ref="vaultResultContentRef"
            :result="vaultResultView"
            :tree-keepalive-index="bookmarkIndex"
            :tree-browse-session-entered="treeBrowseSessionEntered"
            :detail-export-mode="detailExportMode"
            :selected-detail-export-ids="selectedDetailExportIds"
            :detail-export-selection-revision="detailExportSelectionRevision"
            :auto-extract-index="autoExtractIndex"
            :bookmark-sync-ready="bookmarkSyncReady"
            :retrying-bookmark-import="retryingBookmarkImport"
            :loading-more-excerpts="loadingMoreExcerpts"
            :loading-more-excerpts-error="loadingMoreExcerptsError"
            :announce-item-type="activeFilter === 'all'"
            :list-aria-label="vaultListAriaLabel"
            :highlight-terms="vaultHighlightTerms"
            :cloud-sync-context="cloudSyncContext"
            :memory-owner-id="memoryOwnerId"
            :show-import-highlights-cta="showImportHighlightsEmptyCta"
            :list-reset-key="vaultListResetKey"
            :load-more-page="loadMoreExcerpts"
            :top-placeholder-count="windowStartIndex"
            :has-prev-excerpts="hasPrevExcerpts"
            :loading-prev-excerpts="loadingPrevExcerpts"
            :loading-prev-excerpts-error="loadingPrevExcerptsError"
            :jump-to-tail-page="jumpToTailExcerpts"
            :jump-to-head-page="jumpToHeadExcerpts"
            @retry="loadPanel"
            @open-import-highlights="openImportHighlightsModal"
            @retry-bookmark-import="retryBookmarkImport"
            @retry-cloud-pull="handleRetryCloudPull"
            @load-more="loadMoreExcerpts"
            @load-prev="loadPrevExcerpts"
            @activate="handleVaultRowActivate"
            @request-delete="openSingleDeleteConfirm"
            @open-bookmark="handleOpenBookmark"
            @toggle-detail-export-selection="handleToggleDetailExportSelection"
            @visible-row-count-change="handleBookmarkVisibleRowCountChange"
            @expand-toggle-state-change="handleTreeExpandToggleStateChange"
          />
          <!-- 内滚态 panel 不可滚 → 组件不挂；列表/树自带胶囊 -->
          <AppScrollJump v-if="!vaultPanelUsesInnerScroll" :target="vaultPanelBodyRef" />
        </div>
      </section>
    </div>

    <ManualExcerptCaptureModal
      :open="manualExcerptModalOpen"
      @close="closeManualExcerptModal"
      @saved="handleManualExcerptSaved"
    />

    <ImportHighlightsModal
      :open="importHighlightsModalOpen"
      @close="closeImportHighlightsModal"
      @imported="handleImportHighlightsImported"
    />

    <AppConfirmModal
      :open="deleteConfirmOpen"
      :title="deleteConfirmTitle"
      :body="deleteConfirmBody"
      :cancel-label="deleteConfirmCancelLabel"
      :confirm-label="deleteConfirmLabel"
      confirm-tone="danger"
      confirm-icon="delete"
      :error="deleteConfirmError || undefined"
      :loading="batchDeleting"
      :cancel-while-loading="true"
      :confirm-loading-label="t('detail_deleting')"
      :close-on-escape="!batchDeleting"
      @close="closeDeleteConfirm"
      @abort="abortVaultBatchDelete"
      @confirm="confirmDeleteMemoryItem"
    >
      <div
        v-if="showBatchDeleteProgress"
        class="vault-batch-delete-progress"
        data-testid="vault-batch-delete-progress"
      >
        <AppLinearProgress
          :value="batchDeleteProgressRatio"
          :info-label="batchDeleteProgressLabel"
          :aria-label="t('vault_batch_delete_progress_aria')"
          :aria-value-text="batchDeleteProgressLabel"
          :instant="batchDeleteProgressInstant"
          :sheen="false"
          data-testid="vault-batch-delete-progress-bar"
        />
        <p
          v-if="batchDeleteProgressFailLabel"
          class="vault-batch-delete-progress__fail"
          data-testid="vault-batch-delete-progress-fail"
          role="status"
        >
          {{ batchDeleteProgressFailLabel }}
        </p>
        <p
          v-if="batchDeleteProgressRemainingLabel"
          class="vault-batch-delete-progress__remaining"
          data-testid="vault-batch-delete-progress-remaining"
          role="status"
        >
          {{ batchDeleteProgressRemainingLabel }}
        </p>
      </div>
    </AppConfirmModal>

    <div
      v-if="shreddingDelete"
      class="vault-shred-chrome"
      data-testid="vault-delete-shredder-chrome"
    >
      <AppButton
        type="button"
        variant="outlined"
        class="vault-shred-skip"
        data-testid="vault-delete-shredder-skip"
        :title="t('vault_batch_delete_abort')"
        :aria-label="t('vault_batch_delete_abort')"
        @click="abortVaultBatchDelete"
      >
        {{ t('vault_batch_delete_abort') }}
      </AppButton>
    </div>
  </main>
</template>

<style scoped>
.vault-shell {
  position: relative;
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  width: 100%;
  max-width: 960px;
  height: 100vh;
  min-height: 100vh;
  margin: 0 auto;
  padding: var(--page-shell-padding-top) var(--page-shell-padding-x)
    var(--page-shell-padding-bottom-compact);
  color: var(--on-surface);
  overflow: hidden;
}

.vault-shred-chrome {
  position: absolute;
  top: var(--page-shell-padding-top);
  right: var(--page-shell-padding-x);
  z-index: calc(var(--z-sticky) + 2);
}

.vault-shred-skip {
  /* 尺寸口径留给 AppButton；仅覆写碎纸跳过字号 */
  font-size: var(--text-dsr-skip);
}

.vault-batch-delete-progress {
  display: flex;
  flex-direction: column;
  gap: var(--space-2xs);
  margin-top: var(--space-sm);
}

.vault-batch-delete-progress__remaining {
  margin: 0;
  color: var(--on-surface-muted);
  font-size: var(--text-caption);
  font-variant-numeric: tabular-nums;
  line-height: 1.3;
}

.vault-batch-delete-progress__fail {
  margin: 0;
  color: var(--danger);
  font-size: var(--text-caption);
  font-weight: var(--font-weight-medium);
  font-variant-numeric: tabular-nums;
  line-height: 1.3;
}

.vault-header {
  flex-shrink: 0;
  margin-bottom: var(--space-md);
}

.vault-header-top {
  margin-bottom: var(--space-2xs);
}

.vault-panel-header-lead {
  display: flex;
  justify-content: flex-start;
  align-items: center;
  min-width: 0;

  /* 窄宽裁切本列，不盖中列胶囊 */
  overflow: hidden;
  justify-self: stretch;
}

.vault-panel-header-center {
  display: flex;
  justify-self: center;
  align-items: center;

  /* auto 列：有胶囊随内容；无胶囊宽 0，不占位跳位 */
  min-width: 0;
}

.vault-asset-total {
  /* 计数不随窄宽被挤扁；空间不足由右列搜索收缩让路 */
  flex-shrink: 0;

  /* 原未定义 --text-label；对齐次要元信息档 --text-meta（13px） */
  box-sizing: border-box;
  min-width: 12ch;
  min-height: calc(var(--text-meta) * var(--leading-snug));
  margin: 0;
  font-size: var(--text-meta);
  line-height: var(--leading-snug);
  color: var(--on-surface-muted);
  font-variant-numeric: tabular-nums;
}

.vault-asset-total--slot {
  /* 定高定宽占位：与真实总数行同几何，无可见文案 */
  min-width: 12ch;
  visibility: hidden;
}

.vault-subtitle {
  margin: 0;

  /* 双栏壳副标题对齐 Settings：--text-meta（§6.3.1）；页头两行 · §6.3 */
  font-size: var(--text-meta);
  font-weight: var(--font-weight-regular);
  line-height: var(--leading-relaxed);
  color: var(--on-surface-muted);
}

.vault-layout {
  display: grid;
  flex: 1;
  align-items: stretch;
  gap: var(--space-lg);
  grid-template-columns: 176px minmax(0, 1fr);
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
  overscroll-behavior: contain;

  /* both-edges：左右对称预留槽宽，避免仅右侧 gutter+padding 叠宽 */
  scrollbar-gutter: stable both-edges;
}

.vault-panel {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  padding: 0;
  border: none;
  border-radius: var(--radius-lg);
  background: var(--surface-card);
  overflow: hidden;
}

.vault-panel-header {
  /* 三列：左右等宽 1fr → 中列 auto 落在整行几何中心；搜索加宽只吃右 1fr */
  display: grid;
  flex-shrink: 0;
  align-items: center;
  column-gap: var(--space-sm);
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  padding: var(--space-sm) var(--space-md);
  border-bottom: 1px solid var(--border);

  /* 展开查找焦点加深边框时不被 panel overflow 裁切 */
  overflow: visible;
}

.vault-panel-header-actions {
  display: flex;
  flex-wrap: nowrap;

  /* 填满右 1fr，内容靠右；搜索展开向左吃本列空档，不推中列 */
  justify-self: stretch;
  justify-content: flex-end;
  align-items: center;
  gap: var(--space-sm);
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  height: 40px;
  min-height: 40px;
  max-height: 40px;

  /* 禁 hidden：搜索展开不得把右侧操作组挤出裁切（纠错轮四） */
  overflow: visible;
}

/*
 * 浏览工具行：搜索可收缩；操作组 shrink:0 占位恒定（展开/收起/有值零偏移）。
 */
.vault-toolbar-browse {
  /* 预留浏览操作组（纯 icon×4×32 + gap×3）宽，搜框 max-width 不吃掉操作组 */
  --vault-toolbar-browse-actions-reserve: calc(
    (4 * var(--app-icon-button-size, 32px)) + (3 * var(--space-xs))
  );

  display: flex;
  flex-wrap: nowrap;
  flex: 1 1 auto;
  justify-content: flex-end;
  align-items: center;
  gap: var(--space-sm);
  min-width: 0;
  max-width: 100%;
}

.vault-toolbar-browse-actions {
  flex-shrink: 0;

  /* 盖过 AppButtonGroup 默认 min-width:0，避免被搜框挤扁 */
  min-width: max-content;
}

/* 与其它工具栏 icon 同口径：常态无描边，仅 accent 色（批 V5.1） */
.vault-manual-excerpt-btn {
  border-color: transparent;
  color: var(--accent);
}

.vault-manual-excerpt-btn:hover:not(:disabled) {
  color: var(--accent);
  background: color-mix(
    in srgb,
    var(--accent) calc(var(--state-hover-opacity) * 100%),
    transparent
  );
}

/*
 * 查找入口单容器形变：收起=纯 icon（透明边占位防跳位）；展开=加宽 + **外围单层**描边。
 * 双线根因（纠错轮三）：展开瞬间 lead icon 仍带 :focus-visible outline 2px/offset 1px，
 * 叠在容器 border 上 → 展开态一律灭子孙 outline，焦点只加深容器 border-color。
 */
.vault-toolbar-search {
  display: flex;
  flex: 0 0 40px;
  align-items: center;
  box-sizing: border-box;
  width: 40px;
  min-width: 40px;
  max-width: 40px;
  height: 40px;

  /* 单层边框槽：收起透明占位，展开只改 color → 几何零跳 */
  border: 1px solid transparent;
  border-radius: var(--radius);
  outline: none;
  color: var(--accent);
  background: transparent;

  /*
   * layout-transition 白名单：查找入口单容器加宽须真实改 max-width（§6.2.5）；
   * 不可改 scaleX（会压扁输入与清除钮，且收起裁切语义依赖 overflow+max-width）。
   */
  transition:
    max-width var(--motion-duration-panel) var(--motion-easing-standard),
    background-color var(--motion-duration-panel) var(--motion-easing-standard),
    border-color var(--motion-duration-panel) var(--motion-easing-standard);

  /* 收起裁切未显输入；展开无 outline 外溢 */
  overflow: hidden;
  box-shadow: none;
}

.vault-toolbar-search:hover {
  background: color-mix(
    in srgb,
    var(--accent) calc(var(--state-hover-opacity) * 100%),
    transparent
  );
}

.vault-toolbar-search--expanded {
  /*
   * 可收缩：空间不足时搜框让宽，不挤掉右侧操作组。
   * 上限显式预留操作组宽（纠错轮五）。
   */
  flex: 1 1 auto;
  column-gap: 0;
  width: auto;
  min-width: 0;
  max-width: min(16rem, calc(100% - var(--space-sm) - var(--vault-toolbar-browse-actions-reserve)));
  border-color: var(--border-strong);
  outline: none;
  color: var(--on-surface-muted);
  background: var(--surface-card);
  box-shadow: none;
}

.vault-toolbar-search--expanded:hover {
  background: var(--surface-card);
}

/* 焦点：只加深外围同一层 border-color；禁止任何 outline / box-shadow 第二圈 */
.vault-toolbar-search--expanded:focus-within {
  border-color: var(--focus-ring);
  box-shadow: none;
  outline: none;
  outline-offset: 0;
}

/* 展开态灭尽子孙 outline（含 lead icon 残留 :focus-visible 2px/offset 1px） */
.vault-toolbar-search--expanded :is(:focus, :focus-visible, :focus-within) {
  outline: none;
  outline-offset: 0;
  box-shadow: none;
}

.vault-toolbar-search-icon-btn {
  display: inline-flex;
  flex-shrink: 0;
  justify-content: center;
  align-items: center;

  /* 左槽 40：与右清除槽对称 */
  width: 40px;
  height: 40px;
  margin: 0;
  padding: 0;
  border: none;
  border-radius: inherit;

  /* 收起/展开均保持 accent icon；展开壳字色另走 muted（批 V6） */
  color: var(--accent);
  background: transparent;
  cursor: pointer;
}

/* 仅收起可点时画 focus ring；展开态由上方规则灭尽 */
.vault-toolbar-search-icon-btn:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 1px;
}

.vault-toolbar-search--expanded .vault-toolbar-search-icon-btn {
  width: 40px;
  height: 40px;
  margin: 0;
  outline: none;
  outline-offset: 0;
  cursor: default;
}

/*
 * 内层：chrome=borderless 钉死无边框；展开态 padding-inline 两侧同 --space-xs，
 * 文本距左右 40 槽等距，长文本不贴清除 icon。
 */
.vault-toolbar-search-input {
  --app-input-height: 100%;
  --app-input-padding: 0;
  --app-input-radius: 0;
  --app-input-bg: transparent;
  --app-input-bg-hover: transparent;
  --app-input-focus-bg: transparent;

  flex: 1 1 auto;
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  height: 100%;
  margin: 0;
  background: transparent;
  opacity: 0;
  pointer-events: none;
  transition: opacity var(--motion-duration-panel) var(--motion-easing-standard);
}

.vault-toolbar-search--expanded .vault-toolbar-search-input {
  --app-input-padding: 0 var(--space-xs);

  opacity: 1;
  pointer-events: auto;
}

/*
 * 清除钮：右槽 40 与左 search 槽同宽；展开态恒显占位（空→disabled+--disabled-filter）。
 * 折叠态 opacity:0 藏进 40 壳，DOM 不卸；禁止展开态用 opacity 0 / v-if。
 */
.vault-toolbar-search-clear {
  --app-icon-button-size: 40px;

  flex-shrink: 0;
  width: 40px;
  height: 40px;
  margin: 0;
  border: none;
  outline: none;
  box-shadow: none;
  background: transparent;
  opacity: 0;
  pointer-events: none;
  transition: opacity var(--motion-duration-panel) var(--motion-easing-standard);
}

.vault-toolbar-search--expanded .vault-toolbar-search-clear {
  width: 40px;
  height: 40px;
  opacity: 1;
  pointer-events: auto;
}

.vault-toolbar-search-clear:hover,
.vault-toolbar-search-clear:focus-visible,
.vault-toolbar-search--expanded .vault-toolbar-search-clear:hover,
.vault-toolbar-search--expanded .vault-toolbar-search-clear:focus-visible {
  border: none;
  outline: none;
  outline-offset: 0;
  box-shadow: none;
}

/* 浏览组操作：纯 icon；常态无描边，仅 accent 色（与手动录入同口径） */
.vault-import-highlights-btn,
.vault-batch-enter-btn,
.vault-tree-expand-toggle {
  flex-shrink: 0;
  border-color: transparent;
  color: var(--accent);
}

.vault-import-highlights-btn:hover:not(:disabled),
.vault-batch-enter-btn:hover:not(:disabled),
.vault-tree-expand-toggle:hover:not(:disabled) {
  color: var(--accent);
  background: color-mix(
    in srgb,
    var(--accent) calc(var(--state-hover-opacity) * 100%),
    transparent
  );
}

.vault-export-menu-wrap {
  display: inline-flex;
  flex-shrink: 0;
}

/*
 * 导出 menu：iconOnly+outlined 基态已由 AppMenuButton 提供；
 * hover 色锁 accent（与批操作钮同口径）经 --app-menu-icon-only-hover-color。
 */
.vault-export-menu-btn {
  --app-menu-icon-only-hover-color: var(--accent);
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

  position: relative;
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  padding: var(--space-md);
  overflow-y: auto;
  overscroll-behavior: contain;

  /* both-edges：内容盒左右视觉间距相等；条显隐/变宽不改内容位 */
  scrollbar-gutter: stable both-edges;
}

.vault-panel-body--inner-scroll {
  overflow: hidden;

  /* 真滚动在子列表：外层勿再占 gutter，避免右侧重叠预留 */
  scrollbar-gutter: auto;
}

:deep(.vault-batch-select-all-icon--spin) {
  animation: yiveno-spin var(--motion-duration-spin) var(--motion-easing-linear) infinite;
}

@media (prefers-reduced-motion: reduce) {
  :deep(.vault-batch-select-all-icon--spin) {
    animation: none;
  }
}

@media (width <= 640px) {
  .vault-toolbar-search--expanded {
    max-width: min(
      14rem,
      calc(100% - var(--space-sm) - var(--vault-toolbar-browse-actions-reserve))
    );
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

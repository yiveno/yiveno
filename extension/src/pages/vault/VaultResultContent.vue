<script setup lang="ts">
/**
 * 金库结果内容区：按 VaultResultView 渲染平铺 / 树 / 状态面。
 * 不持有 query 与类型筛选；树在有索引时保活（v-show 显隐，不重挂）。
 * 显式 listRefreshing：延迟防闪后叠模糊遮罩 + loading 图标（不用进度条）。
 * ready 切 tab / 默认同视图静默重拉不置本态（见 vault-excerpt-list-loading）。
 */
import { computed, ref, watch, type ComponentPublicInstance } from 'vue'

import { resolveEmptyVaultSyncSurface } from '@/core/identity/empty-vault-sync-surface'
import type { BookmarkVaultIndex } from '@/core/memory/bookmark-vault-index'
import {
  BOOKMARK_VAULT_FOLDER_ROW_HEIGHT,
  BOOKMARK_VAULT_ROW_GAP_PX,
  BOOKMARK_VAULT_ROW_HEIGHT
} from '@/core/memory/bookmark-vault-index'
import { EXCERPT_VAULT_TITLED_ROW_HEIGHT } from '@/core/memory/vault-excerpt-virtual-list'
import { t } from '@/infrastructure/i18n/t'
import AppButton from '@/ui/AppButton.vue'
import AppEmptyState from '@/ui/AppEmptyState.vue'
import AppIconButton from '@/ui/AppIconButton.vue'
import AppLinearProgress from '@/ui/AppLinearProgress.vue'
import AppSpinner from '@/ui/AppSpinner.vue'
import AppSkeleton from '@/ui/AppSkeleton.vue'
import AppIcon from '@/ui/icons/AppIcon.vue'
import BookmarkVaultTree from '@/pages/vault/BookmarkVaultTree.vue'
import ExcerptVaultList from '@/pages/vault/ExcerptVaultList.vue'
import VaultExcerptMediaRepairBar from '@/pages/vault/VaultExcerptMediaRepairBar.vue'
import type { AutoExtractIndexEntry } from '@/pages/vault/vault-auto-extract-index'
import type { MemoryCloudSyncContext } from '@/pages/shared/use-memory-cloud-sync-context'
import type { ExcerptVaultListRow } from '@/pages/vault/vault-excerpt-list-rows'
import {
  isBookmarkTreeHostVisible,
  isBookmarkTreeRowsRevealable,
  shouldKeepBookmarkTreeMounted,
  type VaultResultView
} from '@/pages/vault/vault-result-view'
import type { VaultTreeExpandToggleState } from '@/pages/vault/vault-tree-expand-toggle'

defineOptions({ name: 'VaultResultContent' })

const props = withDefaults(
  defineProps<{
    result: VaultResultView
    /** 书签索引（保活输入；与容器 bookmarkIndex 一致）。 */
    treeKeepaliveIndex: BookmarkVaultIndex | null
    /** 本会话是否进过书签树浏览（保活门闩）。 */
    treeBrowseSessionEntered: boolean
    detailExportMode: boolean
    selectedDetailExportIds:
      | Set<string>
      | {
          has: (id: string) => boolean
          isRowSelected?: (row: { id: string; savedAt?: string }) => boolean
        }
    detailExportSelectionRevision: number
    autoExtractIndex: ReadonlyMap<string, AutoExtractIndexEntry>
    bookmarkSyncReady: boolean
    retryingBookmarkImport: boolean
    loadingMoreExcerpts: boolean
    /** 加载更多失败文案；非空时列表尾部行内重试。 */
    loadingMoreExcerptsError?: string
    /**
     * 混排时 aria 名前置类型标签；三 tab 卡片几何一致，类型靠 paint。
     */
    announceItemType?: boolean
    /** 平铺列表 aria-label（随当前 Tab：全部/摘录/书签）。 */
    listAriaLabel?: string
    /**
     * 搜索高亮词项（与 keyword-conformance 入选同一口径）。
     * 空数组 / 未传 → 卡片不高亮。
     */
    highlightTerms?: readonly string[]
    /** 条目云同步水位 + runtime（摘录卡 footer）；null=未知不渲染。 */
    cloudSyncContext?: MemoryCloudSyncContext | null
    /** 当前库 ownerId（书签 og 预览）。 */
    memoryOwnerId?: string | null
    /** 划重点 Tab 空态「导入划重点」按钮。 */
    showImportHighlightsCta?: boolean
    /** 列表上下文键（tab / query 变化时中止置底续载）。 */
    listResetKey?: string
    /** 复用既有分页通道的异步续页回调（供置底循环加载）。 */
    loadMorePage?: (() => Promise<void> | void) | undefined
    /** 尾部窗口上方虚拟占位条数。 */
    topPlaceholderCount?: number
    /** 窗口上方是否仍有未加载的前置页。 */
    hasPrevExcerpts?: boolean
    /** 向上接续请求中。 */
    loadingPrevExcerpts?: boolean
    /** 向上接续失败文案。 */
    loadingPrevExcerptsError?: string
    /** 尾部直达回调（置底单次直达全集尾页）。 */
    jumpToTailPage?: (() => Promise<void> | void) | undefined
    /** 头部直达回调（尾部窗口点置顶回首屏）。 */
    jumpToHeadPage?: (() => Promise<void> | void) | undefined
  }>(),
  {
    listAriaLabel: '',
    highlightTerms: () => [],
    loadingMoreExcerptsError: '',
    cloudSyncContext: null,
    memoryOwnerId: null,
    showImportHighlightsCta: false,
    listResetKey: '',
    loadMorePage: undefined,
    topPlaceholderCount: 0,
    hasPrevExcerpts: false,
    loadingPrevExcerpts: false,
    loadingPrevExcerptsError: '',
    jumpToTailPage: undefined,
    jumpToHeadPage: undefined
  }
)

const emit = defineEmits<{
  retry: []
  retryBookmarkImport: []
  /** 空库云拉回失败：重试 SET_SYNC_ENABLED(true) */
  retryCloudPull: []
  loadMore: []
  loadPrev: []
  activate: [event: MouseEvent | KeyboardEvent, row: ExcerptVaultListRow]
  requestDelete: [row: ExcerptVaultListRow]
  openBookmark: [
    payload: {
      url: string
      navigate: boolean
      memoryItemId?: string
    }
  ]
  toggleDetailExportSelection: [id: string]
  visibleRowCountChange: [count: number]
  expandToggleStateChange: [state: VaultTreeExpandToggleState]
  openImportHighlights: []
}>()

type BookmarkVaultTreeExposed = {
  applyExpandToggle: () => void
}

const bookmarkTreeRef = ref<(ComponentPublicInstance & BookmarkVaultTreeExposed) | null>(null)

const emptyDescriptionText = computed(() => {
  const result = props.result
  if (result.kind === 'tree' || result.kind === 'flat') {
    return result.emptyBody.trim()
  }
  return ''
})

/** 书签 tab 空态标记（平铺 data-testid；开关已迁顶栏胶囊）。 */
const emptyReserveBookmarkActionSlot = computed(() => {
  const result = props.result
  if (result.kind === 'tree' || result.kind === 'flat') {
    return result.emptyReserveBookmarkActionSlot
  }
  return false
})

/** 平铺 / 树空库是否处于「无条目」面（搜索无结果不算）。 */
const vaultSurfaceEmpty = computed(() => {
  const result = props.result
  if (result.kind === 'flat') {
    return !result.showSearchNoResults && result.rows.length === 0
  }
  if (result.kind === 'tree') {
    return result.importSurface.type === 'empty'
  }
  return false
})

/** 本会话曾见非空 → 删空后不走云拉回分流。 */
const sessionSawNonEmpty = ref(false)
watch(
  vaultSurfaceEmpty,
  empty => {
    if (!empty) {
      sessionSawNonEmpty.value = true
    }
  },
  { immediate: true }
)

/** 空库云同步分流：仅冷启动空库；拉取中 / 失败（runtime 实证）优先于默认空库文案。 */
const emptyVaultCloudSurface = computed(() => {
  const ctx = props.cloudSyncContext
  return resolveEmptyVaultSyncSurface({
    vaultEmpty: vaultSurfaceEmpty.value,
    runtimeKnown: ctx != null,
    runtime: ctx?.syncRuntime ?? null,
    nowMs: Date.now(),
    allowCloudSyncSurface: !sessionSawNonEmpty.value
  })
})

const emptyVaultCloudCopy = computed(() => {
  const surface = emptyVaultCloudSurface.value
  if (surface.kind === 'pulling') {
    const progress = surface.progress
    return {
      title: t('empty_vault_cloud_pulling_title'),
      body:
        progress.mode === 'counted'
          ? t('empty_vault_cloud_pulling_counts', [
              String(progress.processed),
              String(progress.total)
            ])
          : t('empty_vault_cloud_pulling_body'),
      showProgressBar: progress.mode === 'counted',
      progressRatio: progress.mode === 'counted' ? progress.ratio : null,
      showSpinner: progress.mode !== 'counted',
      showRetry: false
    }
  }
  if (surface.kind === 'failed') {
    return {
      title: t('empty_vault_cloud_failed_title'),
      body: t('empty_vault_cloud_failed_body'),
      showProgressBar: false,
      progressRatio: null as number | null,
      showSpinner: false,
      showRetry: true
    }
  }
  return null
})

/** 顶栏展开/收起单 icon：转发给保活树（不改选中与焦点）。 */
function applyTreeExpandToggle(): void {
  bookmarkTreeRef.value?.applyExpandToggle()
}

defineExpose({
  applyTreeExpandToggle
})

/** 首屏加载骨架卡片条数（约一屏）。 */
const VAULT_LOADING_SKELETON_COUNT = 6

const keepTreeMounted = computed(() =>
  shouldKeepBookmarkTreeMounted(props.treeKeepaliveIndex, props.treeBrowseSessionEntered)
)
const treeHostVisible = computed(() => isBookmarkTreeHostVisible(props.result))
/** 横幅已落定才揭示树行（unknown→none 同帧收敛，避免树上跳）。 */
const treeRowsRevealable = computed(() => isBookmarkTreeRowsRevealable(props.result))

const treeSyncReady = computed(() => {
  if (props.result.kind === 'tree') {
    return props.result.syncReady
  }
  return props.bookmarkSyncReady
})

/** 显式刷新中：遮罩显现延迟由 CSS animation-delay 承担。 */
const showListRefreshing = computed(() => {
  const result = props.result
  return (result.kind === 'flat' || result.kind === 'tree') && result.listRefreshing
})

const skeletonRowIndexes = Array.from({ length: VAULT_LOADING_SKELETON_COUNT }, (_, i) => i)

/** 树骨架行：文件夹 stride=行高+间距；隔行掺书签卡几何（与真树混排同节奏）。 */
function treeSkeletonRowKind(index: number): 'folder' | 'bookmark' {
  return index % 3 === 2 ? 'bookmark' : 'folder'
}

const treeFolderSkeletonHeightPx = BOOKMARK_VAULT_FOLDER_ROW_HEIGHT + BOOKMARK_VAULT_ROW_GAP_PX
const treeBookmarkSkeletonHeightPx = BOOKMARK_VAULT_ROW_HEIGHT + BOOKMARK_VAULT_ROW_GAP_PX
/** 平铺骨架：对齐摘录双行内容高，禁 loading→ready 因 --titled 撑高下推 */
const flatSkeletonCardHeightPx = EXCERPT_VAULT_TITLED_ROW_HEIGHT

/** 平铺骨架多行错落宽度预设（确定性循环，镜像首行长、尾行短的自然段落节奏）。 */
const FLAT_SKELETON_LINE_PRESETS = [
  { line1: '92%', line2: '62%', origin: '26%' },
  { line1: '86%', line2: '54%', origin: '22%' },
  { line1: '95%', line2: '70%', origin: '30%' }
] as const

function flatSkeletonPreset(index: number): (typeof FLAT_SKELETON_LINE_PRESETS)[number] {
  return FLAT_SKELETON_LINE_PRESETS[index % FLAT_SKELETON_LINE_PRESETS.length]!
}
</script>

<template>
  <div class="vault-result-content">
    <p v-if="showListRefreshing" class="ui-visually-hidden vault-visually-hidden" role="status">
      {{ t('vault_loading') }}
    </p>

    <template v-if="result.kind === 'loading'">
      <p class="ui-visually-hidden vault-visually-hidden" role="status">{{ t('vault_loading') }}</p>
      <!-- V2：树骨架 stride=真实行高+间距；平铺卡对齐摘录双行 90（禁 71→90 CLS） -->
      <ul
        v-if="result.listShape === 'tree'"
        class="vault-skeleton-list vault-skeleton-list--tree"
        aria-hidden="true"
      >
        <li
          v-for="index in skeletonRowIndexes"
          :key="`tree-skel-${index}`"
          :class="
            treeSkeletonRowKind(index) === 'bookmark'
              ? 'vault-skeleton-tree-bookmark-row'
              : 'vault-skeleton-folder-row'
          "
          :style="{
            height: `${
              treeSkeletonRowKind(index) === 'bookmark'
                ? treeBookmarkSkeletonHeightPx
                : treeFolderSkeletonHeightPx
            }px`
          }"
        >
          <div
            v-if="treeSkeletonRowKind(index) === 'bookmark'"
            class="vault-skeleton-card vault-skeleton-card--tree"
          >
            <AppSkeleton width="96px" height="100%" radius="var(--radius-sm)" />
            <div class="vault-skeleton-card__body">
              <div class="vault-skeleton-card__main">
                <AppSkeleton width="78%" height="14px" />
              </div>
              <div class="vault-skeleton-card__footer">
                <div class="vault-skeleton-card__origin">
                  <AppSkeleton width="14px" height="14px" radius="var(--radius-xs)" />
                  <AppSkeleton width="36%" height="12px" />
                </div>
                <AppSkeleton width="48px" height="12px" />
              </div>
            </div>
          </div>
          <template v-else>
            <AppSkeleton width="14px" height="14px" radius="var(--radius-xs)" />
            <AppSkeleton width="48%" height="12px" />
          </template>
        </li>
      </ul>
      <ul v-else class="vault-skeleton-list" aria-hidden="true">
        <li
          v-for="index in skeletonRowIndexes"
          :key="index"
          class="vault-skeleton-card vault-skeleton-card--flat-titled"
          :style="{ height: `${flatSkeletonCardHeightPx}px` }"
        >
          <div class="vault-skeleton-card__main vault-skeleton-card__main--titled">
            <AppSkeleton :width="flatSkeletonPreset(index).line1" height="14px" />
            <AppSkeleton :width="flatSkeletonPreset(index).line2" height="14px" />
          </div>
          <div class="vault-skeleton-card__footer">
            <div class="vault-skeleton-card__origin">
              <AppSkeleton width="14px" height="14px" radius="var(--radius-xs)" />
              <AppSkeleton :width="flatSkeletonPreset(index).origin" height="12px" />
            </div>
            <AppSkeleton width="56px" height="12px" />
          </div>
        </li>
      </ul>
    </template>

    <div v-else-if="result.kind === 'error'" class="vault-error-block" role="alert">
      <p class="vault-error">{{ result.message }}</p>
      <AppButton
        type="button"
        variant="outlined"
        :title="t('vault_retry')"
        :aria-label="t('vault_retry')"
        @click="emit('retry')"
      >
        <AppIcon name="refresh" size="18px" />
        <span>{{ t('vault_retry') }}</span>
      </AppButton>
    </div>

    <template v-else-if="result.kind === 'tree'">
      <!-- 导入中：树骨架（与 loading 树骨架同几何；完成后原地填树零跳） -->
      <template v-if="result.importSurface.type === 'waiting'">
        <p class="ui-visually-hidden vault-visually-hidden" role="status">
          {{ t('vault_bookmark_importing_title') }}
        </p>
        <ul
          class="vault-skeleton-list vault-skeleton-list--tree"
          data-testid="vault-bookmark-import-skeleton"
          aria-hidden="true"
        >
          <li
            v-for="index in skeletonRowIndexes"
            :key="`import-skel-${index}`"
            :class="
              treeSkeletonRowKind(index) === 'bookmark'
                ? 'vault-skeleton-tree-bookmark-row'
                : 'vault-skeleton-folder-row'
            "
            :style="{
              height: `${
                treeSkeletonRowKind(index) === 'bookmark'
                  ? treeBookmarkSkeletonHeightPx
                  : treeFolderSkeletonHeightPx
              }px`
            }"
          >
            <div
              v-if="treeSkeletonRowKind(index) === 'bookmark'"
              class="vault-skeleton-card vault-skeleton-card--tree"
            >
              <AppSkeleton width="96px" height="100%" radius="var(--radius-sm)" />
              <div class="vault-skeleton-card__body">
                <div class="vault-skeleton-card__main">
                  <AppSkeleton width="78%" height="14px" />
                </div>
                <div class="vault-skeleton-card__footer">
                  <div class="vault-skeleton-card__origin">
                    <AppSkeleton width="14px" height="14px" radius="var(--radius-xs)" />
                    <AppSkeleton width="36%" height="12px" />
                  </div>
                  <AppSkeleton width="48px" height="12px" />
                </div>
              </div>
            </div>
            <template v-else>
              <AppSkeleton width="14px" height="14px" radius="var(--radius-xs)" />
              <AppSkeleton width="48%" height="12px" />
            </template>
          </li>
        </ul>
      </template>
      <div
        v-else-if="result.importSurface.type === 'failed_empty'"
        class="vault-empty"
        role="alert"
        data-testid="vault-bookmark-import-failed"
      >
        <p class="vault-empty-title">{{ t('vault_bookmark_import_failed_title') }}</p>
        <p class="vault-empty-copy ui-muted-meta">{{ result.importSurface.reason }}</p>
        <AppButton
          type="button"
          variant="outlined"
          :disabled="retryingBookmarkImport"
          :aria-busy="retryingBookmarkImport ? 'true' : undefined"
          :title="
            retryingBookmarkImport
              ? t('vault_bookmark_import_progress_indeterminate')
              : t('vault_bookmark_import_retry')
          "
          :aria-label="
            retryingBookmarkImport
              ? t('vault_bookmark_import_progress_indeterminate')
              : t('vault_bookmark_import_retry')
          "
          @click="emit('retryBookmarkImport')"
        >
          <AppIcon name="refresh" size="18px" />
          <span>{{
            retryingBookmarkImport
              ? t('vault_bookmark_import_progress_indeterminate')
              : t('vault_bookmark_import_retry')
          }}</span>
        </AppButton>
      </div>
      <AppEmptyState
        v-else-if="result.importSurface.type === 'empty' && emptyVaultCloudCopy"
        icon="inbox"
        :title="emptyVaultCloudCopy.title"
      >
        <template #description>
          <div class="vault-empty-cloud-sync">
            <p class="vault-empty-copy ui-muted-meta">{{ emptyVaultCloudCopy.body }}</p>
            <AppLinearProgress
              v-if="
                emptyVaultCloudCopy.showProgressBar && emptyVaultCloudCopy.progressRatio !== null
              "
              class="vault-import-bar"
              :value="emptyVaultCloudCopy.progressRatio"
              :sheen="true"
              :aria-label="emptyVaultCloudCopy.title"
            />
            <AppSpinner
              v-else-if="emptyVaultCloudCopy.showSpinner"
              class="vault-import-spinner"
              size="var(--text-title)"
              :aria-label="emptyVaultCloudCopy.title"
            />
          </div>
        </template>
        <template v-if="emptyVaultCloudCopy.showRetry" #action>
          <AppButton
            type="button"
            variant="outlined"
            :title="t('action_retry')"
            :aria-label="t('action_retry')"
            @click="emit('retryCloudPull')"
          >
            <AppIcon name="refresh" size="18px" />
            <span>{{ t('action_retry') }}</span>
          </AppButton>
        </template>
      </AppEmptyState>
      <AppEmptyState
        v-else-if="result.importSurface.type === 'empty'"
        icon="inbox"
        :title="result.emptyTitle"
        data-testid="vault-bookmark-empty"
        v-bind="emptyDescriptionText ? { description: emptyDescriptionText } : {}"
      />
    </template>

    <template v-else-if="result.kind === 'flat'">
      <!-- 存量媒体修复：平铺摘录区；定高由组件内槽位保证 -->
      <VaultExcerptMediaRepairBar />
      <AppEmptyState
        v-if="result.showSearchNoResults"
        icon="search_x"
        :title="t('vault_search_no_results_title')"
        :description="t('vault_search_no_results_body')"
      />
      <AppEmptyState
        v-else-if="result.rows.length === 0 && emptyVaultCloudCopy"
        icon="inbox"
        :title="emptyVaultCloudCopy.title"
      >
        <template #description>
          <div class="vault-empty-cloud-sync">
            <p class="vault-empty-copy ui-muted-meta">{{ emptyVaultCloudCopy.body }}</p>
            <AppLinearProgress
              v-if="
                emptyVaultCloudCopy.showProgressBar && emptyVaultCloudCopy.progressRatio !== null
              "
              class="vault-import-bar"
              :value="emptyVaultCloudCopy.progressRatio"
              :sheen="true"
              :aria-label="emptyVaultCloudCopy.title"
            />
            <AppSpinner
              v-else-if="emptyVaultCloudCopy.showSpinner"
              class="vault-import-spinner"
              size="var(--text-title)"
              :aria-label="emptyVaultCloudCopy.title"
            />
          </div>
        </template>
        <template v-if="emptyVaultCloudCopy.showRetry" #action>
          <AppButton
            type="button"
            variant="outlined"
            :title="t('action_retry')"
            :aria-label="t('action_retry')"
            @click="emit('retryCloudPull')"
          >
            <AppIcon name="refresh" size="18px" />
            <span>{{ t('action_retry') }}</span>
          </AppButton>
        </template>
      </AppEmptyState>
      <AppEmptyState
        v-else-if="result.rows.length === 0"
        icon="inbox"
        :title="result.emptyTitle"
        :data-testid="emptyReserveBookmarkActionSlot ? 'vault-bookmark-empty' : undefined"
        v-bind="emptyDescriptionText ? { description: emptyDescriptionText } : {}"
      >
        <template v-if="showImportHighlightsCta" #action>
          <AppButton type="button" variant="outlined" @click="emit('openImportHighlights')">
            {{ t('import_open_aria') }}
          </AppButton>
        </template>
      </AppEmptyState>
      <div v-else class="vault-list-scroll-host">
        <ExcerptVaultList
          :rows="result.rows"
          :detail-export-mode="detailExportMode"
          :selected-detail-export-ids="selectedDetailExportIds"
          :detail-export-selection-revision="detailExportSelectionRevision"
          :auto-extract-index="autoExtractIndex"
          :has-more="result.hasMore"
          :loading-more="loadingMoreExcerpts"
          :loading-more-error="loadingMoreExcerptsError"
          :show-end-note="result.showEndNote"
          :announce-item-type="announceItemType === true"
          :list-aria-label="listAriaLabel"
          :highlight-terms="highlightTerms"
          :cloud-sync-context="cloudSyncContext"
          :memory-owner-id="memoryOwnerId"
          :total-count="result.total"
          :list-reset-key="listResetKey"
          :load-more-page="loadMorePage"
          :top-placeholder-count="topPlaceholderCount"
          :has-prev="hasPrevExcerpts"
          :loading-prev="loadingPrevExcerpts"
          :loading-prev-error="loadingPrevExcerptsError"
          :jump-to-tail-page="jumpToTailPage"
          :jump-to-head-page="jumpToHeadPage"
          @activate="(event, row) => emit('activate', event, row)"
          @request-delete="row => emit('requestDelete', row)"
          @open-bookmark="payload => emit('openBookmark', payload)"
          @load-more="emit('loadMore')"
          @load-prev="emit('loadPrev')"
        />
      </div>
    </template>

    <!-- 树保活：有索引则挂载；仅 tree content 时显示（切平铺/打字不重挂） -->
    <div
      v-show="treeHostVisible"
      class="vault-bookmark-tree-host"
      data-testid="vault-bookmark-tree-host"
    >
      <!-- DEF-20：unknown/有横幅预留定高；none 收敛 0；树在落定前不揭示 -->
      <div
        v-if="result.kind === 'tree' && result.importSurface.type === 'content'"
        class="vault-import-banner-slot"
        data-testid="vault-import-banner-slot"
        :data-banner-kind="result.importSurface.banner.kind"
      >
        <div
          v-if="result.importSurface.banner.kind === 'progress'"
          class="vault-import-banner"
          role="status"
        >
          <p class="vault-import-detail">{{ result.importSurface.banner.detailLine }}</p>
          <AppLinearProgress
            v-if="result.importSurface.banner.percent !== undefined"
            class="vault-import-bar"
            :value="result.importSurface.banner.percent"
            :sheen="true"
            :aria-label="t('vault_bookmark_import_progress_aria')"
          />
          <AppSpinner
            v-else
            class="vault-import-spinner"
            size="var(--text-title)"
            :aria-label="t('vault_bookmark_import_progress_aria')"
          />
        </div>
        <div
          v-else-if="result.importSurface.banner.kind === 'failed'"
          class="vault-import-banner vault-import-banner--failed"
          role="alert"
        >
          <p class="vault-import-detail">{{ result.importSurface.banner.reason }}</p>
          <AppIconButton
            type="button"
            :disabled="retryingBookmarkImport"
            :title="
              retryingBookmarkImport
                ? t('vault_bookmark_import_progress_indeterminate')
                : t('vault_bookmark_import_retry')
            "
            :aria-label="t('vault_bookmark_import_retry')"
            @click="emit('retryBookmarkImport')"
          >
            <AppIcon name="refresh" size="18px" />
          </AppIconButton>
        </div>
      </div>
      <!-- 书签树只读：永不进编辑勾选；unknown 时 v-show 隐藏保活节点 -->
      <BookmarkVaultTree
        v-if="keepTreeMounted && treeKeepaliveIndex"
        v-show="treeRowsRevealable"
        ref="bookmarkTreeRef"
        :index="treeKeepaliveIndex"
        query=""
        :show-unsynced-flags="treeSyncReady"
        :show-detail-export-selection="false"
        :selected-detail-export-ids="selectedDetailExportIds"
        :detail-export-selection-revision="detailExportSelectionRevision"
        :auto-extract-index="autoExtractIndex"
        :highlight-terms="highlightTerms"
        :memory-owner-id="memoryOwnerId"
        @open-bookmark="payload => emit('openBookmark', payload)"
        @toggle-detail-export-selection="id => emit('toggleDetailExportSelection', id)"
        @visible-row-count-change="count => emit('visibleRowCountChange', count)"
        @expand-toggle-state-change="state => emit('expandToggleStateChange', state)"
      />
    </div>

    <!-- 恒挂载：仅 opacity / pointer-events，零布局占位；延迟期 pointer-events none -->
    <div
      class="vault-refresh-overlay"
      :class="{ 'vault-refresh-overlay--active': showListRefreshing }"
      aria-hidden="true"
    >
      <div class="vault-refresh-spinner">
        <AppIcon name="loader_circle" size="32px" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.vault-result-content {
  position: relative;
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
}

.vault-bookmark-tree-host,
.vault-list-scroll-host {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
}

.vault-skeleton-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);

  /* 与就绪态 .vault-list-scroll-host / 树宿主顶距一致：禁 space-sm 首行跳 */
  margin: 0;
  padding: 0;
  list-style: none;
}

.vault-skeleton-card {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: var(--space-xs);
  box-sizing: border-box;
  padding: var(--space-sm);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  background: var(--surface);
}

.vault-skeleton-card__main {
  display: flex;
  align-items: center;
  gap: var(--space-2xs);
  min-height: calc(var(--text-body) * var(--leading-snug));
}

/* 平铺摘录双行主槽：与 .lib-item-excerpt-stack 两行同高，行间留 --space-xs 呼吸距 */
.vault-skeleton-card__main--titled {
  flex-direction: column;
  justify-content: flex-start;
  align-items: stretch;
  gap: var(--space-xs);
  min-height: calc(var(--text-body) * var(--leading-snug) * 2);
}

.vault-skeleton-card__footer {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: var(--space-sm);
  min-width: 0;
}

.vault-skeleton-card__origin {
  display: flex;
  flex: 1 1 auto;
  align-items: center;
  gap: var(--space-2xs);
  min-width: 0;
}

.vault-skeleton-list--tree {
  /* 步长已含行间距（与 tree-row height=stride + padding-bottom 同几何） */
  gap: 0;
}

.vault-skeleton-folder-row {
  display: flex;
  align-items: center;
  gap: var(--space-2xs);
  box-sizing: border-box;

  /* 与 .tree-row 一致：stride 内含 gap，padding 吃进 height */
  padding: 0 var(--space-xs) var(--space-xs) 0;
}

.vault-skeleton-tree-bookmark-row {
  box-sizing: border-box;
  padding-bottom: var(--space-xs);
}

/* 树内书签卡：镜像 TypeCardBookmarkDocument（左缩略图 + 右标题/页脚），填满卡片净高 96 */
.vault-skeleton-card--tree {
  flex-direction: row;
  align-items: stretch;
  gap: var(--space-sm);
  height: 100%;
}

.vault-skeleton-card__body {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  justify-content: space-between;
  min-width: 0;
}

.vault-refresh-overlay {
  position: absolute;
  inset: 0;
  z-index: calc(var(--z-base) + 2);
  display: flex;
  justify-content: center;
  align-items: center;

  /* 半透明 surface + 模糊：内容仍可见轮廓；默认不拦交互 */
  background: color-mix(in srgb, var(--surface) 62%, transparent);
  opacity: 0;
  pointer-events: none;
  backdrop-filter: blur(6px);
}

/*
 * 延迟 150ms 再淡入（防快刷闪）；animation-delay 期内 fill backwards = 起点态
 * （opacity 0 + pointer-events none）；结束立即摘 class → 瞬时收起。
 */
.vault-refresh-overlay--active {
  animation: vault-refresh-appear var(--motion-duration-fast) var(--motion-easing-standard)
    var(--motion-duration-short) both;
}

@keyframes vault-refresh-appear {
  from {
    opacity: 0;
    pointer-events: none;
  }

  to {
    opacity: 1;
    pointer-events: auto;
  }
}

.vault-refresh-spinner {
  display: flex;
  color: var(--accent);
  animation: yiveno-spin var(--motion-duration-spin) var(--motion-easing-linear) infinite;
}

@media (prefers-reduced-motion: reduce) {
  .vault-refresh-overlay--active {
    opacity: 1;
    pointer-events: auto;
    animation: none;
  }

  .vault-refresh-spinner {
    animation: none;
  }
}

.vault-error {
  margin: 0;
  font-size: var(--text-body);
  line-height: var(--leading-relaxed);
  color: var(--danger);
}

.vault-error-block {
  display: grid;
  gap: var(--space-xs);
  justify-items: start;
}

/* 仅导入等待 / 导入失败专用面（空库与搜索无结果已迁 AppEmptyState） */
.vault-empty {
  display: grid;
  gap: var(--space-xs);
  justify-items: start;
  padding: var(--space-lg) var(--space-xs);
}

.vault-empty-title {
  margin: 0;
  font-size: var(--text-body);
  font-weight: var(--font-weight-semibold);
}

/* DEF-20：none 零高零底距；unknown / progress / failed 预留 detail+bar+底距 */
.vault-import-banner-slot {
  display: grid;
  flex-shrink: 0;
  align-content: start;
  min-height: 0;
  margin-bottom: 0;
}

.vault-import-banner-slot[data-banner-kind='none'] {
  min-height: 0;
  margin-bottom: 0;
}

.vault-import-banner-slot[data-banner-kind='unknown'],
.vault-import-banner-slot[data-banner-kind='progress'],
.vault-import-banner-slot[data-banner-kind='failed'] {
  min-height: calc((var(--text-meta) * var(--leading-snug)) + var(--space-xs) + 8px);
  margin-bottom: var(--space-sm);
}

.vault-import-banner {
  display: grid;
  flex-shrink: 0;
  gap: var(--space-xs);
  justify-items: start;
}

.vault-import-detail {
  margin: 0;
  font-size: var(--text-meta);
  line-height: var(--leading-snug);
  color: var(--on-surface-muted);
}

.vault-import-bar {
  width: 100%;
  max-width: 20rem;
}

.vault-import-spinner {
  min-height: calc(var(--text-title) * var(--leading-snug));
  color: var(--accent);
}
</style>

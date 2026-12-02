<script setup lang="ts">
/**
 * 金库结果内容区：按 VaultResultView 渲染平铺 / 树 / 状态面。
 * 不持有 query 与类型筛选；树在有索引时保活（v-show 显隐，不重挂）。
 */
import { computed } from 'vue'

import type { BookmarkVaultIndex, BookmarkVaultIndexNode } from '@/core/memory/bookmark-vault-index'
import { t } from '@/infrastructure/i18n/t'
import AppButton from '@/infrastructure/ui/AppButton.vue'
import AppIconButton from '@/infrastructure/ui/AppIconButton.vue'
import AppLinearProgress from '@/infrastructure/ui/AppLinearProgress.vue'
import AppIcon from '@/infrastructure/ui/icons/AppIcon.vue'
import BookmarkVaultTree from '@/pages/vault/BookmarkVaultTree.vue'
import ExcerptVaultList from '@/pages/vault/ExcerptVaultList.vue'
import type { AutoExtractIndexEntry } from '@/pages/vault/vault-auto-extract-index'
import type { ExcerptVaultListRow } from '@/pages/vault/vault-excerpt-list-rows'
import {
  isBookmarkTreeHostVisible,
  shouldKeepBookmarkTreeMounted,
  type VaultResultView
} from '@/pages/vault/vault-result-view'

defineOptions({ name: 'VaultResultContent' })

const props = defineProps<{
  result: VaultResultView
  /** 书签索引（保活输入；与容器 bookmarkIndex 一致）。 */
  treeKeepaliveIndex: BookmarkVaultIndex | null
  /** 本会话是否进过书签树浏览（保活门闩）。 */
  treeBrowseSessionEntered: boolean
  detailExportMode: boolean
  selectedDetailExportIds: Set<string>
  detailExportSelectionRevision: number
  deletingId: string | null
  autoExtractIndex: ReadonlyMap<string, AutoExtractIndexEntry>
  bookmarkNodeById: ReadonlyMap<string, BookmarkVaultIndexNode> | null
  bookmarkSyncReady: boolean
  retryingBookmarkImport: boolean
  capNoteLabel: string
  loadingMoreExcerpts: boolean
}>()

const emit = defineEmits<{
  retry: []
  retryBookmarkImport: []
  loadMore: []
  activate: [event: MouseEvent | KeyboardEvent, row: ExcerptVaultListRow]
  editNote: [
    payload: {
      memoryItemId: string
      title: string
      note: string
    }
  ]
  deleteExcerpt: [memoryItemId: string]
  deleteBookmark: [memoryItemId: string]
  openBookmark: [
    payload: {
      url: string
      navigate: boolean
      memoryItemId?: string
    }
  ]
  toggleDetailExportSelection: [id: string]
  visibleRowCountChange: [count: number]
}>()

const keepTreeMounted = computed(() =>
  shouldKeepBookmarkTreeMounted(props.treeKeepaliveIndex, props.treeBrowseSessionEntered)
)
const treeHostVisible = computed(() => isBookmarkTreeHostVisible(props.result))

const treeSyncReady = computed(() => {
  if (props.result.kind === 'tree') {
    return props.result.syncReady
  }
  return props.bookmarkSyncReady
})

const showListRefreshing = computed(() => {
  const result = props.result
  return (result.kind === 'flat' || result.kind === 'tree') && result.listRefreshing
})
</script>

<template>
  <p v-if="showListRefreshing" class="vault-status" role="status">
    {{ t('vault_loading') }}
  </p>

  <p v-if="result.kind === 'loading'" class="vault-status" role="status">
    {{ t('vault_loading') }}
  </p>

  <div v-else-if="result.kind === 'error'" class="vault-error-block" role="alert">
    <p class="vault-error">{{ result.message }}</p>
    <AppIconButton
      type="button"
      :title="t('vault_retry')"
      :aria-label="t('vault_retry')"
      @click="emit('retry')"
    >
      <AppIcon name="refresh" size="22px" />
    </AppIconButton>
  </div>

  <template v-else-if="result.kind === 'tree'">
    <div v-if="result.importSurface.type === 'waiting'" class="vault-empty" role="status">
      <p class="vault-empty-title">{{ t('vault_bookmark_importing_title') }}</p>
      <p class="vault-empty-copy">{{ t('vault_bookmark_importing_body') }}</p>
      <p class="vault-import-detail">{{ result.importSurface.detailLine }}</p>
      <AppLinearProgress
        class="vault-import-bar"
        :value="result.importSurface.percent"
        :aria-label="t('vault_bookmark_import_progress_aria')"
      />
    </div>
    <div v-else-if="result.importSurface.type === 'failed_empty'" class="vault-empty" role="alert">
      <p class="vault-empty-title">{{ t('vault_bookmark_import_failed_title') }}</p>
      <p class="vault-empty-copy">{{ result.importSurface.reason }}</p>
      <AppButton
        type="button"
        variant="tonal"
        :disabled="retryingBookmarkImport"
        @click="emit('retryBookmarkImport')"
      >
        {{
          retryingBookmarkImport
            ? t('vault_bookmark_import_progress_indeterminate')
            : t('vault_bookmark_import_retry')
        }}
      </AppButton>
    </div>
    <div v-else-if="result.importSurface.type === 'empty'" class="vault-empty">
      <p class="vault-empty-title">{{ result.emptyTitle }}</p>
      <p class="vault-empty-copy">{{ result.emptyBody }}</p>
    </div>
  </template>

  <template v-else-if="result.kind === 'flat'">
    <p v-if="result.showCapNote" class="vault-list-cap-note" role="status">
      {{ capNoteLabel }}
    </p>
    <div v-if="result.showSearchNoResults" class="vault-empty" role="status">
      <p class="vault-empty-title">{{ t('vault_search_no_results_title') }}</p>
      <p class="vault-empty-copy">{{ t('vault_search_no_results_body') }}</p>
    </div>
    <div v-else-if="result.rows.length === 0" class="vault-empty">
      <p class="vault-empty-title">{{ result.emptyTitle }}</p>
      <p class="vault-empty-copy">{{ result.emptyBody }}</p>
    </div>
    <div v-else class="vault-list-scroll-host">
      <ExcerptVaultList
        :rows="result.rows"
        :detail-export-mode="detailExportMode"
        :selected-detail-export-ids="selectedDetailExportIds"
        :detail-export-selection-revision="detailExportSelectionRevision"
        :deleting-id="deletingId"
        :auto-extract-index="autoExtractIndex"
        :bookmark-node-by-id="bookmarkNodeById"
        @activate="(event, row) => emit('activate', event, row)"
        @edit-note="payload => emit('editNote', payload)"
        @delete-excerpt="id => emit('deleteExcerpt', id)"
        @delete-bookmark="id => emit('deleteBookmark', id)"
      />
    </div>
    <div v-if="result.showCapNote" class="vault-load-more">
      <AppButton
        type="button"
        variant="tonal"
        :disabled="loadingMoreExcerpts"
        @click="emit('loadMore')"
      >
        {{ loadingMoreExcerpts ? t('vault_loading') : t('vault_load_more') }}
      </AppButton>
    </div>
  </template>

  <!-- 树保活：有索引则挂载；仅 tree content 时显示（切平铺/打字不重挂） -->
  <div
    v-show="treeHostVisible"
    class="vault-bookmark-tree-host"
    data-testid="vault-bookmark-tree-host"
  >
    <template v-if="result.kind === 'tree' && result.importSurface.type === 'content'">
      <div
        v-if="result.importSurface.banner.kind === 'progress'"
        class="vault-import-banner"
        role="status"
      >
        <p class="vault-import-detail">{{ result.importSurface.banner.detailLine }}</p>
        <AppLinearProgress
          class="vault-import-bar"
          :value="result.importSurface.banner.percent"
          :aria-label="t('vault_bookmark_import_progress_aria')"
        />
      </div>
      <div
        v-else-if="result.importSurface.banner.kind === 'failed'"
        class="vault-import-banner vault-import-banner--failed"
        role="alert"
      >
        <p class="vault-import-detail">{{ result.importSurface.banner.reason }}</p>
        <AppButton
          type="button"
          variant="tonal"
          :disabled="retryingBookmarkImport"
          @click="emit('retryBookmarkImport')"
        >
          {{
            retryingBookmarkImport
              ? t('vault_bookmark_import_progress_indeterminate')
              : t('vault_bookmark_import_retry')
          }}
        </AppButton>
      </div>
    </template>
    <BookmarkVaultTree
      v-if="keepTreeMounted && treeKeepaliveIndex"
      :index="treeKeepaliveIndex"
      query=""
      :surface-active="treeHostVisible"
      :show-unsynced-flags="treeSyncReady"
      :show-detail-export-selection="detailExportMode"
      :selected-detail-export-ids="selectedDetailExportIds"
      :detail-export-selection-revision="detailExportSelectionRevision"
      :deleting-id="deletingId"
      :auto-extract-index="autoExtractIndex"
      @edit-note="payload => emit('editNote', payload)"
      @open-bookmark="payload => emit('openBookmark', payload)"
      @toggle-detail-export-selection="id => emit('toggleDetailExportSelection', id)"
      @delete-bookmark="id => emit('deleteBookmark', id)"
      @visible-row-count-change="count => emit('visibleRowCountChange', count)"
    />
  </div>
</template>

<style scoped>
.vault-bookmark-tree-host,
.vault-list-scroll-host {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
}

.vault-list-cap-note {
  flex-shrink: 0;
  margin: 0 0 var(--space-sm);
  font-size: var(--text-meta);
  line-height: var(--leading-snug);
  color: var(--on-surface-muted);
}

.vault-status,
.vault-error {
  margin: 0;
  font-size: var(--text-body);
  line-height: var(--leading-relaxed);
}

.vault-error {
  color: var(--danger);
}

.vault-error-block {
  display: grid;
  gap: var(--space-xs);
  justify-items: start;
}

.vault-empty {
  display: grid;
  gap: var(--space-xs);
  padding: var(--space-lg) var(--space-xs);
}

.vault-empty-title {
  margin: 0;
  font-size: var(--text-body);
  font-weight: var(--font-weight-semibold);
}

.vault-empty-copy {
  margin: 0;
  font-size: var(--text-meta);
  line-height: var(--leading-relaxed);
  color: var(--on-surface-muted);
}

.vault-import-banner {
  display: grid;
  flex-shrink: 0;
  gap: var(--space-xs);
  margin-bottom: var(--space-sm);
  justify-items: start;
}

.vault-load-more {
  display: flex;
  flex-shrink: 0;
  justify-content: center;
  margin-top: var(--space-sm);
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
</style>

<script setup lang="ts">
import { computed } from 'vue'
import AppIconButton from '@/infrastructure/ui/AppIconButton.vue'

import type { BookmarkVaultVisibleRow } from '@/core/memory/bookmark-vault-index'
import { getBookmarkVaultRowStride } from '@/core/memory/bookmark-vault-index'
import { extractDomainFromUrl } from '@/core/memory/payload'
import { formatSavedTitleForUserDisplay } from '@/core/recall/clue-plain-url'
import { formatVaultSavedAt } from '@/infrastructure/i18n/format-vault-saved-at'
import { t } from '@/infrastructure/i18n/t'
import AppVaultItemCard from '@/infrastructure/ui/AppVaultItemCard.vue'
import AppVaultItemFavicon from '@/infrastructure/ui/AppVaultItemFavicon.vue'
import AppIcon from '@/infrastructure/ui/icons/AppIcon.vue'
import { resolveBookmarkActivateAction } from '@/pages/vault/bookmark-vault-activate'
import type { VaultHoverDetailFields } from '@/pages/vault/vault-item-hover-detail'

defineOptions({ name: 'BookmarkVaultTreeRow' })

const props = defineProps<{
  row: BookmarkVaultVisibleRow
  showUnsyncedFlags?: boolean
  detailExportSelected?: boolean
  detailExportSelectionDisabled?: boolean
  /** 为 true 时点书签行切换 detail export 选中 */
  showDetailExportSelection?: boolean
  /** 正在删除的 MemoryItem id（禁用删钮） */
  deletingId?: string | null | undefined
  /** 已提炼摘要详情页 href；有则显示徽标 */
  extractedDetailHref?: string | null | undefined
  /** 悬浮详情字段（仅书签行；文件夹行不传） */
  hoverDetailFields?: VaultHoverDetailFields | null
}>()

const emit = defineEmits<{
  toggleFolder: [chromeId: string, depth: number]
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
  hoverEnter: [
    payload: {
      cardId: string
      anchorEl: HTMLElement
      fields: VaultHoverDetailFields
      point: { x: number; y: number }
    }
  ]
  hoverLeave: [cardId: string]
  hoverFocusIn: [payload: { cardId: string; anchorEl: HTMLElement; fields: VaultHoverDetailFields }]
  hoverFocusOut: [
    payload: { cardId: string; relatedTarget: EventTarget | null; cardRoot: Element | null }
  ]
}>()

/** 行高留给虚拟列表 stride；缩进步长交给 CSS（--vault-tree-indent-step × --tree-depth）。 */
const rowStyle = computed(() => ({
  height: `${getBookmarkVaultRowStride(props.row)}px`,
  '--tree-depth': String(props.row.depth)
}))

/** 悬停完整真相：优先完整 URL（契约）；无 URL 才用标题字面。 */
const bookmarkTooltip = computed(() => {
  if (props.row.kind !== 'bookmark') {
    return ''
  }
  return props.row.url?.trim() || props.row.title.trim()
})

/** 主标题可见面：URL 标题缩短；契约 title/url 不改。 */
const bookmarkTitleDisplay = computed(() => {
  if (props.row.kind !== 'bookmark') {
    return ''
  }
  return formatSavedTitleForUserDisplay(props.row.title, props.row.url)
})

const bookmarkDomain = computed(() => {
  if (props.row.kind !== 'bookmark' || !props.row.url) {
    return ''
  }
  try {
    return extractDomainFromUrl(props.row.url)
  } catch {
    return formatSavedTitleForUserDisplay(props.row.url)
  }
})

function handleToggleFolder() {
  if (props.row.kind !== 'folder') {
    return
  }
  emit('toggleFolder', props.row.chromeId, props.row.depth)
}

function handleEditNote(event: Event) {
  event.preventDefault()
  event.stopPropagation()
  if (props.row.kind !== 'bookmark' || !props.row.memoryItemId) {
    return
  }
  emit('editNote', {
    memoryItemId: props.row.memoryItemId,
    title: props.row.title,
    note: props.row.note ?? ''
  })
}

function openExtractDetail(event: Event): void {
  event.preventDefault()
  event.stopPropagation()
  const href = props.extractedDetailHref
  if (!href) {
    return
  }
  window.open(href, '_blank', 'noopener,noreferrer')
}

function handleDeleteBookmark(event: Event) {
  event.preventDefault()
  event.stopPropagation()
  if (props.row.kind !== 'bookmark' || !props.row.memoryItemId) {
    return
  }
  emit('deleteBookmark', props.row.memoryItemId)
}

function handleBookmarkActivate(event: MouseEvent | KeyboardEvent) {
  if (props.row.kind !== 'bookmark' || !props.row.url) {
    return
  }

  const memoryItemId = props.row.memoryItemId
  const action = resolveBookmarkActivateAction({
    isKeyboard: event instanceof KeyboardEvent,
    hasMemoryItemId: Boolean(memoryItemId),
    exportMode: props.showDetailExportSelection === true
  })

  if (action === 'ignore') {
    event.preventDefault()
    return
  }

  if (action === 'toggle') {
    event.preventDefault()
    if (!memoryItemId || props.detailExportSelectionDisabled === true) {
      return
    }
    emit('toggleDetailExportSelection', memoryItemId)
    return
  }

  event.preventDefault()
  emit('openBookmark', {
    url: props.row.url,
    navigate: true,
    ...(memoryItemId ? { memoryItemId } : {})
  })
}

function hoverCardId(): string {
  return props.row.chromeId
}

function emitHoverEnter(event: PointerEvent): void {
  const fields = props.hoverDetailFields
  const current = event.currentTarget
  if (!fields || !(current instanceof HTMLElement)) {
    return
  }
  emit('hoverEnter', {
    cardId: hoverCardId(),
    anchorEl: current,
    fields,
    point: { x: event.clientX, y: event.clientY }
  })
}

function emitHoverLeave(): void {
  if (!props.hoverDetailFields) {
    return
  }
  emit('hoverLeave', hoverCardId())
}

function emitHoverFocusIn(event: FocusEvent): void {
  const fields = props.hoverDetailFields
  const current = event.currentTarget
  if (!fields || !(current instanceof HTMLElement)) {
    return
  }
  emit('hoverFocusIn', { cardId: hoverCardId(), anchorEl: current, fields })
}

function emitHoverFocusOut(event: FocusEvent): void {
  if (!props.hoverDetailFields) {
    return
  }
  const current = event.currentTarget
  emit('hoverFocusOut', {
    cardId: hoverCardId(),
    relatedTarget: event.relatedTarget,
    cardRoot: current instanceof Element ? current : null
  })
}
</script>

<template>
  <div
    class="tree-row"
    role="listitem"
    :class="row.kind === 'bookmark' ? 'tree-row--bookmark' : 'tree-row--folder'"
    :style="rowStyle"
    @pointerenter="emitHoverEnter"
    @pointerleave="emitHoverLeave"
    @focusin="emitHoverFocusIn"
    @focusout="emitHoverFocusOut"
  >
    <template v-if="row.kind === 'folder'">
      <button
        type="button"
        class="tree-folder"
        :aria-expanded="row.expanded === true"
        @click="handleToggleFolder"
      >
        <span class="tree-chevron" aria-hidden="true">
          <AppIcon :name="row.expanded ? 'expand_more' : 'chevron_right'" size="18px" />
        </span>
        <span class="tree-icon tree-icon--folder" aria-hidden="true">
          <AppIcon :name="row.expanded ? 'folder_open' : 'folder'" size="20px" />
        </span>
        <span class="tree-folder-title">{{ row.title }}</span>
      </button>
    </template>

    <AppVaultItemCard
      v-else
      fill-height
      :href="row.url"
      :link-title="bookmarkTooltip"
      :activate-aria-label="bookmarkTitleDisplay"
      :detail-export-active="showDetailExportSelection === true && Boolean(row.memoryItemId)"
      :detail-export-selected="detailExportSelected === true"
      @activate="handleBookmarkActivate"
    >
      <template v-if="row.url" #leading>
        <AppVaultItemFavicon :page-url="row.url" fallback-icon="bookmark" />
      </template>
      <template #title>
        <span class="lib-item-title-with-flag">
          <span class="lib-item-title lib-item-title--single-line">{{ bookmarkTitleDisplay }}</span>
          <span v-if="showUnsyncedFlags && !row.memoryItemId" class="lib-item-flag">{{
            t('vault_bookmark_unsynced')
          }}</span>
          <button
            v-if="extractedDetailHref"
            type="button"
            class="lib-item-flag lib-item-flag--button"
            :title="t('vault_extracted_badge')"
            :aria-label="t('vault_extracted_badge')"
            @click="openExtractDetail"
          >
            {{ t('vault_extracted_badge') }}
          </button>
        </span>
      </template>
      <template v-if="row.note" #note>
        <p class="lib-item-note">
          <span class="lib-item-note-label">{{ t('detail_note_label') }}</span>
          {{ row.note }}
        </p>
      </template>
      <template v-if="bookmarkDomain" #footer>
        <p class="lib-item-subtitle">{{ bookmarkDomain }}</p>
      </template>
      <template v-if="row.savedAt" #time>
        <p class="lib-item-time">{{ formatVaultSavedAt(row.savedAt) }}</p>
      </template>
      <template v-if="row.memoryItemId" #actions>
        <AppIconButton
          type="button"
          :title="row.note ? t('vault_edit_note_aria') : t('vault_add_note_aria')"
          :aria-label="row.note ? t('vault_edit_note_aria') : t('vault_add_note_aria')"
          @click="handleEditNote"
        >
          <AppIcon name="edit_note" size="20px" />
        </AppIconButton>
        <AppIconButton
          type="button"
          tone="danger"
          :title="t('vault_delete_bookmark_aria')"
          :aria-label="t('vault_delete_bookmark_aria')"
          :disabled="deletingId === row.memoryItemId"
          @click="handleDeleteBookmark"
        >
          <AppIcon name="delete" size="20px" />
        </AppIconButton>
      </template>
    </AppVaultItemCard>
  </div>
</template>

<style scoped>
.tree-row {
  --vault-tree-indent-step: 12px;

  box-sizing: border-box;
  padding-bottom: var(--vault-list-row-gap, var(--space-xs));

  /* 嵌套缩进：展示布局归 CSS；depth 仅作数据注入 */
  padding-left: calc(var(--tree-depth, 0) * var(--vault-tree-indent-step));
  overflow: visible;
  content-visibility: auto;

  /* 无附注卡片 stride = BOOKMARK_VAULT_ROW_HEIGHT + GAP = 93+8 */
  contain-intrinsic-size: auto 101px;
}

.tree-row--folder {
  display: flex;
  align-items: flex-start;
}

.tree-row--bookmark {
  display: block;
}

.tree-folder {
  display: flex;
  align-items: center;
  gap: var(--space-2xs);
  width: 100%;
  height: 100%;
  margin: 0;
  padding: 0 var(--space-xs) 0 0;
  border: none;
  border-radius: var(--radius-sm);
  text-align: left;
  color: var(--on-surface);
  background: transparent;
  cursor: pointer;
  font: inherit;
}

.tree-folder:hover {
  background: var(--surface-chrome);
}

.tree-folder:focus-visible {
  /* 内嵌焦点环：与 AppVaultItemCard 一致，避免被滚动容器裁切 */
  outline: 2px solid transparent; /* forced-colors 兜底 */
  box-shadow: inset 0 0 0 2px var(--focus-ring);
}

.tree-chevron {
  display: inline-flex;
  flex-shrink: 0;
  justify-content: center;
  align-items: center;
  width: 18px;
  height: 18px;
  color: var(--on-surface-muted);
}

.tree-icon {
  display: inline-flex;
  flex-shrink: 0;
  justify-content: center;
  align-items: center;
  width: 20px;
  height: 20px;
  color: var(--accent);
}

.tree-icon--folder {
  color: var(--sage-dark);
}

.tree-folder-title {
  min-width: 0;
  font-size: var(--text-body);
  font-weight: var(--font-weight-semibold);
  line-height: var(--leading-snug);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
</style>

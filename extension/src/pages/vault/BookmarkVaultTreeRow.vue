<script setup lang="ts">
import { computed } from 'vue'

import type { BookmarkVaultVisibleRow } from '@/core/memory/bookmark-vault-index'
import { getBookmarkVaultRowStride } from '@/core/memory/bookmark-vault-index'
import { extractDomainFromUrl } from '@/core/memory/payload'
import { formatSavedTitleForUserDisplay } from '@/core/recall/clue-plain-url'
import { formatVaultSavedAt } from '@/infrastructure/i18n/format-vault-saved-at'
import { t } from '@/infrastructure/i18n/t'
import AppVaultItemCard from '@/ui/AppVaultItemCard.vue'
import AppVaultItemFavicon from '@/ui/AppVaultItemFavicon.vue'
import VaultHighlightText from '@/ui/VaultHighlightText.vue'
import AppIcon from '@/ui/icons/AppIcon.vue'
import { resolveBookmarkActivateAction } from '@/pages/vault/bookmark-vault-activate'
import {
  buildVaultBookmarkDetailHref,
  resolveVaultBookmarkCardActivate
} from '@/pages/vault/vault-bookmark-detail-href'
import { buildVaultCardActivateAriaLabel } from '@/pages/vault/vault-card-activate-aria-label'
import type { VaultHoverDetailFields } from '@/pages/vault/vault-item-hover-detail'

defineOptions({ name: 'BookmarkVaultTreeRow' })

const props = withDefaults(
  defineProps<{
    row: BookmarkVaultVisibleRow
    showUnsyncedFlags?: boolean
    detailExportSelected?: boolean
    detailExportSelectionDisabled?: boolean
    /** 为 true 时点书签行切换 detail export 选中 */
    showDetailExportSelection?: boolean
    /** 已提炼摘要详情页 href；有则显示徽标 */
    extractedDetailHref?: string | null | undefined
    /** 悬浮详情字段（仅书签行；文件夹行不传） */
    hoverDetailFields?: VaultHoverDetailFields | null
    /** 悬浮详情锚定本行：注意力聚焦强调 */
    hoverFocusActive?: boolean
    /** 搜索高亮词项；空则不高亮 */
    highlightTerms?: readonly string[]
    /** 树 roving tabindex：当前焦点行 */
    treeTabIndex?: 0 | -1
  }>(),
  {
    highlightTerms: () => [],
    treeTabIndex: -1
  }
)

const emit = defineEmits<{
  toggleFolder: [chromeId: string, depth: number]
  openBookmark: [
    payload: {
      url: string
      navigate: boolean
      memoryItemId?: string
    }
  ]
  toggleDetailExportSelection: [memoryItemId: string]
  hoverEnter: [
    payload: {
      cardId: string
      anchorEl: HTMLElement
      fields: VaultHoverDetailFields
    }
  ]
  hoverLeave: [cardId: string]
  hoverFocusIn: [payload: { cardId: string; anchorEl: HTMLElement; fields: VaultHoverDetailFields }]
  hoverFocusOut: [
    payload: { cardId: string; relatedTarget: EventTarget | null; cardRoot: Element | null }
  ]
  /** 行获得焦点时上报，供树同步 roving 焦点 id */
  treeFocus: [chromeId: string]
}>()

/** 行高留给虚拟列表 stride；缩进步长交给 CSS（--vault-tree-indent-step × --tree-depth）。 */
const rowStyle = computed(() => ({
  height: `${getBookmarkVaultRowStride(props.row)}px`,
  '--tree-depth': String(props.row.depth)
}))

/** aria-level = 深度 + 1（根为 1）。 */
const treeAriaLevel = computed(() => props.row.depth + 1)

/** 主标题可见面：URL 标题缩短；契约 title/url 不改。完整 URL 归悬浮卡，勿挂原生 title。 */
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

/** 页脚右侧创建/收藏时刻；无 savedAt 或格式化空则不显。 */
const bookmarkSavedAtLabel = computed(() => {
  if (props.row.kind !== 'bookmark' || !props.row.savedAt) {
    return ''
  }
  return formatVaultSavedAt(props.row.savedAt)
})

/** 有域名或时刻即显页脚（与平铺书签同口径）。 */
const showBookmarkFooter = computed(
  () => Boolean(bookmarkDomain.value) || Boolean(bookmarkSavedAtLabel.value)
)

/** 书签卡 aria 与平铺摘录同口径：摘要 + 来源 + 时间 ≤120。 */
const bookmarkActivateAriaLabel = computed(() => {
  if (props.row.kind !== 'bookmark') {
    return ''
  }
  return buildVaultCardActivateAriaLabel({
    summary: bookmarkTitleDisplay.value,
    sourceName: bookmarkDomain.value || null,
    savedAtLabel: bookmarkSavedAtLabel.value || null
  })
})

/** 标题链接 aria：动态含标题。 */
const bookmarkTitleLinkAriaLabel = computed(() => {
  if (props.row.kind !== 'bookmark') {
    return ''
  }
  return t('vault_bookmark_title_open_aria', [bookmarkTitleDisplay.value || props.row.url || ''])
})

function handleToggleFolder() {
  if (props.row.kind !== 'folder') {
    return
  }
  emit('toggleFolder', props.row.chromeId, props.row.depth)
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

/** 标题链点击：只记 openCount，不触发卡主激活（原生 a 开原页）。 */
function handleBookmarkTitleLinkClick(): void {
  if (props.row.kind !== 'bookmark' || !props.row.url) {
    return
  }
  const memoryItemId = props.row.memoryItemId
  if (!memoryItemId) {
    return
  }
  emit('openBookmark', {
    url: props.row.url,
    navigate: false,
    memoryItemId
  })
}

/** 中键（button===1）与 click 同记账；右键不记不拦。 */
function handleBookmarkTitleLinkAuxclick(event: MouseEvent): void {
  if (event.button !== 1) {
    return
  }
  handleBookmarkTitleLinkClick()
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
  const target = resolveVaultBookmarkCardActivate({
    memoryItemId,
    url: props.row.url
  })
  if (target.kind === 'detail') {
    const detailHref = buildVaultBookmarkDetailHref(
      chrome.runtime.getURL('detail.html'),
      target.memoryItemId
    )
    window.open(detailHref, '_blank', 'noopener,noreferrer')
    return
  }
  emit('openBookmark', {
    url: target.url,
    navigate: true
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
    fields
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

function onTreeRowFocus(): void {
  emit('treeFocus', props.row.chromeId)
}

/** 文件夹行：Enter/Space 展开收起（与点击同路径）；方向键由树容器处理。 */
function onFolderKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Enter' && event.key !== ' ') {
    return
  }
  event.preventDefault()
  handleToggleFolder()
}

/** 书签 treeitem：Enter/Space 走主激活（树内主钮 tabindex=-1）。 */
function onBookmarkTreeKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Enter' && event.key !== ' ') {
    return
  }
  event.preventDefault()
  handleBookmarkActivate(event)
}
</script>

<template>
  <div
    class="tree-row"
    role="treeitem"
    :aria-level="treeAriaLevel"
    :aria-expanded="row.kind === 'folder' ? row.expanded === true : undefined"
    :tabindex="treeTabIndex"
    :class="[
      row.kind === 'bookmark' ? 'tree-row--bookmark' : 'tree-row--folder',
      { 'tree-row--hover-active': hoverFocusActive === true }
    ]"
    :style="rowStyle"
    @focus="onTreeRowFocus"
    @pointerenter="emitHoverEnter"
    @pointerleave="emitHoverLeave"
    @focusin="emitHoverFocusIn"
    @focusout="emitHoverFocusOut"
    @keydown="row.kind === 'folder' ? onFolderKeydown($event) : onBookmarkTreeKeydown($event)"
  >
    <template v-if="row.kind === 'folder'">
      <!-- 文件夹：treeitem 自身可聚焦；内层不再用 button，避免嵌套交互 -->
      <div class="tree-folder" @click.stop="handleToggleFolder">
        <span class="tree-chevron" aria-hidden="true">
          <AppIcon
            name="expand_more"
            size="18px"
            class="ui-dual-toggle-chevron tree-chevron"
            :class="{ 'ui-dual-toggle-chevron--expanded': row.expanded }"
          />
        </span>
        <span class="tree-icon tree-icon--folder" aria-hidden="true">
          <AppIcon :name="row.expanded ? 'folder_open' : 'folder'" size="20px" />
        </span>
        <span class="tree-folder-title">{{ row.title }}</span>
      </div>
    </template>

    <AppVaultItemCard
      v-else
      fill-height
      tree-embedded
      item-kind="bookmark"
      :href="row.url"
      :activate-aria-label="bookmarkActivateAriaLabel"
      :detail-export-active="showDetailExportSelection === true && Boolean(row.memoryItemId)"
      :detail-export-selected="detailExportSelected === true"
      :hover-focus-active="hoverFocusActive === true"
      @activate="handleBookmarkActivate"
    >
      <template v-if="row.url" #leading>
        <AppVaultItemFavicon :page-url="row.url" fallback-icon="bookmark" />
      </template>
      <template #title>
        <span class="lib-item-title-with-flag">
          <a
            class="lib-item-title lib-item-title--single-line lib-item-title--link"
            :href="row.url"
            target="_blank"
            rel="noopener noreferrer"
            tabindex="-1"
            :aria-label="bookmarkTitleLinkAriaLabel"
            @click="handleBookmarkTitleLinkClick"
            @auxclick="handleBookmarkTitleLinkAuxclick"
          >
            <VaultHighlightText :text="bookmarkTitleDisplay" :terms="highlightTerms" />
          </a>
          <span v-if="showUnsyncedFlags && !row.memoryItemId" class="lib-item-flag">{{
            t('vault_bookmark_unsynced')
          }}</span>
          <!-- 行尾 meta：有备注时小字，位于操作区之前 -->
          <span v-if="row.note" class="lib-item-note-mark" aria-hidden="true">{{
            t('vault_hover_label_note')
          }}</span>
        </span>
      </template>
      <template v-if="extractedDetailHref" #badge>
        <button
          type="button"
          class="lib-item-flag lib-item-flag--button ui-focus-ring--radius-2px"
          :title="t('vault_extracted_badge')"
          :aria-label="t('vault_extracted_badge')"
          @click="openExtractDetail"
        >
          <AppIcon name="sparkles" size="14px" />
          {{ t('vault_extracted_badge') }}
        </button>
      </template>
      <template v-if="showBookmarkFooter" #footer>
        <div class="lib-item-source-row">
          <span class="lib-item-source-row__origin">
            <p v-if="bookmarkDomain" class="lib-item-subtitle">
              <VaultHighlightText :text="bookmarkDomain" :terms="highlightTerms" />
            </p>
          </span>
          <time
            v-if="bookmarkSavedAtLabel && row.savedAt"
            class="lib-item-saved-at"
            :datetime="row.savedAt"
            >{{ bookmarkSavedAtLabel }}</time
          >
        </div>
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

  /* 统一卡片 stride = BOOKMARK_VAULT_ROW_HEIGHT + GAP = 71+8 */
  contain-intrinsic-size: auto 79px;
}

.tree-row--folder {
  display: flex;
  align-items: flex-start;
}

.tree-row--bookmark {
  display: block;
}

/*
 * 树行获焦时卡片外环（主激活 tabindex=-1，环由行焦点表达）。
 * 保留 :deep：焦点在树行、环在子卡 body；body 的 box-shadow 还承担摘录左轨 paint，
 * 不宜用单一 CSS 变量覆写（会冲类型 paint）。B4 保留项。
 */
.tree-row--bookmark:focus-visible :deep(.app-vault-item-card__body) {
  outline: 2px solid transparent;
  box-shadow: inset 0 0 0 2px var(--focus-ring);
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

.tree-row--folder:focus-visible {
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
  color: var(--accent);
}

/* 仅 icon 本体：收起朝右 / 展开朝下（覆盖全局 0↔180 show-more 约定） */
.tree-chevron.ui-dual-toggle-chevron {
  transform: rotate(-90deg);
}

.tree-chevron.ui-dual-toggle-chevron--expanded {
  transform: rotate(0deg);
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
  color: var(--accent-hover);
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

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import AppButton from '@/infrastructure/ui/AppButton.vue'
import AppButtonGroup from '@/infrastructure/ui/AppButtonGroup.vue'
import AppEmptyState from '@/infrastructure/ui/AppEmptyState.vue'
import AppIconButton from '@/infrastructure/ui/AppIconButton.vue'
import AppConfirmModal from '@/infrastructure/ui/AppConfirmModal.vue'
import AppTextarea from '@/infrastructure/ui/AppTextarea.vue'

import {
  BOOKMARK_NOTE_CLIENT_MAX,
  EXCERPT_NOTE_CLIENT_MAX
} from '@/core/memory/bookmark-note-annotation'
import type {
  BookmarkMemoryItem,
  MemoryItem,
  TextExcerptMemoryItem
} from '@/core/memory/memory-item'
import { resolveTextExcerptSource } from '@/core/memory/text-excerpt-source'
import { getUILanguage, t } from '@/infrastructure/i18n/t'
import { tMemoryError } from '@/infrastructure/i18n/memory-error'
import {
  deleteMemoryItem,
  getMemoryItem,
  listAutoExtractIndex,
  recordMemoryOpen,
  updateMemoryNote
} from '@/infrastructure/messaging/background-client'
import { isOpenableExternalSourceUrl } from '@/infrastructure/browser/active-tab-reader'
import { openExtensionVaultPage } from '@/infrastructure/browser/extension-pages'
import AppPageHeader from '@/infrastructure/ui/AppPageHeader.vue'
import AppToastHost from '@/infrastructure/ui/AppToastHost.vue'
import { useAppToast } from '@/infrastructure/ui/use-app-toast'
import AppIcon from '@/infrastructure/ui/icons/AppIcon.vue'
import { detectMarkdown } from '@/core/excerpt-format/detect-markdown'
import { buildDetailBookmarkOpenTraceLabel } from '@/pages/detail/detail-bookmark-open-trace'
import { readDetailSkeletonKindFromLocation } from '@/pages/detail/detail-skeleton-kind'
import {
  resolveDetailSubtitleKey,
  shouldReserveExtractedBadgeSlot
} from '@/pages/detail/detail-subtitle'
import ExcerptMarkdownView from '@/pages/detail/excerpt-markdown/ExcerptMarkdownView.vue'
import ExcerptPlainView from '@/pages/detail/excerpt-markdown/ExcerptPlainView.vue'
import {
  buildAutoExtractUrlIndex,
  resolveAutoExtractEntryForUrl,
  type AutoExtractIndexEntry
} from '@/pages/vault/vault-auto-extract-index'

defineOptions({ name: 'DetailPage' })

type DetailViewState =
  'loading' | 'ready' | 'not_found' | 'wrong_type' | 'error' | 'missing_id' | 'deleted'

const viewState = ref<DetailViewState>('loading')
/** 首帧骨架壳：仅 URL type，禁猜 IDB（DEF-22） */
const detailSkeletonKind = ref(readDetailSkeletonKindFromLocation())
const errorMessage = ref('')
const item = ref<MemoryItem | null>(null)
const deleting = ref(false)
const deleteConfirmOpen = ref(false)
const deleteConfirmError = ref('')
const vaultOpenError = ref('')

/** 附注编辑（仅 clues.note，不改正文）。书签 5000 / 摘录 500；禁止静默截断。 */
const NOTE_TEXTAREA_ID = 'detail-note-editor'
const noteEditing = ref(false)
const noteSaving = ref(false)
const noteDraft = ref('')
const noteError = ref('')
/** 打开附注编辑前的触发按钮，退出后还原焦点（UIUX-25） */
const noteEditTriggerEl = ref<HTMLElement | null>(null)
const { error: showToastError, success: showToastSuccess } = useAppToast()

const excerpt = computed((): TextExcerptMemoryItem | null => {
  const current = item.value
  return current?.type === 'text_excerpt' ? current : null
})

const bookmark = computed((): BookmarkMemoryItem | null => {
  const current = item.value
  return current?.type === 'bookmark' ? current : null
})

/** 类型分流上限；存量超限时 maxlength 放宽以显示全文，保存仍拒超限。 */
const noteMaxLength = computed(() => {
  const cap = bookmark.value ? BOOKMARK_NOTE_CLIENT_MAX : EXCERPT_NOTE_CLIENT_MAX
  return Math.max(cap, noteDraft.value.length)
})

const noteClientCap = computed(() =>
  bookmark.value ? BOOKMARK_NOTE_CLIENT_MAX : EXCERPT_NOTE_CLIENT_MAX
)

const autoExtractEntry = ref<AutoExtractIndexEntry | null>(null)

const showExtractedBadge = computed(() => {
  const current = excerpt.value
  if (!current || current.payload.origin === 'auto_extract') {
    return false
  }
  const entry = autoExtractEntry.value
  return Boolean(entry && entry.id !== current.id)
})

/** 异步徽章解析前预留槽位，避免插入时顶栏元信息位移 */
const reserveExtractedBadgeSlot = computed(() => {
  const current = excerpt.value
  if (!current) {
    return false
  }
  return shouldReserveExtractedBadgeSlot({
    origin: current.payload.origin,
    sourceUrl: current.payload.sourceUrl
  })
})

/** 附注：摘录与书签共用当前 item 的 clues.note。 */
const noteText = computed(() => item.value?.clues.note?.trim() || '')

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

watch(excerptLooksMarkdown, looks => {
  if (!looks) {
    excerptViewMode.value = 'formatted'
  }
})

async function copySelectedTextOriginal(): Promise<void> {
  const text = excerpt.value?.payload.selectedText
  if (!text) {
    return
  }
  try {
    await navigator.clipboard.writeText(text)
    showToastSuccess(t('detail_copy_original_done'))
  } catch {
    showToastError(t('detail_copy_original_failed'))
  }
}

/** Getting Started 等扩展页出处：可存库，但不展示「打开原文」。 */
const showOpenSource = computed(() => {
  const url = excerpt.value?.payload.sourceUrl
  return Boolean(url && isOpenableExternalSourceUrl(url))
})

/** 详情时间展示口径（摘录 createdAt / 书签收藏时间 / 最近打开共用）。 */
function formatDetailDateTime(raw: string): string {
  const date = new Date(raw)
  if (Number.isNaN(date.getTime())) {
    return raw
  }
  return date.toLocaleString(getUILanguage(), {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  })
}

const createdAtLabel = computed(() => {
  const raw = excerpt.value?.createdAt
  if (!raw) {
    return ''
  }
  return formatDetailDateTime(raw)
})

/** 书签收藏时间：payload.chromeCreatedAt 优先，否则 createdAt。 */
const bookmarkSavedAtLabel = computed(() => {
  const current = bookmark.value
  if (!current) {
    return ''
  }
  const raw = current.payload.chromeCreatedAt?.trim() || current.createdAt
  return formatDetailDateTime(raw)
})

/** 书签行为痕迹：openCount>0 或 lastOpenedAt 才显示。 */
const bookmarkOpenTraceLabel = computed(() => {
  const current = bookmark.value
  if (!current) {
    return null
  }
  return buildDetailBookmarkOpenTraceLabel({
    openCount: current.clues.openCount ?? 0,
    lastOpenedAt: current.clues.lastOpenedAt,
    formatOpenedAt: formatDetailDateTime,
    t
  })
})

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
      // 进书签详情本身不记 openCount；点「打开书签」才记
      viewState.value = 'ready'
      autoExtractEntry.value = null
    } else if (response.item.type === 'text_excerpt') {
      viewState.value = 'ready'
      void refreshDetailAutoExtractBadge(response.item)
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

/** 手动且无来源说明时，元信息显示「手动录入」。 */
const showManualSourceMeta = computed(() => {
  const source = excerptSource.value
  return Boolean(source && source.kind === 'manual' && !source.sourceLabel)
})

/** 页顶副标题：按来源诚实呈现；未就绪不展示固定原页暗示文案 */
const detailSubtitleKey = computed(() =>
  resolveDetailSubtitleKey({
    ready: viewState.value === 'ready',
    kind: excerptSource.value?.kind ?? null,
    hasOpenableSource: showOpenSource.value
  })
)

function openExtractDetail(): void {
  const href = autoExtractEntry.value?.href
  if (!href) {
    return
  }
  window.open(href, '_blank', 'noopener,noreferrer')
}

function openDeleteConfirm() {
  if (deleting.value || !excerpt.value) {
    return
  }
  deleteConfirmError.value = ''
  deleteConfirmOpen.value = true
}

function closeDeleteConfirm() {
  if (deleting.value) {
    return
  }
  deleteConfirmOpen.value = false
  deleteConfirmError.value = ''
}

async function confirmDelete() {
  const current = excerpt.value
  if (!current || deleting.value) {
    return
  }

  deleting.value = true
  deleteConfirmError.value = ''
  errorMessage.value = ''
  try {
    const response = await deleteMemoryItem({ id: current.id })
    if (!response.ok) {
      deleteConfirmError.value = tMemoryError(response.errorCode)
      return
    }
    item.value = null
    viewState.value = 'deleted'
    deleteConfirmOpen.value = false
  } catch {
    deleteConfirmError.value = t('detail_delete_failed')
  } finally {
    deleting.value = false
  }
}

function handleDelete() {
  openDeleteConfirm()
}

function startNoteEdit(event?: Event): void {
  const trigger = event?.currentTarget
  noteEditTriggerEl.value = trigger instanceof HTMLElement ? trigger : null
  noteDraft.value = noteText.value
  noteError.value = ''
  noteEditing.value = true
}

function cancelNoteEdit(): void {
  if (noteSaving.value) {
    return
  }
  noteEditing.value = false
  noteDraft.value = ''
  noteError.value = ''
  const trigger = noteEditTriggerEl.value
  noteEditTriggerEl.value = null
  void nextTick(() => {
    trigger?.focus()
  })
}

function onNoteEditKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape' || !noteEditing.value || noteSaving.value) {
    return
  }
  event.preventDefault()
  cancelNoteEdit()
}

watch(noteEditing, editing => {
  if (editing) {
    document.addEventListener('keydown', onNoteEditKeydown)
    void nextTick(() => {
      document.getElementById(NOTE_TEXTAREA_ID)?.focus()
    })
    return
  }
  document.removeEventListener('keydown', onNoteEditKeydown)
})

onBeforeUnmount(() => {
  document.removeEventListener('keydown', onNoteEditKeydown)
})

async function saveNote(): Promise<void> {
  const current = item.value
  if (!current || noteSaving.value) {
    return
  }

  noteSaving.value = true
  noteError.value = ''
  try {
    const note = noteDraft.value.trim()
    // 禁止静默截断：超类型上限直接明示
    if (note.length > noteClientCap.value) {
      noteError.value = tMemoryError('MEMORY_NOTE_TOO_LONG')
      return
    }
    const response = await updateMemoryNote({ id: current.id, note })
    if (!response.ok || !('item' in response)) {
      noteError.value = response.ok
        ? t('detail_note_save_failed')
        : tMemoryError(response.errorCode)
      return
    }
    item.value = response.item
    noteEditing.value = false
    noteDraft.value = ''
    const trigger = noteEditTriggerEl.value
    noteEditTriggerEl.value = null
    void nextTick(() => {
      trigger?.focus()
    })
  } catch {
    noteError.value = t('detail_note_save_failed')
  } finally {
    noteSaving.value = false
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
</script>

<template>
  <AppToastHost />
  <main class="detail-shell">
    <!-- 顶栏与金库/设置同宽外层；阅读栏另居中，切页 Logo/右上图标零横跳 -->
    <header class="detail-chrome-header">
      <AppPageHeader class="detail-header-top" @navigate-error="showToastError" />
    </header>

    <div class="detail-reading">
      <header class="detail-header">
        <!-- 轻量返回金库：常驻路径（异常态另有 Open vault CTA） -->
        <AppButton
          type="button"
          variant="text"
          class="detail-back"
          data-testid="detail-back-to-vault"
          :title="t('detail_back_to_vault')"
          :aria-label="t('detail_back_to_vault')"
          @click="handleOpenVault"
        >
          <AppIcon name="arrow_left" size="18px" />
          {{ t('detail_back_to_vault') }}
        </AppButton>
        <h1 class="detail-title">{{ t('detail_title') }}</h1>
        <!-- D1：副标题定高槽，异步到达只填充、不增高推挤正文 -->
        <p
          class="detail-subtitle detail-subtitle--slot"
          :data-ready="detailSubtitleKey ? 'true' : 'false'"
        >
          <span v-if="detailSubtitleKey">{{ t(detailSubtitleKey) }}</span>
        </p>
        <!-- 仅 ready 态在页头报错；异常空态各自槽位已有 vaultOpenError -->
        <p v-if="vaultOpenError && viewState === 'ready'" class="detail-action-error" role="alert">
          {{ vaultOpenError }}
        </p>
      </header>

      <template v-if="viewState === 'loading'">
        <p class="detail-visually-hidden" role="status">{{ t('detail_loading') }}</p>
        <!-- DEF-22：type=bookmark 不挂摘录工具栏/正文；骨架镜像书签 ready 几何 -->
        <article
          v-if="detailSkeletonKind === 'bookmark'"
          class="detail-article detail-pending detail-pending--bookmark"
          aria-hidden="true"
        >
          <!-- DEF-23：loading 镜像 ready——标题单行 + 元信息第二行 -->
          <div class="detail-meta-stack">
            <div class="detail-page-row">
              <span class="detail-value-slot detail-value-slot--page" />
            </div>
            <div class="detail-meta">
              <span class="detail-type">{{ t('type_label_bookmark') }}</span>
              <span class="detail-value-slot detail-value-slot--domain" />
              <span class="detail-value-slot detail-value-slot--time" />
            </div>
          </div>

          <p class="detail-bookmark-index-only">{{ t('detail_bookmark_index_only') }}</p>

          <section class="detail-note" :aria-label="t('detail_note_label')">
            <div class="detail-note-head">
              <h2 class="detail-note-label">{{ t('detail_note_label') }}</h2>
              <AppIconButton
                type="button"
                disabled
                :title="t('detail_note_add_aria')"
                :aria-label="t('detail_note_add_aria')"
              >
                <AppIcon name="edit_note" size="20px" />
              </AppIconButton>
            </div>
            <div class="detail-value-slot detail-value-slot--note" />
          </section>

          <div class="detail-actions">
            <div class="detail-actions-primary">
              <AppButton type="button" variant="filled" disabled>
                <AppIcon name="open_in_new" size="18px" />
                {{ t('detail_open_bookmark') }}
              </AppButton>
            </div>
          </div>
        </article>
        <article v-else class="detail-article detail-pending" aria-hidden="true">
          <!-- DEF-23：loading 镜像 ready——pageTitle 单行 + 元信息第二行 -->
          <div class="detail-meta-stack">
            <div class="detail-page-row">
              <span class="detail-value-slot detail-value-slot--page" />
            </div>
            <div class="detail-meta">
              <span class="detail-type">{{ t('detail_type_excerpt') }}</span>
              <span class="detail-value-slot detail-value-slot--extract" />
              <span class="detail-value-slot detail-value-slot--domain" />
              <span class="detail-value-slot detail-value-slot--time" />
            </div>
          </div>

          <!-- loading 壳镜像 ready 工具条行（模式组 + 复制），禁 ready 增行推挤正文 -->
          <div class="detail-excerpt-toolbar">
            <div
              class="detail-excerpt-mode"
              role="group"
              :aria-label="t('detail_excerpt_view_mode_aria')"
            >
              <button type="button" class="detail-excerpt-mode__btn" disabled aria-pressed="true">
                {{ t('detail_excerpt_view_formatted') }}
              </button>
              <button type="button" class="detail-excerpt-mode__btn" disabled>
                {{ t('detail_excerpt_view_original') }}
              </button>
            </div>
            <AppButton type="button" variant="outlined" disabled>
              {{ t('detail_copy_original') }}
            </AppButton>
          </div>

          <div class="detail-excerpt-body">
            <div class="detail-value-slot detail-value-slot--body" />
          </div>

          <section class="detail-note" :aria-label="t('detail_note_label')">
            <div class="detail-note-head">
              <h2 class="detail-note-label">{{ t('detail_note_label') }}</h2>
              <!-- DEF-21：与 ready 同几何禁用编辑钮，禁标题行 +22px 跳 -->
              <AppIconButton
                type="button"
                disabled
                :title="t('detail_note_add_aria')"
                :aria-label="t('detail_note_add_aria')"
              >
                <AppIcon name="edit_note" size="20px" />
              </AppIconButton>
            </div>
            <div class="detail-value-slot detail-value-slot--note" />
          </section>

          <div class="detail-actions">
            <div class="detail-actions-primary">
              <AppButton type="button" variant="filled" disabled>
                <AppIcon name="open_in_new" size="18px" />
                {{ t('detail_open_source') }}
              </AppButton>
            </div>
            <AppIconButton
              type="button"
              class="detail-delete"
              tone="danger"
              disabled
              :title="t('detail_delete')"
              :aria-label="t('detail_delete')"
            >
              <AppIcon name="delete" size="20px" />
            </AppIconButton>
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
              data-testid="detail-not-found-retry"
              :title="t('detail_retry')"
              variant="outlined"
              @click="loadDetail"
            >
              <AppIcon name="refresh" size="18px" />
              {{ t('detail_retry') }}
            </AppButton>
            <AppButton
              type="button"
              data-testid="detail-not-found-open-vault"
              :title="t('detail_open_vault')"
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
        v-else-if="viewState === 'deleted'"
        icon="inbox"
        :title="t('detail_deleted_title')"
        :description="t('detail_deleted_body')"
      >
        <template #action>
          <AppButton
            type="button"
            :title="t('detail_open_vault')"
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
        v-else-if="viewState === 'error'"
        icon="circle_alert"
        role="alert"
        :title="t('detail_error_title')"
        :description="errorMessage"
      >
        <template #action>
          <AppButton
            type="button"
            data-testid="detail-error-retry"
            :title="t('detail_retry')"
            variant="outlined"
            @click="loadDetail"
          >
            <AppIcon name="refresh" size="18px" />
            {{ t('detail_retry') }}
          </AppButton>
        </template>
      </AppEmptyState>

      <AppEmptyState
        v-else-if="viewState === 'wrong_type' && item"
        icon="circle_alert"
        :title="t('detail_wrong_type_title')"
        :description="t('detail_wrong_type_body')"
      />

      <article v-else-if="viewState === 'ready' && bookmark" class="detail-article">
        <div class="detail-meta-stack">
          <div class="detail-page-row">
            <span class="detail-page" :title="bookmark.payload.title.trim() || undefined">
              {{ bookmark.payload.title.trim() || '\u00a0' }}
            </span>
          </div>
          <div class="detail-meta">
            <span class="detail-type">{{ t('type_label_bookmark') }}</span>
            <span v-if="bookmark.payload.domain" class="detail-domain">{{
              bookmark.payload.domain
            }}</span>
            <span v-if="bookmarkSavedAtLabel" class="detail-time">{{ bookmarkSavedAtLabel }}</span>
            <span
              v-if="bookmarkOpenTraceLabel"
              class="detail-bookmark-open-trace"
              :title="bookmarkOpenTraceLabel"
              >{{ bookmarkOpenTraceLabel }}</span
            >
          </div>
        </div>

        <p class="detail-bookmark-index-only">{{ t('detail_bookmark_index_only') }}</p>

        <section class="detail-note" :aria-label="t('detail_note_label')">
          <div class="detail-note-head">
            <h2 class="detail-note-label">{{ t('detail_note_label') }}</h2>
            <AppIconButton
              v-if="!noteEditing"
              type="button"
              :title="noteText ? t('detail_note_edit_aria') : t('detail_note_add_aria')"
              :aria-label="noteText ? t('detail_note_edit_aria') : t('detail_note_add_aria')"
              @click="startNoteEdit($event)"
            >
              <AppIcon name="edit_note" size="20px" />
            </AppIconButton>
          </div>

          <template v-if="noteEditing">
            <AppTextarea
              :id="NOTE_TEXTAREA_ID"
              v-model="noteDraft"
              :maxlength="noteMaxLength"
              :placeholder="t('selection_toolbar_note_placeholder')"
              :disabled="noteSaving"
              :aria-label="t('detail_note_label')"
            />
            <p v-if="noteError" class="detail-inline-error" role="alert">{{ noteError }}</p>
            <AppButtonGroup class="detail-note-actions" justify="end">
              <AppButton
                type="button"
                variant="outlined"
                :disabled="noteSaving"
                @click="cancelNoteEdit"
              >
                {{ t('common_cancel') }}
              </AppButton>
              <AppButton
                type="button"
                variant="filled"
                :busy="noteSaving"
                :busy-label="t('selection_toolbar_note_saving')"
                @click="saveNote"
              >
                {{ t('selection_toolbar_note_save') }}
              </AppButton>
            </AppButtonGroup>
          </template>
          <p v-else-if="noteText" class="detail-note-body">{{ noteText }}</p>
          <p v-else class="detail-note-empty">{{ t('detail_note_empty') }}</p>
        </section>

        <p v-if="errorMessage" class="detail-inline-error" role="alert">{{ errorMessage }}</p>

        <div class="detail-actions">
          <div class="detail-actions-primary">
            <AppButton
              type="button"
              :title="t('detail_open_bookmark')"
              variant="filled"
              @click="openBookmarkOriginal"
            >
              <AppIcon name="open_in_new" size="18px" />
              {{ t('detail_open_bookmark') }}
            </AppButton>
          </div>
        </div>
      </article>

      <article v-else-if="viewState === 'ready' && excerpt" class="detail-article">
        <!-- DEF-23：pageTitle 独立单行 ellipsis；类型/来源/域名/时间/提炼固定第二行 -->
        <div class="detail-meta-stack">
          <div class="detail-page-row">
            <span class="detail-page" :title="excerpt.payload.pageTitle.trim() || undefined">
              {{ excerpt.payload.pageTitle.trim() || '\u00a0' }}
            </span>
          </div>
          <div class="detail-meta">
            <span class="detail-type">{{ t('detail_type_excerpt') }}</span>
            <span
              v-if="reserveExtractedBadgeSlot"
              class="detail-extracted-badge-slot"
              :data-badge-ready="showExtractedBadge ? 'true' : 'false'"
            >
              <button
                v-if="showExtractedBadge"
                type="button"
                class="detail-extracted-badge"
                :title="t('vault_extracted_badge')"
                :aria-label="t('vault_extracted_badge')"
                @click="openExtractDetail"
              >
                {{ t('vault_extracted_badge') }}
              </button>
            </span>
            <span
              v-if="excerptSource?.sourceLabel"
              class="detail-source-label"
              :title="excerptSource.sourceLabel"
            >
              {{ excerptSource.sourceLabel }}
            </span>
            <span v-else-if="showManualSourceMeta" class="detail-source-manual">
              {{ t('manual_excerpt_source_manual') }}
            </span>
            <span v-if="excerpt.payload.domain" class="detail-domain">{{
              excerpt.payload.domain
            }}</span>
            <span v-if="createdAtLabel" class="detail-time">{{ createdAtLabel }}</span>
          </div>
        </div>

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
              class="detail-excerpt-mode__btn"
              :aria-pressed="excerptViewMode === 'formatted'"
              @click="excerptViewMode = 'formatted'"
            >
              {{ t('detail_excerpt_view_formatted') }}
            </button>
            <button
              type="button"
              class="detail-excerpt-mode__btn"
              :aria-pressed="excerptViewMode === 'original'"
              @click="excerptViewMode = 'original'"
            >
              {{ t('detail_excerpt_view_original') }}
            </button>
          </div>
          <AppButton type="button" variant="outlined" @click="copySelectedTextOriginal">
            {{ t('detail_copy_original') }}
          </AppButton>
        </div>
        <div v-else class="detail-excerpt-toolbar detail-excerpt-toolbar--plain">
          <AppButton type="button" variant="outlined" @click="copySelectedTextOriginal">
            {{ t('detail_copy_original') }}
          </AppButton>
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
          />
          <ExcerptPlainView v-else :source="excerpt.payload.selectedText" />
        </div>

        <p v-if="excerpt.payload.contextAfter" class="detail-context">
          {{ excerpt.payload.contextAfter }}…
        </p>

        <section class="detail-note" :aria-label="t('detail_note_label')">
          <div class="detail-note-head">
            <h2 class="detail-note-label">{{ t('detail_note_label') }}</h2>
            <AppIconButton
              v-if="!noteEditing"
              type="button"
              :title="noteText ? t('detail_note_edit_aria') : t('detail_note_add_aria')"
              :aria-label="noteText ? t('detail_note_edit_aria') : t('detail_note_add_aria')"
              @click="startNoteEdit($event)"
            >
              <AppIcon name="edit_note" size="20px" />
            </AppIconButton>
          </div>

          <template v-if="noteEditing">
            <AppTextarea
              :id="NOTE_TEXTAREA_ID"
              v-model="noteDraft"
              :maxlength="noteMaxLength"
              :placeholder="t('selection_toolbar_note_placeholder')"
              :disabled="noteSaving"
              :aria-label="t('detail_note_label')"
            />
            <p v-if="noteError" class="detail-inline-error" role="alert">{{ noteError }}</p>
            <AppButtonGroup class="detail-note-actions" justify="end">
              <AppButton
                type="button"
                variant="outlined"
                :disabled="noteSaving"
                @click="cancelNoteEdit"
              >
                {{ t('common_cancel') }}
              </AppButton>
              <AppButton
                type="button"
                variant="filled"
                :busy="noteSaving"
                :busy-label="t('selection_toolbar_note_saving')"
                @click="saveNote"
              >
                {{ t('selection_toolbar_note_save') }}
              </AppButton>
            </AppButtonGroup>
          </template>
          <p v-else-if="noteText" class="detail-note-body">{{ noteText }}</p>
          <p v-else class="detail-note-empty">{{ t('detail_note_empty') }}</p>
        </section>

        <p v-if="errorMessage" class="detail-inline-error" role="alert">{{ errorMessage }}</p>

        <div class="detail-actions">
          <!-- 主 CTA 槽位恒占位：无原文时不卸高度，避免与 pending 帧重排 -->
          <div class="detail-actions-primary">
            <AppButton
              v-if="showOpenSource"
              :href="excerpt.payload.sourceUrl"
              target="_blank"
              rel="noopener noreferrer"
              :title="t('detail_open_source')"
              variant="filled"
            >
              <AppIcon name="open_in_new" size="18px" />
              {{ t('detail_open_source') }}
            </AppButton>
          </div>
          <AppIconButton
            type="button"
            class="detail-delete"
            tone="danger"
            :title="deleting ? t('detail_deleting') : t('detail_delete')"
            :aria-label="deleting ? t('detail_deleting') : t('detail_delete')"
            :disabled="deleting"
            @click="handleDelete"
          >
            <AppIcon name="delete" size="20px" />
          </AppIconButton>
        </div>
      </article>
    </div>

    <AppConfirmModal
      :open="deleteConfirmOpen"
      :title="t('detail_delete')"
      :body="t('detail_delete_confirm')"
      :cancel-label="t('common_cancel')"
      :confirm-label="t('detail_delete')"
      :confirm-loading-label="t('detail_deleting')"
      confirm-tone="danger"
      :error="deleteConfirmError || undefined"
      :loading="deleting"
      @close="closeDeleteConfirm"
      @confirm="confirmDelete"
    />
  </main>
</template>

<style scoped>
.detail-shell {
  box-sizing: border-box;
  width: 100%;

  /* 与金库/设置同宽外层，顶栏 Logo/右上图标切页零横跳 */
  max-width: 960px;
  min-height: 100vh;
  margin: 0 auto;
  padding: var(--page-shell-padding-top) var(--page-shell-padding-x)
    var(--page-shell-padding-bottom);
  color: var(--on-surface);
}

.detail-chrome-header {
  margin-bottom: var(--space-2xs);
}

.detail-header-top {
  margin-bottom: 0;
}

/* 返回链 + 标题 + 阅读卡：单栏阅读宽居中 */
.detail-reading {
  box-sizing: border-box;
  width: 100%;
  max-width: 720px;
  margin: 0 auto;
}

.detail-header {
  margin-bottom: var(--space-lg);
}

.detail-back {
  margin: 0 0 var(--space-xs);
  padding-inline: 0;
}

.detail-title {
  margin: 0 0 var(--space-xs);
  font-size: var(--text-display);
  font-weight: var(--font-weight-semibold, 600);
  line-height: var(--leading-tight);
}

.detail-subtitle {
  margin: 0;
  font-size: var(--text-body);
  line-height: var(--leading-relaxed);
  color: var(--on-surface-muted);
}

.detail-action-error {
  width: 100%;
  margin: 0;
  font-size: var(--text-meta);
  line-height: var(--leading-snug);
  text-align: center;
  color: var(--danger);
}

/* 副标题定高槽：无文案时仍占一行，避免 ready 插入增高 */
.detail-subtitle--slot {
  min-height: calc(var(--text-body) * var(--leading-relaxed));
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

.detail-value-slot--body {
  display: block;
  width: 100%;
  height: 88px;
  border-radius: var(--radius);
}

.detail-value-slot--note {
  display: block;
  width: 100%;

  /* 与 .detail-note-empty 缺省行同几何（禁定死 48px 推挤） */
  height: calc(var(--text-meta) * var(--leading-relaxed));
  min-height: calc(var(--text-meta) * var(--leading-relaxed));
  border-radius: var(--radius-sm);
}

.detail-visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  border: 0;
  white-space: nowrap;
  overflow: hidden;
  clip-path: inset(50%);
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

.detail-meta {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-xs) var(--space-sm);
  min-height: calc(var(--text-caption) * var(--leading-snug));
  font-size: var(--text-caption);
  color: var(--on-surface-muted);
}

.detail-type {
  font-weight: var(--font-weight-semibold);
  color: var(--accent);
}

/* 预留提炼徽章槽：异步插入前占位，避免 meta 行位移 */
.detail-extracted-badge-slot {
  display: inline-flex;
  align-items: center;
  min-width: 4.5rem;
  min-height: 1.25em;
}

.detail-extracted-badge {
  margin: 0;
  padding: 0;
  border: none;
  font-family: inherit;
  font-size: inherit;
  font-weight: var(--font-weight-semibold);
  line-height: inherit;
  color: var(--accent-hover);
  background: transparent;
  cursor: pointer;
}

.detail-extracted-badge:hover {
  text-decoration: underline;
}

.detail-extracted-badge:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
  text-decoration: underline;
}

.detail-page,
.detail-source-label,
.detail-source-manual {
  display: block;
  max-width: 100%;
  font-size: var(--text-caption);
  line-height: var(--leading-snug);
  white-space: nowrap;
  color: var(--on-surface-muted);
  overflow: hidden;
  text-overflow: ellipsis;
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
  justify-content: space-between;
  align-items: center;
  gap: var(--space-sm);

  /* 与 AppButton outlined（min-height 40px）同高，排版分段 ↔ 复制原文零错位 */
  min-height: 40px;
}

.detail-excerpt-toolbar--plain {
  justify-content: flex-end;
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

.detail-excerpt-mode__btn[aria-pressed='true'] {
  color: var(--on-surface);
  background: var(--surface-accent-soft);
  box-shadow: none;
}

.detail-excerpt-mode__btn:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.detail-excerpt-mode__btn[aria-pressed='true']:focus-visible {
  outline-color: var(--accent);
}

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

  /* DEF-21：与 AppIconButton 40×40 同高，loading/ready 零跳 */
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

.detail-note-empty {
  margin: 0;
  font-size: var(--text-meta);
  line-height: var(--leading-relaxed);
  color: var(--on-surface-muted);
}

.detail-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: var(--space-sm);
  min-height: 2.5rem;
  margin-top: var(--space-2xs);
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
}

.detail-bookmark-index-only {
  margin: 0;
  font-size: var(--text-meta);
  line-height: var(--leading-relaxed);
  color: var(--on-surface-muted);
}

/* 行为痕迹：进 detail-meta 同行；无痕迹不多占高；过长单行 ellipsis */
.detail-bookmark-open-trace {
  flex: 1 1 6rem;
  min-width: 0;
  max-width: 100%;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
</style>

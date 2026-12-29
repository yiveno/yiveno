<script setup lang="ts">
import { computed } from 'vue'

import type { MemoryCloudSyncVisualState } from '@/core/memory/memory-cloud-sync-visual'
import { t } from '@/infrastructure/i18n/t'
import AppIcon from '@/ui/icons/AppIcon.vue'
import MemoryCloudSyncIcon from '@/ui/MemoryCloudSyncIcon.vue'
import type { TypeCardSurfaceMode } from '@/ui/type-card-form-types'
import VaultHighlightText from '@/ui/VaultHighlightText.vue'

defineOptions({ name: 'TypeCardHighlightQuote' })

const props = withDefaults(
  defineProps<{
    mode?: TypeCardSurfaceMode | undefined
    formalTitle?: string | undefined
    body: string
    /** 最新一条存活批注原话（不派生标题；空则不渲染批注槽）。 */
    latestNote?: string | null | undefined
    /** 存活批注总数（>=1 与 latestNote 配套展示）。 */
    noteCount?: number | undefined
    /** 手动无来源摘录：页脚图标用 keyboard，否则 highlighter。 */
    isManualSource?: boolean | undefined
    originLabel?: string | undefined
    savedAtLabel?: string | undefined
    savedAtDatetime?: string | undefined
    savedAtTitle?: string | undefined
    cloudSyncState?: MemoryCloudSyncVisualState | null | undefined
    detailExportActive?: boolean | undefined
    detailExportSelected?: boolean | undefined
    highlightTerms?: readonly string[] | undefined
  }>(),
  {
    mode: 'library',
    latestNote: null,
    noteCount: 0,
    isManualSource: false,
    highlightTerms: () => []
  }
)

/** recall 不展示 formal 标题行（正文主体，标题不重复）。 */
const showFormalTitleInLibrary = computed(
  () => props.mode === 'library' && Boolean(props.formalTitle?.trim())
)

/** library 列表卡：有批注才显，仅显最新一条原话 + 总数。 */
const normalizedLatestNote = computed(() => props.latestNote?.trim() ?? '')

const showNoteInLibrary = computed(
  () => props.mode === 'library' && normalizedLatestNote.value.length > 0
)

const resolvedNoteCount = computed(() => {
  if (!showNoteInLibrary.value) {
    return 0
  }
  const count = props.noteCount ?? 0
  return count > 0 ? count : 1
})

const noteCountLabel = computed(() => {
  const count = resolvedNoteCount.value
  if (count <= 1) {
    return t('vault_highlight_note_count_one')
  }
  return t('vault_highlight_note_count_many', [String(count)])
})
</script>

<template>
  <div class="type-card-highlight-quote" :class="`type-card-highlight-quote--mode-${mode}`">
    <div class="type-card-highlight-quote__lead">
      <p v-if="showFormalTitleInLibrary" class="type-card-highlight-quote__formal-title">
        <slot name="formalTitle">
          <VaultHighlightText :text="formalTitle!" :terms="highlightTerms" />
        </slot>
      </p>
      <div class="type-card-highlight-quote__quote">
        <p class="type-card-highlight-quote__body">
          <slot name="body">
            <VaultHighlightText :text="body" :terms="highlightTerms" />
          </slot>
        </p>
      </div>
    </div>

    <div v-if="showNoteInLibrary" class="type-card-highlight-quote__note">
      <AppIcon
        name="edit_note"
        size="13px"
        class="type-card-highlight-quote__note-icon"
        aria-hidden="true"
      />
      <p class="type-card-highlight-quote__note-text">
        <VaultHighlightText :text="normalizedLatestNote" :terms="highlightTerms" />
      </p>
      <span class="type-card-highlight-quote__note-count">{{ noteCountLabel }}</span>
    </div>

    <div v-if="mode === 'library'" class="type-card-highlight-quote__footer">
      <span class="type-card-highlight-quote__origin">
        <span class="type-card-highlight-quote__origin-slot" aria-hidden="true">
          <span class="type-card-highlight-quote__origin-glyph">
            <AppIcon :name="isManualSource ? 'keyboard' : 'highlighter'" size="13px" />
          </span>
          <span
            class="type-card-select-mark type-card-select-mark--footer-icon"
            :class="{ 'type-card-select-mark--on': detailExportActive && detailExportSelected }"
          >
            <AppIcon v-if="detailExportActive && detailExportSelected" name="check" size="9px" />
          </span>
        </span>
        <p v-if="originLabel" class="type-card-highlight-quote__origin-label">
          <VaultHighlightText :text="originLabel" :terms="highlightTerms" />
        </p>
      </span>
      <span class="lib-item-source-row__meta">
        <time
          v-if="savedAtLabel"
          class="lib-item-saved-at"
          :datetime="savedAtDatetime"
          :title="savedAtTitle || undefined"
          >{{ savedAtLabel }}</time
        >
        <MemoryCloudSyncIcon
          v-if="cloudSyncState"
          class="lib-item-cloud-sync"
          :state="cloudSyncState"
        />
      </span>
    </div>
    <div
      v-else-if="originLabel || savedAtLabel || $slots.secondary"
      class="type-card-highlight-quote__secondary"
    >
      <slot name="secondary">
        <span v-if="originLabel" class="type-card-highlight-quote__secondary-origin">
          <VaultHighlightText :text="originLabel" :terms="highlightTerms" />
        </span>
        <time
          v-if="savedAtLabel"
          class="type-card-highlight-quote__secondary-time"
          :datetime="savedAtDatetime"
          :title="savedAtTitle || undefined"
          >{{ savedAtLabel }}</time
        >
      </slot>
    </div>
  </div>
</template>

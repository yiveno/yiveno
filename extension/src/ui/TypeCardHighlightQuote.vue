<script setup lang="ts">
import { computed } from 'vue'

import type { MemoryCloudSyncVisualState } from '@/core/memory/memory-cloud-sync-visual'
import { t } from '@/infrastructure/i18n/t'
import AppIcon from '@/ui/icons/AppIcon.vue'
import type { AppIconName } from '@/ui/icons/icon-paths'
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
    /** 手动无来源摘录：页脚图标用 keyboard，否则 highlighter（可被 originIcon 覆盖）。 */
    isManualSource?: boolean | undefined
    /** 录入方式纯 icon（优先于 isManualSource 二元回退）。 */
    originIcon?: AppIconName | undefined
    /** 录入方式 title/aria；有则纯 icon 可访问，无可见录入文案。 */
    originIconLabel?: string | undefined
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

/** H2 暖纸摘录同源：有正式标题（user/llm）才显，无则不留空槽。 */
const showFormalTitle = computed(() => Boolean(props.formalTitle?.trim()))

/** 有存活批注才显暖纸批注槽，无批注不占空槽。 */
const normalizedLatestNote = computed(() => props.latestNote?.trim() ?? '')

const showNote = computed(() => normalizedLatestNote.value.length > 0)

const resolvedNoteCount = computed(() => {
  if (!showNote.value) {
    return 0
  }
  const count = props.noteCount ?? 0
  if (props.mode === 'library') {
    return count > 0 ? count : 1
  }
  return count > 0 ? count : 0
})

const showNoteCount = computed(() => resolvedNoteCount.value > 0)

const noteCountLabel = computed(() => {
  const count = resolvedNoteCount.value
  if (count <= 1) {
    return t('vault_highlight_note_count_one')
  }
  return t('vault_highlight_note_count_many', [String(count)])
})

/** 页脚录入方式 icon：显式 originIcon 优先，否则手动 keyboard / 划选 highlighter。 */
const resolvedOriginIcon = computed(
  (): AppIconName => props.originIcon ?? (props.isManualSource ? 'keyboard' : 'highlighter')
)

const resolvedOriginIconLabel = computed(() => props.originIconLabel?.trim() || '')
</script>

<template>
  <div class="type-card-highlight-quote" :class="`type-card-highlight-quote--mode-${mode}`">
    <div class="type-card-highlight-quote__lead">
      <p v-if="showFormalTitle" class="type-card-highlight-quote__formal-title">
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

    <div v-if="showNote" class="type-card-highlight-quote__note">
      <AppIcon
        name="edit_note"
        size="13px"
        class="type-card-highlight-quote__note-icon"
        aria-hidden="true"
      />
      <p class="type-card-highlight-quote__note-text">
        <slot name="note">
          <VaultHighlightText :text="normalizedLatestNote" :terms="highlightTerms" />
        </slot>
      </p>
      <span v-if="showNoteCount" class="type-card-highlight-quote__note-count">{{
        noteCountLabel
      }}</span>
    </div>

    <div v-if="mode === 'library'" class="type-card-highlight-quote__footer">
      <span class="type-card-highlight-quote__origin">
        <span class="type-card-highlight-quote__origin-slot">
          <span
            class="type-card-highlight-quote__origin-glyph"
            :role="resolvedOriginIconLabel ? 'img' : undefined"
            :title="resolvedOriginIconLabel || undefined"
            :aria-label="resolvedOriginIconLabel || undefined"
            :aria-hidden="resolvedOriginIconLabel ? undefined : true"
          >
            <AppIcon :name="resolvedOriginIcon" size="13px" />
          </span>
          <span
            class="type-card-select-mark type-card-select-mark--footer-icon"
            :class="{ 'type-card-select-mark--on': detailExportActive && detailExportSelected }"
            aria-hidden="true"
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
    <div v-else-if="$slots.secondary" class="type-card-highlight-quote__secondary">
      <slot name="secondary" />
    </div>
    <div
      v-else-if="originLabel || savedAtLabel || $slots.origin"
      class="type-card-highlight-quote__footer"
    >
      <span class="type-card-highlight-quote__origin">
        <span class="type-card-highlight-quote__origin-slot">
          <span
            class="type-card-highlight-quote__origin-glyph"
            :role="resolvedOriginIconLabel ? 'img' : undefined"
            :title="resolvedOriginIconLabel || undefined"
            :aria-label="resolvedOriginIconLabel || undefined"
            :aria-hidden="resolvedOriginIconLabel ? undefined : true"
          >
            <AppIcon :name="resolvedOriginIcon" size="13px" />
          </span>
        </span>
        <p v-if="originLabel || $slots.origin" class="type-card-highlight-quote__origin-label">
          <slot name="origin">
            <VaultHighlightText :text="originLabel!" :terms="highlightTerms" />
          </slot>
        </p>
      </span>
      <span v-if="savedAtLabel" class="lib-item-source-row__meta">
        <time
          class="lib-item-saved-at"
          :datetime="savedAtDatetime"
          :title="savedAtTitle || undefined"
          >{{ savedAtLabel }}</time
        >
      </span>
    </div>
  </div>
</template>

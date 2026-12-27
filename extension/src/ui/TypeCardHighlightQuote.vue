<script setup lang="ts">
import { computed } from 'vue'

import AppIcon from '@/ui/icons/AppIcon.vue'
import type { MemoryCloudSyncVisualState } from '@/core/memory/memory-cloud-sync-visual'
import MemoryCloudSyncIcon from '@/ui/MemoryCloudSyncIcon.vue'
import type { TypeCardSurfaceMode } from '@/ui/type-card-form-types'
import VaultHighlightText from '@/ui/VaultHighlightText.vue'

defineOptions({ name: 'TypeCardHighlightQuote' })

const props = withDefaults(
  defineProps<{
    mode?: TypeCardSurfaceMode | undefined
    formalTitle?: string | undefined
    body: string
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
    highlightTerms: () => []
  }
)

/** recall 不展示 formal 标题行（正文主体，标题不重复）。 */
const showFormalTitleInLibrary = computed(
  () => props.mode === 'library' && Boolean(props.formalTitle?.trim())
)
</script>

<template>
  <div class="type-card-highlight-quote" :class="`type-card-highlight-quote--mode-${mode}`">
    <div class="type-card-highlight-quote__main">
      <div
        class="type-card-highlight-quote__stack"
        :class="
          showFormalTitleInLibrary
            ? 'type-card-highlight-quote__stack--titled'
            : 'type-card-highlight-quote__stack--no-title'
        "
      >
        <p class="type-card-highlight-quote__body">
          <slot name="body">
            <VaultHighlightText :text="body" :terms="highlightTerms" />
          </slot>
        </p>
        <p v-if="showFormalTitleInLibrary" class="type-card-highlight-quote__formal-title">
          <slot name="formalTitle">
            <VaultHighlightText :text="formalTitle!" :terms="highlightTerms" />
          </slot>
        </p>
      </div>
    </div>
    <div v-if="mode === 'library'" class="type-card-highlight-quote__footer">
      <span class="type-card-highlight-quote__origin">
        <AppIcon name="highlighter" size="14px" aria-hidden="true" />
        <span
          v-if="detailExportActive"
          class="type-card-select-mark type-card-select-mark--footer-icon"
          :class="{ 'type-card-select-mark--on': detailExportSelected }"
          aria-hidden="true"
        >
          <AppIcon v-if="detailExportSelected" name="check" size="8px" />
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

<script setup lang="ts">
/**
 * 类型卡唯一入口：2 类型 × 2 模式（library / recall）。
 */
import '@/ui/type-card-form.css'

import type { MemoryCloudSyncVisualState } from '@/core/memory/memory-cloud-sync-visual'
import type { AppIconName } from '@/ui/icons/icon-paths'
import TypeCardBookmarkDocument from '@/ui/TypeCardBookmarkDocument.vue'
import TypeCardHighlightQuote from '@/ui/TypeCardHighlightQuote.vue'
import type { TypeCardMemoryKind, TypeCardSurfaceMode } from '@/ui/type-card-form-types'

defineOptions({ name: 'TypeCard' })

withDefaults(
  defineProps<{
    type: TypeCardMemoryKind
    mode?: TypeCardSurfaceMode | undefined
    title: string
    /** 划重点正文（type=text_excerpt 必填） */
    body?: string | undefined
    pageUrl?: string | undefined
    titleHref?: string | null | undefined
    domain?: string | undefined
    originLabel?: string | undefined
    formalTitle?: string | undefined
    latestNote?: string | null | undefined
    noteCount?: number | undefined
    isManualSource?: boolean | undefined
    originIcon?: AppIconName | undefined
    originIconLabel?: string | undefined
    savedAtLabel?: string | undefined
    savedAtDatetime?: string | undefined
    savedAtTitle?: string | undefined
    previewObjectUrl?: string | null | undefined
    /** 无 previewObjectUrl 时自加载 bkog（Recall 单卡） */
    ownerId?: string | undefined
    memoryItemId?: string | undefined
    /** recall 书签：匹配线索（命中解释等） */
    matchClue?: string | undefined
    cloudSyncState?: MemoryCloudSyncVisualState | null | undefined
    detailExportActive?: boolean | undefined
    detailExportSelected?: boolean | undefined
    titleLinkAriaLabel?: string | undefined
    highlightTerms?: readonly string[] | undefined
  }>(),
  {
    mode: 'library',
    highlightTerms: () => []
  }
)

const emit = defineEmits<{
  titleLinkClick: [event: MouseEvent]
  titleLinkAuxclick: [event: MouseEvent]
}>()
</script>

<template>
  <TypeCardBookmarkDocument
    v-if="type === 'bookmark'"
    :mode="mode"
    :page-url="pageUrl"
    :title="title"
    :title-href="titleHref"
    :domain="domain"
    :saved-at-label="savedAtLabel"
    :saved-at-datetime="savedAtDatetime"
    :saved-at-title="savedAtTitle"
    :preview-object-url="previewObjectUrl"
    :owner-id="ownerId"
    :memory-item-id="memoryItemId"
    :match-clue="matchClue"
    :detail-export-active="detailExportActive"
    :detail-export-selected="detailExportSelected"
    :title-link-aria-label="titleLinkAriaLabel"
    :highlight-terms="highlightTerms"
    @title-link-click="emit('titleLinkClick', $event)"
    @title-link-auxclick="emit('titleLinkAuxclick', $event)"
  >
    <template v-if="$slots.title" #title>
      <slot name="title" />
    </template>
    <template v-if="$slots.titleTrailing" #titleTrailing>
      <slot name="titleTrailing" />
    </template>
    <template v-if="$slots.domain" #domain>
      <slot name="domain" />
    </template>
    <template v-if="$slots.matchClue" #matchClue>
      <slot name="matchClue" />
    </template>
  </TypeCardBookmarkDocument>
  <TypeCardHighlightQuote
    v-else
    :mode="mode"
    :formal-title="formalTitle"
    :body="body ?? ''"
    :latest-note="latestNote"
    :note-count="noteCount"
    :is-manual-source="isManualSource"
    :origin-icon="originIcon"
    :origin-icon-label="originIconLabel"
    :origin-label="originLabel"
    :saved-at-label="savedAtLabel"
    :saved-at-datetime="savedAtDatetime"
    :saved-at-title="savedAtTitle"
    :cloud-sync-state="cloudSyncState"
    :detail-export-active="detailExportActive"
    :detail-export-selected="detailExportSelected"
    :highlight-terms="highlightTerms"
  >
    <template v-if="$slots.body" #body>
      <slot name="body" />
    </template>
    <template v-if="$slots.formalTitle" #formalTitle>
      <slot name="formalTitle" />
    </template>
    <template v-if="$slots.note" #note>
      <slot name="note" />
    </template>
    <template v-if="$slots.origin" #origin>
      <slot name="origin" />
    </template>
    <template v-if="$slots.secondary" #secondary>
      <slot name="secondary" />
    </template>
  </TypeCardHighlightQuote>
</template>

<script setup lang="ts">
/**
 * 类型卡唯一入口：2 类型 × 2 模式（library / recall）。
 */
import type { MemoryCloudSyncVisualState } from '@/core/memory/memory-cloud-sync-visual'
import TypeCardBookmarkDocument from '@/ui/TypeCardBookmarkDocument.vue'
import TypeCardHighlightQuote from '@/ui/TypeCardHighlightQuote.vue'
import type { TypeCardMemoryKind, TypeCardSurfaceMode } from '@/ui/type-card-form-types'

defineOptions({ name: 'TypeCard' })

withDefaults(
  defineProps<{
    type: TypeCardMemoryKind
    mode?: TypeCardSurfaceMode
    title: string
    /** 划重点正文（type=text_excerpt 必填） */
    body?: string
    pageUrl?: string
    titleHref?: string | null
    domain?: string
    originLabel?: string
    formalTitle?: string
    savedAtLabel?: string
    savedAtDatetime?: string
    savedAtTitle?: string
    previewObjectUrl?: string | null
    /** 无 previewObjectUrl 时自加载 bkog（Recall 单卡） */
    ownerId?: string
    memoryItemId?: string
    /** recall 书签：匹配线索（命中解释等） */
    matchClue?: string
    cloudSyncState?: MemoryCloudSyncVisualState | null
    detailExportActive?: boolean
    detailExportSelected?: boolean
    titleLinkAriaLabel?: string
    highlightTerms?: readonly string[]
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
    <template v-if="$slots.matchClue" #matchClue>
      <slot name="matchClue" />
    </template>
  </TypeCardBookmarkDocument>
  <TypeCardHighlightQuote
    v-else
    :mode="mode"
    :formal-title="formalTitle"
    :body="body ?? ''"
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
    <template v-if="$slots.secondary" #secondary>
      <slot name="secondary" />
    </template>
  </TypeCardHighlightQuote>
</template>

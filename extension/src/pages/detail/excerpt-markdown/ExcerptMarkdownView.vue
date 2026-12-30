<script setup lang="ts">
import { computed, provide, toRef, watch } from 'vue'

import ExcerptMarkdownBlocks from '@/pages/detail/excerpt-markdown/ExcerptMarkdownBlocks.vue'
import {
  excerptMediaSessionKey,
  useExcerptMediaSession
} from '@/pages/detail/excerpt-markdown/excerpt-media-session'
import { parseMarkdown } from '@/pages/detail/excerpt-markdown/parse-markdown'
import { projectRemoteImages } from '@/pages/detail/excerpt-markdown/project-remote-images'
import {
  annotateHeadingScale,
  type HeadingScaleItem
} from '@/pages/detail/heading-scale/heading-scale'

import '@/pages/detail/excerpt-markdown/excerpt-markdown.css'

defineOptions({ name: 'ExcerptMarkdownView' })

const props = defineProps<{
  /** selectedText 原文（只读排版；不改存储）。 */
  source: string
  /** 当前摘录 owner；有则并行读本机媒体 */
  ownerId?: string | null
  /** 当前摘录 id；有则并行读本机媒体 */
  memoryItemId?: string | null
}>()

const emit = defineEmits<{
  /** 排版标题刻度项（≥3 才非空）；原文/不足时为空。 */
  headingScaleItems: [items: HeadingScaleItem[]]
}>()

const annotated = computed(() =>
  annotateHeadingScale(projectRemoteImages(parseMarkdown(props.source)))
)
const blocks = computed(() => annotated.value.blocks)

watch(
  () => annotated.value.items,
  items => {
    emit('headingScaleItems', items)
  },
  { immediate: true }
)

const mediaSession = useExcerptMediaSession({
  ownerId: toRef(props, 'ownerId'),
  memoryItemId: toRef(props, 'memoryItemId')
})
provide(excerptMediaSessionKey, mediaSession)
</script>

<template>
  <div class="ex-md">
    <ExcerptMarkdownBlocks :blocks="blocks" />
  </div>
</template>

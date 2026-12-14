<script setup lang="ts">
import { computed, provide, toRef } from 'vue'

import ExcerptMarkdownBlocks from '@/pages/detail/excerpt-markdown/ExcerptMarkdownBlocks.vue'
import {
  excerptMediaSessionKey,
  useExcerptMediaSession
} from '@/pages/detail/excerpt-markdown/excerpt-media-session'
import { parseMarkdown } from '@/pages/detail/excerpt-markdown/parse-markdown'
import { projectRemoteImages } from '@/pages/detail/excerpt-markdown/project-remote-images'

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

const blocks = computed(() => projectRemoteImages(parseMarkdown(props.source)))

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

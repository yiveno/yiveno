<script setup lang="ts">
import { computed } from 'vue'

import ExcerptMarkdownBlocks from '@/pages/detail/excerpt-markdown/ExcerptMarkdownBlocks.vue'
import { parseMarkdown } from '@/pages/detail/excerpt-markdown/parse-markdown'
import { projectRemoteImages } from '@/pages/detail/excerpt-markdown/project-remote-images'

import '@/pages/detail/excerpt-markdown/excerpt-markdown.css'

defineOptions({ name: 'ExcerptMarkdownView' })

const props = defineProps<{
  /** selectedText 原文（只读排版；不改存储）。 */
  source: string
}>()

const blocks = computed(() => projectRemoteImages(parseMarkdown(props.source)))
</script>

<template>
  <div class="ex-md">
    <ExcerptMarkdownBlocks :blocks="blocks" />
  </div>
</template>

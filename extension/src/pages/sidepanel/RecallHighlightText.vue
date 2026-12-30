<script setup lang="ts">
import type { RecallHighlightPart } from '@/core/recall/highlight-recall-text'

defineOptions({ name: 'RecallHighlightText' })

defineProps<{
  parts: RecallHighlightPart[]
}>()
</script>

<template>
  <template v-for="(part, index) in parts">
    <mark v-if="part.hit" :key="`h-${index}`" class="recall-hit">{{ part.text }}</mark>
    <span v-else :key="`t-${index}`">{{ part.text }}</span>
  </template>
</template>

<style scoped>
.recall-hit {
  /* 命中底色按资产卡片经 --recall-hit-* 注入（默认书签青玉浅荧光，不引 --accent） */
  margin: 0;
  padding: 0;
  border-radius: var(--radius-xs);
  color: var(--recall-hit-fg, inherit);
  background: var(--recall-hit-bg, var(--asset-bookmark-hit-bg));
  box-decoration-break: clone;
}
</style>

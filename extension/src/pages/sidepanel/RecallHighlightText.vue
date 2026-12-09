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
  /* 对齐 VaultHighlightText：字色继承，仅 accent 低透明底纹 */
  margin: 0;
  padding: 0;
  border-radius: var(--radius-xs);
  color: inherit;
  background: color-mix(in srgb, var(--accent) 18%, transparent);
  box-decoration-break: clone;
}
</style>

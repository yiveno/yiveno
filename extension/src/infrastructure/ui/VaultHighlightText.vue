<script setup lang="ts">
/**
 * Vault 搜索命中片段渲染：纯文本插值 + mark，禁止 v-html。
 * 视觉：accent 低透明底纹；文字色 / 字重 / 行高不变；无 padding/margin。
 * 非命中用 inline span（无额外样式）以满足 vue/no-v-for-template-key。
 */
import { computed } from 'vue'

import { splitTextByHighlightTerms } from '@/core/search/split-text-by-highlight-terms'

defineOptions({ name: 'VaultHighlightText' })

const props = withDefaults(
  defineProps<{
    text: string
    /** 与 keyword-conformance 入选同一词项集；空则不高亮 */
    terms?: readonly string[] | null
  }>(),
  {
    terms: null
  }
)

const parts = computed(() => splitTextByHighlightTerms(props.text, props.terms))
</script>

<template>
  <template v-for="(part, index) in parts">
    <mark v-if="part.hit" :key="`h-${index}`" class="vault-search-hit">{{ part.text }}</mark>
    <span v-else :key="`t-${index}`">{{ part.text }}</span>
  </template>
</template>

<style scoped>
.vault-search-hit {
  /* 覆盖 UA mark 默认黄底；不改色、不加 padding，避免撑高/改字宽 */
  margin: 0;
  padding: 0;
  border-radius: var(--radius-xs);
  color: inherit;
  background: color-mix(in srgb, var(--accent) 18%, transparent);
  box-decoration-break: clone;
}
</style>

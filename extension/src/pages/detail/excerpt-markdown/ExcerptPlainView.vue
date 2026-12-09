<script setup lang="ts">
import { computed } from 'vue'

defineOptions({ name: 'ExcerptPlainView' })

const props = defineProps<{
  source: string
}>()

/** 空行分段；段内保留换行（pre-wrap）。 */
const paragraphs = computed(() => {
  const normalized = props.source.replace(/\r\n?/g, '\n')
  return normalized.split(/\n{2,}/).filter(p => p.length > 0)
})
</script>

<template>
  <div class="ex-plain">
    <p v-for="(para, index) in paragraphs" :key="index" class="ex-plain-p">{{ para }}</p>
  </div>
</template>

<style scoped>
.ex-plain {
  display: grid;
  gap: 0.9em;
}

.ex-plain-p {
  margin: 0;
  font-size: var(--text-reading-body);
  line-height: 1.7;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  color: var(--on-surface);
}
</style>

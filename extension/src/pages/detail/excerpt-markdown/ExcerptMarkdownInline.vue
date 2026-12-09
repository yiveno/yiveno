<script setup lang="ts">
import type { MdInline } from '@/pages/detail/excerpt-markdown/types'

defineOptions({ name: 'ExcerptMarkdownInline' })

defineProps<{
  nodes: readonly MdInline[]
}>()
</script>

<template>
  <template v-for="(node, index) in nodes">
    <template v-if="node.type === 'text'">{{ node.value }}</template>
    <br v-else-if="node.type === 'br'" :key="'br-' + index" />
    <code v-else-if="node.type === 'code'" :key="'code-' + index" class="ex-md-code">{{
      node.value
    }}</code>
    <strong v-else-if="node.type === 'strong'" :key="'strong-' + index">
      <ExcerptMarkdownInline :nodes="node.children" />
    </strong>
    <em v-else-if="node.type === 'em'" :key="'em-' + index">
      <ExcerptMarkdownInline :nodes="node.children" />
    </em>
    <del v-else-if="node.type === 'del'" :key="'del-' + index">
      <ExcerptMarkdownInline :nodes="node.children" />
    </del>
    <a
      v-else-if="node.type === 'link'"
      :key="'link-' + index"
      class="ex-md-link"
      :href="node.href"
      target="_blank"
      rel="noopener noreferrer"
    >
      <ExcerptMarkdownInline :nodes="node.children" />
    </a>
    <span v-else-if="node.type === 'image_chip'" :key="'img-' + index" class="ex-md-img-chip">
      <a
        v-if="node.href"
        class="ex-md-link"
        :href="node.href"
        target="_blank"
        rel="noopener noreferrer"
        :title="node.href"
      >
        {{ node.alt || node.domain }}
      </a>
      <template v-else>{{ node.alt || node.domain }}</template>
    </span>
  </template>
</template>

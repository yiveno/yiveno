<script setup lang="ts">
import ExcerptRemoteImagePlaceholder from '@/pages/detail/excerpt-markdown/ExcerptRemoteImagePlaceholder.vue'
import type { MdInline, MdRemoteImagePlaceholder } from '@/pages/detail/excerpt-markdown/types'

defineOptions({ name: 'ExcerptMarkdownInline' })

defineProps<{
  nodes: readonly MdInline[]
}>()

/** 链接子树是否仅为单张图片（行内避免 a>a 嵌套）。 */
function soloImageInLink(
  link: Extract<MdInline, { type: 'link' }>
): Extract<MdInline, { type: 'image_chip' }> | null {
  const meaningful = link.children.filter(n => {
    if (n.type === 'br') {
      return false
    }
    if (n.type === 'text') {
      return n.value.trim() !== ''
    }
    return true
  })
  if (meaningful.length === 1 && meaningful[0]?.type === 'image_chip') {
    return meaningful[0]
  }
  return null
}

function toInlinePlaceholder(
  chip: Extract<MdInline, { type: 'image_chip' }>,
  wrapperHref?: string
): MdRemoteImagePlaceholder {
  const imageHref = chip.href
  const sourceHref = wrapperHref && wrapperHref !== imageHref ? wrapperHref : null
  return {
    type: 'remote_image_placeholder',
    alt: chip.alt,
    domain: chip.domain,
    imageHref,
    // 行内仅保留查看原图；图片不可点时回退到来源
    sourceHref: imageHref ? null : sourceHref
  }
}

function inlinePlaceholderFromLink(
  link: Extract<MdInline, { type: 'link' }>
): MdRemoteImagePlaceholder | null {
  const chip = soloImageInLink(link)
  if (!chip) {
    return null
  }
  return toInlinePlaceholder(chip, link.href)
}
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
    <template v-else-if="node.type === 'link'">
      <ExcerptRemoteImagePlaceholder
        v-if="inlinePlaceholderFromLink(node)"
        :key="'imglink-' + index"
        :node="inlinePlaceholderFromLink(node)!"
        layout="inline"
      />
      <a
        v-else
        :key="'link-' + index"
        class="ex-md-link"
        :href="node.href"
        target="_blank"
        rel="noopener noreferrer"
      >
        <ExcerptMarkdownInline :nodes="node.children" />
      </a>
    </template>
    <ExcerptRemoteImagePlaceholder
      v-else-if="node.type === 'image_chip'"
      :key="'img-' + index"
      :node="toInlinePlaceholder(node)"
      layout="inline"
    />
  </template>
</template>

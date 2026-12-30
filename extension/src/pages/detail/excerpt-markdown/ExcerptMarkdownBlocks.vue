<script setup lang="ts">
import ExcerptMarkdownInline from '@/pages/detail/excerpt-markdown/ExcerptMarkdownInline.vue'
import ExcerptRemoteImage from '@/pages/detail/excerpt-markdown/ExcerptRemoteImage.vue'
import type { MdAlign, MdProjectedBlock } from '@/pages/detail/excerpt-markdown/types'

defineOptions({ name: 'ExcerptMarkdownBlocks' })

defineProps<{
  blocks: readonly MdProjectedBlock[]
}>()

/** ATX level → 相对页面 h1 降一级，钳制 h6。 */
function headingTag(level: 1 | 2 | 3 | 4 | 5 | 6): 'h2' | 'h3' | 'h4' | 'h5' | 'h6' {
  const mapped = Math.min(6, level + 1)
  return `h${mapped}` as 'h2' | 'h3' | 'h4' | 'h5' | 'h6'
}

function alignStyle(align: MdAlign | undefined): Record<string, string> | undefined {
  if (!align) {
    return undefined
  }
  return { textAlign: align }
}
</script>

<template>
  <template v-for="(block, index) in blocks">
    <component
      :is="headingTag(block.level)"
      v-if="block.type === 'heading'"
      :key="'h-' + index"
      class="ex-md-heading"
      :data-level="block.level"
      :data-heading-idx="block.headingIdx"
    >
      <ExcerptMarkdownInline :nodes="block.children" />
    </component>

    <ExcerptRemoteImage
      v-else-if="block.type === 'remote_image_placeholder'"
      :key="'imgph-' + index"
      :node="block"
      layout="block"
    />

    <p v-else-if="block.type === 'paragraph'" :key="'p-' + index" class="ex-md-p">
      <ExcerptMarkdownInline :nodes="block.children" />
    </p>

    <pre
      v-else-if="block.type === 'code'"
      :key="'code-' + index"
      class="ex-md-pre"
    ><code>{{ block.value }}</code></pre>

    <hr v-else-if="block.type === 'hr'" :key="'hr-' + index" class="ex-md-hr" />

    <blockquote v-else-if="block.type === 'blockquote'" :key="'bq-' + index" class="ex-md-quote">
      <ExcerptMarkdownBlocks :blocks="block.children" />
    </blockquote>

    <ul v-else-if="block.type === 'ul'" :key="'ul-' + index" class="ex-md-ul">
      <li v-for="(item, ii) in block.items" :key="ii">
        <ExcerptMarkdownBlocks :blocks="item.children" />
      </li>
    </ul>

    <ol v-else-if="block.type === 'ol'" :key="'ol-' + index" class="ex-md-ol" :start="block.start">
      <li v-for="(item, ii) in block.items" :key="ii">
        <ExcerptMarkdownBlocks :blocks="item.children" />
      </li>
    </ol>

    <div v-else-if="block.type === 'table'" :key="'table-' + index" class="ex-md-table-wrap">
      <table class="ex-md-table">
        <thead>
          <tr>
            <th v-for="(cell, ci) in block.header" :key="ci" :style="alignStyle(block.align[ci])">
              <ExcerptMarkdownInline :nodes="cell" />
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(row, ri) in block.rows" :key="ri">
            <td v-for="(cell, ci) in row" :key="ci" :style="alignStyle(block.align[ci])">
              <ExcerptMarkdownInline :nodes="cell" />
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </template>
</template>

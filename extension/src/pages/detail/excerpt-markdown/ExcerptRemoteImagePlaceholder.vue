<script setup lang="ts">
import { computed } from 'vue'

import { t } from '@/infrastructure/i18n/t'
import AppIcon from '@/infrastructure/ui/icons/AppIcon.vue'
import type { MdRemoteImagePlaceholder } from '@/pages/detail/excerpt-markdown/types'

defineOptions({ name: 'ExcerptRemoteImagePlaceholder' })

const props = defineProps<{
  node: MdRemoteImagePlaceholder
  /** block=独立占位；inline=与正文同段的紧凑占位 */
  layout: 'block' | 'inline'
}>()

const statusLabel = computed(() => t('detail_excerpt_image_not_saved'))
const untitledLabel = computed(() => t('detail_excerpt_untitled_image'))
const viewImageLabel = computed(() => t('detail_excerpt_view_original_image'))
const openSourceLabel = computed(() => t('detail_excerpt_open_image_source'))

const displayAlt = computed(() => {
  const alt = props.node.alt.trim()
  return alt || untitledLabel.value
})

const accessibleName = computed(() => {
  const parts = [statusLabel.value, displayAlt.value]
  if (props.node.domain) {
    parts.push(props.node.domain)
  }
  return parts.join(' · ')
})

const hostLabel = computed(() => props.node.domain.trim())
</script>

<template>
  <span
    v-if="layout === 'inline'"
    class="ex-md-img-ph ex-md-img-ph--inline"
    :title="accessibleName"
    :aria-label="accessibleName"
    role="img"
  >
    <AppIcon name="image" size="14px" />
    <a
      v-if="node.imageHref"
      class="ex-md-img-ph__status-link"
      :href="node.imageHref"
      target="_blank"
      rel="noopener noreferrer"
    >
      {{ statusLabel }}
    </a>
    <span v-else class="ex-md-img-ph__status">{{ statusLabel }}</span>
  </span>

  <figure v-else class="ex-md-img-ph ex-md-img-ph--block" :aria-label="accessibleName">
    <div
      class="ex-md-img-ph__frame"
      role="img"
      :aria-label="accessibleName"
      :title="accessibleName"
    >
      <AppIcon name="image" size="28px" />
      <p class="ex-md-img-ph__status">{{ statusLabel }}</p>
      <p class="ex-md-img-ph__alt">{{ displayAlt }}</p>
      <p v-if="hostLabel" class="ex-md-img-ph__host">{{ hostLabel }}</p>
    </div>
    <div v-if="node.imageHref || node.sourceHref" class="ex-md-img-ph__actions">
      <a
        v-if="node.imageHref"
        class="ex-md-img-ph__action"
        :href="node.imageHref"
        target="_blank"
        rel="noopener noreferrer"
      >
        {{ viewImageLabel }}
      </a>
      <a
        v-if="node.sourceHref"
        class="ex-md-img-ph__action"
        :href="node.sourceHref"
        target="_blank"
        rel="noopener noreferrer"
      >
        {{ openSourceLabel }}
      </a>
    </div>
  </figure>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import { t } from '@/infrastructure/i18n/t'
import ExcerptRemoteImagePlaceholder from '@/pages/detail/excerpt-markdown/ExcerptRemoteImagePlaceholder.vue'
import type { MdRemoteImagePlaceholder } from '@/pages/detail/excerpt-markdown/types'

defineOptions({ name: 'ExcerptRemoteImage' })

const props = defineProps<{
  node: MdRemoteImagePlaceholder
  /** block=独立图；inline=行内图 */
  layout: 'block' | 'inline'
}>()

/** pending=加载中；loaded=成功；error=失败后回退占位 */
const loadState = ref<'pending' | 'loaded' | 'error'>('pending')

watch(
  () => props.node.imageHref,
  () => {
    loadState.value = 'pending'
  }
)

const canRenderImg = computed(() => props.node.imageHref !== null)

const showPlaceholder = computed(() => !canRenderImg.value || loadState.value === 'error')

const placeholderReason = computed<'not_saved' | 'load_failed'>(() =>
  canRenderImg.value ? 'load_failed' : 'not_saved'
)

const rawAlt = computed(() => props.node.alt.trim())
const untitledLabel = computed(() => t('detail_excerpt_untitled_image'))
const openSourceLabel = computed(() => t('detail_excerpt_open_image_source'))

/** img / 无障碍名称：空 alt 用未命名图片文案 */
const accessibleAlt = computed(() => rawAlt.value || untitledLabel.value)

const hostLabel = computed(() => props.node.domain.trim())

function onImgLoad(): void {
  loadState.value = 'loaded'
}

function onImgError(): void {
  loadState.value = 'error'
}
</script>

<template>
  <ExcerptRemoteImagePlaceholder
    v-if="showPlaceholder"
    :node="node"
    :layout="layout"
    :reason="placeholderReason"
  />

  <a
    v-else-if="layout === 'inline' && node.imageHref"
    class="ex-md-remote-img-inline-link"
    :href="node.imageHref"
    target="_blank"
    rel="noopener noreferrer"
    :title="accessibleAlt"
  >
    <img
      class="ex-md-remote-img-inline"
      :src="node.imageHref"
      :alt="accessibleAlt"
      loading="lazy"
      decoding="async"
      referrerpolicy="no-referrer"
      @load="onImgLoad"
      @error="onImgError"
    />
  </a>

  <figure v-else-if="node.imageHref" class="ex-md-remote-img">
    <a
      class="ex-md-remote-img__media-link"
      :href="node.imageHref"
      target="_blank"
      rel="noopener noreferrer"
    >
      <span
        class="ex-md-remote-img__frame"
        :class="{ 'ex-md-remote-img__frame--loaded': loadState === 'loaded' }"
      >
        <img
          class="ex-md-remote-img__img"
          :src="node.imageHref"
          :alt="accessibleAlt"
          loading="lazy"
          decoding="async"
          referrerpolicy="no-referrer"
          @load="onImgLoad"
          @error="onImgError"
        />
      </span>
    </a>
    <figcaption class="ex-md-remote-img__caption">
      <p v-if="rawAlt" class="ex-md-remote-img__alt" :title="rawAlt">{{ rawAlt }}</p>
      <p v-if="hostLabel" class="ex-md-remote-img__host">{{ hostLabel }}</p>
      <div v-if="node.sourceHref" class="ex-md-remote-img__actions">
        <a
          class="ex-md-remote-img__action"
          :href="node.sourceHref"
          target="_blank"
          rel="noopener noreferrer"
        >
          {{ openSourceLabel }}
        </a>
      </div>
    </figcaption>
  </figure>
</template>

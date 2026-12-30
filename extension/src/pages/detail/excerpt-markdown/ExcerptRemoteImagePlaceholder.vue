<script setup lang="ts">
import { computed } from 'vue'

import type { MemoryMediaFailureCode } from '@/application/memory/load-excerpt-media-display'
import { t } from '@/infrastructure/i18n/t'
import AppIcon from '@/ui/icons/AppIcon.vue'
import { excerptMediaFailureMessageKey } from '@/pages/detail/excerpt-markdown/excerpt-media-failure-copy'
import type { MdRemoteImagePlaceholder } from '@/pages/detail/excerpt-markdown/types'

defineOptions({ name: 'ExcerptRemoteImagePlaceholder' })

const props = withDefaults(
  defineProps<{
    node: MdRemoteImagePlaceholder
    /** block=独立占位；inline=与正文同段的紧凑占位 */
    layout: 'block' | 'inline'
    /** not_saved=不安全协议等未渲染；load_failed=img 加载失败；media_failure=本机 ref 失败分类 */
    reason?: 'not_saved' | 'load_failed' | 'media_failure' | 'cloud_pending'
    failureCode?: MemoryMediaFailureCode | null
    refId?: string | null
    canRetry?: boolean
    canManualSave?: boolean
    actionPending?: boolean
  }>(),
  {
    reason: 'not_saved',
    failureCode: null,
    refId: null,
    canRetry: false,
    canManualSave: false,
    actionPending: false
  }
)

const emit = defineEmits<{
  retry: []
}>()

const statusLabel = computed(() => {
  if (props.reason === 'cloud_pending') {
    return t('detail_excerpt_media_cloud_pending')
  }
  if (props.reason === 'media_failure') {
    return t(excerptMediaFailureMessageKey(props.failureCode))
  }
  if (props.reason === 'load_failed') {
    return t('detail_excerpt_image_load_failed')
  }
  return t('detail_excerpt_image_not_saved')
})
const untitledLabel = computed(() => t('detail_excerpt_untitled_image'))
const viewImageLabel = computed(() => t('detail_excerpt_view_original_image'))
const openSourceLabel = computed(() => t('detail_excerpt_open_image_source'))
const retryLabel = computed(() => t('detail_excerpt_media_retry'))
const manualSaveLabel = computed(() => t('detail_excerpt_media_manual_save'))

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

/** 行内紧凑：优先原图，其次来源（不安全图 + 安全来源时须可点） */
const inlineActionHref = computed(() => props.node.imageHref || props.node.sourceHref)

function onActionClick(): void {
  if (props.actionPending) {
    return
  }
  emit('retry')
}
</script>

<template>
  <span
    v-if="layout === 'inline'"
    class="ex-md-img-ph ex-md-img-ph--inline"
    :title="accessibleName"
  >
    <AppIcon name="image" size="14px" />
    <a
      v-if="inlineActionHref && !canRetry && !canManualSave"
      class="ex-md-img-ph__status-link ui-focus-ring--radius-2px"
      :href="inlineActionHref"
      target="_blank"
      rel="noopener noreferrer"
      :aria-label="accessibleName"
    >
      {{ statusLabel }}
    </a>
    <span v-else class="ex-md-img-ph__status" role="img" :aria-label="accessibleName">
      {{ statusLabel }}
    </span>
    <button
      v-if="canManualSave"
      type="button"
      class="ex-md-img-ph__btn ui-focus-ring--radius-2px"
      :disabled="actionPending"
      :title="manualSaveLabel"
      :aria-label="manualSaveLabel"
      @click="onActionClick"
    >
      <AppIcon name="download" size="14px" />
      {{ manualSaveLabel }}
    </button>
    <button
      v-else-if="canRetry"
      type="button"
      class="ex-md-img-ph__btn ui-focus-ring--radius-2px"
      :disabled="actionPending"
      :title="retryLabel"
      :aria-label="retryLabel"
      @click="onActionClick"
    >
      <AppIcon name="refresh" size="14px" />
    </button>
  </span>

  <figure v-else class="ex-md-img-ph ex-md-img-ph--block">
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
    <div
      v-if="node.imageHref || node.sourceHref || canRetry || canManualSave"
      class="ex-md-img-ph__actions"
    >
      <button
        v-if="canManualSave"
        type="button"
        class="ex-md-img-ph__btn ui-focus-ring--radius-2px"
        :disabled="actionPending"
        :title="manualSaveLabel"
        :aria-label="manualSaveLabel"
        @click="onActionClick"
      >
        <AppIcon name="download" size="14px" />
        {{ manualSaveLabel }}
      </button>
      <button
        v-else-if="canRetry"
        type="button"
        class="ex-md-img-ph__btn ui-focus-ring--radius-2px"
        :disabled="actionPending"
        :title="retryLabel"
        :aria-label="retryLabel"
        @click="onActionClick"
      >
        <AppIcon name="refresh" size="14px" />
        {{ retryLabel }}
      </button>
      <a
        v-if="node.imageHref"
        class="ex-md-img-ph__action ui-focus-ring--radius-2px"
        :href="node.imageHref"
        target="_blank"
        rel="noopener noreferrer"
      >
        {{ viewImageLabel }}
      </a>
      <a
        v-if="node.sourceHref"
        class="ex-md-img-ph__action ui-focus-ring--radius-2px"
        :href="node.sourceHref"
        target="_blank"
        rel="noopener noreferrer"
      >
        {{ openSourceLabel }}
      </a>
    </div>
  </figure>
</template>

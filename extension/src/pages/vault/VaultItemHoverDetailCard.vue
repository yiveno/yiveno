<script setup lang="ts">
/**
 * Vault 悬浮详情卡：纯展示；pointer-events:none 不拦卡片点击与操作钮。
 */
import { computed, onUnmounted, ref, watch } from 'vue'

import { getRegionPreview } from '@/infrastructure/messaging/background-client'
import { t } from '@/infrastructure/i18n/t'
import type {
  VaultHoverDetailFields,
  VaultHoverDetailPlacement
} from '@/pages/vault/vault-item-hover-detail'

defineOptions({ name: 'VaultItemHoverDetailCard' })

const props = defineProps<{
  visible: boolean
  fields: VaultHoverDetailFields | null
  placement: VaultHoverDetailPlacement | null
}>()

const regionPreviewDataUrl = ref<string | null>(null)
const regionPreviewLoading = ref(false)
let regionPreviewRequestToken = 0

const style = computed(() => {
  const placed = props.placement
  if (!placed) {
    return undefined
  }
  return {
    top: `${placed.top}px`,
    left: `${placed.left}px`,
    width: `${placed.width}px`,
    maxHeight: `${placed.maxHeight}px`
  }
})

async function loadRegionPreview(memoryItemId: string): Promise<void> {
  const token = ++regionPreviewRequestToken
  regionPreviewLoading.value = true
  regionPreviewDataUrl.value = null
  try {
    const response = await getRegionPreview({ memoryItemId })
    if (token !== regionPreviewRequestToken) {
      return
    }
    if (response.ok && 'dataUrl' in response && typeof response.dataUrl === 'string') {
      regionPreviewDataUrl.value = response.dataUrl
    } else {
      regionPreviewDataUrl.value = null
    }
  } catch {
    if (token === regionPreviewRequestToken) {
      regionPreviewDataUrl.value = null
    }
  } finally {
    if (token === regionPreviewRequestToken) {
      regionPreviewLoading.value = false
    }
  }
}

watch(
  () =>
    props.visible && props.fields?.regionPreviewMemoryItemId
      ? props.fields.regionPreviewMemoryItemId
      : null,
  memoryItemId => {
    regionPreviewRequestToken += 1
    regionPreviewDataUrl.value = null
    regionPreviewLoading.value = false
    if (memoryItemId) {
      void loadRegionPreview(memoryItemId)
    }
  },
  { immediate: true }
)

onUnmounted(() => {
  regionPreviewRequestToken += 1
})

const showRegionShot = computed(
  () => Boolean(regionPreviewDataUrl.value) && !regionPreviewLoading.value
)
</script>

<template>
  <Teleport to="body">
    <aside
      v-if="visible && fields && placement"
      class="vault-hover-detail"
      :style="style"
      role="note"
      :aria-label="t('vault_hover_detail_aria')"
      aria-hidden="true"
    >
      <!-- 内容组 -->
      <section
        v-if="fields.contentText || fields.note || showRegionShot"
        class="vault-hover-detail__group"
      >
        <p v-if="fields.contentText" class="vault-hover-detail__content">
          {{ fields.contentText }}
        </p>
        <p v-if="fields.contentTruncated" class="vault-hover-detail__truncate-hint">
          {{ t('vault_hover_excerpt_truncated_hint') }}
        </p>
        <p v-if="fields.note" class="vault-hover-detail__row">
          <span class="vault-hover-detail__label">{{ t('vault_hover_label_note') }}</span>
          <span class="vault-hover-detail__value">{{ fields.note }}</span>
        </p>
        <div v-if="showRegionShot" class="vault-hover-detail__shot">
          <img :src="regionPreviewDataUrl!" alt="" />
        </div>
      </section>

      <!-- 来源组 -->
      <section
        v-if="fields.sourceTitle || fields.domain || fields.url || fields.folderPath"
        class="vault-hover-detail__group"
      >
        <p class="vault-hover-detail__group-label">{{ t('vault_hover_label_source') }}</p>
        <p v-if="fields.sourceTitle" class="vault-hover-detail__row">
          <span class="vault-hover-detail__label">{{ t('vault_hover_label_source_title') }}</span>
          <span class="vault-hover-detail__value">{{ fields.sourceTitle }}</span>
        </p>
        <p v-if="fields.domain" class="vault-hover-detail__row">
          <span class="vault-hover-detail__value vault-hover-detail__value--muted">{{
            fields.domain
          }}</span>
        </p>
        <p
          v-if="fields.url"
          class="vault-hover-detail__row vault-hover-detail__url"
          :title="fields.url"
        >
          <span class="vault-hover-detail__value vault-hover-detail__value--url">{{
            fields.url
          }}</span>
        </p>
        <p v-if="fields.folderPath" class="vault-hover-detail__row">
          <span class="vault-hover-detail__label">{{ t('vault_hover_label_folder') }}</span>
          <span class="vault-hover-detail__value">{{ fields.folderPath }}</span>
        </p>
      </section>

      <!-- 时间组 -->
      <section
        v-if="fields.primaryTimeValue || fields.updatedTimeValue"
        class="vault-hover-detail__group vault-hover-detail__group--time"
      >
        <p v-if="fields.primaryTimeValue" class="vault-hover-detail__row">
          <span class="vault-hover-detail__label">{{ t(fields.primaryTimeLabelKey) }}</span>
          <span class="vault-hover-detail__value">{{ fields.primaryTimeValue }}</span>
        </p>
        <p v-if="fields.updatedTimeValue" class="vault-hover-detail__row">
          <span class="vault-hover-detail__label">{{ t('vault_hover_label_updated_at') }}</span>
          <span class="vault-hover-detail__value">{{ fields.updatedTimeValue }}</span>
        </p>
      </section>
    </aside>
  </Teleport>
</template>

<style scoped>
.vault-hover-detail {
  position: fixed;
  z-index: 10000;
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
  box-sizing: border-box;
  padding: var(--space-sm) var(--space-md);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  color: var(--on-surface);
  background: var(--surface);
  pointer-events: none;
  overflow: auto;
  box-shadow: var(--elevation-2, 0 8px 24px color-mix(in srgb, var(--on-surface) 16%, transparent));
}

.vault-hover-detail__group {
  display: flex;
  flex-direction: column;
  gap: var(--space-2xs);
  min-width: 0;
}

.vault-hover-detail__group + .vault-hover-detail__group {
  padding-top: var(--space-xs);
  border-top: 1px solid var(--border-muted, var(--border));
}

.vault-hover-detail__group-label {
  margin: 0;
  font-size: var(--text-caption, 12px);
  font-weight: var(--font-weight-semibold);
  line-height: var(--leading-snug);
  color: var(--on-surface-muted);
}

.vault-hover-detail__content {
  margin: 0;
  font-size: var(--text-body);
  line-height: var(--leading-snug);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.vault-hover-detail__truncate-hint {
  margin: 0;
  font-size: var(--text-caption, 12px);
  color: var(--on-surface-muted);
}

.vault-hover-detail__row {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2xs) var(--space-xs);
  min-width: 0;
  margin: 0;
  font-size: var(--text-caption, 12px);
  line-height: var(--leading-snug);
}

.vault-hover-detail__label {
  flex-shrink: 0;
  color: var(--on-surface-muted);
}

.vault-hover-detail__value {
  min-width: 0;
  overflow-wrap: anywhere;
}

.vault-hover-detail__value--muted {
  color: var(--on-surface-muted);
}

.vault-hover-detail__value--url {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 11px;
  line-height: 1.4;
  overflow-wrap: anywhere;
  word-break: break-all;
}

.vault-hover-detail__url {
  user-select: text;
}

.vault-hover-detail__shot {
  max-height: 160px;
  margin-top: var(--space-2xs);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  overflow: hidden;
}

.vault-hover-detail__shot img {
  display: block;
  width: 100%;
  height: auto;
  max-height: 160px;
  object-fit: contain;
  background: var(--surface-chrome);
}
</style>

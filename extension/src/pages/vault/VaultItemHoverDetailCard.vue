<script setup lang="ts">
/**
 * Vault 悬浮详情卡：popover=hint + CSS anchor（实例锚名）；pointer-events:none 不拦点击。
 * 内容数据加载（区域截图）保留；进出场交给 UA popover / CSS。
 */
import { computed, ref, watch } from 'vue'

import { getRegionPreview } from '@/infrastructure/messaging/background-client'
import { t } from '@/infrastructure/i18n/t'
import VaultHighlightText from '@/ui/VaultHighlightText.vue'
import type { VaultHoverDetailFields } from '@/pages/vault/vault-item-hover-detail'
import { VAULT_HOVER_DETAIL_WIDTH_PX } from '@/pages/vault/vault-item-hover-detail'

defineOptions({ name: 'VaultItemHoverDetailCard' })

const props = defineProps<{
  /** 共享气泡 id；列表卡 interestfor 直绑 */
  previewId: string
  /** 当前 position-anchor 实例名（换卡更新，防抢锚） */
  anchorName: string
  visible: boolean
  fields: VaultHoverDetailFields | null
  /** 搜索高亮词项；空则正文/备注/来源等文本不高亮 */
  highlightTerms?: readonly string[] | null
}>()

const regionPreviewDataUrl = ref<string | null>(null)
const regionPreviewLoading = ref(false)
let regionPreviewRequestToken = 0

const renderFields = computed(() => (props.visible ? props.fields : null))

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
    props.visible && renderFields.value?.regionPreviewMemoryItemId
      ? renderFields.value.regionPreviewMemoryItemId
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

/**
 * 有 region id → 截图槽恒挂（aspect 预留）；图只填充。
 * 无 region id → 不挂空槽。loading/ready 两态盒高恒等（治 H10 卡内晚撑）。
 */
const showRegionShotSlot = computed(() => Boolean(renderFields.value?.regionPreviewMemoryItemId))

/** 图就绪才填 img；槽位本身由 showRegionShotSlot 预留。 */
const showRegionShot = computed(
  () => Boolean(regionPreviewDataUrl.value) && !regionPreviewLoading.value
)

/** 片段渲染用词项；未传 / undefined → null（不高亮）。 */
const resolvedHighlightTerms = computed(() => props.highlightTerms ?? null)

const hostStyle = computed(() => ({
  'position-anchor': props.anchorName,
  width: `min(${VAULT_HOVER_DETAIL_WIDTH_PX}px, calc(100vw - 16px))`
}))
</script>

<template>
  <aside
    :id="previewId"
    class="vault-hover-detail"
    :class="{ 'vault-hover-detail--open': visible && renderFields }"
    :style="hostStyle"
    popover="hint"
    role="note"
    :aria-label="t('vault_hover_detail_aria')"
    aria-hidden="true"
  >
    <template v-if="visible && renderFields">
      <span class="vault-hover-detail__arrow" aria-hidden="true" />

      <div class="vault-hover-detail__body">
        <!-- 内容组 -->
        <section
          v-if="renderFields.contentText || renderFields.note || showRegionShotSlot"
          class="vault-hover-detail__group"
        >
          <p v-if="renderFields.contentText" class="vault-hover-detail__content">
            <VaultHighlightText :text="renderFields.contentText" :terms="resolvedHighlightTerms" />
          </p>
          <p v-if="renderFields.contentTruncated" class="vault-hover-detail__truncate-hint">
            {{ t('vault_hover_excerpt_truncated_hint') }}
          </p>
          <p v-if="renderFields.note" class="vault-hover-detail__row">
            <span class="vault-hover-detail__label">{{ t('vault_hover_label_note') }}</span>
            <span class="vault-hover-detail__value">
              <VaultHighlightText :text="renderFields.note" :terms="resolvedHighlightTerms" />
            </span>
          </p>
          <div
            v-if="showRegionShotSlot"
            class="vault-hover-detail__shot"
            :data-shot-ready="showRegionShot ? 'true' : 'false'"
          >
            <img
              v-if="showRegionShot"
              :src="regionPreviewDataUrl!"
              alt=""
              width="320"
              height="180"
              decoding="async"
            />
          </div>
        </section>

        <!-- 来源组 -->
        <section
          v-if="
            renderFields.sourceTitle ||
            renderFields.domain ||
            renderFields.url ||
            renderFields.folderPath
          "
          class="vault-hover-detail__group"
        >
          <p class="vault-hover-detail__group-label">{{ t('vault_hover_label_source') }}</p>
          <p v-if="renderFields.sourceTitle" class="vault-hover-detail__row">
            <span class="vault-hover-detail__label">{{ t('vault_hover_label_source_title') }}</span>
            <span class="vault-hover-detail__value">
              <VaultHighlightText
                :text="renderFields.sourceTitle"
                :terms="resolvedHighlightTerms"
              />
            </span>
          </p>
          <p v-if="renderFields.domain" class="vault-hover-detail__row">
            <span class="vault-hover-detail__value vault-hover-detail__value--muted">
              <VaultHighlightText :text="renderFields.domain" :terms="resolvedHighlightTerms" />
            </span>
          </p>
          <p
            v-if="renderFields.url"
            class="vault-hover-detail__row vault-hover-detail__url"
            :title="renderFields.url"
          >
            <span class="vault-hover-detail__value vault-hover-detail__value--url">
              <VaultHighlightText :text="renderFields.url" :terms="resolvedHighlightTerms" />
            </span>
          </p>
          <p v-if="renderFields.folderPath" class="vault-hover-detail__row">
            <span class="vault-hover-detail__label">{{ t('vault_hover_label_folder') }}</span>
            <span class="vault-hover-detail__value">{{ renderFields.folderPath }}</span>
          </p>
        </section>

        <!-- 时间组 -->
        <section
          v-if="renderFields.primaryTimeValue || renderFields.updatedTimeValue"
          class="vault-hover-detail__group vault-hover-detail__group--time"
        >
          <p v-if="renderFields.primaryTimeValue" class="vault-hover-detail__row">
            <span class="vault-hover-detail__label">{{ t(renderFields.primaryTimeLabelKey) }}</span>
            <span
              class="vault-hover-detail__value"
              :title="renderFields.primaryTimeTitle || undefined"
              >{{ renderFields.primaryTimeValue }}</span
            >
          </p>
          <p v-if="renderFields.updatedTimeValue" class="vault-hover-detail__row">
            <span class="vault-hover-detail__label">{{ t('vault_hover_label_updated_at') }}</span>
            <span
              class="vault-hover-detail__value"
              :title="renderFields.updatedTimeTitle || undefined"
              >{{ renderFields.updatedTimeValue }}</span
            >
          </p>
        </section>
      </div>
    </template>
  </aside>
</template>

<style scoped>
.vault-hover-detail {
  inset: auto;

  /* 重置 UA popover 居中；贴实例锚；下方优先翻上 */
  box-sizing: border-box;
  max-height: min(70vh, 420px);
  margin: 0;
  padding: 0;
  border: none;
  border-radius: var(--radius-lg);
  color: var(--on-surface);
  background: transparent;
  opacity: 0;
  pointer-events: none;
  overflow: visible;
  position-area: block-end;
  position-try-fallbacks: flip-block;
  margin-block-start: var(--space-xs);
}

/* Top Layer（popover）：免写 z-index */
.vault-hover-detail--open {
  border: 1px solid var(--border-strong);
  background: var(--surface);
  opacity: 1;
  box-shadow: var(--shadow-ink-md);
}

.vault-hover-detail__body {
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
  box-sizing: border-box;
  max-height: min(70vh, 420px);
  padding: var(--space-sm) var(--space-md);
  border-radius: inherit;
  overflow: auto;
  overscroll-behavior: contain;
}

.vault-hover-detail__arrow {
  position: absolute;
  top: -6px;
  left: 24px;
  box-sizing: border-box;
  width: 10px;
  height: 10px;
  border: 1px solid var(--border-strong);
  border-right: none;
  border-bottom: none;
  background: var(--surface);
  transform: translateX(-50%) rotate(45deg);
}

.vault-hover-detail__group {
  display: flex;
  flex-direction: column;
  gap: var(--space-2xs);
  min-width: 0;
}

.vault-hover-detail__group + .vault-hover-detail__group {
  padding-top: var(--space-xs);
  border-top: 1px solid var(--border);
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
  font-family: var(--font-mono);
  font-size: var(--text-caption);
  line-height: 1.4;
  overflow-wrap: anywhere;
  word-break: break-all;
}

.vault-hover-detail__url {
  user-select: text;
}

.vault-hover-detail__shot {
  aspect-ratio: 16 / 9;
  width: 100%;
  max-height: 160px;
  margin-top: var(--space-2xs);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: color-mix(in srgb, var(--on-surface) 6%, var(--surface-chrome));
  overflow: hidden;
}

.vault-hover-detail__shot img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
  background: var(--surface-chrome);
}
</style>

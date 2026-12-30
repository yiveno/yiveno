<script setup lang="ts">
/**
 * 结果卡悬停预览：popover=hint + interestfor 隐式锚；等宽 cover 邻项改 CSS position-area / anchor-size。
 * 有本机截图才露内容（DEF-17）；加载中 / missing / 失败零可视。
 * 不访问目标站；仅读本机 GET_PAGE_PREVIEW。
 */
import { computed, onUnmounted, ref, watch } from 'vue'

import { isOpenableExternalSourceUrl } from '@/infrastructure/browser/active-tab-reader'
import { getChromeFaviconUrl } from '@/infrastructure/browser/chrome-favicon'
import { t } from '@/infrastructure/i18n/t'
import { getPagePreview } from '@/infrastructure/messaging/background-client'
import AppIcon from '@/ui/icons/AppIcon.vue'
import { MEMORY_TYPE_ICON_SIZE, resolveMemoryItemKindIcon } from '@/ui/icons/memory-type-icons'
import type { RecallCardModel } from '@/pages/sidepanel/RecallResultCard.vue'
import { RECALL_CARD_PREVIEW_HOVER_DELAY_MS } from '@/pages/sidepanel/recall-card-hover-preview'

defineOptions({ name: 'RecallCardHoverPreview' })

const props = defineProps<{
  card: RecallCardModel
  /** 气泡 id；调用方 interestfor 直绑 */
  previewId: string
  /** 实例锚名（dashed-ident），防同页多卡抢锚 */
  anchorName: string
}>()

const emit = defineEmits<{
  /** 浮层是否实际露内容（ready+有图且 popover open）；供锚定卡聚焦描边对齐 */
  layerPresenceChange: [present: boolean]
}>()

const objectUrl = ref<string | null>(null)
const loadState = ref<'idle' | 'loading' | 'ready' | 'missing'>('idle')
const popoverOpen = ref(false)

/** 仅图就绪且 popover 开才算「层在」；overlay 不防布局偏移。 */
const showPreviewContent = computed(
  () => loadState.value === 'ready' && Boolean(objectUrl.value) && popoverOpen.value
)

watch(
  showPreviewContent,
  present => {
    emit('layerPresenceChange', present)
  },
  { immediate: true }
)

const kindIcon = computed(() => resolveMemoryItemKindIcon(props.card.itemKind))

/**
 * 悬停预览查图 / 域名用的外部 URL。
 * 卡面 `url` 恒为 detail.html；截图按 sourceUrl（书签/摘录原文）存。
 */
function resolveHoverPreviewLookupUrl(card: RecallCardModel): string | null {
  const fromSource = card.sourceUrl?.trim()
  if (fromSource && isOpenableExternalSourceUrl(fromSource)) {
    return fromSource
  }
  const fromCardUrl = card.url?.trim()
  if (fromCardUrl && isOpenableExternalSourceUrl(fromCardUrl)) {
    return fromCardUrl
  }
  return null
}

const domainLine = computed(() => {
  const sub = props.card.subtitle.trim()
  if (sub) {
    return sub
  }
  try {
    const lookup = resolveHoverPreviewLookupUrl(props.card)
    if (lookup) {
      return new URL(lookup).hostname
    }
  } catch {
    // ignore
  }
  return ''
})

/**
 * 释放 objectUrl。
 * data: URL 上 URL.revokeObjectURL 是无操作，无需特判——勿「修复」成跳过。
 */
function revokeObjectUrl(): void {
  if (objectUrl.value) {
    URL.revokeObjectURL(objectUrl.value)
    objectUrl.value = null
  }
}

/**
 * 悬停预览诊断：单参数字符串（Chrome 扩展错误页会把第二参数对象串成 [object Object]）。
 */
function formatHoverPreviewDiag(
  kind: 'missing' | 'catch',
  fields: Record<string, string | number | boolean | undefined>
): string {
  const parts = Object.entries(fields)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => `${key}=${String(value)}`)
  return `[HoverPreview] loadPreview ${kind} ${parts.join(' ')}`
}

async function loadPreview(): Promise<void> {
  revokeObjectUrl()
  loadState.value = 'loading'
  const url = resolveHoverPreviewLookupUrl(props.card)
  if (!url) {
    loadState.value = 'missing'
    return
  }
  try {
    const response = await getPagePreview({ url })
    if (!popoverOpen.value) {
      return
    }
    const dataUrl =
      response.ok && 'dataUrl' in response && typeof response.dataUrl === 'string'
        ? response.dataUrl
        : undefined
    if (dataUrl && dataUrl.startsWith('data:image/')) {
      objectUrl.value = dataUrl
      loadState.value = 'ready'
      return
    }
    const errorCode =
      !response.ok && 'errorCode' in response && typeof response.errorCode === 'string'
        ? response.errorCode
        : undefined
    const diag = formatHoverPreviewDiag('missing', {
      cardId: props.card.id,
      url,
      ok: response.ok,
      errorCode,
      dataUrlType: dataUrl == null ? String(dataUrl) : Object.prototype.toString.call(dataUrl),
      dataUrlLength: typeof dataUrl === 'string' ? dataUrl.length : undefined,
      dataUrlPrefix: typeof dataUrl === 'string' ? dataUrl.slice(0, 30) : undefined,
      width: 'width' in response ? response.width : undefined,
      height: 'height' in response ? response.height : undefined
    })
    const expectedMissing = response.ok || errorCode === 'PAGE_PREVIEW_NOT_FOUND'
    if (expectedMissing) {
      // eslint-disable-next-line no-console -- 预期缺图诊断走 debug，非 warn
      console.debug(diag)
    } else {
      console.warn(diag)
    }
    loadState.value = 'missing'
  } catch (error) {
    console.warn(
      formatHoverPreviewDiag('catch', {
        cardId: props.card.id,
        url,
        error: error instanceof Error ? error.message : String(error)
      })
    )
    if (popoverOpen.value) {
      loadState.value = 'missing'
    }
  }
}

function onToggle(event: Event): void {
  const next = (event as ToggleEvent).newState === 'open'
  popoverOpen.value = next
  if (next) {
    void loadPreview()
    return
  }
  revokeObjectUrl()
  loadState.value = 'idle'
}

watch(
  () => props.card.id,
  () => {
    if (popoverOpen.value) {
      void loadPreview()
    }
  }
)

onUnmounted(() => {
  revokeObjectUrl()
})

/** interest-delay 与设计标准 §6.2.6 同源常量 */
const interestDelayStyle = computed(() => ({
  // 触发器侧写在壳上；此处仅文档化常量引用，避免魔法数漂移
  ['--recall-hover-preview-delay' as string]: `${RECALL_CARD_PREVIEW_HOVER_DELAY_MS}ms`
}))
</script>

<template>
  <!--
    popover=hint：Esc / 失趣由 UA；定位吃实例锚名 + position-area（下方优先翻上）。
    DEF-17：无图时气泡仍可能 open，但内容零高零边，不占可视层。
  -->
  <aside
    :id="previewId"
    class="recall-card-hover-preview"
    :class="{
      'recall-card-hover-preview--ready': showPreviewContent,
      'recall-card-hover-preview--bookmark': card.itemKind === 'bookmark',
      'recall-card-hover-preview--excerpt': card.itemKind === 'text_excerpt'
    }"
    :style="{
      ...interestDelayStyle,
      'position-anchor': anchorName
    }"
    popover="hint"
    role="note"
    :aria-label="t('recall_card_preview_aria')"
    aria-hidden="true"
    @toggle="onToggle"
    @pointerdown.stop
  >
    <div v-if="showPreviewContent" class="recall-card-hover-preview__body">
      <div
        class="recall-card-hover-preview__shot"
        data-shot-ready="true"
        data-media-state="ready"
        aria-hidden="true"
      >
        <img :src="objectUrl!" alt="" width="320" height="180" decoding="async" />
      </div>
      <div class="recall-card-hover-preview__meta">
        <div class="recall-card-hover-preview__title-row">
          <img
            v-if="card.itemKind === 'bookmark' && resolveHoverPreviewLookupUrl(card)"
            class="recall-card-hover-preview__favicon"
            :src="getChromeFaviconUrl(resolveHoverPreviewLookupUrl(card)!, 32)"
            alt=""
            width="16"
            height="16"
            loading="lazy"
            decoding="async"
          />
          <AppIcon
            v-else
            class="recall-card-hover-preview__type-icon"
            :name="kindIcon"
            :size="MEMORY_TYPE_ICON_SIZE"
          />
          <p class="recall-card-hover-preview__title">{{ card.title }}</p>
        </div>
        <p v-if="card.excerpt" class="recall-card-hover-preview__excerpt">{{ card.excerpt }}</p>
        <p v-else-if="card.note" class="recall-card-hover-preview__excerpt">{{ card.note }}</p>
        <div class="recall-card-hover-preview__foot">
          <span v-if="domainLine" class="recall-card-hover-preview__domain ui-ellipsis">{{
            domainLine
          }}</span>
          <time
            v-if="card.savedAtLabel"
            class="recall-card-hover-preview__saved"
            :datetime="card.savedAtIso"
            :title="card.savedAtTitle"
            >{{ card.savedAtLabel }}</time
          >
        </div>
        <p v-if="card.reasonLine" class="recall-card-hover-preview__reason">
          {{ card.reasonLine }}
        </p>
      </div>
    </div>
  </aside>
</template>

<style scoped>
.recall-card-hover-preview {
  inset: auto;

  /* 重置 UA popover 居中；贴实例锚；等宽盖邻项 */
  box-sizing: border-box;
  width: anchor-size(width);
  max-width: min(100vw - 16px, anchor-size(width));
  max-height: min(70vh, 420px);
  margin: 0;
  padding: 0;
  border: none;
  border-radius: var(--radius);
  background: transparent;
  pointer-events: none;
  overflow: auto;
  overscroll-behavior: contain;
  position-area: block-end;
  position-try-fallbacks: flip-block;
  margin-block-start: var(--space-xs);
}

/* Top Layer（popover）：免写 z-index；按资产类型取身份底/边，不依赖 --accent */
.recall-card-hover-preview--ready {
  --recall-preview-shot-bg: var(--asset-bookmark-preview-bg);
  --recall-preview-shot-border: var(--asset-bookmark-note-border);
  --recall-preview-meta-muted: var(--asset-bookmark-meta-muted);
  --recall-preview-note-text: var(--asset-bookmark-note-text);

  border: 1px solid var(--asset-bookmark-border);
  background: var(--asset-bookmark-bg);
  box-shadow: var(--shadow-ink-sm);
}

.recall-card-hover-preview--ready.recall-card-hover-preview--excerpt {
  --recall-preview-shot-bg: var(--asset-highlight-note-bg);
  --recall-preview-shot-border: var(--asset-highlight-note-border);
  --recall-preview-meta-muted: var(--asset-highlight-meta-muted);
  --recall-preview-note-text: var(--asset-highlight-note-text);

  border-color: var(--asset-highlight-border);
  background: var(--asset-highlight-bg);
}

.recall-card-hover-preview__type-icon {
  flex: 0 0 auto;
  color: var(--asset-bookmark);
}

.recall-card-hover-preview--excerpt .recall-card-hover-preview__type-icon {
  color: var(--asset-highlight);
}

.recall-card-hover-preview__body {
  display: flex;
  flex-direction: column;
  gap: var(--space-sm, 8px);
  padding: var(--space-sm, 8px);
}

/* DEF-17：有图才挂本槽；固定 aspect（对齐 Vault 16/9） */
.recall-card-hover-preview__shot {
  aspect-ratio: 16 / 9;
  width: 100%;
  max-height: 160px;
  border: 1px solid var(--recall-preview-shot-border, var(--asset-bookmark-note-border));
  border-radius: var(--radius-sm, 6px);
  background: var(--recall-preview-shot-bg, var(--asset-bookmark-preview-bg));
  overflow: hidden;
}

.recall-card-hover-preview__shot img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
  background: var(--recall-preview-shot-bg, var(--asset-bookmark-preview-bg));
  vertical-align: top;
}

.recall-card-hover-preview__meta {
  display: flex;
  flex-direction: column;

  /* 6px = --space-2xs(4) + 2px 发丝；数值不变 */
  gap: calc(var(--space-2xs) + 2px);
  min-width: 0;
}

.recall-card-hover-preview__title-row {
  display: flex;
  align-items: flex-start;
  gap: var(--space-xs);
  min-width: 0;
}

.recall-card-hover-preview__favicon {
  flex: 0 0 auto;
  margin-top: var(--space-3xs);
  border-radius: var(--radius-2xs);
}

.recall-card-hover-preview__title {
  margin: 0;
  font-size: var(--text-meta);
  font-weight: 600;
  line-height: 1.35;
  color: var(--on-surface);
  overflow-wrap: anywhere;
}

.recall-card-hover-preview__excerpt {
  display: -webkit-box;
  margin: 0;
  font-size: var(--text-caption);
  line-height: 1.45;
  color: var(--recall-preview-note-text, var(--asset-bookmark-note-text));
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 5;
}

.recall-card-hover-preview__foot {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--space-xs);
  font-size: var(--text-caption);
  color: var(--recall-preview-meta-muted, var(--asset-bookmark-meta-muted));
}

.recall-card-hover-preview__saved {
  flex: 0 0 auto;
}

.recall-card-hover-preview__reason {
  display: -webkit-box;
  margin: 0;
  font-size: var(--text-caption);
  line-height: 1.4;
  color: var(--recall-preview-meta-muted, var(--asset-bookmark-meta-muted));
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}
</style>

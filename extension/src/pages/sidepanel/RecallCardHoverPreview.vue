<script setup lang="ts">
/**
 * 结果卡悬停预览浮层：与 Vault 悬浮卡同构——固定 aspect-ratio 截图槽 + meta；
 * ready 只填 img，不整卡换 DOM（DEF-17）。
 * 不访问目标站；仅读本机 GET_PAGE_PREVIEW。
 */
import { computed, onUnmounted, ref, watch } from 'vue'

import { isOpenableExternalSourceUrl } from '@/infrastructure/browser/active-tab-reader'
import { getChromeFaviconUrl } from '@/infrastructure/browser/chrome-favicon'
import { t } from '@/infrastructure/i18n/t'
import { getPagePreview } from '@/infrastructure/messaging/background-client'
import AppIcon from '@/infrastructure/ui/icons/AppIcon.vue'
import type { AppIconName } from '@/infrastructure/ui/icons/icon-paths'
import type { RecallCardModel } from '@/pages/sidepanel/RecallResultCard.vue'
import {
  placeHoverPreviewInPanel,
  type HoverPreviewPlacement
} from '@/pages/sidepanel/recall-card-hover-preview'

defineOptions({ name: 'RecallCardHoverPreview' })

const props = defineProps<{
  card: RecallCardModel
  visible: boolean
  /** 锚定结果卡壳矩形（等宽盖邻项摆放） */
  anchorRect: DOMRect | null
  panelRect: DOMRect | null
}>()

const objectUrl = ref<string | null>(null)
const loadState = ref<'idle' | 'loading' | 'ready' | 'missing'>('idle')
const placement = ref<HoverPreviewPlacement | null>(null)

const kindIcon = computed<AppIconName>(() =>
  props.card.itemKind === 'bookmark' ? 'bookmark' : 'format_quote'
)

/**
 * 悬停预览查图 / 域名用的外部 URL。
 * 摘录卡 `card.url` 多为 detail.html；截图按 sourceUrl 存，须优先读 sourceUrl。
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

const previewStyle = computed(() => {
  const p = placement.value
  if (!p) {
    return undefined
  }
  return {
    top: `${p.top}px`,
    left: `${p.left}px`,
    width: `${p.width}px`,
    height: `${p.height}px`,
    maxHeight: `${p.maxHeight}px`
  }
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

function recomputePlacement(): void {
  if (!props.panelRect || !props.anchorRect) {
    placement.value = null
    return
  }
  placement.value = placeHoverPreviewInPanel({
    panel: props.panelRect,
    anchor: props.anchorRect
  })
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
    // 路径①：无 lookup URL（如摘录仅 detail.html）— 静默 fallback，不打日志
    loadState.value = 'missing'
    return
  }
  try {
    const response = await getPagePreview({ url })
    if (!props.visible) {
      return
    }
    // SW 回传 data URL（消息通道 JSON 序列化；Blob/ArrayBuffer 到不了面板）
    const dataUrl =
      response.ok && 'dataUrl' in response && typeof response.dataUrl === 'string'
        ? response.dataUrl
        : undefined
    if (dataUrl && dataUrl.startsWith('data:image/')) {
      objectUrl.value = dataUrl
      loadState.value = 'ready'
      return
    }
    // 路径②：有响应但无有效 dataUrl
    const diag = formatHoverPreviewDiag('missing', {
      cardId: props.card.id,
      url,
      ok: response.ok,
      dataUrlType: dataUrl == null ? String(dataUrl) : Object.prototype.toString.call(dataUrl),
      dataUrlLength: typeof dataUrl === 'string' ? dataUrl.length : undefined,
      dataUrlPrefix: typeof dataUrl === 'string' ? dataUrl.slice(0, 30) : undefined,
      width: 'width' in response ? response.width : undefined,
      height: 'height' in response ? response.height : undefined
    })
    // ok=true 但无图：SW 无缓存预览属预期 → debug；ok=false 才 warn
    if (response.ok) {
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
    if (props.visible) {
      loadState.value = 'missing'
    }
  }
}

watch(
  () => [props.visible, props.card.id, props.anchorRect, props.panelRect] as const,
  ([visible]) => {
    if (!visible) {
      revokeObjectUrl()
      loadState.value = 'idle'
      placement.value = null
      return
    }
    recomputePlacement()
    void loadPreview()
  }
)

onUnmounted(() => {
  revokeObjectUrl()
})
</script>

<template>
  <!-- AUD-14 / DEF-17：与 Vault 悬浮卡同构 — aside + 固定截图槽 + meta；ready 只填 img -->
  <aside
    v-if="visible && placement"
    class="recall-card-hover-preview"
    role="note"
    :aria-label="t('recall_card_preview_aria')"
    aria-hidden="true"
    :style="previewStyle"
    @pointerdown.stop
  >
    <div class="recall-card-hover-preview__body">
      <div
        class="recall-card-hover-preview__shot"
        :data-shot-ready="loadState === 'ready' && objectUrl ? 'true' : 'false'"
        :data-media-state="
          loadState === 'loading' ? 'loading' : loadState === 'ready' ? 'ready' : 'missing'
        "
        aria-hidden="true"
      >
        <img v-if="loadState === 'ready' && objectUrl" :src="objectUrl" alt="" decoding="async" />
      </div>
      <div class="recall-card-hover-preview__meta">
        <div class="recall-card-hover-preview__title-row">
          <img
            v-if="card.url && card.itemKind === 'bookmark'"
            class="recall-card-hover-preview__favicon"
            :src="getChromeFaviconUrl(card.url, 32)"
            alt=""
            width="16"
            height="16"
            loading="lazy"
            decoding="async"
          />
          <AppIcon v-else :name="kindIcon" size="16px" />
          <p class="recall-card-hover-preview__title">{{ card.title }}</p>
        </div>
        <p v-if="card.excerpt" class="recall-card-hover-preview__excerpt">{{ card.excerpt }}</p>
        <p v-else-if="card.note" class="recall-card-hover-preview__excerpt">{{ card.note }}</p>
        <div class="recall-card-hover-preview__foot">
          <span v-if="domainLine" class="recall-card-hover-preview__domain">{{ domainLine }}</span>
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
  position: fixed;
  z-index: 40;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--surface-card);
  pointer-events: none;
  overflow: auto;
  box-shadow: var(--shadow-ink-sm);
}

.recall-card-hover-preview__body {
  display: flex;
  flex-direction: column;
  gap: var(--space-sm, 8px);
  padding: var(--space-sm, 8px);
}

/* DEF-17：固定 aspect 截图槽（对齐 Vault 16/9）；ready 只填 img 不换 DOM */
.recall-card-hover-preview__shot {
  aspect-ratio: 16 / 9;
  width: 100%;
  max-height: 160px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm, 6px);
  background: color-mix(in srgb, var(--on-surface) 6%, var(--surface-2));
  overflow: hidden;
}

.recall-card-hover-preview__shot img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
  background: var(--surface-chrome);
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
  margin-top: 2px;
  border-radius: 2px;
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
  color: var(--on-surface-muted);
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
  color: var(--on-surface-muted);
}

.recall-card-hover-preview__domain {
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.recall-card-hover-preview__saved {
  flex: 0 0 auto;
}

.recall-card-hover-preview__reason {
  display: -webkit-box;
  margin: 0;
  font-size: var(--text-caption);
  line-height: 1.4;
  color: var(--on-surface-muted);
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}
</style>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'

import type { ExcerptMediaDisplayEntry } from '@/application/memory/load-excerpt-media-display'
import { t } from '@/infrastructure/i18n/t'
import ExcerptRemoteImagePlaceholder from '@/pages/detail/excerpt-markdown/ExcerptRemoteImagePlaceholder.vue'
import {
  excerptMediaCanManualSave,
  excerptMediaCanRetry
} from '@/pages/detail/excerpt-markdown/excerpt-media-failure-copy'
import { injectExcerptMediaSession } from '@/pages/detail/excerpt-markdown/excerpt-media-session'
import type { MdRemoteImagePlaceholder } from '@/pages/detail/excerpt-markdown/types'

defineOptions({ name: 'ExcerptRemoteImage' })

const props = defineProps<{
  node: MdRemoteImagePlaceholder
  /** block=独立图；inline=行内图 */
  layout: 'block' | 'inline'
}>()

const mediaSession = injectExcerptMediaSession()

/** 远程 img 加载态 */
const remoteLoadState = ref<'idle' | 'loading' | 'loaded' | 'error'>('idle')
/**
 * 显示层 src 锁：
 * - local_first：首帧即 blob，永不挂远程
 * - remote：远程显示（pending/fetching 或无本机）
 * - remote_kept：远程已成功后本机变 ready，不换 src
 * - swapped_local：远程失败/未完后原子切到 blob
 */
const displayMode = ref<'none' | 'local_first' | 'remote' | 'remote_kept' | 'swapped_local'>('none')
const displaySrc = ref<string | null>(null)
const aspectRatio = ref<string | null>(null)
const offscreenDecode: { img: HTMLImageElement | null } = { img: null }

const mediaEntry = computed((): ExcerptMediaDisplayEntry | null => {
  if (!mediaSession) {
    return null
  }
  return mediaSession.lookupByImageHref(props.node.imageHref)
})

const rawAlt = computed(() => props.node.alt.trim())
const untitledLabel = computed(() => t('detail_excerpt_untitled_image'))
const openSourceLabel = computed(() => t('detail_excerpt_open_image_source'))
const savingLabel = computed(() => t('detail_excerpt_media_saving'))
const cloudPendingLabel = computed(() => t('detail_excerpt_media_cloud_pending'))
const firstFrameLabel = computed(() => t('detail_excerpt_media_first_frame_only'))

const accessibleAlt = computed(() => rawAlt.value || untitledLabel.value)

/** 图注比较键：大小写不敏感，忽略空白与常见分隔符 */
function normalizeCaptionKey(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[\s._\-]+/g, '')
}

/** 域名主标签：medium.com → medium；images.openai.com → openai */
function hostPrimaryLabel(hostname: string): string {
  const parts = hostname.trim().toLowerCase().replace(/\.$/, '').split('.').filter(Boolean)
  if (parts.length === 0) {
    return ''
  }
  if (parts.length === 1) {
    return parts[0]!
  }
  return parts[parts.length - 2]!
}

function hostnameFromHref(href: string | null | undefined): string | null {
  if (!href) {
    return null
  }
  const parsed = URL.parse(href)
  const host = parsed?.hostname.trim()
  return host || null
}

function captionTokensEquivalent(a: string, b: string): boolean {
  const left = normalizeCaptionKey(a)
  const right = normalizeCaptionKey(b)
  return Boolean(left) && left === right
}

/** 图片 hostname（仅作 alt 冗余判定；永不作为独立图注行） */
const imageHost = computed(() => {
  const fromDomain = props.node.domain.trim()
  if (fromDomain) {
    return fromDomain
  }
  return hostnameFromHref(props.node.imageHref) ?? ''
})

/** 来源域名：仅 sourceHref 存在时显示，不编造、不用 CDN host 冒充 */
const sourceHostname = computed((): string | null => {
  return hostnameFromHref(props.node.sourceHref)
})

const sourceOpenLabel = computed(() => {
  const host = sourceHostname.value
  if (!host) {
    return openSourceLabel.value
  }
  return `${openSourceLabel.value} ${host}`
})

/**
 * 可见 alt：仅有实际说明价值时显示。
 * 与来源域名 / 来源主标签 / 图片 hostname / 图片主标签等价则抑制。
 */
const visibleAlt = computed((): string | null => {
  const alt = rawAlt.value
  if (!alt) {
    return null
  }
  const candidates: string[] = []
  const sourceHost = sourceHostname.value
  if (sourceHost) {
    candidates.push(sourceHost, hostPrimaryLabel(sourceHost))
  }
  const imgHost = imageHost.value
  if (imgHost) {
    candidates.push(imgHost, hostPrimaryLabel(imgHost))
  }
  if (candidates.some(c => captionTokensEquivalent(alt, c))) {
    return null
  }
  return alt
})

/** 本机 ready 且正在用本机/远程保真帧（不含「已保存」文案；仅 firstFrame 提示） */
const showLocalReadyFrame = computed(() => {
  const entry = mediaEntry.value
  if (!entry || entry.status !== 'ready') {
    return false
  }
  return (
    displayMode.value === 'local_first' ||
    displayMode.value === 'remote_kept' ||
    displayMode.value === 'swapped_local'
  )
})

const showCloudPendingSurface = computed(() => {
  const entry = mediaEntry.value
  return (
    entry != null &&
    (entry.status === 'cloud_pending' ||
      entry.status === 'cloud_fetching' ||
      entry.status === 'cloud_failed')
  )
})

const showSavingBadge = computed(() => {
  const entry = mediaEntry.value
  if (!entry) {
    return false
  }
  if (showCloudPendingSurface.value && entry.status !== 'cloud_failed') {
    return true
  }
  return (
    (entry.status === 'pending' || entry.status === 'fetching') &&
    (displayMode.value === 'remote' || displayMode.value === 'remote_kept')
  )
})

const statusBadgeLabel = computed(() => {
  const entry = mediaEntry.value
  if (showCloudPendingSurface.value && entry?.status !== 'cloud_failed') {
    return cloudPendingLabel.value
  }
  return savingLabel.value
})

/** 首帧-only 是实质信息损失，保留提示；普通 ready 沉默 */
const showFirstFrameBadge = computed(() =>
  Boolean(showLocalReadyFrame.value && mediaEntry.value?.firstFrameOnly)
)

const hasCaptionContent = computed(
  () =>
    Boolean(visibleAlt.value) ||
    showSavingBadge.value ||
    showFirstFrameBadge.value ||
    Boolean(sourceHostname.value)
)

const showPlaceholder = computed(() => {
  const entry = mediaEntry.value
  if (entry != null && (entry.status === 'cloud_pending' || entry.status === 'cloud_fetching')) {
    return true
  }
  if (
    entry?.status === 'failed' ||
    entry?.status === 'blocked_unsafe' ||
    entry?.status === 'cloud_failed'
  ) {
    return true
  }
  if (displayMode.value === 'none' && !props.node.imageHref) {
    return true
  }
  if (displayMode.value === 'remote' && remoteLoadState.value === 'error' && !entry?.objectUrl) {
    return true
  }
  if (displayMode.value === 'none' && !entry?.objectUrl && !props.node.imageHref) {
    return true
  }
  return displayMode.value === 'none' && !props.node.imageHref && !entry
})

const placeholderReason = computed<'not_saved' | 'load_failed' | 'media_failure' | 'cloud_pending'>(
  () => {
    const entry = mediaEntry.value
    if (entry && (entry.status === 'cloud_pending' || entry.status === 'cloud_fetching')) {
      return 'cloud_pending'
    }
    if (
      entry &&
      (entry.status === 'failed' ||
        entry.status === 'blocked_unsafe' ||
        entry.status === 'cloud_failed')
    ) {
      return 'media_failure'
    }
    if (props.node.imageHref && remoteLoadState.value === 'error') {
      return 'load_failed'
    }
    return 'not_saved'
  }
)

const frameStyle = computed((): Record<string, string> | undefined => {
  if (!aspectRatio.value) {
    return undefined
  }
  return { aspectRatio: aspectRatio.value }
})

/**
 * 供 <img width/height> 预留（浏览器据此锁 aspect，减 CLS）。
 * 有自然尺寸优先；未知时 inline 用 1:1、block 用 16:9（显示几何仍由 CSS / frame 管）。
 */
const imgIntrinsicSize = computed((): { width: number; height: number } => {
  const entry = mediaEntry.value
  if (entry?.width && entry.height && entry.width > 0 && entry.height > 0) {
    return { width: entry.width, height: entry.height }
  }
  if (aspectRatio.value) {
    const parts = aspectRatio.value.split('/').map(s => Number(s.trim()))
    if (parts.length === 2 && parts[0]! > 0 && parts[1]! > 0) {
      return { width: Math.round(parts[0]!), height: Math.round(parts[1]!) }
    }
  }
  return props.layout === 'inline' ? { width: 1, height: 1 } : { width: 16, height: 9 }
})

const canShowImg = computed(
  () =>
    Boolean(displaySrc.value) &&
    (displayMode.value === 'local_first' ||
      displayMode.value === 'remote' ||
      displayMode.value === 'remote_kept' ||
      displayMode.value === 'swapped_local')
)

function lockAspect(width: number, height: number): void {
  if (width > 0 && height > 0) {
    aspectRatio.value = `${width} / ${height}`
  }
}

/** 块图首帧即 16/9 预留（与 CSS 默认一致）；有自然尺寸后再 lockAspect 覆盖。 */
function ensureBlockAspectReserve(): void {
  if (props.layout !== 'block') {
    return
  }
  if (!aspectRatio.value) {
    aspectRatio.value = '16 / 9'
  }
}

function cancelOffscreenDecode(): void {
  if (offscreenDecode.img) {
    offscreenDecode.img.onload = null
    offscreenDecode.img.onerror = null
    offscreenDecode.img.src = ''
    offscreenDecode.img = null
  }
}

function applyLocalFirst(entry: ExcerptMediaDisplayEntry): void {
  if (!entry.objectUrl) {
    return
  }
  cancelOffscreenDecode()
  displayMode.value = 'local_first'
  displaySrc.value = entry.objectUrl
  remoteLoadState.value = 'idle'
  if (entry.width && entry.height) {
    lockAspect(entry.width, entry.height)
  } else {
    ensureBlockAspectReserve()
  }
}

function applyRemote(): void {
  if (!props.node.imageHref) {
    displayMode.value = 'none'
    displaySrc.value = null
    return
  }
  ensureBlockAspectReserve()
  displayMode.value = 'remote'
  displaySrc.value = props.node.imageHref
  remoteLoadState.value = 'loading'
}

function atomicSwapToLocal(entry: ExcerptMediaDisplayEntry): void {
  if (!entry.objectUrl) {
    return
  }
  cancelOffscreenDecode()
  const img = new Image()
  offscreenDecode.img = img
  img.decoding = 'async'
  img.onload = () => {
    if (offscreenDecode.img !== img) {
      return
    }
    if (img.naturalWidth > 0 && img.naturalHeight > 0) {
      lockAspect(img.naturalWidth, img.naturalHeight)
    } else if (entry.width && entry.height) {
      lockAspect(entry.width, entry.height)
    }
    displayMode.value = 'swapped_local'
    displaySrc.value = entry.objectUrl
    remoteLoadState.value = 'idle'
    offscreenDecode.img = null
  }
  img.onerror = () => {
    if (offscreenDecode.img !== img) {
      return
    }
    // 解码失败仍尝试直挂 blob（诚实：至少尝试本机）
    if (entry.width && entry.height) {
      lockAspect(entry.width, entry.height)
    }
    displayMode.value = 'swapped_local'
    displaySrc.value = entry.objectUrl
    offscreenDecode.img = null
  }
  img.src = entry.objectUrl
}

function syncFromMediaEntry(entry: ExcerptMediaDisplayEntry | null): void {
  // 已 local_first / swapped：只更新徽章相关，不换 src
  if (displayMode.value === 'local_first' || displayMode.value === 'swapped_local') {
    if (entry?.objectUrl && entry.width && entry.height && !aspectRatio.value) {
      lockAspect(entry.width, entry.height)
    }
    return
  }

  // 远程已成功加载：本机变 ready → 不换 src，只标已保存
  if (displayMode.value === 'remote' && remoteLoadState.value === 'loaded') {
    if (entry?.status === 'ready' && entry.objectUrl) {
      displayMode.value = 'remote_kept'
    }
    return
  }

  if (displayMode.value === 'remote_kept') {
    return
  }

  // 首帧决策
  if (entry?.status === 'ready' && entry.objectUrl) {
    if (
      displayMode.value === 'remote' &&
      (remoteLoadState.value === 'loading' || remoteLoadState.value === 'error')
    ) {
      atomicSwapToLocal(entry)
      return
    }
    if (displayMode.value === 'none' || displayMode.value === 'remote') {
      applyLocalFirst(entry)
      return
    }
  }

  if (entry?.status === 'failed' || entry?.status === 'blocked_unsafe') {
    displayMode.value = 'none'
    displaySrc.value = null
    return
  }

  if (
    entry?.status === 'cloud_pending' ||
    entry?.status === 'cloud_fetching' ||
    entry?.status === 'cloud_failed'
  ) {
    if (entry.width && entry.height) {
      lockAspect(entry.width, entry.height)
    } else {
      ensureBlockAspectReserve()
    }
    displayMode.value = 'none'
    displaySrc.value = null
    return
  }

  // pending / fetching / 无 entry：可远程显示
  if (props.node.imageHref) {
    if (displayMode.value !== 'remote') {
      applyRemote()
    }
    return
  }

  displayMode.value = 'none'
  displaySrc.value = null
}

watch(
  () => [props.node.imageHref, mediaEntry.value] as const,
  () => {
    // 切图时重置（同会话换 href）
    const entry = mediaEntry.value
    if (
      displayMode.value === 'local_first' ||
      displayMode.value === 'swapped_local' ||
      displayMode.value === 'remote_kept'
    ) {
      // href 未变则保持；href 变则下面 sync 会重选
      if (displaySrc.value && entry?.objectUrl === displaySrc.value) {
        return
      }
      if (displayMode.value === 'remote_kept' && entry?.status === 'ready') {
        return
      }
    }
    syncFromMediaEntry(entry)
  },
  { immediate: true, deep: true }
)

watch(
  () => props.node.imageHref,
  (next, prev) => {
    if (next === prev) {
      return
    }
    cancelOffscreenDecode()
    remoteLoadState.value = 'idle'
    displayMode.value = 'none'
    displaySrc.value = null
    aspectRatio.value = null
    syncFromMediaEntry(mediaEntry.value)
  }
)

onBeforeUnmount(() => {
  cancelOffscreenDecode()
})

function onImgLoad(event: Event): void {
  const img = event.target as HTMLImageElement | null
  if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
    lockAspect(img.naturalWidth, img.naturalHeight)
  }
  if (displayMode.value === 'remote') {
    remoteLoadState.value = 'loaded'
    const entry = mediaEntry.value
    if (entry?.status === 'ready' && entry.objectUrl) {
      displayMode.value = 'remote_kept'
    }
  }
}

function onImgError(): void {
  if (displayMode.value === 'remote') {
    remoteLoadState.value = 'error'
    const entry = mediaEntry.value
    if (entry?.status === 'ready' && entry.objectUrl) {
      atomicSwapToLocal(entry)
      return
    }
  }
}

async function onRetry(): Promise<void> {
  const entry = mediaEntry.value
  if (!entry || !mediaSession) {
    return
  }
  if (
    !excerptMediaCanRetry(entry.status, entry.failureCode) &&
    !excerptMediaCanManualSave(entry.status, entry.failureCode)
  ) {
    return
  }
  await mediaSession.requestRetry(entry.refId)
}

const retryPending = computed(() => {
  const entry = mediaEntry.value
  if (!entry || !mediaSession) {
    return false
  }
  return mediaSession.pendingActionIds.value.has(entry.refId)
})

/** 测试钩子：当前展示 src（勿用于生产文案） */
defineExpose({
  displaySrc,
  displayMode,
  aspectRatio,
  mediaEntry
})
</script>

<template>
  <ExcerptRemoteImagePlaceholder
    v-if="showPlaceholder"
    :node="node"
    :layout="layout"
    :reason="placeholderReason"
    :failure-code="mediaEntry?.failureCode ?? null"
    :ref-id="mediaEntry?.refId ?? null"
    :can-retry="
      Boolean(mediaEntry && excerptMediaCanRetry(mediaEntry.status, mediaEntry.failureCode))
    "
    :can-manual-save="
      Boolean(mediaEntry && excerptMediaCanManualSave(mediaEntry.status, mediaEntry.failureCode))
    "
    :action-pending="retryPending"
    @retry="onRetry"
  />

  <a
    v-else-if="layout === 'inline' && canShowImg && displaySrc"
    class="ex-md-remote-img-inline-link ui-focus-ring--radius-2px"
    :href="node.imageHref || displaySrc"
    target="_blank"
    rel="noopener noreferrer"
    :title="accessibleAlt"
  >
    <img
      class="ex-md-remote-img-inline"
      :src="displaySrc"
      :alt="accessibleAlt"
      :width="imgIntrinsicSize.width"
      :height="imgIntrinsicSize.height"
      loading="lazy"
      decoding="async"
      referrerpolicy="no-referrer"
      @load="onImgLoad"
      @error="onImgError"
    />
    <span v-if="showSavingBadge" class="ex-md-remote-img__badge ex-md-remote-img__badge--inline">{{
      statusBadgeLabel
    }}</span>
    <span
      v-else-if="showFirstFrameBadge"
      class="ex-md-remote-img__badge ex-md-remote-img__badge--inline"
      >{{ firstFrameLabel }}</span
    >
  </a>

  <figure v-else-if="canShowImg && displaySrc" class="ex-md-remote-img">
    <a
      class="ex-md-remote-img__media-link ui-focus-ring--radius-sm"
      :href="node.imageHref || displaySrc"
      target="_blank"
      rel="noopener noreferrer"
    >
      <span
        class="ex-md-remote-img__frame"
        :class="{
          'ex-md-remote-img__frame--loaded':
            displayMode === 'local_first' ||
            displayMode === 'swapped_local' ||
            remoteLoadState === 'loaded' ||
            displayMode === 'remote_kept',
          'ex-md-remote-img__frame--locked': Boolean(aspectRatio)
        }"
        :style="frameStyle"
      >
        <img
          class="ex-md-remote-img__img"
          :src="displaySrc"
          :alt="accessibleAlt"
          :width="imgIntrinsicSize.width"
          :height="imgIntrinsicSize.height"
          loading="lazy"
          decoding="async"
          referrerpolicy="no-referrer"
          @load="onImgLoad"
          @error="onImgError"
        />
      </span>
    </a>
    <figcaption v-if="hasCaptionContent" class="ex-md-remote-img__caption">
      <p v-if="visibleAlt" class="ex-md-remote-img__alt" :title="visibleAlt">{{ visibleAlt }}</p>
      <p v-if="showSavingBadge" class="ex-md-remote-img__status">{{ statusBadgeLabel }}</p>
      <p v-else-if="showFirstFrameBadge" class="ex-md-remote-img__status">
        {{ firstFrameLabel }}
      </p>
      <div v-if="sourceHostname && node.sourceHref" class="ex-md-remote-img__actions">
        <a
          class="ex-md-remote-img__action ui-focus-ring--radius-2px"
          :href="node.sourceHref"
          target="_blank"
          rel="noopener noreferrer"
          :aria-label="sourceOpenLabel"
          :title="sourceOpenLabel"
        >
          {{ sourceHostname }}
        </a>
      </div>
    </figcaption>
  </figure>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'

import type { RecallHighlightPart } from '@/core/recall/highlight-recall-text'
import { isOpenableExternalSourceUrl } from '@/infrastructure/browser/active-tab-reader'
import { t } from '@/infrastructure/i18n/t'
import AppIcon from '@/ui/icons/AppIcon.vue'
import {
  buildRecallEvidencePayload,
  scheduleRecallEvidenceWhenVisible
} from '@/pages/sidepanel/recall-result-card-evidence'
import { resolveRecallCardClickAction } from '@/pages/sidepanel/recall-result-card-interaction'
import {
  RECALL_CARD_PREVIEW_HOVER_DELAY_MS,
  recallHoverPreviewAnchorName,
  recallHoverPreviewElementId
} from '@/pages/sidepanel/recall-card-hover-preview'
import RecallCardHoverPreview from '@/pages/sidepanel/RecallCardHoverPreview.vue'
import RecallHighlightText from '@/pages/sidepanel/RecallHighlightText.vue'
import TypeCard from '@/ui/TypeCard.vue'

/** 找回结果卡展示模型（含可选折叠组）。 */
export interface RecallCardModel {
  id: string
  /** 条目种类：驱动摘录 / 书签两套视觉 */
  itemKind: 'bookmark' | 'text_excerpt'
  title: string
  subtitle: string
  url: string
  /**
   * 摘录源站 URL（可见次要动作「打开原文」）；书签无——主 `url` 已是源站。
   * 契约：与 MemoryItem.payload.sourceUrl 一致，不经展示缩短。
   */
  sourceUrl?: string
  excerpt?: string
  note?: string
  typeLabel: string
  titleParts: RecallHighlightPart[]
  subtitleParts: RecallHighlightPart[]
  excerptParts: RecallHighlightPart[]
  noteParts: RecallHighlightPart[]
  /** ≥2 时展示集合样式 */
  duplicateTotalCount?: number
  duplicateLabel?: string
  siblings?: RecallCardModel[]
  /** ISO 保存时间（TTE ECS 打分） */
  savedAtIso?: string
  /** 保存时间展示（相对，经 i18n） */
  savedAtLabel?: string
  /** 保存时间绝对值（title / 读屏） */
  savedAtTitle?: string
  /** 命中理由单行（Explain；TTE ECS） */
  reasonLine?: string
  /** 匹配字段键（TTE reason codes） */
  reasonCodes?: string[]
  /**
   * 命题转述行（Q1，已决策）：label 为 memory_note 字段短标签，text 为命题文本（≤200 字符）。
   * 仅命题命中的卡有此字段。
   */
  noteProvenanceLine?: { label: string; text: string }
  /** 候选排序位（TTE rank） */
  telemetryRank?: number
  /** Memory owner（书签 bkog 预览） */
  ownerId?: string
}

defineOptions({ name: 'RecallResultCard' })

const props = defineProps<{
  card: RecallCardModel
  resultDomId: string
  keyboardSelected: boolean
  topPick?: boolean
  compact?: boolean
  expanded: boolean
  expandLabel: string
  collapseLabel: string
  noteFieldLabel: string
}>()

const emit = defineEmits<{
  open: [payload: { id: string; url: string; openInNewTab: boolean; rank?: number }]
  toggleExpand: []
  evidenceVisible: [
    payload: {
      memoryItemId: string
      rank: number
      ecs: number
      reasonCodes?: string[]
      anchor?: string
    }
  ]
}>()

const isCollection = computed(() => (props.card.duplicateTotalCount ?? 0) >= 2)

const moreActionLabel = computed(() => (props.expanded ? props.collapseLabel : props.expandLabel))

const reasonAriaLabel = computed(() => {
  const reason = props.card.reasonLine?.trim()
  if (!reason) {
    return undefined
  }
  return t('recall_card_match_reason_aria', reason)
})

/** 书签悬停：完整标题 + 路径（单行省略时靠 title 读全量） */
const bookmarkNativeTitle = computed(() => {
  if (props.card.itemKind !== 'bookmark') {
    return undefined
  }
  const title = props.card.title.trim()
  const path = props.card.subtitle.trim()
  if (title && path) {
    return `${title}\n${path}`
  }
  return title || path || undefined
})

function siblingNativeTitle(sibling: RecallCardModel): string | undefined {
  if (sibling.itemKind !== 'bookmark') {
    return undefined
  }
  const title = sibling.title.trim()
  const path = sibling.subtitle.trim()
  if (title && path) {
    return `${title}\n${path}`
  }
  return title || path || undefined
}

function handleOpen(event: MouseEvent, id: string, url: string, rank?: number): void {
  event.preventDefault()
  const action = resolveRecallCardClickAction({
    memoryItemId: id,
    url,
    ...(rank !== undefined ? { rank } : {}),
    metaKey: event.metaKey,
    ctrlKey: event.ctrlKey
  })

  if (action.type === 'noop') {
    return
  }
  emit('open', action.payload)
}

const cardGroupRef = ref<HTMLElement | null>(null)
let stopEvidenceObserver: (() => void) | undefined

/** 子浮层实际露内容（有图 ready）；无图时不拉聚焦描边 */
const hoverPreviewLayerPresent = ref(false)

const hoverPreviewId = computed(() => recallHoverPreviewElementId(props.card.id))
const hoverPreviewAnchorName = computed(() => recallHoverPreviewAnchorName(props.card.id))

/** 壳：interestfor + 实例锚名；延迟与 §6.2.6 同源 */
const hoverShellStyle = computed(() => ({
  'anchor-name': hoverPreviewAnchorName.value,
  'interest-delay': `${RECALL_CARD_PREVIEW_HOVER_DELAY_MS}ms`
}))

function onHoverPreviewLayerPresenceChange(present: boolean): void {
  hoverPreviewLayerPresent.value = present
}

onMounted(() => {
  stopEvidenceObserver = scheduleRecallEvidenceWhenVisible(
    () => cardGroupRef.value,
    () => {
      const payload = buildRecallEvidencePayload(props.card)
      if (payload) {
        emit('evidenceVisible', payload)
      }
    }
  )
})

onUnmounted(() => {
  stopEvidenceObserver?.()
})

function handleMoreClick(event: MouseEvent): void {
  event.preventDefault()
  event.stopPropagation()
  emit('toggleExpand')
}

/** 摘录次要动作：开源站（默认新标签，保留 Side Panel）；不经详情页。 */
function handleOpenSource(event: MouseEvent, id: string, sourceUrl: string, rank?: number): void {
  event.preventDefault()
  event.stopPropagation()
  emit('open', {
    id,
    url: sourceUrl,
    openInNewTab: true,
    ...(rank !== undefined ? { rank } : {})
  })
}
</script>

<template>
  <div
    ref="cardGroupRef"
    class="recall-card-group"
    :class="{
      'is-collection': isCollection,
      'is-expanded': expanded
    }"
  >
    <div
      class="recall-card-shell"
      :class="{
        'recall-card-shell--top': topPick,
        'recall-card-shell--excerpt': card.itemKind === 'text_excerpt',
        'recall-card-shell--bookmark': card.itemKind === 'bookmark',
        'recall-card-shell--has-open-source':
          card.itemKind === 'text_excerpt' && Boolean(card.sourceUrl),
        'recall-card-shell--hover-preview-focus': hoverPreviewLayerPresent,
        'is-keyboard-selected': keyboardSelected
      }"
      :interestfor="hoverPreviewId"
      :style="hoverShellStyle"
    >
      <a
        :id="resultDomId"
        class="recall-card"
        :class="{
          'recall-card--compact': compact,
          'recall-card--has-more': isCollection,
          'recall-card--excerpt': card.itemKind === 'text_excerpt',
          'recall-card--bookmark': card.itemKind === 'bookmark'
        }"
        :href="card.url"
        :title="bookmarkNativeTitle"
        rel="noopener noreferrer"
        @click="handleOpen($event, card.id, card.url, card.telemetryRank)"
      >
        <TypeCard
          v-if="card.itemKind === 'bookmark' || card.excerpt"
          :type="card.itemKind"
          mode="recall"
          :title="card.title"
          :body="card.excerpt"
          :page-url="card.url"
          :owner-id="card.itemKind === 'bookmark' ? card.ownerId : undefined"
          :memory-item-id="card.itemKind === 'bookmark' ? card.id : undefined"
          :domain="card.subtitle"
          :match-clue="card.itemKind === 'bookmark' ? card.reasonLine : undefined"
          :saved-at-label="card.savedAtLabel"
          :saved-at-datetime="card.savedAtIso"
          :saved-at-title="card.savedAtTitle"
        >
          <template v-if="card.itemKind === 'bookmark'" #title>
            <component
              :is="topPick ? 'h2' : 'h3'"
              class="type-card-bookmark-doc__title"
              :title="card.title || undefined"
            >
              <RecallHighlightText :parts="card.titleParts" />
            </component>
          </template>
          <template v-if="card.itemKind === 'bookmark' && card.reasonLine" #matchClue>
            {{ card.reasonLine }}
          </template>
          <template v-if="card.itemKind === 'text_excerpt'" #body>
            <RecallHighlightText :parts="card.excerptParts" />
          </template>
          <template v-if="card.itemKind === 'text_excerpt'" #secondary>
            <span class="type-card-highlight-quote__secondary-origin">
              <RecallHighlightText :parts="card.subtitleParts" />
            </span>
            <time
              v-if="card.savedAtLabel"
              class="type-card-highlight-quote__secondary-time"
              :datetime="card.savedAtIso"
              :title="card.savedAtTitle"
              >{{ card.savedAtLabel }}</time
            >
          </template>
        </TypeCard>
        <p
          v-if="card.noteProvenanceLine"
          class="recall-card-note"
          :class="{ 'recall-card-note--compact': compact }"
        >
          <span class="recall-card-note-label">{{ card.noteProvenanceLine.label }}</span>
          {{ card.noteProvenanceLine.text }}
        </p>
        <p
          v-if="card.note"
          class="recall-card-note"
          :class="{ 'recall-card-note--compact': compact }"
        >
          <span class="recall-card-note-label">{{ noteFieldLabel }}</span>
          <RecallHighlightText :parts="card.noteParts" />
        </p>
        <p
          v-if="card.reasonLine && card.itemKind === 'text_excerpt'"
          class="recall-card-reason"
          :class="{ 'recall-card-reason--compact': compact }"
          :aria-label="reasonAriaLabel"
        >
          {{ card.reasonLine }}
        </p>
      </a>

      <!-- 次要热区：在 <a> 外，避免可交互嵌套；减「详情再点打开原文」一步 -->
      <button
        v-if="
          card.itemKind === 'text_excerpt' &&
          card.sourceUrl &&
          isOpenableExternalSourceUrl(card.sourceUrl)
        "
        type="button"
        class="recall-card-open-source"
        :title="t('detail_open_source')"
        :aria-label="t('detail_open_source')"
        @click="handleOpenSource($event, card.id, card.sourceUrl, card.telemetryRank)"
      >
        <AppIcon name="open_in_new" size="14px" />
        <span>{{ t('detail_open_source') }}</span>
      </button>
      <button
        v-if="isCollection"
        type="button"
        class="recall-duplicate-more"
        :title="card.duplicateLabel ?? moreActionLabel"
        :aria-label="moreActionLabel"
        :aria-expanded="expanded"
        @click="handleMoreClick"
      >
        <AppIcon name="stacks" size="16px" />
        <span class="recall-duplicate-more-count">{{ card.duplicateTotalCount }}</span>
      </button>
    </div>

    <ul
      v-if="expanded && isCollection && card.siblings && card.siblings.length > 0"
      class="recall-duplicate-siblings"
    >
      <li
        v-for="sibling in card.siblings"
        :key="sibling.id"
        class="recall-sibling-item"
        :class="{
          'recall-sibling-item--has-open-source':
            sibling.itemKind === 'text_excerpt' && Boolean(sibling.sourceUrl)
        }"
      >
        <a
          class="recall-card recall-card--sibling"
          :class="{
            'recall-card--excerpt': sibling.itemKind === 'text_excerpt',
            'recall-card--bookmark': sibling.itemKind === 'bookmark'
          }"
          :href="sibling.url"
          :title="siblingNativeTitle(sibling)"
          rel="noopener noreferrer"
          @click="handleOpen($event, sibling.id, sibling.url, sibling.telemetryRank)"
        >
          <TypeCard
            v-if="sibling.itemKind === 'bookmark' || sibling.excerpt"
            :type="sibling.itemKind"
            mode="recall"
            :title="sibling.title"
            :body="sibling.excerpt"
            :page-url="sibling.url"
            :domain="sibling.subtitle"
            :owner-id="sibling.itemKind === 'bookmark' ? sibling.ownerId : undefined"
            :memory-item-id="sibling.itemKind === 'bookmark' ? sibling.id : undefined"
            :match-clue="sibling.itemKind === 'bookmark' ? sibling.reasonLine : undefined"
            :saved-at-label="sibling.savedAtLabel"
            :saved-at-datetime="sibling.savedAtIso"
            :saved-at-title="sibling.savedAtTitle"
          >
            <template v-if="sibling.itemKind === 'bookmark'" #title>
              <h3 class="type-card-bookmark-doc__title" :title="sibling.title || undefined">
                <RecallHighlightText :parts="sibling.titleParts" />
              </h3>
            </template>
            <template v-if="sibling.itemKind === 'text_excerpt'" #body>
              <RecallHighlightText :parts="sibling.excerptParts" />
            </template>
            <template v-if="sibling.itemKind === 'text_excerpt'" #secondary>
              <span class="type-card-highlight-quote__secondary-origin">
                <RecallHighlightText :parts="sibling.subtitleParts" />
              </span>
              <time
                v-if="sibling.savedAtLabel"
                class="type-card-highlight-quote__secondary-time"
                :datetime="sibling.savedAtIso"
                :title="sibling.savedAtTitle"
                >{{ sibling.savedAtLabel }}</time
              >
            </template>
          </TypeCard>
          <p v-if="sibling.note" class="recall-card-note recall-card-note--compact">
            <span class="recall-card-note-label">{{ noteFieldLabel }}</span>
            <RecallHighlightText :parts="sibling.noteParts" />
          </p>
          <p
            v-if="sibling.reasonLine && sibling.itemKind === 'text_excerpt'"
            class="recall-card-reason recall-card-reason--compact"
            :aria-label="
              sibling.reasonLine
                ? t('recall_card_match_reason_aria', sibling.reasonLine)
                : undefined
            "
          >
            {{ sibling.reasonLine }}
          </p>
        </a>
        <button
          v-if="
            sibling.itemKind === 'text_excerpt' &&
            sibling.sourceUrl &&
            isOpenableExternalSourceUrl(sibling.sourceUrl)
          "
          type="button"
          class="recall-card-open-source recall-card-open-source--sibling"
          :title="t('detail_open_source')"
          :aria-label="t('detail_open_source')"
          @click="
            sibling.sourceUrl
              ? handleOpenSource($event, sibling.id, sibling.sourceUrl, sibling.telemetryRank)
              : undefined
          "
        >
          <AppIcon name="open_in_new" size="14px" />
          <span>{{ t('detail_open_source') }}</span>
        </button>
      </li>
    </ul>

    <RecallCardHoverPreview
      :card="card"
      :preview-id="hoverPreviewId"
      :anchor-name="hoverPreviewAnchorName"
      @layer-presence-change="onHoverPreviewLayerPresenceChange"
    />
  </div>
</template>

<style scoped>
@import url('@/ui/type-card-form.css');

.recall-card-group {
  display: grid;
  gap: var(--space-xs);
  min-width: 0;
  max-width: 100%;

  /*
   * 邻域首屏卡少（≤页大小）；content-visibility + 低估 intrinsic
   * 会在真实卡高展开时把卡后三槽整组顶移——禁 auto 跳位。
   */
  content-visibility: visible;
}

.recall-card-shell {
  position: relative;
  min-width: 0;
  max-width: 100%;
  border: 1px solid var(--asset-bookmark-border);
  border-radius: var(--radius-lg);
  background: var(--asset-bookmark-bg);
}

/*
 * 焦点环画在圆角壳上（对齐 AppVaultItemCard）：内描边贴合 --radius-lg。
 * 可聚焦的是壳内 <a.recall-card>；:focus 清默认环，仅 :focus-visible 出环 → 鼠标点击不常驻。
 */
.recall-card:focus {
  outline: none;
}

.recall-card-shell:has(> .recall-card:focus-visible) {
  outline: 2px solid transparent; /* forced-colors：box-shadow 被抑时仍可见 */
  box-shadow: inset 0 0 0 2px var(--focus-ring);
}

.recall-card-shell--excerpt:has(> .recall-card:focus-visible) {
  box-shadow: inset 0 0 0 2px var(--focus-ring);
}

.recall-card-shell--top:has(> .recall-card:focus-visible) {
  box-shadow: inset 0 0 0 2px var(--focus-ring);
}

.recall-card-shell--top.recall-card-shell--excerpt:has(> .recall-card:focus-visible) {
  box-shadow: inset 0 0 0 2px var(--focus-ring);
}

/*
 * 邻域卡壳：两类资产各自承接身份色 token（书签青玉 / 划重点赭黄），彻底独立于 --accent。
 */
.recall-card-shell--bookmark {
  --recall-card-asset: var(--asset-bookmark);
  --recall-card-asset-hover: var(--asset-bookmark-hover);
  --recall-card-bg: var(--asset-bookmark-bg);
  --recall-card-bg-hover: var(--asset-bookmark-bg-hover);
  --recall-card-border: var(--asset-bookmark-border);
  --recall-card-border-hover: var(--asset-bookmark-border-hover);
  --recall-card-selected-bg: var(--asset-bookmark-selected-bg);
  --recall-card-selected-border: var(--asset-bookmark-selected-border);
  --recall-card-note-bg: var(--asset-bookmark-note-bg);
  --recall-card-note-border: var(--asset-bookmark-note-border);
  --recall-card-note-text: var(--asset-bookmark-note-text);
  --recall-card-meta-muted: var(--asset-bookmark-meta-muted);
  --recall-hit-bg: var(--asset-bookmark-hit-bg);
  --recall-hit-fg: var(--asset-bookmark-hit-fg);
  --vault-hit-bg: var(--asset-bookmark-hit-bg);
  --vault-hit-fg: var(--asset-bookmark-hit-fg);

  border-color: var(--asset-bookmark-border);
  background: var(--asset-bookmark-bg);
  box-shadow: var(--shadow-card-xs);
}

.recall-card-shell--excerpt {
  --recall-card-asset: var(--asset-highlight);
  --recall-card-asset-hover: var(--asset-highlight-hover);
  --recall-card-bg: var(--asset-highlight-bg);
  --recall-card-bg-hover: var(--asset-highlight-bg-hover);
  --recall-card-border: var(--asset-highlight-border);
  --recall-card-border-hover: var(--asset-highlight-border-hover);
  --recall-card-selected-bg: var(--asset-highlight-selected-bg);
  --recall-card-selected-border: var(--asset-highlight-selected-border);
  --recall-card-note-bg: var(--asset-highlight-note-bg);
  --recall-card-note-border: var(--asset-highlight-note-border);
  --recall-card-note-text: var(--asset-highlight-note-text);
  --recall-card-meta-muted: var(--asset-highlight-meta-muted);
  --recall-hit-bg: var(--asset-highlight-hit-bg);
  --recall-hit-fg: var(--asset-highlight-hit-fg);
  --vault-hit-bg: var(--asset-highlight-hit-bg);
  --vault-hit-fg: var(--asset-highlight-hit-fg);

  border-color: var(--asset-highlight-border);
  background: var(--asset-highlight-bg);
  box-shadow: var(--shadow-card-xs);
}

.recall-card-shell--bookmark:hover {
  border-color: var(--asset-bookmark-border-hover);
  background: var(--asset-bookmark-bg-hover);
}

.recall-card-shell--excerpt:hover {
  border-color: var(--asset-highlight-border-hover);
  background: var(--asset-highlight-bg-hover);
}

/*
 * Top Pick：仅视觉略强调（产品 §0.1.1）；禁止「就是它 / most likely」文案。
 * 跟资产自身身份色阶微提亮，不混入页面 --accent。
 */
.recall-card-shell--top {
  border-color: color-mix(
    in srgb,
    var(--recall-card-selected-border) 68%,
    var(--recall-card-border)
  );
  background: color-mix(in srgb, var(--recall-card-selected-bg) 70%, var(--recall-card-bg));
  box-shadow: var(--shadow-card-sm);
}

.recall-card-shell--top.recall-card-shell--excerpt {
  box-shadow: var(--shadow-card-sm);
}

.recall-card-shell--top:hover {
  border-color: var(--recall-card-selected-border);
  background: color-mix(in srgb, var(--recall-card-selected-bg) 82%, var(--recall-card-bg-hover));
}

.recall-card-shell.is-keyboard-selected {
  /* 用内描边，避免 outline-offset 被 .recall-body overflow 裁切 */
  border-color: var(--recall-card-selected-border);
  box-shadow: inset 0 0 0 2px var(--recall-card-selected-border);
  background: var(--recall-card-selected-bg);
}

/* 悬停预览可见：锚定卡描边+底色聚焦（与 Vault 注意力同口径；不锁滚动） */
.recall-card-shell--hover-preview-focus {
  border-color: var(--recall-card-border-hover);
  background: var(--recall-card-bg-hover);
}

.recall-card-shell--hover-preview-focus.recall-card-shell--excerpt {
  box-shadow: var(--shadow-card-xs);
}

.recall-card-shell.is-keyboard-selected:hover {
  background: var(--recall-card-selected-bg);
}

.recall-card {
  display: block;
  min-width: 0;
  max-width: 100%;
  padding: var(--space-sm);
  text-decoration: none;
  color: inherit;
  background: transparent;
}

.recall-card-bookmark-hero {
  display: flex;
  align-items: flex-start;
  gap: var(--space-xs);
  min-width: 0;
  margin: 0 0 var(--space-xs);
}

.recall-card-bookmark-favicon {
  flex-shrink: 0;
  width: var(--type-card-favicon-size);
  height: var(--type-card-favicon-size);
  object-fit: contain;
  border-radius: var(--radius-xs);
}

.recall-card-bookmark-favicon--placeholder {
  color: var(--asset-bookmark);
}

.recall-card-title--bookmark-hero {
  flex: 1 1 auto;
  min-width: 0;
  margin: 0;
  font-weight: var(--font-weight-semibold);
  letter-spacing: -0.015em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.recall-card--bookmark .recall-card-provenance-row .recall-card-subtitle {
  min-width: 0;
  overflow: hidden;
  font-weight: var(--font-weight-medium);
  color: var(--on-surface);
}

.recall-card-eyebrow {
  margin: 0 0 var(--space-2xs);
  font-size: var(--text-caption);
  font-weight: var(--font-weight-semibold);
  line-height: var(--leading-snug);
  color: var(--recall-card-meta-muted, var(--asset-bookmark-meta-muted));
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.recall-card-eyebrow--compact {
  font-size: var(--text-meta);
}

.recall-card--has-more {
  /* 给右上角 stacks 控件留空，避免与类型/标题重叠 */
  padding-right: calc(var(--space-xl) + var(--space-sm));
}

.recall-card--sibling {
  padding: var(--space-sm);
  border: 1px solid var(--asset-bookmark-border);
  border-radius: var(--radius-lg);
  background: var(--asset-bookmark-bg);
  box-shadow: var(--shadow-card-xs-soft);
}

.recall-card--sibling.recall-card--bookmark {
  --recall-card-asset: var(--asset-bookmark);
  --recall-card-asset-hover: var(--asset-bookmark-hover);
  --recall-card-bg-hover: var(--asset-bookmark-bg-hover);
  --recall-card-note-bg: var(--asset-bookmark-note-bg);
  --recall-card-note-border: var(--asset-bookmark-note-border);
  --recall-card-note-text: var(--asset-bookmark-note-text);
  --recall-card-meta-muted: var(--asset-bookmark-meta-muted);
  --recall-card-selected-border: var(--asset-bookmark-selected-border);
  --recall-hit-bg: var(--asset-bookmark-hit-bg);
  --recall-hit-fg: var(--asset-bookmark-hit-fg);
  --vault-hit-bg: var(--asset-bookmark-hit-bg);
  --vault-hit-fg: var(--asset-bookmark-hit-fg);

  border-color: var(--asset-bookmark-border);
  background: var(--asset-bookmark-bg);
}

.recall-card--sibling.recall-card--excerpt {
  --recall-card-asset: var(--asset-highlight);
  --recall-card-asset-hover: var(--asset-highlight-hover);
  --recall-card-bg-hover: var(--asset-highlight-bg-hover);
  --recall-card-note-bg: var(--asset-highlight-note-bg);
  --recall-card-note-border: var(--asset-highlight-note-border);
  --recall-card-note-text: var(--asset-highlight-note-text);
  --recall-card-meta-muted: var(--asset-highlight-meta-muted);
  --recall-card-selected-border: var(--asset-highlight-selected-border);
  --recall-hit-bg: var(--asset-highlight-hit-bg);
  --recall-hit-fg: var(--asset-highlight-hit-fg);
  --vault-hit-bg: var(--asset-highlight-hit-bg);
  --vault-hit-fg: var(--asset-highlight-hit-fg);

  border-color: var(--asset-highlight-border);
  background: var(--asset-highlight-bg);
  box-shadow: var(--shadow-card-xs-soft);
}

.recall-card--sibling.recall-card--bookmark:hover {
  border-color: var(--asset-bookmark-border-hover);
  background: var(--asset-bookmark-bg-hover);
}

.recall-card--sibling.recall-card--excerpt:hover {
  border-color: var(--asset-highlight-border-hover);
  background: var(--asset-highlight-bg-hover);
}

.recall-sibling-item {
  position: relative;
  min-width: 0;
}

.recall-sibling-item--has-open-source > .recall-card {
  /* pill 在右下角：只抬底边，禁止全高 padding-right 把正文夹成竖条 */
  padding-bottom: calc(var(--space-sm) + var(--space-xl));
}

.recall-card-title {
  margin: 0 0 var(--space-xs);
  font-size: var(--text-body);
  font-weight: var(--font-weight-semibold);
  line-height: var(--leading-snug);
  overflow-wrap: anywhere;
}

.recall-card-title--compact {
  font-size: var(--text-body);
}

/* 正文预览块：底边用 --space-xs，与下方命中解释分层 */
.recall-card-body {
  display: -webkit-box;
  margin: 0 0 var(--space-xs);
  font-size: var(--text-body);
  line-height: var(--leading-relaxed);
  color: var(--on-surface);
  overflow: hidden;
  overflow-wrap: anywhere;
  -webkit-line-clamp: 4;
  line-clamp: 4;
  -webkit-box-orient: vertical;
}

.recall-card-body--hero {
  display: -webkit-box;
  margin: 0 0 var(--space-xs);
  overflow: hidden;
  overflow-wrap: anywhere;
  font-size: var(--text-body);
  font-weight: var(--font-weight-medium);
  line-height: var(--leading-relaxed);
  color: var(--on-surface);
  -webkit-line-clamp: 4;
  line-clamp: 4;
  -webkit-box-orient: vertical;
}

.recall-card-body--compact {
  font-size: var(--text-meta);
  -webkit-line-clamp: 2;
  line-clamp: 2;
}

.recall-card-note {
  display: -webkit-box;
  margin: 0 0 var(--space-2xs);
  font-size: var(--text-meta);
  line-height: var(--leading-snug);
  color: var(--recall-card-note-text, var(--asset-bookmark-note-text));
  overflow: hidden;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  -webkit-box-orient: vertical;
}

.recall-card-note--compact {
  font-size: var(--text-caption);
  -webkit-line-clamp: 1;
  line-clamp: 1;
}

.recall-card-note-label {
  margin-right: var(--space-2xs);
  font-weight: var(--font-weight-semibold);
  color: var(--recall-card-asset, var(--asset-bookmark));
}

/* 命中解释：顶边再抬一层，与正文预览拉开；底边跟内容收口（全文靠悬停预览） */
.recall-card-reason {
  display: -webkit-box;
  margin: var(--space-2xs) 0 0;
  font-size: var(--text-meta);
  line-height: var(--leading-relaxed);

  /* 与出处 .recall-card-subtitle--provenance 同级 78%，吃资产身份次级色 */
  color: color-mix(
    in srgb,
    var(--on-surface) 78%,
    var(--recall-card-meta-muted, var(--asset-bookmark-meta-muted))
  );
  overflow: hidden;
  overflow-wrap: anywhere;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  -webkit-box-orient: vertical;
}

.recall-card-reason--compact {
  -webkit-line-clamp: 1;
  line-clamp: 1;
}

.recall-card-subtitle {
  display: flex;
  align-items: center;
  gap: var(--space-2xs);
  margin: 0;
  font-size: var(--text-caption);
  color: var(--recall-card-meta-muted, var(--asset-bookmark-meta-muted));
  overflow-wrap: anywhere;
}

/* 出处/域名 + 时间同排：摘录出处（--provenance）或书签域名（caption muted）左，时间右 */
.recall-card-provenance-row {
  display: flex;
  align-items: center;
  gap: var(--space-2xs) var(--space-xs);
  min-width: 0;
  margin: 0 0 var(--space-2xs);
}

.recall-card-provenance-row--compact {
  margin-bottom: var(--space-2xs);
}

.recall-card-provenance-row > .recall-card-subtitle {
  flex: 1 1 auto;
  min-width: 0;
  margin: 0;
}

.recall-card-subtitle--provenance {
  flex: 1 1 auto;
  min-width: 0;
  margin: 0;
  font-size: var(--text-meta);
  font-weight: var(--font-weight-medium);
  color: color-mix(
    in srgb,
    var(--on-surface) 78%,
    var(--recall-card-meta-muted, var(--asset-bookmark-meta-muted))
  );
  overflow: hidden;
}

.recall-card-subtitle--provenance .recall-card-subtitle-text {
  display: block;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.recall-card-subtitle--compact {
  font-size: var(--text-caption);
}

.recall-card-subtitle-text {
  min-width: 0;
}

.recall-card-saved {
  margin: var(--space-2xs) 0 0;
  font-size: var(--text-caption);
  line-height: var(--leading-snug);
  color: var(--recall-card-meta-muted, var(--asset-bookmark-meta-muted));
}

.recall-card-saved--inline {
  flex: 0 0 auto;
  margin: 0;
  white-space: nowrap;
}

.recall-card-saved--compact {
  font-size: var(--text-caption);
}

.recall-card-saved time {
  font: inherit;
  color: inherit;
}

.recall-card-shell--has-open-source > .recall-card {
  /* pill 在右下角：只抬底边，禁止全高 padding-right */
  padding-bottom: calc(var(--space-sm) + var(--space-xl));
}

.recall-card-open-source {
  /* icon 色经 --app-icon-color（禁 :deep）；仅摘录卡挂载，吃赭黄身份色 */
  --app-icon-color: var(--asset-highlight);

  position: absolute;
  right: var(--space-xs);
  bottom: var(--space-xs);
  z-index: calc(var(--z-base) + 1);
  display: inline-flex;
  justify-content: center;
  align-items: center;
  gap: var(--space-2xs);
  min-height: 2rem;
  margin: 0;
  padding: 0 var(--space-sm);
  border: 1px solid var(--asset-highlight-note-border);
  border-radius: var(--radius-sm);
  font-family: inherit;
  font-size: var(--text-meta);
  white-space: nowrap;
  color: var(--asset-highlight-note-text);
  background: var(--asset-highlight-note-bg);
  cursor: pointer;
}

.recall-card-open-source:hover {
  border-color: var(--asset-highlight-border-hover);
  background: var(--asset-highlight-bg-hover);
}

.recall-card-open-source:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.recall-card-open-source--sibling {
  bottom: var(--space-xs);
}

.recall-duplicate-more {
  position: absolute;
  top: var(--space-xs);
  right: var(--space-xs);
  z-index: calc(var(--z-base) + 1);
  display: inline-flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  gap: 1px;
  min-width: 1.75rem;
  margin: 0;
  padding: var(--space-2xs) var(--space-2xs);
  border: 1px solid var(--recall-card-note-border, var(--asset-bookmark-border));
  border-radius: var(--radius-sm);
  font-family: inherit;
  color: var(--recall-card-asset, var(--asset-bookmark));
  background: var(--recall-card-note-bg, var(--asset-bookmark-note-bg));
  cursor: pointer;
}

.recall-duplicate-more:hover {
  color: var(--recall-card-asset-hover, var(--asset-bookmark-hover));
  background: var(--recall-card-bg-hover, var(--asset-bookmark-bg-hover));
}

.recall-duplicate-more:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.recall-card-group.is-expanded .recall-duplicate-more {
  border-color: var(--recall-card-selected-border, var(--asset-bookmark-selected-border));
}

.recall-duplicate-more-count {
  font-size: var(--text-caption);
  font-weight: var(--font-weight-semibold);
  line-height: 1;
}

.recall-duplicate-siblings {
  display: grid;
  gap: var(--space-xs);

  /* 约 5 条 sibling；超出内部滚动，避免撑破 Side Panel 可视区 */
  max-height: calc(5 * 5.25rem + 4 * var(--space-xs));
  margin: 0;
  padding: 0;
  animation: recall-siblings-enter var(--motion-duration-short) var(--motion-easing-standard) both;
  overflow: hidden auto;
  overscroll-behavior: contain;
  list-style: none;
}

@keyframes recall-siblings-enter {
  from {
    opacity: 0;
  }

  to {
    opacity: 1;
  }
}

@media (prefers-reduced-motion: reduce) {
  .recall-duplicate-siblings {
    animation: none;
  }
}
</style>

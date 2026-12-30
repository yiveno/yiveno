<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'

import '@/ui/type-card-form.css'

import type { RecallCardProofLine } from '@/core/recall/build-recall-card-proof'
import type { RecallHighlightPart } from '@/core/recall/highlight-recall-text'
import { isOpenableExternalSourceUrl } from '@/infrastructure/browser/active-tab-reader'
import { t } from '@/infrastructure/i18n/t'
import AppMicroConfirm from '@/ui/AppMicroConfirm.vue'
import AppIcon from '@/ui/icons/AppIcon.vue'
import { triggerMicroConfirm } from '@/ui/use-micro-confirm'
import {
  buildRecallEvidencePayload,
  scheduleRecallEvidenceWhenVisible
} from '@/pages/sidepanel/recall-result-card-evidence'
import { resolveRecallCardOpenAction } from '@/pages/sidepanel/recall-result-card-interaction'
import {
  RECALL_CARD_PREVIEW_HOVER_DELAY_MS,
  recallHoverPreviewAnchorName,
  recallHoverPreviewElementId
} from '@/pages/sidepanel/recall-card-hover-preview'
import RecallCardHoverPreview from '@/pages/sidepanel/RecallCardHoverPreview.vue'
import RecallHighlightText from '@/pages/sidepanel/RecallHighlightText.vue'
import TypeCard from '@/ui/TypeCard.vue'

/** Recall 结果卡展示模型（含可选折叠组）。 */
export interface RecallCardModel {
  id: string
  /** 条目种类：驱动摘录 / 书签两套视觉 */
  itemKind: 'bookmark' | 'text_excerpt'
  title: string
  subtitle: string
  /** Yiveno 详情页 URL（卡面主激活 / Enter）。 */
  url: string
  /**
   * 原文 URL（标题链当前页打开；悬停托盘「打开原文」新标签）。
   * 书签 = payload.url；摘录 = payload.sourceUrl；无则不定标题链 / 打开原文钮。
   * 契约：不经展示缩短。
   */
  sourceUrl?: string
  /** 手动无来源摘录：页脚图标走 keyboard，且无原文链接。 */
  isManualSource?: boolean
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
  /** 命中理由单行（Explain 汇总；TTE ECS 与旧调用兼容） */
  reasonLine?: string
  /** 逐维命中理由（对上行） */
  matchLines?: RecallCardProofLine[]
  /** 逐维差异句（差异行；空维不产出） */
  diffLines?: RecallCardProofLine[]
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
  /** 近似命中（need_a_clue / relatedGuess）：虚线资产边 + 近似状态明示。 */
  nearMatch?: boolean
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

function hasStructuredProofLines(target: RecallCardModel): boolean {
  return (target.matchLines?.length ?? 0) > 0 || (target.diffLines?.length ?? 0) > 0
}

function hasCardProofSection(target: RecallCardModel, isNear?: boolean): boolean {
  return hasStructuredProofLines(target) || Boolean(target.reasonLine?.trim()) || Boolean(isNear)
}

/** 书签悬停：完整标题 + 路径（多行省略时靠 title 读全量） */
function bookmarkNativeTitleFor(target: RecallCardModel): string | undefined {
  if (target.itemKind !== 'bookmark') {
    return undefined
  }
  const title = target.title.trim()
  const path = target.subtitle.trim()
  if (title && path) {
    return `${title}\n${path}`
  }
  return title || path || undefined
}

const bookmarkNativeTitle = computed(() => bookmarkNativeTitleFor(props.card))

function copyConfirmChannel(id: string): string {
  return `recall:card-copy:${id}`
}

function canCopyCard(target: RecallCardModel): boolean {
  return target.itemKind === 'bookmark'
    ? Boolean(target.sourceUrl?.trim())
    : Boolean(target.excerpt?.trim())
}

function copyCardLabel(target: RecallCardModel): string {
  return target.itemKind === 'bookmark' ? t('recall_card_copy_link') : t('detail_copy_original')
}

function openSourceUrlFor(target: RecallCardModel): string | null {
  const raw = target.sourceUrl
  if (!raw || !isOpenableExternalSourceUrl(raw)) {
    return null
  }
  return raw
}

function hasHoverActions(target: RecallCardModel): boolean {
  return canCopyCard(target) || Boolean(openSourceUrlFor(target))
}

function emitOpenAction(
  exit: 'card' | 'title' | 'hover_open',
  target: RecallCardModel,
  modifiers: { metaKey?: boolean; ctrlKey?: boolean } = {}
): void {
  const action = resolveRecallCardOpenAction({
    exit,
    memoryItemId: target.id,
    detailUrl: target.url,
    sourceUrl: openSourceUrlFor(target),
    metaKey: modifiers.metaKey === true,
    ctrlKey: modifiers.ctrlKey === true,
    ...(target.telemetryRank !== undefined ? { rank: target.telemetryRank } : {})
  })
  if (action.type === 'noop') {
    return
  }
  emit('open', action.payload)
}

/** 卡面主激活 → 详情；Enter/Space 同路径（标题链 / 托盘自行承接，勿二次触发）。 */
function handleCardActivate(event: MouseEvent | KeyboardEvent, target: RecallCardModel): void {
  if (event.target instanceof Element) {
    if (
      event.target.closest('[data-testid="recall-card-title-link"]') ||
      event.target.closest('[data-testid="recall-card-actions"]') ||
      event.target.closest('.recall-duplicate-more')
    ) {
      return
    }
  }
  if (event instanceof KeyboardEvent) {
    if (event.key !== 'Enter' && event.key !== ' ') {
      return
    }
    event.preventDefault()
    emitOpenAction('card', target)
    return
  }
  event.preventDefault()
  emitOpenAction('card', target, { metaKey: event.metaKey, ctrlKey: event.ctrlKey })
}

/** 标题链 → 原文当前页（⌘/Ctrl 新标签）；禁冒泡到卡面。 */
function handleTitleOpen(event: MouseEvent, target: RecallCardModel): void {
  event.preventDefault()
  event.stopPropagation()
  emitOpenAction('title', target, { metaKey: event.metaKey, ctrlKey: event.ctrlKey })
}

async function handleCopyCard(event: MouseEvent, target: RecallCardModel): Promise<void> {
  event.preventDefault()
  event.stopPropagation()
  const text =
    target.itemKind === 'bookmark'
      ? (target.sourceUrl?.trim() ?? '')
      : (target.excerpt?.trim() ?? '')
  if (!text) {
    return
  }
  const channel = copyConfirmChannel(target.id)
  try {
    await navigator.clipboard.writeText(text)
    triggerMicroConfirm(channel, 'success', {
      label: t('micro_confirm_copied'),
      labelIcon: 'content_copy',
      confetti: true,
      announce: t('micro_confirm_copied')
    })
  } catch {
    triggerMicroConfirm(channel, 'error', {
      label: t('micro_confirm_copy_failed'),
      labelIcon: 'circle_alert',
      announce: t('detail_copy_original_failed')
    })
  }
}

/** 悬停托盘「打开原文」：固定新标签，保留 Side Panel。 */
function handleOpenSource(event: MouseEvent, target: RecallCardModel): void {
  event.preventDefault()
  event.stopPropagation()
  emitOpenAction('hover_open', target)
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
        'recall-card-shell--near': nearMatch,
        'recall-card-shell--excerpt': card.itemKind === 'text_excerpt',
        'recall-card-shell--bookmark': card.itemKind === 'bookmark',
        'recall-card-shell--hover-preview-focus': hoverPreviewLayerPresent,
        'is-keyboard-selected': keyboardSelected
      }"
      :interestfor="hoverPreviewId"
      :style="hoverShellStyle"
    >
      <!--
        卡面非 <a>：标题链需可嵌套聚焦的原文 <a>；主激活走 role=link + Enter/Space。
      -->
      <div
        :id="resultDomId"
        class="recall-card"
        :class="{
          'recall-card--compact': compact,
          'recall-card--has-more': isCollection,
          'recall-card--excerpt': card.itemKind === 'text_excerpt',
          'recall-card--bookmark': card.itemKind === 'bookmark'
        }"
        role="link"
        tabindex="0"
        :title="bookmarkNativeTitle"
        :aria-label="card.title || undefined"
        @click.stop="handleCardActivate($event, card)"
        @keydown="handleCardActivate($event, card)"
      >
        <div class="recall-card__inner">
          <TypeCard
            v-if="card.itemKind === 'bookmark' || card.excerpt"
            :type="card.itemKind"
            mode="recall"
            :title="card.title"
            :formal-title="card.itemKind === 'text_excerpt' ? card.title || undefined : undefined"
            :body="card.excerpt"
            :latest-note="card.itemKind === 'text_excerpt' ? card.note || null : null"
            :is-manual-source="card.itemKind === 'text_excerpt' ? card.isManualSource : undefined"
            :origin-label="
              card.itemKind === 'text_excerpt' ? card.subtitle || undefined : undefined
            "
            :page-url="card.sourceUrl || undefined"
            :owner-id="card.itemKind === 'bookmark' ? card.ownerId : undefined"
            :memory-item-id="card.itemKind === 'bookmark' ? card.id : undefined"
            :domain="card.subtitle"
            :saved-at-label="card.savedAtLabel"
            :saved-at-datetime="card.savedAtIso"
            :saved-at-title="card.savedAtTitle"
          >
            <template v-if="card.itemKind === 'bookmark'" #title>
              <a
                v-if="openSourceUrlFor(card)"
                class="type-card-bookmark-doc__title type-card-bookmark-doc__title--link"
                data-testid="recall-card-title-link"
                :href="openSourceUrlFor(card)!"
                :title="card.title || undefined"
                rel="noopener noreferrer"
                @click="handleTitleOpen($event, card)"
                @keydown.stop
              >
                <RecallHighlightText v-if="card.titleParts.length > 0" :parts="card.titleParts" />
                <template v-else>{{ card.title }}</template>
              </a>
              <component
                :is="topPick ? 'h2' : 'h3'"
                v-else
                class="type-card-bookmark-doc__title"
                :title="card.title || undefined"
              >
                <RecallHighlightText v-if="card.titleParts.length > 0" :parts="card.titleParts" />
                <template v-else>{{ card.title }}</template>
              </component>
            </template>
            <template v-if="card.itemKind === 'bookmark' && card.subtitleParts.length > 0" #domain>
              <RecallHighlightText :parts="card.subtitleParts" />
            </template>
            <template v-if="card.itemKind === 'text_excerpt' && card.title.trim()" #formalTitle>
              <a
                v-if="openSourceUrlFor(card)"
                class="recall-card-title-link"
                data-testid="recall-card-title-link"
                :href="openSourceUrlFor(card)!"
                rel="noopener noreferrer"
                @click="handleTitleOpen($event, card)"
                @keydown.stop
              >
                <RecallHighlightText v-if="card.titleParts.length > 0" :parts="card.titleParts" />
                <template v-else>{{ card.title }}</template>
              </a>
              <template v-else>
                <RecallHighlightText v-if="card.titleParts.length > 0" :parts="card.titleParts" />
                <template v-else>{{ card.title }}</template>
              </template>
            </template>
            <template v-if="card.itemKind === 'text_excerpt' && card.excerptParts.length > 0" #body>
              <RecallHighlightText :parts="card.excerptParts" />
            </template>
            <template v-if="card.itemKind === 'text_excerpt' && card.noteParts.length > 0" #note>
              <RecallHighlightText :parts="card.noteParts" />
            </template>
            <template
              v-if="card.itemKind === 'text_excerpt' && card.subtitleParts.length > 0"
              #origin
            >
              <RecallHighlightText :parts="card.subtitleParts" />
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
            v-if="card.note && card.itemKind === 'bookmark'"
            class="recall-card-note"
            :class="{ 'recall-card-note--compact': compact }"
          >
            <span class="recall-card-note-label">{{ noteFieldLabel }}</span>
            <RecallHighlightText :parts="card.noteParts" />
          </p>

          <div
            v-if="hasCardProofSection(card, nearMatch)"
            class="recall-card-proof"
            :class="{
              'recall-card-proof--compact': compact,
              'recall-card-proof--structured': hasStructuredProofLines(card)
            }"
            :aria-label="reasonAriaLabel"
          >
            <template v-if="hasStructuredProofLines(card)">
              <div class="recall-card-proof__body">
                <ul
                  v-if="card.matchLines && card.matchLines.length > 0"
                  class="recall-card-proof-list recall-card-proof-list--match"
                  data-testid="recall-proof-match-list"
                >
                  <li
                    v-for="(line, idx) in card.matchLines"
                    :key="`match-${line.dimension}-${idx}`"
                    class="recall-card-proof-row recall-card-proof-row--match"
                    :class="{ 'recall-card-proof-row--compact': compact }"
                    :data-proof-dim="line.dimension"
                  >
                    <AppIcon
                      name="check"
                      size="12px"
                      class="recall-card-proof-icon"
                      aria-hidden="true"
                    />
                    <span class="recall-card-proof-text">{{ line.text }}</span>
                  </li>
                </ul>
                <ul
                  v-if="card.diffLines && card.diffLines.length > 0"
                  class="recall-card-proof-list recall-card-proof-list--diff"
                  data-testid="recall-proof-diff-list"
                >
                  <li
                    v-for="(line, idx) in card.diffLines"
                    :key="`diff-${line.dimension}-${idx}`"
                    class="recall-card-proof-row recall-card-proof-row--diff"
                    :class="{ 'recall-card-proof-row--compact': compact }"
                    :data-proof-dim="line.dimension"
                  >
                    <AppIcon
                      name="info"
                      size="12px"
                      class="recall-card-proof-icon recall-card-proof-icon--diff"
                      aria-hidden="true"
                    />
                    <span class="recall-card-proof-text">{{ line.text }}</span>
                  </li>
                </ul>
              </div>
              <span v-if="nearMatch" class="recall-card-near-badge">
                {{ t('recall_card_near_badge') }}
              </span>
            </template>
            <template v-else>
              <p
                v-if="card.reasonLine"
                class="recall-card-reason"
                :class="{ 'recall-card-reason--compact': compact }"
                :aria-label="reasonAriaLabel"
              >
                <AppIcon
                  name="check"
                  size="12px"
                  class="recall-card-proof-icon"
                  aria-hidden="true"
                />
                <span class="recall-card-reason-text">{{ card.reasonLine }}</span>
              </p>
              <span v-if="nearMatch" class="recall-card-near-badge">
                {{ t('recall_card_near_badge') }}
              </span>
            </template>
          </div>
        </div>
      </div>

      <!-- 右上角零跳变悬停操作托盘：复制 / 打开原文（与卡面同级，禁嵌套） -->
      <div
        v-if="hasHoverActions(card)"
        class="recall-card-actions"
        :class="{ 'recall-card-actions--with-more': isCollection }"
        data-testid="recall-card-actions"
        @click.stop
        @keydown.stop
      >
        <button
          v-if="canCopyCard(card)"
          type="button"
          class="recall-card-act-btn"
          data-testid="recall-action-copy"
          :title="copyCardLabel(card)"
          :aria-label="copyCardLabel(card)"
          @click="handleCopyCard($event, card)"
        >
          <AppMicroConfirm :channel="copyConfirmChannel(card.id)" size="14px" label-align="end">
            <AppIcon name="content_copy" size="14px" />
          </AppMicroConfirm>
        </button>
        <button
          v-if="openSourceUrlFor(card)"
          type="button"
          class="recall-card-act-btn"
          data-testid="recall-action-open"
          :title="t('detail_open_source')"
          :aria-label="t('detail_open_source')"
          @click="handleOpenSource($event, card)"
        >
          <AppIcon name="open_in_new" size="14px" />
        </button>
      </div>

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
          'recall-sibling-item--excerpt': sibling.itemKind === 'text_excerpt',
          'recall-sibling-item--bookmark': sibling.itemKind === 'bookmark'
        }"
      >
        <div
          class="recall-card recall-card--sibling"
          :class="{
            'recall-card--excerpt': sibling.itemKind === 'text_excerpt',
            'recall-card--bookmark': sibling.itemKind === 'bookmark'
          }"
          role="link"
          tabindex="0"
          :title="bookmarkNativeTitleFor(sibling)"
          :aria-label="sibling.title || undefined"
          @click.stop="handleCardActivate($event, sibling)"
          @keydown="handleCardActivate($event, sibling)"
        >
          <div class="recall-card__inner">
            <TypeCard
              v-if="sibling.itemKind === 'bookmark' || sibling.excerpt"
              :type="sibling.itemKind"
              mode="recall"
              :title="sibling.title"
              :formal-title="
                sibling.itemKind === 'text_excerpt' ? sibling.title || undefined : undefined
              "
              :body="sibling.excerpt"
              :latest-note="sibling.itemKind === 'text_excerpt' ? sibling.note || null : null"
              :is-manual-source="
                sibling.itemKind === 'text_excerpt' ? sibling.isManualSource : undefined
              "
              :origin-label="
                sibling.itemKind === 'text_excerpt' ? sibling.subtitle || undefined : undefined
              "
              :page-url="sibling.sourceUrl || undefined"
              :domain="sibling.subtitle"
              :owner-id="sibling.itemKind === 'bookmark' ? sibling.ownerId : undefined"
              :memory-item-id="sibling.itemKind === 'bookmark' ? sibling.id : undefined"
              :saved-at-label="sibling.savedAtLabel"
              :saved-at-datetime="sibling.savedAtIso"
              :saved-at-title="sibling.savedAtTitle"
            >
              <template v-if="sibling.itemKind === 'bookmark'" #title>
                <a
                  v-if="openSourceUrlFor(sibling)"
                  class="type-card-bookmark-doc__title type-card-bookmark-doc__title--link"
                  data-testid="recall-card-title-link"
                  :href="openSourceUrlFor(sibling)!"
                  :title="sibling.title || undefined"
                  rel="noopener noreferrer"
                  @click="handleTitleOpen($event, sibling)"
                  @keydown.stop
                >
                  <RecallHighlightText
                    v-if="sibling.titleParts.length > 0"
                    :parts="sibling.titleParts"
                  />
                  <template v-else>{{ sibling.title }}</template>
                </a>
                <h3
                  v-else
                  class="type-card-bookmark-doc__title"
                  :title="sibling.title || undefined"
                >
                  <RecallHighlightText
                    v-if="sibling.titleParts.length > 0"
                    :parts="sibling.titleParts"
                  />
                  <template v-else>{{ sibling.title }}</template>
                </h3>
              </template>
              <template
                v-if="sibling.itemKind === 'bookmark' && sibling.subtitleParts.length > 0"
                #domain
              >
                <RecallHighlightText :parts="sibling.subtitleParts" />
              </template>
              <template
                v-if="sibling.itemKind === 'text_excerpt' && sibling.title.trim()"
                #formalTitle
              >
                <a
                  v-if="openSourceUrlFor(sibling)"
                  class="recall-card-title-link"
                  data-testid="recall-card-title-link"
                  :href="openSourceUrlFor(sibling)!"
                  rel="noopener noreferrer"
                  @click="handleTitleOpen($event, sibling)"
                  @keydown.stop
                >
                  <RecallHighlightText
                    v-if="sibling.titleParts.length > 0"
                    :parts="sibling.titleParts"
                  />
                  <template v-else>{{ sibling.title }}</template>
                </a>
                <template v-else>
                  <RecallHighlightText
                    v-if="sibling.titleParts.length > 0"
                    :parts="sibling.titleParts"
                  />
                  <template v-else>{{ sibling.title }}</template>
                </template>
              </template>
              <template
                v-if="sibling.itemKind === 'text_excerpt' && sibling.excerptParts.length > 0"
                #body
              >
                <RecallHighlightText :parts="sibling.excerptParts" />
              </template>
              <template
                v-if="sibling.itemKind === 'text_excerpt' && sibling.noteParts.length > 0"
                #note
              >
                <RecallHighlightText :parts="sibling.noteParts" />
              </template>
              <template
                v-if="sibling.itemKind === 'text_excerpt' && sibling.subtitleParts.length > 0"
                #origin
              >
                <RecallHighlightText :parts="sibling.subtitleParts" />
              </template>
            </TypeCard>
            <p
              v-if="sibling.note && sibling.itemKind === 'bookmark'"
              class="recall-card-note recall-card-note--compact"
            >
              <span class="recall-card-note-label">{{ noteFieldLabel }}</span>
              <RecallHighlightText :parts="sibling.noteParts" />
            </p>
            <div
              v-if="hasCardProofSection(sibling)"
              class="recall-card-proof recall-card-proof--compact"
              :class="{ 'recall-card-proof--structured': hasStructuredProofLines(sibling) }"
            >
              <div v-if="hasStructuredProofLines(sibling)" class="recall-card-proof__body">
                <ul
                  v-if="sibling.matchLines && sibling.matchLines.length > 0"
                  class="recall-card-proof-list recall-card-proof-list--match"
                >
                  <li
                    v-for="(line, idx) in sibling.matchLines"
                    :key="`sib-match-${line.dimension}-${idx}`"
                    class="recall-card-proof-row recall-card-proof-row--match recall-card-proof-row--compact"
                    :data-proof-dim="line.dimension"
                  >
                    <AppIcon
                      name="check"
                      size="12px"
                      class="recall-card-proof-icon"
                      aria-hidden="true"
                    />
                    <span class="recall-card-proof-text">{{ line.text }}</span>
                  </li>
                </ul>
                <ul
                  v-if="sibling.diffLines && sibling.diffLines.length > 0"
                  class="recall-card-proof-list recall-card-proof-list--diff"
                >
                  <li
                    v-for="(line, idx) in sibling.diffLines"
                    :key="`sib-diff-${line.dimension}-${idx}`"
                    class="recall-card-proof-row recall-card-proof-row--diff recall-card-proof-row--compact"
                    :data-proof-dim="line.dimension"
                  >
                    <AppIcon
                      name="info"
                      size="12px"
                      class="recall-card-proof-icon recall-card-proof-icon--diff"
                      aria-hidden="true"
                    />
                    <span class="recall-card-proof-text">{{ line.text }}</span>
                  </li>
                </ul>
              </div>
              <p
                v-else-if="sibling.reasonLine"
                class="recall-card-reason recall-card-reason--compact"
                :aria-label="
                  sibling.reasonLine
                    ? t('recall_card_match_reason_aria', sibling.reasonLine)
                    : undefined
                "
              >
                <AppIcon
                  name="check"
                  size="12px"
                  class="recall-card-proof-icon"
                  aria-hidden="true"
                />
                <span class="recall-card-reason-text">{{ sibling.reasonLine }}</span>
              </p>
            </div>
          </div>
        </div>
        <div
          v-if="hasHoverActions(sibling)"
          class="recall-card-actions"
          data-testid="recall-card-actions"
          @click.stop
          @keydown.stop
        >
          <button
            v-if="canCopyCard(sibling)"
            type="button"
            class="recall-card-act-btn"
            data-testid="recall-action-copy"
            :title="copyCardLabel(sibling)"
            :aria-label="copyCardLabel(sibling)"
            @click="handleCopyCard($event, sibling)"
          >
            <AppMicroConfirm
              :channel="copyConfirmChannel(sibling.id)"
              size="14px"
              label-align="end"
            >
              <AppIcon name="content_copy" size="14px" />
            </AppMicroConfirm>
          </button>
          <button
            v-if="openSourceUrlFor(sibling)"
            type="button"
            class="recall-card-act-btn"
            data-testid="recall-action-open"
            :title="t('detail_open_source')"
            :aria-label="t('detail_open_source')"
            @click="handleOpenSource($event, sibling)"
          >
            <AppIcon name="open_in_new" size="14px" />
          </button>
        </div>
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
.recall-card-group {
  --recall-card-pad-top: 11px;
  --recall-card-pad-x: 13px;
  --recall-card-pad-bottom: 10px;
  --recall-card-pad-top-narrow: 10px;
  --recall-card-pad-x-narrow: 11px;
  --recall-card-pad-bottom-narrow: 9px;
  --recall-card-tray-offset: 6px;
  --recall-card-act-size: 26px;
  --recall-card-act-radius: 6px;
  --recall-card-proof-gap: 6px;
  --recall-card-proof-pad-top: 6px;
  --recall-card-proof-pad-top-narrow: 5px;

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
  transition:
    background var(--motion-duration-short) var(--motion-easing-standard),
    border-color var(--motion-duration-short) var(--motion-easing-standard),
    box-shadow var(--motion-duration-short) var(--motion-easing-standard);
}

/*
 * 焦点环画在圆角壳上（对齐 AppVaultItemCard）：内描边贴合 --radius-lg。
 * 可聚焦的是壳内 .recall-card（role=link）；:focus 清默认环，仅 :focus-visible 出环 → 鼠标点击不常驻。
 * 标题链另为可聚焦 <a>，焦点环走自身 :focus-visible。
 */
.recall-card:focus {
  outline: none;
}

.recall-card-title-link {
  color: inherit;
  text-decoration: none;
  cursor: pointer;
}

.recall-card-title-link:hover {
  text-decoration: underline;
}

.recall-card-title-link:focus {
  outline: none;
}

.recall-card-title-link:focus-visible {
  border-radius: var(--radius-2xs);
  box-shadow: inset 0 0 0 2px var(--focus-ring);
}

a.type-card-bookmark-doc__title--link:focus {
  outline: none;
}

a.type-card-bookmark-doc__title--link:focus-visible {
  border-radius: var(--radius-2xs);
  box-shadow: inset 0 0 0 2px var(--focus-ring);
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
  --recall-card-action-tray-bg: var(--asset-bookmark-action-tray-bg);
  --recall-hit-bg: var(--asset-bookmark-hit-bg);
  --recall-hit-fg: var(--asset-bookmark-hit-fg);
  --vault-hit-bg: var(--asset-bookmark-hit-bg);
  --vault-hit-fg: var(--asset-bookmark-hit-fg);

  border-color: var(--asset-bookmark-border);
  background: var(--asset-bookmark-bg);
  box-shadow: var(--shadow-card-xs);
}

.recall-sibling-item--bookmark {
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
  --recall-card-action-tray-bg: var(--asset-bookmark-action-tray-bg);
  --recall-hit-bg: var(--asset-bookmark-hit-bg);
  --recall-hit-fg: var(--asset-bookmark-hit-fg);
  --vault-hit-bg: var(--asset-bookmark-hit-bg);
  --vault-hit-fg: var(--asset-bookmark-hit-fg);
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
  --recall-card-action-tray-bg: var(--asset-highlight-action-tray-bg);
  --recall-hit-bg: var(--asset-highlight-hit-bg);
  --recall-hit-fg: var(--asset-highlight-hit-fg);
  --vault-hit-bg: var(--asset-highlight-hit-bg);
  --vault-hit-fg: var(--asset-highlight-hit-fg);

  border-color: var(--asset-highlight-border);
  background: var(--asset-highlight-bg);
  box-shadow: var(--shadow-card-xs);
}

.recall-sibling-item--excerpt {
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
  --recall-card-action-tray-bg: var(--asset-highlight-action-tray-bg);
  --recall-hit-bg: var(--asset-highlight-hit-bg);
  --recall-hit-fg: var(--asset-highlight-hit-fg);
  --vault-hit-bg: var(--asset-highlight-hit-bg);
  --vault-hit-fg: var(--asset-highlight-hit-fg);
}

.recall-card-shell--bookmark:hover {
  border-color: var(--asset-bookmark-border-hover);
  background: var(--asset-bookmark-bg-hover);
}

.recall-card-shell--excerpt:hover {
  border-color: var(--asset-highlight-border-hover);
  background: var(--asset-highlight-bg-hover);
}

/* 近似命中：虚线资产边框，恒宽 1px 零跳变，视觉明确区分非完全精确命中 */
.recall-card-shell--near {
  border-style: dashed;
  border-color: var(--recall-card-border-hover);
}

/*
 * Top Pick：仅视觉略强调（产品 §0.1.1）；禁止「就是它 / most likely」文案。
 * 跟资产自身身份色阶微提亮，不混入页面 --accent。
 */
.recall-card-shell--top {
  border-color: color-mix(
    in srgb,
    var(--recall-card-selected-border) 58%,
    var(--recall-card-border)
  );
  background: color-mix(in srgb, var(--recall-card-selected-bg) 42%, var(--recall-card-bg));
  box-shadow: var(--shadow-card-sm);
}

.recall-card-shell--top.recall-card-shell--excerpt {
  box-shadow: var(--shadow-card-sm);
}

.recall-card-shell--top:hover {
  border-color: var(--recall-card-selected-border);
  background: color-mix(in srgb, var(--recall-card-selected-bg) 56%, var(--recall-card-bg-hover));
}

.recall-card-shell.is-keyboard-selected {
  /* 用内描边，避免 outline-offset 被 .recall-body overflow 裁切 */
  border-style: solid;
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

/*
 * container-type 挂在内层 <a.recall-card> 而非外层 shell，
 * 避免 contain:layout 干扰壳上的 anchor-name 悬停预览定位。
 */
.recall-card {
  display: block;
  min-width: 0;
  max-width: 100%;
  padding: 0;
  text-decoration: none;
  color: inherit;
  background: transparent;
  cursor: pointer;
  container-type: inline-size;
  container-name: recall-card;
}

.recall-card__inner {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: var(--recall-card-proof-gap);
  width: 100%;
  min-width: 0;
  padding: var(--recall-card-pad-top) var(--recall-card-pad-x) var(--recall-card-pad-bottom);
  overflow: hidden;
}

@container recall-card (max-width: 376px) {
  .recall-card__inner {
    padding: var(--recall-card-pad-top-narrow) var(--recall-card-pad-x-narrow)
      var(--recall-card-pad-bottom-narrow);
  }
}

.recall-card--has-more .recall-card__inner {
  /* 给右上角 stacks 控件留空，避免与标题重叠 */
  padding-right: calc(var(--space-xl) + var(--space-sm));
}

.recall-card--sibling {
  border: 1px solid var(--asset-bookmark-border);
  border-radius: var(--radius-lg);
  background: var(--asset-bookmark-bg);
  box-shadow: var(--shadow-card-xs-soft);
}

.recall-card--sibling.recall-card--bookmark {
  border-color: var(--asset-bookmark-border);
  background: var(--asset-bookmark-bg);
}

.recall-card--sibling.recall-card--excerpt {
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

/* 兼容单测与历史类：正文基类保留间距契约 */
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

/* 命题转述行与书签附注：次级提示块 */
.recall-card-note {
  display: -webkit-box;
  margin: 0;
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

/* 全宽底栏命中依据 / 近似状态区：两类资产统一落底，任意宽度零挤压 */
.recall-card-proof {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-2xs) var(--space-xs);
  min-width: 0;
  max-width: 100%;
  padding-top: var(--recall-card-proof-pad-top);
  border-top: 1px solid color-mix(in srgb, var(--recall-card-border) 72%, transparent);
}

.recall-card-proof--compact {
  padding-top: var(--recall-card-proof-pad-top-narrow);
}

.recall-card-proof__body {
  display: flex;
  flex: 1 1 160px;
  flex-direction: column;
  gap: var(--space-3xs);
  min-width: 0;
  max-width: 100%;
}

.recall-card-proof-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-3xs);
  min-width: 0;
  max-width: 100%;
  margin: 0;
  padding: 0;
  list-style: none;
}

.recall-card-proof-row {
  display: flex;
  align-items: flex-start;
  gap: var(--space-2xs);
  min-width: 0;
  max-width: 100%;
  font-size: var(--text-caption);
  line-height: var(--leading-snug);
}

.recall-card-proof-row--match {
  font-weight: var(--font-weight-medium);
  color: var(--recall-card-asset, var(--asset-bookmark));
}

.recall-card-proof-row--diff {
  color: var(--recall-card-meta-muted, var(--asset-bookmark-meta-muted));
}

.recall-card-proof-text {
  display: -webkit-box;
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  overflow-wrap: anywhere;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  -webkit-box-orient: vertical;
}

.recall-card-proof-row--compact .recall-card-proof-text {
  -webkit-line-clamp: 2;
  line-clamp: 2;
}

@container recall-card (max-width: 376px) {
  .recall-card-proof__body {
    flex-basis: 100%;
  }
}

.recall-card-proof-icon {
  flex-shrink: 0;
  margin-top: var(--space-3xs);
  color: var(--recall-card-asset, var(--asset-bookmark));
}

.recall-card-proof-icon--diff {
  color: var(--recall-card-meta-muted, var(--asset-bookmark-meta-muted));
}

/* 命中解释：全宽行内配对号（对齐 preview 资产色）；保留 --space-2xs 契约并按需截断 */
.recall-card-reason {
  display: inline-flex;
  flex: 1 1 140px;
  align-items: flex-start;
  gap: var(--space-2xs);
  min-width: 0;
  margin: var(--space-2xs) 0 0;
  font-size: var(--text-caption);
  font-weight: var(--font-weight-medium);
  line-height: var(--leading-snug);
  color: var(--recall-card-asset, var(--asset-bookmark));
}

.recall-card-proof > .recall-card-reason {
  margin-top: 0;
}

.recall-card-reason-text {
  display: -webkit-box;
  min-width: 0;
  overflow: hidden;
  overflow-wrap: anywhere;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  -webkit-box-orient: vertical;
}

.recall-card-reason--compact .recall-card-reason-text {
  -webkit-line-clamp: 1;
  line-clamp: 1;
}

.recall-card-near-badge {
  flex-shrink: 0;
  padding: 0 var(--space-2xs);
  border: 1px solid var(--recall-card-border-hover);
  border-radius: var(--radius-xs);
  font-size: var(--text-highlight-count);
  font-weight: var(--font-weight-medium);
  line-height: var(--leading-relaxed);
  color: var(--recall-card-meta-muted, var(--asset-bookmark-meta-muted));
  background: var(--recall-card-note-bg, var(--asset-bookmark-note-bg));
  white-space: nowrap;
}

/*
 * 右上角悬停快捷操作托盘：复制 / 打开原文（隐藏删除）。
 * 绝对定位 + 纯 opacity 切换，零位移、零撑高（与 Vault 暖纸卡同口径）。
 */
.recall-card-actions {
  position: absolute;
  top: var(--recall-card-tray-offset);
  right: var(--recall-card-tray-offset);
  z-index: calc(var(--z-base) + 2);
  display: inline-flex;
  align-items: center;
  gap: var(--space-3xs);
  padding: var(--space-3xs);
  border: 1px solid var(--recall-card-border-hover);
  border-radius: var(--radius-sm);
  background: var(--recall-card-action-tray-bg, var(--asset-bookmark-action-tray-bg));
  box-shadow: var(--shadow-card-xs);
  opacity: 0;
  pointer-events: none;
  transition: opacity var(--motion-duration-fast) var(--motion-easing-standard);
}

.recall-card-actions--with-more {
  right: calc(var(--space-xl) + var(--space-sm));
}

@media (hover: hover) {
  .recall-card-shell:hover > .recall-card-actions,
  .recall-card-shell:focus-within > .recall-card-actions,
  .recall-sibling-item:hover > .recall-card-actions,
  .recall-sibling-item:focus-within > .recall-card-actions {
    opacity: 1;
    pointer-events: auto;
  }
}

@media (hover: none) {
  .recall-card-actions {
    opacity: 1;
    pointer-events: auto;
  }
}

.recall-card-act-btn {
  display: inline-flex;
  justify-content: center;
  align-items: center;
  width: var(--recall-card-act-size);
  height: var(--recall-card-act-size);
  padding: 0;
  border: none;
  border-radius: var(--recall-card-act-radius);
  color: var(--recall-card-asset, var(--asset-bookmark));
  background: transparent;
  cursor: pointer;
  transition:
    background var(--motion-duration-fast) var(--motion-easing-standard),
    color var(--motion-duration-fast) var(--motion-easing-standard);
}

.recall-card-act-btn:hover {
  color: var(--recall-card-asset-hover, var(--asset-bookmark-hover));
  background: var(--recall-card-bg-hover, var(--asset-bookmark-bg-hover));
}

.recall-card-act-btn:focus-visible {
  outline: none;
  box-shadow: inset 0 0 0 2px var(--focus-ring);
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
  .recall-card-shell,
  .recall-card-actions,
  .recall-card-act-btn {
    transition: none;
  }

  .recall-duplicate-siblings {
    animation: none;
  }
}
</style>

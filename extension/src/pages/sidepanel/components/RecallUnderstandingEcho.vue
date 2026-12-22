<script setup lang="ts">
/**
 * 理解回声行：双层克制 chip（内容词 / 可换槽 / 只读修饰）+ 可选已排除行。
 * 检索行为与 refine 合成不变；仅 UI 形态。
 */
import { nextTick, ref } from 'vue'

import {
  formatEchoCorrectAriaLabel,
  recallObjectTypeLabelKey,
  recallTimeLabelMessageKey,
  stripEchoChipOuterQuotes,
  type RecallExcludedEchoChip,
  type RecallUnderstandingEchoChip
} from '@/core/recall/format-recall-understanding-echo'
import { RECALL_OBJECT_TYPE_CANONICAL_SURFACES } from '@/core/recall/parse-recall-clue-lexicon'
import type { RecallObjectType } from '@/core/recall/parse-recall-clue-types'
import {
  ECHO_CORRECTION_TIME_OPTIONS,
  synthesizeEchoObjectTypeReplaceClue,
  synthesizeEchoTimeReplaceClue
} from '@/core/recall/synthesize-echo-correction-clue'
import { t } from '@/infrastructure/i18n/t'
import AppIcon from '@/ui/icons/AppIcon.vue'
import type { AppIconName } from '@/ui/icons/icon-paths'

defineOptions({ name: 'RecallUnderstandingEcho' })

const props = defineProps<{
  turnId: string
  chips: RecallUnderstandingEchoChip[]
  /** 有项才挂载已排除行；无则不传 / 空 */
  excludedChips?: RecallExcludedEchoChip[]
  /** inline：有卡前导；block：无卡独立层 */
  variant?: 'block' | 'inline'
}>()

const emit = defineEmits<{
  correctUnderstanding: [value: string]
  excludeUnderstandingTerm: [term: string]
  restoreExcludedTerm: [term: string]
}>()

const ALL_OBJECT_TYPES = Object.keys(RECALL_OBJECT_TYPE_CANONICAL_SURFACES) as RecallObjectType[]

/** 纠错菜单：`${turnId}::${chipId}`；null = 关闭。 */
const openEchoMenuKey = ref<string | null>(null)
/** 打开纠错菜单的芯片；Esc 后回焦 */
const echoMenuTriggerEl = ref<HTMLElement | null>(null)

function understandingEchoAriaLabel(chips: RecallUnderstandingEchoChip[]): string {
  return `${t('popup_recall_heard_as')} ${chips
    .map(chip => chip.label)
    .join(t('popup_recall_echo_aria_sep'))}`
}

function excludedEchoAriaLabel(chips: RecallExcludedEchoChip[]): string {
  return `${t('popup_recall_echo_excluded_aria')} ${chips
    .map(chip => chip.label)
    .join(t('popup_recall_echo_aria_sep'))}`
}

function echoMenuKey(turnId: string, chipId: string): string {
  return `${turnId}::${chipId}`
}

function echoAnchorName(turnId: string, chipId: string): string {
  return `--echo-menu-${turnId}-${chipId}`.replace(/[^a-zA-Z0-9_-]/g, '')
}

function echoMenuDomId(turnId: string, chipId: string): string {
  return `echo-menu-${turnId}-${chipId}`.replace(/[^a-zA-Z0-9_-]/g, '-')
}

function isEchoMenuOpen(turnId: string, chipId: string): boolean {
  return openEchoMenuKey.value === echoMenuKey(turnId, chipId)
}

function openEchoMenuEl(): HTMLElement | null {
  const key = openEchoMenuKey.value
  if (!key) return null
  const sep = key.indexOf('::')
  if (sep < 0) return null
  return document.getElementById(echoMenuDomId(key.slice(0, sep), key.slice(sep + 2)))
}

function getOpenEchoMenuItems(): HTMLButtonElement[] {
  const menu = openEchoMenuEl()
  if (!menu) return []
  return [...menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')]
}

function focusEchoMenuItem(index: number): void {
  const items = getOpenEchoMenuItems()
  if (items.length === 0) return
  items[Math.max(0, Math.min(index, items.length - 1))]?.focus()
}

function onEchoChipClick(event: Event): void {
  const trigger = event.currentTarget
  echoMenuTriggerEl.value = trigger instanceof HTMLElement ? trigger : null
}

function closeEchoMenu(options?: { restoreFocus?: boolean }): void {
  const restore = options?.restoreFocus === true
  const trigger = echoMenuTriggerEl.value
  const panel = openEchoMenuEl()
  if (panel && typeof panel.hidePopover === 'function') {
    panel.hidePopover()
  }
  openEchoMenuKey.value = null
  echoMenuTriggerEl.value = null
  if (restore) {
    void nextTick(() => trigger?.focus())
  }
}

function onEchoMenuToggle(event: Event, turnId: string, chipId: string): void {
  const toggle = event as ToggleEvent
  const key = echoMenuKey(turnId, chipId)
  if (toggle.newState === 'open') {
    openEchoMenuKey.value = key
    void nextTick(() => focusEchoMenuItem(0))
    return
  }
  // 关闭：对齐 AppMenuButton——光驱退不抢焦；Esc / 选中项走 closeEchoMenu({ restoreFocus: true })
  if (openEchoMenuKey.value !== key) return
  openEchoMenuKey.value = null
  echoMenuTriggerEl.value = null
}

function onEchoMenuKeyDown(event: KeyboardEvent): void {
  if (!openEchoMenuKey.value) return
  if (event.key === 'Escape') {
    event.preventDefault()
    closeEchoMenu({ restoreFocus: true })
    return
  }
  const items = getOpenEchoMenuItems()
  if (items.length === 0) return
  const currentIndex = items.findIndex(item => item === document.activeElement)
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    focusEchoMenuItem(currentIndex < 0 ? 0 : currentIndex + 1)
    return
  }
  if (event.key === 'ArrowUp') {
    event.preventDefault()
    focusEchoMenuItem(currentIndex < 0 ? items.length - 1 : currentIndex - 1)
    return
  }
  if (event.key === 'Home') {
    event.preventDefault()
    focusEchoMenuItem(0)
    return
  }
  if (event.key === 'End') {
    event.preventDefault()
    focusEchoMenuItem(items.length - 1)
  }
}

function echoCorrectAria(chip: RecallUnderstandingEchoChip): string {
  return formatEchoCorrectAriaLabel(chip.label, t)
}

function echoTimeOptions(chip: RecallUnderstandingEchoChip) {
  return ECHO_CORRECTION_TIME_OPTIONS.filter(label => label !== chip.timeLabel).map(label => ({
    label: t(recallTimeLabelMessageKey(label)),
    value: synthesizeEchoTimeReplaceClue(label)
  }))
}

function echoObjectTypeOptions(chip: RecallUnderstandingEchoChip) {
  return ALL_OBJECT_TYPES.filter(type => type !== chip.objectType).map(type => ({
    label: t(recallObjectTypeLabelKey(type)),
    value: synthesizeEchoObjectTypeReplaceClue(type)
  }))
}

function commitEchoCorrection(clue: string): void {
  const trimmed = clue.trim()
  if (!trimmed) {
    return
  }
  closeEchoMenu({ restoreFocus: true })
  emit('correctUnderstanding', trimmed)
}

function commitEchoDropTerm(chip: RecallUnderstandingEchoChip): void {
  if (!chip.contentTerm) {
    return
  }
  closeEchoMenu()
  emit('excludeUnderstandingTerm', chip.contentTerm)
}

function commitRestoreExcludedTerm(chip: RecallExcludedEchoChip): void {
  const term = chip.contentTerm.trim()
  if (!term) {
    return
  }
  emit('restoreExcludedTerm', term)
}

function excludedChipRestoreAria(chip: RecallExcludedEchoChip): string {
  return t('popup_recall_echo_restore_term', [stripEchoChipOuterQuotes(chip.label)])
}

/** 闭集类型 → 扫读锚点图标（复用现有 AppIcon，不新造色板）。 */
function objectTypeEchoIcon(type: RecallObjectType | undefined): AppIconName {
  switch (type) {
    case 'bookmark':
      return 'bookmark'
    case 'quote':
    case 'poem':
      return 'format_quote'
    case 'article':
    case 'page':
      return 'library_books'
    case 'song':
      return 'sparkles'
    case 'video':
      return 'image'
    case 'code':
      return 'square_pen'
    case 'command':
      return 'keyboard'
    case 'password':
      return 'shield'
    default:
      return 'stacks'
  }
}

function echoLeadingIcon(chip: RecallUnderstandingEchoChip): AppIconName | null {
  switch (chip.kind) {
    case 'object_type':
      return objectTypeEchoIcon(chip.objectType)
    case 'time':
      return 'clock'
    case 'behavior':
      return 'gauge'
    case 'note':
      return 'note'
    case 'fit_context':
      return 'sparkles'
    case 'undecomposed':
      return 'sparkles'
    case 'content_term':
      return null
  }
}

function hasExcluded(): boolean {
  return (props.excludedChips?.length ?? 0) > 0
}
</script>

<template>
  <div
    class="assistant-turn-echo-root"
    :class="{
      'assistant-turn-echo-root--block': variant !== 'inline',
      'assistant-turn-echo-root--inline': variant === 'inline'
    }"
  >
    <div
      v-if="chips.length > 0"
      class="assistant-turn-echo"
      :class="{ 'assistant-turn-echo--inline': variant === 'inline' }"
      role="group"
      :aria-label="understandingEchoAriaLabel(chips)"
    >
      <span class="assistant-turn-echo-prefix">{{ t('popup_recall_heard_as') }}</span>
      <template v-for="chip in chips" :key="`${turnId}-echo-${chip.id}`">
        <!-- 内容词：柔强调 outlined；主体不可点，仅右侧 × 排除 -->
        <span
          v-if="chip.correctable && chip.kind === 'content_term'"
          class="assistant-turn-echo-chip assistant-turn-echo-chip--term"
        >
          <span class="assistant-turn-echo-chip__label">{{ chip.label }}</span>
          <button
            type="button"
            class="assistant-turn-echo-chip__exclude"
            :title="t('popup_recall_echo_drop_term')"
            :aria-label="t('popup_recall_echo_drop_term')"
            @click.stop="commitEchoDropTerm(chip)"
          >
            <AppIcon name="close" size="12px" aria-hidden="true" />
          </button>
        </span>
        <!-- 可换槽：中性 outlined + 左图标 + 右 chevron；整颗开 popover -->
        <template v-else-if="chip.correctable">
          <button
            type="button"
            class="assistant-turn-echo-chip assistant-turn-echo-chip--slot"
            :style="{ 'anchor-name': echoAnchorName(turnId, chip.id) }"
            :popovertarget="echoMenuDomId(turnId, chip.id)"
            :aria-expanded="isEchoMenuOpen(turnId, chip.id)"
            aria-haspopup="menu"
            :aria-controls="echoMenuDomId(turnId, chip.id)"
            :title="echoCorrectAria(chip)"
            :aria-label="echoCorrectAria(chip)"
            @click.stop="onEchoChipClick"
          >
            <AppIcon
              v-if="echoLeadingIcon(chip)"
              class="assistant-turn-echo-chip__icon assistant-turn-echo-chip__icon--tint"
              :name="echoLeadingIcon(chip)!"
              size="12px"
              aria-hidden="true"
            />
            <span class="assistant-turn-echo-chip__label">{{ chip.label }}</span>
            <AppIcon
              class="assistant-turn-echo-chip__chevron"
              name="expand_more"
              size="12px"
              aria-hidden="true"
            />
          </button>
          <div
            :id="echoMenuDomId(turnId, chip.id)"
            class="assistant-turn-echo-menu"
            popover="auto"
            role="menu"
            :style="{ 'position-anchor': echoAnchorName(turnId, chip.id) }"
            :aria-label="echoCorrectAria(chip)"
            @click.stop
            @toggle="onEchoMenuToggle($event, turnId, chip.id)"
            @keydown="onEchoMenuKeyDown"
          >
            <template v-if="chip.kind === 'time'">
              <span class="assistant-turn-echo-menu-title" aria-hidden="true">{{
                t('popup_recall_echo_change_time')
              }}</span>
              <button
                v-for="option in echoTimeOptions(chip)"
                :key="`${chip.id}-${option.value}`"
                type="button"
                class="assistant-turn-echo-menu-item list-selection-item list-selection-item--roving"
                role="menuitem"
                @click="commitEchoCorrection(option.value)"
              >
                {{ option.label }}
              </button>
            </template>
            <template v-else-if="chip.kind === 'object_type'">
              <span class="assistant-turn-echo-menu-title" aria-hidden="true">{{
                t('popup_recall_echo_change_type')
              }}</span>
              <button
                v-for="option in echoObjectTypeOptions(chip)"
                :key="`${chip.id}-${option.value}`"
                type="button"
                class="assistant-turn-echo-menu-item list-selection-item list-selection-item--roving"
                role="menuitem"
                @click="commitEchoCorrection(option.value)"
              >
                {{ option.label }}
              </button>
            </template>
          </div>
        </template>
        <!-- 只读修饰：弱底静默胶囊，不可点 -->
        <span v-else class="assistant-turn-echo-chip assistant-turn-echo-chip--meta">
          <AppIcon
            v-if="echoLeadingIcon(chip)"
            class="assistant-turn-echo-chip__icon"
            :name="echoLeadingIcon(chip)!"
            size="12px"
            aria-hidden="true"
          />
          <span class="assistant-turn-echo-chip__label">{{ chip.label }}</span>
        </span>
      </template>
    </div>

    <div
      v-if="hasExcluded()"
      class="assistant-turn-excluded"
      role="group"
      :aria-label="excludedEchoAriaLabel(excludedChips!)"
    >
      <span class="assistant-turn-excluded-prefix">{{ t('popup_recall_echo_excluded_aria') }}</span>
      <button
        v-for="chip in excludedChips"
        :key="`${turnId}-excl-${chip.id}`"
        type="button"
        class="assistant-turn-excluded-chip"
        :title="excludedChipRestoreAria(chip)"
        :aria-label="excludedChipRestoreAria(chip)"
        @click.stop="commitRestoreExcludedTerm(chip)"
      >
        <span class="assistant-turn-excluded-chip__label">{{ chip.label }}</span>
        <AppIcon
          class="assistant-turn-excluded-chip__restore"
          name="undo"
          size="12px"
          aria-hidden="true"
        />
      </button>
    </div>
  </div>
</template>

<style scoped>
.assistant-turn-echo-root--block {
  display: flex;
  flex-direction: column;
  gap: var(--space-2xs);
  min-width: 0;
  max-width: 100%;
}

.assistant-turn-echo-root--inline {
  display: contents;
}

.assistant-turn-echo {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2xs);
  min-width: 0;
  max-width: 100%;
  margin: 0;
  font-size: var(--text-caption);
  line-height: var(--leading-snug);
  color: var(--on-surface-muted);
}

.assistant-turn-echo--inline {
  flex: 1 1 auto;
  min-height: 24px;
}

.assistant-turn-echo-prefix {
  flex: 0 0 auto;
  font-weight: var(--font-weight-semibold);
  letter-spacing: 0.01em;
  color: var(--on-surface-muted);
}

/* —— 共用 chip 壳 —— */
.assistant-turn-echo-chip {
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  gap: var(--space-3xs);
  min-width: 0;
  min-height: 24px;
  max-width: 100%;
  margin: 0;
  padding: var(--space-3xs) var(--space-2xs);
  border-radius: var(--radius-sm);
  font-family: inherit;
  font-size: inherit;
  line-height: var(--leading-tight);
  overflow-wrap: anywhere;
}

.assistant-turn-echo-chip__label {
  min-width: 0;
}

.assistant-turn-echo-chip__icon,
.assistant-turn-echo-chip__chevron,
.assistant-turn-echo-chip__exclude .app-icon,
.assistant-turn-excluded-chip__restore {
  flex: 0 0 auto;
}

/* 内容词：柔强调 outlined；accent 仅底/边，字走 on-surface */
.assistant-turn-echo-chip--term {
  padding-right: var(--space-3xs);
  border: 1px solid color-mix(in srgb, var(--accent) 34%, var(--border));
  color: var(--on-surface);
  background: color-mix(in srgb, var(--accent) 10%, var(--surface-card));
}

.assistant-turn-echo-chip__exclude {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  width: 20px;
  height: 20px;
  margin: 0;
  padding: 0;
  border: none;
  border-radius: var(--radius-xs);
  color: var(--on-surface-muted);
  background: transparent;
  cursor: pointer;
}

.assistant-turn-echo-chip__exclude:hover,
.assistant-turn-echo-chip__exclude:focus-visible {
  color: var(--on-surface);
  background: color-mix(in srgb, var(--on-surface) 8%, transparent);
  outline: none;
}

/* 可换槽：中性 outlined；焦点=悬停，不另画焦点框 */
.assistant-turn-echo-chip--slot {
  border: 1px solid var(--border);
  color: var(--on-surface);
  background: var(--surface-card);
  cursor: pointer;
}

.assistant-turn-echo-chip--slot:hover,
.assistant-turn-echo-chip--slot:focus-visible,
.assistant-turn-echo-chip--slot[aria-expanded='true'] {
  border-color: var(--border-strong);
  background: var(--surface-card);
  outline: none;
}

.assistant-turn-echo-chip__icon--tint {
  color: color-mix(in srgb, var(--accent) 55%, var(--on-surface-muted));
}

.assistant-turn-echo-chip__chevron {
  color: var(--on-surface-muted);
}

/* 只读修饰：弱底静默 */
.assistant-turn-echo-chip--meta {
  border: none;
  color: var(--on-surface-muted);
  background: color-mix(in srgb, var(--surface-chrome) 75%, transparent);
  cursor: default;
}

.assistant-turn-echo-chip--meta .assistant-turn-echo-chip__icon {
  color: var(--on-surface-muted);
}

/*
 * 纠错菜单 popover=auto：
 * 未打开隐藏是 UA/popover 语义——禁止在基座选择器写 display（会盖掉关闭态）。
 * 仅 :popover-open 设 flex；光驱退 / Esc / 互斥由 UA（popover=auto）。
 */
.assistant-turn-echo-menu {
  z-index: var(--z-popover);
  flex-direction: column;
  gap: var(--space-3xs);
  box-sizing: border-box;
  inset: auto;
  top: calc(anchor(bottom) + var(--space-2xs));
  left: anchor(left);
  right: auto;
  bottom: auto;
  min-width: 9rem;
  max-width: min(16rem, 70vw);
  max-height: 14rem;
  margin: 0;
  padding: var(--space-2xs);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--surface-card);
  overflow: auto;
  overscroll-behavior: contain;
  box-shadow: var(--shadow-ink-sm);
  position-try-fallbacks: flip-block, flip-inline;
}

.assistant-turn-echo-menu:popover-open {
  display: flex;
}

.assistant-turn-echo-menu-title {
  padding: var(--space-3xs) var(--space-2xs);
  font-size: var(--text-caption);
  font-weight: var(--font-weight-semibold);
  line-height: var(--leading-tight);
  color: var(--on-surface-muted);
}

.assistant-turn-echo-menu-item {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2xs);
  width: 100%;
  min-height: 28px;
  padding: var(--space-2xs) var(--space-2xs);
  border: none;
  border-radius: var(--radius-sm);
  font: inherit;
  font-size: var(--text-caption);
  line-height: var(--leading-tight);
  text-align: left;
  color: var(--on-surface);
  background: transparent;
  cursor: pointer;
}

.assistant-turn-echo-menu-item:hover {
  background: var(--list-selection-roving-fill);
}

/* 已排除行 */
.assistant-turn-excluded {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2xs);
  min-width: 0;
  max-width: 100%;
  margin: 0;
  font-size: var(--text-caption);
  line-height: var(--leading-snug);
  color: var(--on-surface-muted);
}

.assistant-turn-excluded-prefix {
  flex: 0 0 auto;
  font-weight: var(--font-weight-semibold);
  letter-spacing: 0.01em;
}

.assistant-turn-excluded-chip {
  display: inline-flex;
  align-items: center;
  gap: var(--space-3xs);
  box-sizing: border-box;
  min-height: 24px;
  max-width: 100%;
  margin: 0;
  padding: var(--space-3xs) var(--space-2xs);
  border: 1px dashed var(--border);
  border-radius: var(--radius-sm);
  font: inherit;
  font-size: inherit;
  line-height: var(--leading-tight);
  color: var(--on-surface);
  background: color-mix(in srgb, var(--surface-chrome) 60%, transparent);
  cursor: pointer;
}

.assistant-turn-excluded-chip:hover,
.assistant-turn-excluded-chip:focus-visible {
  border-color: var(--border-strong);
  background: var(--surface-chrome);
  outline: none;
}

.assistant-turn-excluded-chip__label {
  min-width: 0;
  text-decoration: line-through;
  overflow-wrap: anywhere;
}

.assistant-turn-excluded-chip__restore {
  color: var(--on-surface-muted);
}
</style>

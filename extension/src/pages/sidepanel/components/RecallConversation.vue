<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import AppButton from '@/ui/AppButton.vue'
import AppButtonGroup from '@/ui/AppButtonGroup.vue'
import AppModal from '@/ui/AppModal.vue'
import AppIconButton from '@/ui/AppIconButton.vue'
import AppIcon from '@/ui/icons/AppIcon.vue'

import {
  RECALL_RESULT_MAX_VISIBLE_DOM,
  RECALL_RESULT_PAGE_SIZE
} from '@/core/recall/build-recall-result'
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
  recallCanCollapseVisibleCount,
  recallRemainingVisibleCount,
  type RecallShowMoreMode
} from '@/core/recall/recall-result-visible-count'
import {
  ECHO_CORRECTION_TIME_OPTIONS,
  synthesizeEchoObjectTypeReplaceClue,
  synthesizeEchoTimeReplaceClue
} from '@/core/recall/synthesize-echo-correction-clue'
import {
  RECALL_CONVERSATION_TURN_PAGE_SIZE,
  recallCanCollapseEarlierTurns,
  recallHiddenEarlierTurnCount,
  resolveNextEarlierTurnReveal,
  resolvePinnedEarlierTurnReveal,
  sliceVisibleConversationTurns,
  type RecallEarlierRevealMode
} from '@/pages/sidepanel/recall-conversation-turn-window'
import type { ConversationTurn, AssistantTurn } from '@/pages/sidepanel/recall-conversation-types'
import {
  formatRankedReplyText,
  visibleCandidateCards
} from '@/pages/sidepanel/recall-result-card-helpers'
import ClueFormattedText from '@/pages/sidepanel/composer/ClueFormattedText.vue'
import RecallResultCard from '@/pages/sidepanel/RecallResultCard.vue'
import { formatPortraitClusterMemberLine } from '@/core/portrait/render-portrait-summary'
import { t } from '@/infrastructure/i18n/t'

defineOptions({ name: 'RecallConversation' })

const props = defineProps<{
  turns: ConversationTurn[]
  expandedDuplicateGroupId: string | null
  expandLabel: string
  collapseLabel: string
  noteFieldLabel: string
  /** 等待本轮 Recall 结果时展示脉冲占位 */
  pending?: boolean
  pendingLabel: string
  /** 可见进展：慢请求揭示后的步骤（已完成 + 当前） */
  pendingSteps?: Array<{ label: string; active: boolean }>
  /** 画像批准/忽略进行中的 factId（父级 busy 真相） */
  portraitBusyFactIds?: string[]
}>()

const emit = defineEmits<{
  open: [payload: { id: string; url: string; openInNewTab: boolean; rank?: number }]
  evidenceVisible: [
    payload: {
      memoryItemId: string
      rank: number
      ecs: number
      reasonCodes?: string[]
      anchor?: string
    }
  ]
  toggleExpand: [cardId: string]
  dismiss: []
  showMore: [turnId: string, mode: RecallShowMoreMode]
  useSuggestion: [value: string]
  /** 理解回声纠错（时间/类型）：合成英文 refine clue → 填 composer */
  correctUnderstanding: [value: string]
  /** 理解回声内容词排除：立刻 refine 重跑（不填 composer） */
  excludeUnderstandingTerm: [term: string]
  /** 已排除 chip ×：恢复正词并立刻重跑 */
  restoreExcludedTerm: [term: string]
  /** 空库「同步书签」→ Settings 书签同步开关 */
  openBookmarkIngestSettings: []
  /** 偏好空态「开启浏览习惯」→ Settings 行为分区 */
  openBehaviorImportSettings: []
  /** 画像推断：批准 */
  portraitApprove: [factId: string]
  /** 画像推断：忽略 */
  portraitDecline: [factId: string]
  /** 画像推断：整簇批准 */
  portraitApproveCluster: [factIds: string[]]
  /** 画像推断：整簇忽略 */
  portraitDeclineCluster: [factIds: string[]]
  /** 画像隐藏区：全部忽略 */
  portraitDeclineHiddenAll: [factIds: string[]]
  /** miss 降级：Settings AI 分区 */
  openAiSettings: []
  /** miss 降级：Settings 账户与同步 */
  openAccountSettings: []
  /** 类型空：看全部收藏 → 金库 */
  openVault: []
  /** 连续无命中：换个新查找 */
  startNewFind: []
  /** 类型空：去掉类型锚再找 */
  clearTypeRetry: []
  /** 试用额度用尽：请求登录 */
  requestSignIn: []
  /** 失败轮重试：用原线索再召回（不重复用户气泡） */
  retryTurn: [payload: { clue: string }]
}>()

/** 纠错菜单：`${turnId}::${chipId}`；null = 关闭。 */
const openEchoMenuKey = ref<string | null>(null)
/** 打开纠错菜单的芯片；光驱退 / Esc 后回焦（UIUX-26） */
const echoMenuTriggerEl = ref<HTMLElement | null>(null)

/** 画像待确认簇弹窗：绑定到打开它的 turn id。 */
const pendingClustersModalTurnId = ref<string | null>(null)
/** 弹窗内展开的簇 id。 */
const expandedPendingClusterIds = ref<Set<string>>(new Set())

const pendingClustersModalView = computed(() => {
  const turnId = pendingClustersModalTurnId.value
  if (!turnId) {
    return null
  }
  const turn = props.turns.find(row => row.id === turnId)
  if (!turn || turn.role !== 'assistant' || !turn.portraitSummaryView) {
    return null
  }
  return turn.portraitSummaryView
})

function openPendingClustersModal(turnId: string): void {
  pendingClustersModalTurnId.value = turnId
  expandedPendingClusterIds.value = new Set()
}

/** 打开回合内任一画像动作进行中（复用父级 busy 集合）。 */
const portraitPendingModalBusy = computed(() => (props.portraitBusyFactIds ?? []).length > 0)

function closePendingClustersModal(options?: { force?: boolean }): void {
  if (!options?.force && portraitPendingModalBusy.value) {
    return
  }
  pendingClustersModalTurnId.value = null
  expandedPendingClusterIds.value = new Set()
}

function togglePendingClusterExpanded(clusterId: string): void {
  const next = new Set(expandedPendingClusterIds.value)
  if (next.has(clusterId)) {
    next.delete(clusterId)
  } else {
    next.add(clusterId)
  }
  expandedPendingClusterIds.value = next
}

/** 簇副行：至多 5 个成员 + 等 N 项。 */
function formatClusterRepresentativeValues(values: string[]): string {
  return formatPortraitClusterMemberLine(values, t)
}

function pendingEntryLabel(view: { clusters: unknown[]; hiddenPendingItems: unknown[] }): string {
  if (view.clusters.length > 0) {
    return t('portrait_pending_entry', [String(view.clusters.length)])
  }
  return t('portrait_pending_entry_hidden', [String(view.hiddenPendingItems.length)])
}

function hasPendingEntry(view: { clusters: unknown[]; hiddenPendingItems: unknown[] }): boolean {
  return view.clusters.length > 0 || view.hiddenPendingItems.length > 0
}

// 浮出簇与隐藏项皆空时关弹窗
watch(
  () => {
    const view = pendingClustersModalView.value
    if (!view) {
      return 0
    }
    return view.clusters.length + view.hiddenPendingItems.length
  },
  count => {
    if (pendingClustersModalTurnId.value && count === 0) {
      closePendingClustersModal({ force: true })
    }
  }
)

const ALL_OBJECT_TYPES = Object.keys(RECALL_OBJECT_TYPE_CANONICAL_SURFACES) as RecallObjectType[]

/** a11y：优先当前阶段 / 步骤，否则通用 pending。 */
const pendingAriaLabel = computed(() => {
  if (pendingActiveLabel.value) {
    return pendingActiveLabel.value
  }
  if (props.pendingLabel.trim()) {
    return props.pendingLabel
  }
  return t('popup_recall_pending')
})

/** 当前进行中的阶段文案（与三点同一行）。 */
const pendingActiveLabel = computed(() => {
  const active = props.pendingSteps?.find(step => step.active)
  return active?.label?.trim() ?? ''
})

/** 已完成阶段（列在当前行下方，弱化）。 */
const pendingDoneLabels = computed(() =>
  (props.pendingSteps ?? []).filter(step => !step.active).map(step => step.label)
)

/** 用户已展开的更早 turn 数（超出默认尾部窗口）。 */
const earlierRevealedCount = ref(0)

watch(
  () => props.turns.length,
  (nextLength, previousLength) => {
    earlierRevealedCount.value = resolvePinnedEarlierTurnReveal(
      earlierRevealedCount.value,
      previousLength,
      nextLength
    )
    if (nextLength > previousLength) {
      closeEchoMenu()
    }
  }
)

/**
 * 新找同 tick 清空→首轮时 length watch 看不到 0（Vue 合并同 tick 变更），
 * 且父级 v-else 可能不卸载本组件；首 turn id 换了即整段会话替换，展开归零。
 */
watch(
  () => props.turns[0]?.id ?? null,
  (nextId, previousId) => {
    if (previousId != null && nextId != null && nextId !== previousId) {
      earlierRevealedCount.value = 0
    }
  }
)

const visibleTurns = computed(() =>
  sliceVisibleConversationTurns(props.turns, earlierRevealedCount.value)
)

const hiddenEarlierTurnCount = computed(() =>
  recallHiddenEarlierTurnCount(props.turns.length, earlierRevealedCount.value)
)

const latestDismissibleAssistantId = computed(() => {
  for (let i = props.turns.length - 1; i >= 0; i -= 1) {
    const turn = props.turns[i]
    if (turn && turn.role === 'assistant' && turn.allowDismiss) {
      return turn.id
    }
  }
  return null
})

function onDismissClick(): void {
  emit('dismiss')
}

function onSuggestionClick(value: string): void {
  emit('useSuggestion', value)
}

function handleOpen(payload: {
  id: string
  url: string
  openInNewTab: boolean
  rank?: number
}): void {
  emit('open', payload)
}

function handleEvidenceVisible(payload: {
  memoryItemId: string
  rank: number
  ecs: number
  reasonCodes?: string[]
  anchor?: string
}): void {
  emit('evidenceVisible', payload)
}

function handleToggleExpand(cardId: string): void {
  emit('toggleExpand', cardId)
}

function remainingCount(turn: AssistantTurn): number {
  const total = turn.candidateCards?.length ?? 0
  const visible = turn.visibleCount ?? total
  return recallRemainingVisibleCount(visible, total)
}

function canShowMore(turn: AssistantTurn): boolean {
  return remainingCount(turn) > 0
}

function canCollapseMore(turn: AssistantTurn): boolean {
  const total = turn.candidateCards?.length ?? 0
  const visible = turn.visibleCount ?? total
  return recallCanCollapseVisibleCount(visible, total)
}

/** 单入口：有剩余则展；已展完可收起。 */
function showMoreToggleVisible(turn: AssistantTurn): boolean {
  return canShowMore(turn) || canCollapseMore(turn)
}

function showMoreExpanded(turn: AssistantTurn): boolean {
  return canCollapseMore(turn)
}

function showMoreToggleMode(turn: AssistantTurn): RecallShowMoreMode {
  if (canCollapseMore(turn)) {
    return 'collapse'
  }
  return remainingCount(turn) > RECALL_RESULT_PAGE_SIZE ? 'page' : 'all'
}

function showMoreToggleLabel(turn: AssistantTurn): string {
  if (canCollapseMore(turn)) {
    return t('popup_show_less')
  }
  const remaining = remainingCount(turn)
  if (remaining > RECALL_RESULT_PAGE_SIZE) {
    return t('popup_show_more_count', String(RECALL_RESULT_PAGE_SIZE))
  }
  return t('popup_show_all_count', String(remaining))
}

function onShowMoreToggle(turn: AssistantTurn): void {
  emit('showMore', turn.id, showMoreToggleMode(turn))
}

function canCollapseEarlier(): boolean {
  return recallCanCollapseEarlierTurns(props.turns.length, earlierRevealedCount.value)
}

function showEarlierToggleVisible(): boolean {
  return hiddenEarlierTurnCount.value > 0 || canCollapseEarlier()
}

function showEarlierExpanded(): boolean {
  return canCollapseEarlier()
}

function showEarlierToggleMode(): RecallEarlierRevealMode {
  if (canCollapseEarlier()) {
    return 'collapse'
  }
  return hiddenEarlierTurnCount.value > RECALL_CONVERSATION_TURN_PAGE_SIZE ? 'page' : 'all'
}

function showEarlierToggleLabel(): string {
  if (canCollapseEarlier()) {
    return t('recall_collapse_earlier_turns')
  }
  const hidden = hiddenEarlierTurnCount.value
  if (hidden > RECALL_CONVERSATION_TURN_PAGE_SIZE) {
    return t('recall_show_earlier_turns_count', String(RECALL_CONVERSATION_TURN_PAGE_SIZE))
  }
  return t('recall_show_all_earlier_turns_count', String(hidden))
}

function onShowEarlierToggle(): void {
  earlierRevealedCount.value = resolveNextEarlierTurnReveal(
    earlierRevealedCount.value,
    props.turns.length,
    showEarlierToggleMode()
  )
}

/** 理解回声 a11y：前缀 + 芯片用逗号连接。 */
function understandingEchoAriaLabel(chips: RecallUnderstandingEchoChip[]): string {
  return `${t('popup_recall_heard_as')} ${chips
    .map(chip => chip.label)
    .join(t('popup_recall_echo_aria_sep'))}`
}

function echoMenuKey(turnId: string, chipId: string): string {
  return `${turnId}::${chipId}`
}

/** 每芯片唯一 CSS anchor 名（dashed-ident）；多芯片不抢锚。 */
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
  // 首尾停住不循环（菜单 roving 焦点=当前项视觉）
  items[Math.max(0, Math.min(index, items.length - 1))]?.focus()
}

/** 芯片点击：只记触发器；开合由 popovertarget / UA 承担。 */
function onEchoChipClick(event: Event): void {
  const trigger = event.currentTarget
  echoMenuTriggerEl.value = trigger instanceof HTMLElement ? trigger : null
}

/** 关闭纠错菜单；Esc 时回焦芯片。 */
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
  if (openEchoMenuKey.value !== key) return
  const trigger = echoMenuTriggerEl.value
  openEchoMenuKey.value = null
  echoMenuTriggerEl.value = null
  void nextTick(() => trigger?.focus())
}

/** 菜单内方向键 / Home / End / Esc（光驱退交给 popover=auto）。 */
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

/** 时间纠错选项：排除当前 label。 */
function echoTimeOptions(chip: RecallUnderstandingEchoChip) {
  return ECHO_CORRECTION_TIME_OPTIONS.filter(label => label !== chip.timeLabel).map(label => ({
    label: t(recallTimeLabelMessageKey(label)),
    value: synthesizeEchoTimeReplaceClue(label)
  }))
}

/** 类型纠错选项：排除当前类型。 */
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
  closeEchoMenu()
  emit('correctUnderstanding', trimmed)
}

/** 内容词排除：立刻交给父级自动 refine，不经菜单填 composer。 */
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

/** 已排除芯片 aria：去掉 label 外层引号再包一层。 */
function excludedChipRemoveAria(chip: RecallExcludedEchoChip): string {
  return t('popup_recall_echo_restore_term', [stripEchoChipOuterQuotes(chip.label)])
}

function excludedEchoAriaLabel(chips: RecallExcludedEchoChip[]): string {
  return `${t('popup_recall_echo_excluded_aria')} ${chips
    .map(chip => chip.label)
    .join(t('popup_recall_echo_aria_sep'))}`
}

function hasExcludedEcho(turn: AssistantTurn): boolean {
  return (turn.excludedEcho?.length ?? 0) > 0
}

/** 本轮是否有可点选结果卡（有卡时 Framing 说明书放到卡后，先扫邻域）。 */
function hasAssistantResultCards(turn: AssistantTurn): boolean {
  if (turn.primaryCard) {
    return true
  }
  if (turn.relatedGuessCard) {
    return true
  }
  return (turn.candidateCards?.length ?? 0) > 0
}

/**
 * 卡后三行（after-cards / quick-feedback / show-more）是否挂载同高预留槽。
 * 有卡 / SANE pending / 占位槽 → 挂空槽（ready 只填充）。
 * 无卡且仅 `saneGeometryRetain`（无结果终态）→ 不挂，禁空槽。
 */
function shouldMountAfterCardsChrome(turn: AssistantTurn): boolean {
  if (hasAssistantResultCards(turn)) {
    return true
  }
  if (turn.saneFusionPending) {
    return true
  }
  if ((turn.sanePlaceholderCount ?? 0) > 0) {
    return true
  }
  return false
}

/**
 * 方案一残余：retain 且可见 ≤1 卡时仍挂 lock 类（与 floor 互斥标记）。
 * 五轮：pending **不再**走 4.5rem×5 定高——改与 ready 共用 chrome-reserve height 基准。
 */
function usesSaneCandidateGeometryLock(turn: AssistantTurn): boolean {
  if (turn.saneFusionPending) {
    return false
  }
  if (!turn.saneGeometryRetain || !hasAssistantResultCards(turn)) {
    return false
  }
  return visibleCandidateCards(turn).length <= 1
}

/**
 * SANE retain 多卡终态：min-height 地板标记（与 lock 互斥）。
 * 真高度由 chrome-reserve（SANE 路径冻结 pageSize）承接，禁骤坍推三槽。
 */
function usesSaneCandidateGeometryFloor(turn: AssistantTurn): boolean {
  if (turn.saneFusionPending) {
    return false
  }
  if (!turn.saneGeometryRetain || !hasAssistantResultCards(turn)) {
    return false
  }
  return visibleCandidateCards(turn).length > 1
}

/** 初筛期：卡内容 clamp 到占位槽高，禁撑破定高容器。 */
function usesSaneScreeningClamp(turn: AssistantTurn): boolean {
  return Boolean(turn.saneFusionPending)
}

/**
 * 候选区预留张数：实卡 + 占位；SANE pending/retain 冻结为 pageSize，
 * 使 pending→ready 同帧 ol height 差为 0（禁 392→chrome-reserve 阶跃）。
 */
function candidatesReserveCount(turn: AssistantTurn): number {
  const filled = visibleCandidateCards(turn).length + (turn.sanePlaceholderCount ?? 0)
  if (turn.saneFusionPending || turn.saneGeometryRetain) {
    return Math.max(filled, RECALL_RESULT_PAGE_SIZE)
  }
  return filled
}

/**
 * 时间线归因：candidates 长高推三槽。
 * 五轮：pending/ready **共用** chrome-reserve height 基准（含 SANE lock/floor 路径）；
 * 附注 / 打开原文残差段纳入槽高 token；溢出裁切，不推 show-more / after-cards。
 */
function usesCandidatesChromeReserve(turn: AssistantTurn): boolean {
  if (!shouldMountAfterCardsChrome(turn)) {
    return false
  }
  return candidatesReserveCount(turn) > 0
}

/** 预留张数 → CSS 变量（供 --chrome-reserve 算式）；与三槽同帧写入。 */
function candidatesChromeReserveStyle(turn: AssistantTurn): Record<string, string> | undefined {
  if (!usesCandidatesChromeReserve(turn)) {
    return undefined
  }
  return { '--recall-candidates-n': String(candidatesReserveCount(turn)) }
}

/** Framing/助手正文是否有可渲染内容（避免卡后空段落）。 */
function hasAssistantCopy(turn: AssistantTurn): boolean {
  if (turn.textSegments && turn.textSegments.length > 0) {
    return true
  }
  return turn.text.trim().length > 0
}

/** 本轮已展示卡数（供卡前 P6 紧凑计数）。 */
function shownNeighborhoodCardCount(turn: AssistantTurn): number {
  let count = 0
  if (turn.primaryCard) {
    count += 1
  }
  if (turn.relatedGuessCard) {
    count += 1
  }
  if (turn.candidateCards && turn.candidateCards.length > 0) {
    const limit = turn.visibleCount ?? turn.candidateCards.length
    count += Math.min(turn.candidateCards.length, Math.max(0, limit))
  }
  return count
}

/**
 * 卡前邻域计数（承接 Framing P6）。
 * 有卡时说明书不再拼计数，避免「先卡后 Framing」把 N 埋到卡后。
 * need_a_clue（tone=uncertain）走弱版文案，与 formatRankedReplyText 同源。
 */
function neighborhoodCountLabel(turn: AssistantTurn): string | null {
  const total = turn.rankedTotalCount
  if (!total || total <= 0 || !hasAssistantResultCards(turn)) {
    return null
  }
  const shown = Math.min(shownNeighborhoodCardCount(turn), total)
  return formatRankedReplyText(total, shown, turn.tone === 'uncertain' ? 'need_a_clue' : 'top_pick')
}

/**
 * DOM 软顶提示：visibleCount 已到 cap 且池内仍有未挂载条。
 * $1 取 visibleCount（候选 DOM cap），不含 top_pick 头卡。
 */
function visibleCapNoteLabel(turn: AssistantTurn): string | null {
  const visible = turn.visibleCount ?? 0
  const rankedTotal = turn.rankedTotalCount ?? 0
  if (visible < RECALL_RESULT_MAX_VISIBLE_DOM) {
    return null
  }
  if (rankedTotal <= shownNeighborhoodCardCount(turn)) {
    return null
  }
  return t('popup_recall_visible_cap_note', String(visible))
}
</script>

<template>
  <section class="conversation-list" aria-live="polite">
    <div v-if="showEarlierToggleVisible()" class="conversation-show-earlier">
      <AppButton
        type="button"
        variant="text"
        class="conversation-show-earlier__toggle"
        :title="showEarlierToggleLabel()"
        :aria-label="showEarlierToggleLabel()"
        :aria-expanded="showEarlierExpanded()"
        @click="onShowEarlierToggle"
      >
        <AppIcon
          name="expand_more"
          size="18px"
          class="ui-dual-toggle-chevron"
          :class="{ 'ui-dual-toggle-chevron--expanded': showEarlierExpanded() }"
        />
        <span>{{ showEarlierToggleLabel() }}</span>
      </AppButton>
    </div>

    <div
      v-for="turn in visibleTurns"
      :key="turn.id"
      class="conversation-turn"
      :class="turn.role === 'user' ? 'conversation-turn--user' : 'conversation-turn--assistant'"
    >
      <template v-if="turn.role === 'user'">
        <div class="conversation-bubble conversation-bubble--user">
          <ClueFormattedText :text="turn.text" />
        </div>
      </template>

      <template v-else>
        <div class="assistant-turn">
          <p v-if="turn.contextStatus" class="assistant-turn-status">{{ turn.contextStatus }}</p>
          <p v-if="turn.systemNote" class="assistant-turn-system-note" role="status">
            {{ turn.systemNote }}
          </p>
          <!--
            无卡：理解回声单独一层（在 Framing 上）。
            有卡：理解回声并入邻域前导条（与「共几条」同层），见下方 assistant-turn-leading。
          -->
          <div
            v-if="
              !shouldMountAfterCardsChrome(turn) &&
              ((turn.understandingEcho && turn.understandingEcho.length > 0) ||
                hasExcludedEcho(turn))
            "
            class="assistant-turn-echo-block"
          >
            <div
              v-if="turn.understandingEcho && turn.understandingEcho.length > 0"
              class="assistant-turn-echo"
              role="group"
              :aria-label="understandingEchoAriaLabel(turn.understandingEcho)"
            >
              <span class="assistant-turn-echo-prefix">{{ t('popup_recall_heard_as') }}</span>
              <template
                v-for="(chip, echoIndex) in turn.understandingEcho"
                :key="`${turn.id}-echo-${chip.id}`"
              >
                <span v-if="echoIndex > 0" class="assistant-turn-echo-sep" aria-hidden="true"
                  >·</span
                >
                <!-- 内容词：点词或悬停「排除」立刻排除，不经菜单填 composer -->
                <span
                  v-if="chip.correctable && chip.kind === 'content_term'"
                  class="assistant-turn-echo-term"
                >
                  <button
                    type="button"
                    class="assistant-turn-echo-chip assistant-turn-echo-chip--correctable"
                    :title="t('popup_recall_echo_drop_term')"
                    :aria-label="t('popup_recall_echo_drop_term')"
                    @click.stop="commitEchoDropTerm(chip)"
                  >
                    {{ chip.label }}
                  </button>
                  <button
                    type="button"
                    class="assistant-turn-echo-term-exclude"
                    :title="t('popup_recall_echo_drop_term')"
                    :aria-label="t('popup_recall_echo_drop_term')"
                    @click.stop="commitEchoDropTerm(chip)"
                  >
                    {{ t('popup_recall_echo_drop_term') }}
                  </button>
                </span>
                <template v-else-if="chip.correctable">
                  <button
                    type="button"
                    class="assistant-turn-echo-chip assistant-turn-echo-chip--correctable"
                    :style="{ 'anchor-name': echoAnchorName(turn.id, chip.id) }"
                    :popovertarget="echoMenuDomId(turn.id, chip.id)"
                    :aria-expanded="isEchoMenuOpen(turn.id, chip.id)"
                    aria-haspopup="menu"
                    :aria-controls="echoMenuDomId(turn.id, chip.id)"
                    :title="echoCorrectAria(chip)"
                    :aria-label="echoCorrectAria(chip)"
                    @click.stop="onEchoChipClick"
                  >
                    {{ chip.label }}
                  </button>
                  <div
                    :id="echoMenuDomId(turn.id, chip.id)"
                    class="assistant-turn-echo-menu"
                    popover="auto"
                    role="menu"
                    :style="{ 'position-anchor': echoAnchorName(turn.id, chip.id) }"
                    :aria-label="echoCorrectAria(chip)"
                    @click.stop
                    @toggle="onEchoMenuToggle($event, turn.id, chip.id)"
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
                <span v-else class="assistant-turn-echo-chip">{{ chip.label }}</span>
              </template>
            </div>
            <div
              v-if="hasExcludedEcho(turn)"
              class="assistant-turn-excluded"
              role="group"
              :aria-label="excludedEchoAriaLabel(turn.excludedEcho!)"
            >
              <span
                v-for="chip in turn.excludedEcho"
                :key="`${turn.id}-excl-${chip.id}`"
                class="assistant-turn-excluded-chip"
              >
                <span class="assistant-turn-excluded-chip__label">{{ chip.label }}</span>
                <AppIconButton
                  type="button"
                  class="assistant-turn-excluded-chip__remove"
                  :title="excludedChipRemoveAria(chip)"
                  :aria-label="excludedChipRemoveAria(chip)"
                  @click.stop="commitRestoreExcludedTerm(chip)"
                >
                  <AppIcon name="close" size="14px" aria-hidden="true" />
                </AppIconButton>
              </span>
            </div>
          </div>
          <p v-if="turn.deeperReadingTip" class="assistant-turn-deeper-tip" role="status">
            {{ turn.deeperReadingTip }}
          </p>
          <div
            v-if="turn.showTrialSignInPrompt"
            class="assistant-turn-promote"
            role="group"
            :aria-label="t('sidepanel_recall_trial_sign_in_copy')"
          >
            <p class="assistant-turn-deeper-tip" role="status">
              {{ t('sidepanel_recall_trial_sign_in_copy') }}
            </p>
            <AppButton
              type="button"
              variant="filled"
              :title="t('nav_sign_in')"
              :aria-label="t('nav_sign_in')"
              @click="emit('requestSignIn')"
            >
              <AppIcon name="account_circle" size="18px" />
              <span>{{ t('nav_sign_in') }}</span>
            </AppButton>
          </div>
          <p v-if="turn.clueTruncatedTip" class="assistant-turn-deeper-tip" role="status">
            {{ turn.clueTruncatedTip }}
          </p>
          <!-- 无卡：Framing/文案仍在上（空结果/错误主读）；有卡：先卡后说明书 -->
          <!-- AUD-15：内联设置链 button 不得嵌在 p 内 -->
          <div
            v-if="!hasAssistantResultCards(turn) && hasAssistantCopy(turn)"
            class="assistant-turn-copy"
            :class="{ 'assistant-turn-copy--error': turn.tone === 'error' }"
          >
            <template v-if="turn.textSegments && turn.textSegments.length > 0">
              <template v-for="(segment, segmentIndex) in turn.textSegments">
                <button
                  v-if="segment.kind === 'open_bookmark_sync_settings'"
                  :key="`bookmark-${segmentIndex}`"
                  type="button"
                  class="assistant-turn-inline-link ui-focus-ring--radius-2px"
                  :title="t('popup_empty_import_bookmarks_aria')"
                  :aria-label="t('popup_empty_import_bookmarks_aria')"
                  @click="emit('openBookmarkIngestSettings')"
                >
                  {{ segment.text }}
                </button>
                <button
                  v-else-if="segment.kind === 'open_behavior_import_settings'"
                  :key="`behavior-${segmentIndex}`"
                  type="button"
                  class="assistant-turn-inline-link ui-focus-ring--radius-2px"
                  :title="segment.text"
                  :aria-label="segment.text"
                  @click="emit('openBehaviorImportSettings')"
                >
                  {{ segment.text }}
                </button>
                <button
                  v-else-if="segment.kind === 'open_ai_settings'"
                  :key="`ai-${segmentIndex}`"
                  type="button"
                  class="assistant-turn-inline-link ui-focus-ring--radius-2px"
                  :title="segment.text"
                  :aria-label="segment.text"
                  @click="emit('openAiSettings')"
                >
                  {{ segment.text }}
                </button>
                <button
                  v-else-if="segment.kind === 'open_account_settings'"
                  :key="`account-${segmentIndex}`"
                  type="button"
                  class="assistant-turn-inline-link ui-focus-ring--radius-2px"
                  :title="segment.text"
                  :aria-label="segment.text"
                  @click="emit('openAccountSettings')"
                >
                  {{ segment.text }}
                </button>
                <button
                  v-else-if="segment.kind === 'open_vault'"
                  :key="`vault-${segmentIndex}`"
                  type="button"
                  class="assistant-turn-inline-link ui-focus-ring--radius-2px"
                  :title="segment.text"
                  :aria-label="segment.text"
                  @click="emit('openVault')"
                >
                  {{ segment.text }}
                </button>
                <button
                  v-else-if="segment.kind === 'start_new_find'"
                  :key="`newfind-${segmentIndex}`"
                  type="button"
                  class="assistant-turn-inline-link ui-focus-ring--radius-2px"
                  :title="segment.text"
                  :aria-label="segment.text"
                  @click="emit('startNewFind')"
                >
                  {{ segment.text }}
                </button>
                <button
                  v-else-if="segment.kind === 'clear_type_retry'"
                  :key="`cleartype-${segmentIndex}`"
                  type="button"
                  class="assistant-turn-inline-link ui-focus-ring--radius-2px"
                  :title="segment.text"
                  :aria-label="segment.text"
                  @click="emit('clearTypeRetry')"
                >
                  {{ segment.text }}
                </button>
                <span v-else :key="`text-${segmentIndex}`">{{ segment.text }}</span>
              </template>
            </template>
            <template v-else>{{ turn.text }}</template>
          </div>

          <!--
            邻域锚点：与三槽同门（shouldMountAfterCardsChrome）——含 0 卡 SANE pending，
            禁 hasAssistantResultCards 晚挂把卡后槽整组顶移。
            前导 = 理解成 + 共几条 并成一层（四层→两层：气泡 + 本条）。
          -->
          <div
            v-if="shouldMountAfterCardsChrome(turn)"
            class="assistant-turn-neighborhood"
            data-recall-neighborhood-anchor
          >
            <!--
              有卡即挂前导槽（可空）：与卡同帧，echo/计数只填充；
              定高 + nowrap，禁 wrap/晚插把邻域与卡后三槽整组顶移。
            -->
            <div
              class="assistant-turn-leading"
              data-testid="assistant-turn-leading"
              :aria-hidden="
                (turn.understandingEcho && turn.understandingEcho.length > 0) ||
                neighborhoodCountLabel(turn)
                  ? undefined
                  : 'true'
              "
            >
              <div
                v-if="turn.understandingEcho && turn.understandingEcho.length > 0"
                class="assistant-turn-echo assistant-turn-echo--inline"
                role="group"
                :aria-label="understandingEchoAriaLabel(turn.understandingEcho)"
              >
                <span class="assistant-turn-echo-prefix">{{ t('popup_recall_heard_as') }}</span>
                <template
                  v-for="(chip, echoIndex) in turn.understandingEcho"
                  :key="`${turn.id}-lead-echo-${chip.id}`"
                >
                  <span v-if="echoIndex > 0" class="assistant-turn-echo-sep" aria-hidden="true"
                    >·</span
                  >
                  <span
                    v-if="chip.correctable && chip.kind === 'content_term'"
                    class="assistant-turn-echo-term"
                  >
                    <button
                      type="button"
                      class="assistant-turn-echo-chip assistant-turn-echo-chip--correctable"
                      :title="t('popup_recall_echo_drop_term')"
                      :aria-label="t('popup_recall_echo_drop_term')"
                      @click.stop="commitEchoDropTerm(chip)"
                    >
                      {{ chip.label }}
                    </button>
                    <button
                      type="button"
                      class="assistant-turn-echo-term-exclude"
                      :title="t('popup_recall_echo_drop_term')"
                      :aria-label="t('popup_recall_echo_drop_term')"
                      @click.stop="commitEchoDropTerm(chip)"
                    >
                      {{ t('popup_recall_echo_drop_term') }}
                    </button>
                  </span>
                  <template v-else-if="chip.correctable">
                    <button
                      type="button"
                      class="assistant-turn-echo-chip assistant-turn-echo-chip--correctable"
                      :style="{ 'anchor-name': echoAnchorName(turn.id, chip.id) }"
                      :popovertarget="echoMenuDomId(turn.id, chip.id)"
                      :aria-expanded="isEchoMenuOpen(turn.id, chip.id)"
                      aria-haspopup="menu"
                      :aria-controls="echoMenuDomId(turn.id, chip.id)"
                      :title="echoCorrectAria(chip)"
                      :aria-label="echoCorrectAria(chip)"
                      @click.stop="onEchoChipClick"
                    >
                      {{ chip.label }}
                    </button>
                    <div
                      :id="echoMenuDomId(turn.id, chip.id)"
                      class="assistant-turn-echo-menu"
                      popover="auto"
                      role="menu"
                      :style="{ 'position-anchor': echoAnchorName(turn.id, chip.id) }"
                      :aria-label="echoCorrectAria(chip)"
                      @click.stop
                      @toggle="onEchoMenuToggle($event, turn.id, chip.id)"
                      @keydown="onEchoMenuKeyDown"
                    >
                      <template v-if="chip.kind === 'time'">
                        <span class="assistant-turn-echo-menu-title" aria-hidden="true">{{
                          t('popup_recall_echo_change_time')
                        }}</span>
                        <button
                          v-for="option in echoTimeOptions(chip)"
                          :key="`${chip.id}-lead-${option.value}`"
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
                          :key="`${chip.id}-lead-${option.value}`"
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
                  <span v-else class="assistant-turn-echo-chip">{{ chip.label }}</span>
                </template>
              </div>
              <p
                v-if="neighborhoodCountLabel(turn)"
                class="assistant-turn-neighborhood-count"
                role="status"
              >
                {{ neighborhoodCountLabel(turn) }}
              </p>
            </div>
            <!-- 已排除行在前导定高槽外：无项不挂载；有项只推邻域，不占空槽 -->
            <div
              v-if="hasExcludedEcho(turn)"
              class="assistant-turn-excluded"
              role="group"
              :aria-label="excludedEchoAriaLabel(turn.excludedEcho!)"
            >
              <span
                v-for="chip in turn.excludedEcho"
                :key="`${turn.id}-lead-excl-${chip.id}`"
                class="assistant-turn-excluded-chip"
              >
                <span class="assistant-turn-excluded-chip__label">{{ chip.label }}</span>
                <AppIconButton
                  type="button"
                  class="assistant-turn-excluded-chip__remove"
                  :title="excludedChipRemoveAria(chip)"
                  :aria-label="excludedChipRemoveAria(chip)"
                  @click.stop="commitRestoreExcludedTerm(chip)"
                >
                  <AppIcon name="close" size="14px" aria-hidden="true" />
                </AppIconButton>
              </span>
            </div>

            <div v-if="turn.primaryCard" class="assistant-turn-primary">
              <RecallResultCard
                :card="turn.primaryCard"
                result-dom-id="conversation-primary-card"
                :keyboard-selected="false"
                top-pick
                :expanded="expandedDuplicateGroupId === turn.primaryCard.id"
                :expand-label="expandLabel"
                :collapse-label="collapseLabel"
                :note-field-label="noteFieldLabel"
                @open="handleOpen"
                @evidence-visible="handleEvidenceVisible"
                @toggle-expand="() => handleToggleExpand(turn.primaryCard!.id)"
              />
            </div>

            <div v-if="turn.relatedGuessCard" class="assistant-turn-related-guess">
              <p class="assistant-turn-related-guess-label">{{ turn.relatedGuessLabel }}</p>
              <RecallResultCard
                :card="turn.relatedGuessCard"
                result-dom-id="conversation-related-guess-card"
                :keyboard-selected="false"
                compact
                :expanded="expandedDuplicateGroupId === turn.relatedGuessCard.id"
                :expand-label="expandLabel"
                :collapse-label="collapseLabel"
                :note-field-label="noteFieldLabel"
                @open="handleOpen"
                @evidence-visible="handleEvidenceVisible"
                @toggle-expand="() => handleToggleExpand(turn.relatedGuessCard!.id)"
              />
            </div>

            <div
              v-if="
                (turn.candidateCards && turn.candidateCards.length > 0) ||
                (turn.sanePlaceholderCount ?? 0) > 0 ||
                turn.saneFusionPending
              "
              class="assistant-turn-candidates-block"
              :class="{
                'assistant-turn-candidates-block--sane-geometry':
                  usesSaneCandidateGeometryLock(turn) || usesSaneCandidateGeometryFloor(turn)
              }"
            >
              <p v-if="turn.candidateSectionLabel" class="assistant-turn-candidates-label">
                {{ turn.candidateSectionLabel }}
              </p>
              <!-- 0 候选仍挂 ol：定高容器只换内容；无结果 retain alone 不挂（禁空高） -->
              <ol
                class="assistant-turn-candidates"
                :class="{
                  'assistant-turn-candidates--sane-geometry': usesSaneCandidateGeometryLock(turn),
                  'assistant-turn-candidates--sane-geometry-floor':
                    usesSaneCandidateGeometryFloor(turn),
                  'assistant-turn-candidates--chrome-reserve': usesCandidatesChromeReserve(turn),
                  'assistant-turn-candidates--sane-screening': usesSaneScreeningClamp(turn)
                }"
                :style="candidatesChromeReserveStyle(turn)"
                data-testid="assistant-turn-candidates"
                :data-cls-chrome-reserve="usesCandidatesChromeReserve(turn) ? '1' : undefined"
                :data-cls-reserve-n="
                  usesCandidatesChromeReserve(turn)
                    ? String(candidatesReserveCount(turn))
                    : undefined
                "
              >
                <li v-for="(item, index) in visibleCandidateCards(turn)" :key="item.id">
                  <RecallResultCard
                    :card="item"
                    :result-dom-id="`conversation-candidate-${turn.id}-${index}`"
                    :keyboard-selected="false"
                    :top-pick="turn.tone === 'confident' && index === 0"
                    :compact="!(turn.tone === 'confident' && index === 0)"
                    :expanded="expandedDuplicateGroupId === item.id"
                    :expand-label="expandLabel"
                    :collapse-label="collapseLabel"
                    :note-field-label="noteFieldLabel"
                    @open="handleOpen"
                    @evidence-visible="handleEvidenceVisible"
                    @toggle-expand="() => handleToggleExpand(item.id)"
                  />
                </li>
                <!-- SANE：仅 pending 时灰占位；完成后不留灰块 -->
                <li
                  v-for="slotIndex in turn.sanePlaceholderCount ?? 0"
                  :key="`sane-ph-${turn.id}-${slotIndex}`"
                  class="assistant-turn-candidate-slot--placeholder"
                  aria-hidden="true"
                  data-testid="sane-result-slot-placeholder"
                />
              </ol>
              <!--
                CLS / H22：show-more 与 after-cards/feedback 同口径——有卡即挂同高槽；
                SANE pending 空槽，ready 只填充；有溢出填钮，无溢出同高空槽。
              -->
              <div
                v-if="shouldMountAfterCardsChrome(turn)"
                class="assistant-turn-show-more"
                data-testid="assistant-turn-show-more"
                :aria-hidden="
                  showMoreToggleVisible(turn) || visibleCapNoteLabel(turn) ? undefined : 'true'
                "
              >
                <AppButton
                  v-if="showMoreToggleVisible(turn)"
                  type="button"
                  variant="text"
                  class="assistant-turn-show-more__toggle"
                  :title="showMoreToggleLabel(turn)"
                  :aria-label="showMoreToggleLabel(turn)"
                  :aria-expanded="showMoreExpanded(turn)"
                  @click="onShowMoreToggle(turn)"
                >
                  <AppIcon
                    name="expand_more"
                    size="18px"
                    class="ui-dual-toggle-chevron"
                    :class="{ 'ui-dual-toggle-chevron--expanded': showMoreExpanded(turn) }"
                  />
                  <span>{{ showMoreToggleLabel(turn) }}</span>
                </AppButton>
                <p
                  v-if="visibleCapNoteLabel(turn)"
                  class="assistant-turn-neighborhood-count"
                  role="status"
                >
                  {{ visibleCapNoteLabel(turn) }}
                </p>
              </div>
            </div>
          </div>

          <!--
            AUD-15：内联设置链 button 不得嵌在 p 内。
            CLS / H22：有卡即挂同高槽（含 SANE pending）；无文案时空槽定高，只填充不晚挂。
          -->
          <div
            v-if="shouldMountAfterCardsChrome(turn)"
            class="assistant-turn-copy assistant-turn-copy--after-cards"
            :class="{ 'assistant-turn-copy--error': turn.tone === 'error' }"
            data-testid="assistant-turn-after-cards"
          >
            <template v-if="hasAssistantCopy(turn)">
              <template v-if="turn.textSegments && turn.textSegments.length > 0">
                <template v-for="(segment, segmentIndex) in turn.textSegments">
                  <button
                    v-if="segment.kind === 'open_bookmark_sync_settings'"
                    :key="`after-bookmark-${segmentIndex}`"
                    type="button"
                    class="assistant-turn-inline-link ui-focus-ring--radius-2px"
                    :title="t('popup_empty_import_bookmarks_aria')"
                    :aria-label="t('popup_empty_import_bookmarks_aria')"
                    @click="emit('openBookmarkIngestSettings')"
                  >
                    {{ segment.text }}
                  </button>
                  <button
                    v-else-if="segment.kind === 'open_behavior_import_settings'"
                    :key="`after-behavior-${segmentIndex}`"
                    type="button"
                    class="assistant-turn-inline-link ui-focus-ring--radius-2px"
                    :title="segment.text"
                    :aria-label="segment.text"
                    @click="emit('openBehaviorImportSettings')"
                  >
                    {{ segment.text }}
                  </button>
                  <button
                    v-else-if="segment.kind === 'open_ai_settings'"
                    :key="`after-ai-${segmentIndex}`"
                    type="button"
                    class="assistant-turn-inline-link ui-focus-ring--radius-2px"
                    :title="segment.text"
                    :aria-label="segment.text"
                    @click="emit('openAiSettings')"
                  >
                    {{ segment.text }}
                  </button>
                  <button
                    v-else-if="segment.kind === 'open_account_settings'"
                    :key="`after-account-${segmentIndex}`"
                    type="button"
                    class="assistant-turn-inline-link ui-focus-ring--radius-2px"
                    :title="segment.text"
                    :aria-label="segment.text"
                    @click="emit('openAccountSettings')"
                  >
                    {{ segment.text }}
                  </button>
                  <button
                    v-else-if="segment.kind === 'open_vault'"
                    :key="`after-vault-${segmentIndex}`"
                    type="button"
                    class="assistant-turn-inline-link ui-focus-ring--radius-2px"
                    :title="segment.text"
                    :aria-label="segment.text"
                    @click="emit('openVault')"
                  >
                    {{ segment.text }}
                  </button>
                  <button
                    v-else-if="segment.kind === 'start_new_find'"
                    :key="`after-newfind-${segmentIndex}`"
                    type="button"
                    class="assistant-turn-inline-link ui-focus-ring--radius-2px"
                    :title="segment.text"
                    :aria-label="segment.text"
                    @click="emit('startNewFind')"
                  >
                    {{ segment.text }}
                  </button>
                  <button
                    v-else-if="segment.kind === 'clear_type_retry'"
                    :key="`after-cleartype-${segmentIndex}`"
                    type="button"
                    class="assistant-turn-inline-link ui-focus-ring--radius-2px"
                    :title="segment.text"
                    :aria-label="segment.text"
                    @click="emit('clearTypeRetry')"
                  >
                    {{ segment.text }}
                  </button>
                  <span v-else :key="`after-text-${segmentIndex}`">{{ segment.text }}</span>
                </template>
              </template>
              <template v-else>{{ turn.text }}</template>
            </template>
          </div>

          <p v-if="turn.behaviorTryAnotherHint" class="assistant-turn-behavior-hint" role="note">
            {{ turn.behaviorTryAnotherHint }}
          </p>

          <section
            v-if="turn.portraitSummaryView && !turn.portraitSummaryView.empty"
            class="portrait-summary"
            :aria-label="t('portrait_summary_region_aria')"
          >
            <p v-if="turn.portraitSummaryView.summaryText" class="portrait-summary__summary">
              {{ turn.portraitSummaryView.summaryText }}
            </p>
            <div
              v-for="group in turn.portraitSummaryView.groups"
              :key="group.key"
              class="portrait-summary__group"
            >
              <p class="portrait-summary__group-title">{{ group.title }}</p>
              <p v-if="group.narrative" class="portrait-summary__narrative">
                {{ group.narrative }}
              </p>
            </div>
            <div v-if="hasPendingEntry(turn.portraitSummaryView)" class="portrait-summary__pending">
              <p class="portrait-summary__group-title">{{ t('portrait_pending_inferences') }}</p>
              <p
                v-if="turn.portraitSummaryView.pendingNarrative"
                class="portrait-summary__narrative"
              >
                {{ turn.portraitSummaryView.pendingNarrative }}
              </p>
              <AppButton
                type="button"
                variant="tonal"
                class="portrait-summary__pending-entry"
                :title="pendingEntryLabel(turn.portraitSummaryView)"
                :aria-label="pendingEntryLabel(turn.portraitSummaryView)"
                @click="openPendingClustersModal(turn.id)"
              >
                <AppIcon name="list_checks" size="18px" />
                <span>{{ pendingEntryLabel(turn.portraitSummaryView) }}</span>
              </AppButton>
            </div>
          </section>

          <AppIconButton
            v-if="turn.tone === 'error' && turn.retryClue"
            type="button"
            class="assistant-turn-retry"
            :disabled="pending"
            :title="t('action_retry')"
            :aria-label="t('action_retry')"
            @click="emit('retryTurn', { clue: turn.retryClue })"
          >
            <AppIcon name="refresh" size="18px" />
          </AppIconButton>

          <!--
            快速反馈区：追问芯片（硬收窄）+「都不是」（否定本轮候选）同区异形。
            芯片在前；否定 = 无边框幽灵 text 钮（弱于卡内「打开原文」有边框热区；非 pill / 非 outlined）。
            CLS / H22：有卡即挂同高槽（含 SANE pending）；无芯片时空槽定高，只填充。
          -->
          <div
            v-if="shouldMountAfterCardsChrome(turn)"
            class="assistant-turn-quick-feedback"
            data-testid="assistant-turn-quick-feedback"
          >
            <button
              v-for="suggestion in turn.suggestions ?? []"
              :key="suggestion.id"
              type="button"
              class="assistant-turn-pill"
              @click="onSuggestionClick(suggestion.value)"
            >
              {{ suggestion.label }}
            </button>
            <AppButton
              v-if="turn.allowDismiss && latestDismissibleAssistantId === turn.id"
              type="button"
              variant="text"
              class="assistant-turn-dismiss"
              @click="onDismissClick"
            >
              {{ t('popup_dismiss_candidates') }}
            </AppButton>
          </div>
        </div>
      </template>
    </div>

    <div
      v-if="pending"
      class="conversation-turn conversation-turn--assistant"
      role="status"
      :aria-label="pendingAriaLabel"
    >
      <div class="assistant-turn assistant-turn--pending">
        <div class="pending-status-row" aria-live="polite">
          <div class="pending-indicator" aria-hidden="true">
            <span class="pending-dot" />
            <span class="pending-dot" />
            <span class="pending-dot" />
          </div>
          <p v-if="pendingActiveLabel" class="pending-label">{{ pendingActiveLabel }}</p>
          <p v-else-if="pendingLabel" class="pending-label">{{ pendingLabel }}</p>
        </div>
        <ol v-if="pendingDoneLabels.length > 0" class="pending-steps-done">
          <li
            v-for="(label, index) in pendingDoneLabels"
            :key="`${index}-${label}`"
            class="pending-step pending-step--done"
          >
            <span class="pending-step-mark" aria-hidden="true">✓</span>
            <span>{{ label }}</span>
          </li>
        </ol>
      </div>
    </div>
  </section>

  <AppModal
    :open="
      pendingClustersModalTurnId !== null &&
      pendingClustersModalView != null &&
      hasPendingEntry(pendingClustersModalView)
    "
    :title="t('portrait_pending_inferences')"
    size="md"
    :loading="portraitPendingModalBusy"
    show-close-button
    @close="closePendingClustersModal"
  >
    <div v-if="pendingClustersModalView" class="portrait-pending-modal">
      <article
        v-for="cluster in pendingClustersModalView.clusters"
        :key="cluster.clusterId"
        class="portrait-pending-cluster"
      >
        <header class="portrait-pending-cluster__header">
          <p class="portrait-pending-cluster__label">{{ cluster.label }}</p>
          <p class="portrait-pending-cluster__meta">
            {{ formatClusterRepresentativeValues(cluster.items.map(item => item.value)) }}
          </p>
        </header>
        <AppButtonGroup class="portrait-pending-cluster__actions">
          <AppIconButton
            type="button"
            :disabled="
              cluster.items.some(item => (portraitBusyFactIds ?? []).includes(item.factId))
            "
            :aria-busy="
              cluster.items.some(item => (portraitBusyFactIds ?? []).includes(item.factId))
                ? 'true'
                : undefined
            "
            :title="
              cluster.items.some(item => (portraitBusyFactIds ?? []).includes(item.factId))
                ? t('settings_privacy_working')
                : t('portrait_approve')
            "
            :aria-label="t('portrait_approve')"
            @click="
              emit(
                'portraitApproveCluster',
                cluster.items.map(item => item.factId)
              )
            "
          >
            <AppIcon name="check" size="18px" />
          </AppIconButton>
          <AppIconButton
            type="button"
            :disabled="
              cluster.items.some(item => (portraitBusyFactIds ?? []).includes(item.factId))
            "
            :aria-busy="
              cluster.items.some(item => (portraitBusyFactIds ?? []).includes(item.factId))
                ? 'true'
                : undefined
            "
            :title="
              cluster.items.some(item => (portraitBusyFactIds ?? []).includes(item.factId))
                ? t('settings_privacy_working')
                : t('portrait_decline')
            "
            :aria-label="t('portrait_decline')"
            @click="
              emit(
                'portraitDeclineCluster',
                cluster.items.map(item => item.factId)
              )
            "
          >
            <AppIcon name="ban" size="18px" />
          </AppIconButton>
          <AppIconButton
            type="button"
            :title="expandedPendingClusterIds.has(cluster.clusterId) ? collapseLabel : expandLabel"
            :aria-label="
              expandedPendingClusterIds.has(cluster.clusterId) ? collapseLabel : expandLabel
            "
            :aria-expanded="expandedPendingClusterIds.has(cluster.clusterId)"
            @click="togglePendingClusterExpanded(cluster.clusterId)"
          >
            <AppIcon
              name="expand_more"
              size="18px"
              class="ui-dual-toggle-chevron"
              :class="{
                'ui-dual-toggle-chevron--expanded': expandedPendingClusterIds.has(cluster.clusterId)
              }"
            />
          </AppIconButton>
        </AppButtonGroup>
        <ul
          v-if="expandedPendingClusterIds.has(cluster.clusterId)"
          class="portrait-pending-cluster__list"
        >
          <li
            v-for="item in cluster.items"
            :key="item.factId"
            class="portrait-pending-cluster__item"
          >
            <span>{{ item.value }}</span>
            <AppButtonGroup class="portrait-summary__actions">
              <AppIconButton
                type="button"
                :disabled="(portraitBusyFactIds ?? []).includes(item.factId)"
                :aria-busy="(portraitBusyFactIds ?? []).includes(item.factId) ? 'true' : undefined"
                :title="
                  (portraitBusyFactIds ?? []).includes(item.factId)
                    ? t('settings_privacy_working')
                    : t('portrait_approve')
                "
                :aria-label="t('portrait_approve')"
                @click="emit('portraitApprove', item.factId)"
              >
                <AppIcon name="check" size="18px" />
              </AppIconButton>
              <AppIconButton
                type="button"
                :disabled="(portraitBusyFactIds ?? []).includes(item.factId)"
                :aria-busy="(portraitBusyFactIds ?? []).includes(item.factId) ? 'true' : undefined"
                :title="
                  (portraitBusyFactIds ?? []).includes(item.factId)
                    ? t('settings_privacy_working')
                    : t('portrait_decline')
                "
                :aria-label="t('portrait_decline')"
                @click="emit('portraitDecline', item.factId)"
              >
                <AppIcon name="ban" size="18px" />
              </AppIconButton>
            </AppButtonGroup>
          </li>
        </ul>
      </article>
      <section
        v-if="pendingClustersModalView.hiddenPendingItems.length > 0"
        class="portrait-pending-modal__hidden"
      >
        <p class="portrait-pending-modal__hidden-title">
          {{
            t('portrait_pending_hidden_section', [
              String(pendingClustersModalView.hiddenPendingItems.length)
            ])
          }}
        </p>
        <ul class="portrait-pending-cluster__list">
          <li
            v-for="item in pendingClustersModalView.hiddenPendingItems"
            :key="item.factId"
            class="portrait-pending-cluster__item"
          >
            <span>{{ item.value }}</span>
            <AppButtonGroup class="portrait-summary__actions">
              <AppIconButton
                type="button"
                :disabled="(portraitBusyFactIds ?? []).includes(item.factId)"
                :aria-busy="(portraitBusyFactIds ?? []).includes(item.factId) ? 'true' : undefined"
                :title="
                  (portraitBusyFactIds ?? []).includes(item.factId)
                    ? t('settings_privacy_working')
                    : t('portrait_approve')
                "
                :aria-label="t('portrait_approve')"
                @click="emit('portraitApprove', item.factId)"
              >
                <AppIcon name="check" size="18px" />
              </AppIconButton>
              <AppIconButton
                type="button"
                :disabled="(portraitBusyFactIds ?? []).includes(item.factId)"
                :aria-busy="(portraitBusyFactIds ?? []).includes(item.factId) ? 'true' : undefined"
                :title="
                  (portraitBusyFactIds ?? []).includes(item.factId)
                    ? t('settings_privacy_working')
                    : t('portrait_decline')
                "
                :aria-label="t('portrait_decline')"
                @click="emit('portraitDecline', item.factId)"
              >
                <AppIcon name="ban" size="18px" />
              </AppIconButton>
            </AppButtonGroup>
          </li>
        </ul>
        <AppButton
          type="button"
          variant="text"
          class="portrait-pending-modal__ignore-all"
          :busy="
            pendingClustersModalView.hiddenPendingItems.some(item =>
              (portraitBusyFactIds ?? []).includes(item.factId)
            )
          "
          :busy-label="t('settings_privacy_working')"
          :title="t('portrait_pending_ignore_all')"
          :aria-label="t('portrait_pending_ignore_all')"
          @click="
            emit(
              'portraitDeclineHiddenAll',
              pendingClustersModalView.hiddenPendingItems.map(item => item.factId)
            )
          "
        >
          {{ t('portrait_pending_ignore_all') }}
        </AppButton>
      </section>
    </div>
  </AppModal>
</template>

<style scoped>
.conversation-show-earlier {
  position: sticky;
  top: 0;
  z-index: calc(var(--z-base) + 1);
  display: flex;
  justify-content: center;
  padding-bottom: var(--space-2xs);
  background: var(--surface);
}

.conversation-show-earlier__toggle {
  flex: 0 0 auto;
  min-width: 0;
}

.conversation-list {
  display: grid;

  /* turn 间节奏：对话区个性化间距 */
  gap: var(--space-lg);
  min-width: 0;
  padding: var(--space-2xs) 0 var(--space-md);
}

.conversation-turn {
  display: flex;
  min-width: 0;
  /* 五轮：禁 turn 级 content-visibility / intrinsic（120px 低估与 :has 特例均拆除） */
}

.conversation-turn--user {
  justify-content: flex-end;
}

.conversation-turn--assistant {
  justify-content: flex-start;
}

.conversation-bubble {
  max-width: 88%;
  padding: var(--space-sm) var(--space-md);
  border-radius: var(--radius-xl);
  font-size: var(--text-body);
  line-height: var(--leading-relaxed);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.conversation-bubble--user {
  color: var(--on-surface);
  background: var(--surface-chrome);
}

.assistant-turn {
  display: grid;
  gap: var(--space-xs);
  width: 100%;
  min-width: 0;
}

.assistant-turn--pending {
  gap: var(--space-sm);
}

.pending-status-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-xs);
  min-width: 0;
}

.pending-indicator {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  gap: var(--space-2xs);
}

.pending-dot {
  width: 7px;
  height: 7px;
  border-radius: var(--radius-full);
  background: var(--on-surface-muted);
  opacity: 0.35;
  animation: pending-pulse var(--motion-duration-pulse) ease-in-out infinite;
}

.pending-dot:nth-child(2) {
  animation-delay: var(--motion-duration-short);
}

.pending-dot:nth-child(3) {
  animation-delay: calc(var(--motion-duration-short) * 2);
}

.pending-label {
  min-width: 0;
  margin: 0;
  font-size: var(--text-meta);
  line-height: var(--leading-snug);
  color: var(--on-surface);

  /* 仅 opacity 呼吸；禁止几何变换（产品 §3） */
  animation: pending-label-breathe var(--motion-duration-breathe) ease-in-out infinite;
}

@keyframes pending-label-breathe {
  0%,
  100% {
    opacity: 0.78;
  }

  50% {
    opacity: 1;
  }
}

.pending-steps-done {
  display: grid;
  gap: var(--space-2xs);
  margin: 0;
  padding: 0;
  list-style: none;
}

.pending-step {
  display: flex;
  align-items: flex-start;
  gap: var(--space-xs);
  margin: 0;
  font-size: var(--text-caption);
  line-height: var(--leading-snug);
  color: var(--on-surface-muted);
}

.pending-step--done {
  opacity: 0.72;
}

.pending-step-mark {
  flex: 0 0 auto;
  width: 0.9em;
  font-size: var(--text-caption);
  line-height: var(--leading-snug);
  text-align: center;
}

.assistant-turn-status {
  min-width: 0;
  max-width: 100%;
  margin: 0;
  font-size: var(--text-caption);
  line-height: var(--leading-snug);
  color: var(--on-surface-muted);
  text-wrap: pretty;
  overflow-wrap: anywhere;
}

.assistant-turn-system-note {
  min-width: 0;
  max-width: 100%;
  margin: 0;
  font-size: var(--text-caption);
  line-height: var(--leading-snug);
  color: var(--on-surface-muted);
  text-wrap: pretty;
  overflow-wrap: anywhere;
}

.assistant-turn-behavior-hint {
  min-width: 0;
  max-width: 100%;
  margin: 0;
  font-size: var(--text-caption);
  line-height: var(--leading-snug);
  color: var(--on-surface-muted);
  text-wrap: pretty;
  overflow-wrap: anywhere;
}

.portrait-summary {
  display: grid;
  gap: var(--space-sm);
  min-width: 0;
  max-width: 100%;
  margin-top: var(--space-xs);
}

.portrait-summary__summary,
.portrait-summary__narrative {
  margin: 0 0 var(--space-2xs);
  font-size: var(--text-body);
  line-height: var(--leading-snug);
  color: var(--on-surface);
}

/* DEF-16：印象回答/叙事异步替换不改容器几何——预留约 3 行 */
.portrait-summary__summary {
  min-height: calc(var(--text-body) * var(--leading-snug) * 3);
}

.portrait-summary__group-title {
  margin: 0 0 var(--space-2xs);
  font-size: var(--text-caption);
  font-weight: var(--font-weight-medium);
  line-height: var(--leading-snug);
  color: var(--on-surface-muted);
}

.portrait-summary__pending-entry {
  justify-self: start;
}

.portrait-pending-modal {
  display: grid;
  gap: var(--space-sm);
  min-width: 0;
}

.portrait-pending-cluster {
  display: grid;
  gap: var(--space-2xs);
  padding: var(--space-sm);
  border: 1px solid var(--border);

  /* 原未定义 --radius-md；最接近现有档 --radius（10px） */
  border-radius: var(--radius);
  background: var(--surface-chrome);
}

.portrait-pending-cluster__header {
  display: grid;
  gap: var(--space-2xs);
  min-width: 0;
}

.portrait-pending-cluster__label {
  margin: 0;
  font-size: var(--text-body);
  font-weight: var(--font-weight-semibold);
  line-height: var(--leading-snug);
  color: var(--on-surface);
  overflow-wrap: anywhere;
}

.portrait-pending-cluster__meta {
  margin: 0;
  font-size: var(--text-caption);
  line-height: var(--leading-snug);
  color: var(--on-surface-muted);
  overflow-wrap: anywhere;
}

.portrait-pending-cluster__list {
  display: grid;
  gap: var(--space-2xs);
  margin: 0;
  padding: 0;
  list-style: none;
}

.portrait-pending-cluster__item {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: baseline;
  gap: var(--space-2xs) var(--space-xs);
  min-width: 0;
  font-size: var(--text-meta);
  line-height: var(--leading-snug);
  color: var(--on-surface);
  overflow-wrap: anywhere;
}

.portrait-pending-modal__hidden-title {
  margin: 0;
  font-size: var(--text-caption);
  color: var(--on-surface-muted);
}

.portrait-pending-modal__ignore-all {
  justify-self: start;
}

.portrait-pending-modal__hidden {
  margin: 0;
  font-size: var(--text-caption);
  line-height: var(--leading-snug);
  color: var(--on-surface-muted);
}

/* 理解行 + 已排除行：无排除时不挂载排除行（零空槽） */
.assistant-turn-echo-block {
  display: flex;
  flex-direction: column;
  gap: var(--space-2xs);
  min-width: 0;
  max-width: 100%;
}

.assistant-turn-echo {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--space-2xs) var(--space-xs);
  min-width: 0;
  max-width: 100%;
  margin: 0;
  font-size: var(--text-caption);
  line-height: var(--leading-snug);
  color: var(--on-surface-muted);
}

/*
 * 内容词：点词排除；悬停/焦点露出「排除」短文案（不经「不要」菜单）。
 * 排除钮绝对定位，避免撑开芯片行导致 CLS。
 */
.assistant-turn-echo-term {
  position: relative;
  display: inline-flex;
  align-items: center;
  min-width: 0;
}

.assistant-turn-echo-term-exclude {
  position: absolute;
  top: 50%;
  left: 100%;
  z-index: 1;
  display: inline-flex;
  align-items: center;
  min-height: 24px;
  margin: 0;
  padding: var(--space-3xs) var(--space-2xs);
  border: none;
  border-radius: var(--radius-sm);
  font: inherit;
  font-size: var(--text-caption);
  line-height: var(--leading-tight);
  color: var(--on-surface-muted);
  background: var(--surface-card);
  box-shadow: var(--shadow-ink-sm);
  white-space: nowrap;
  cursor: pointer;
  opacity: 0;
  pointer-events: none;
  translate: var(--space-2xs) -50%;
}

.assistant-turn-echo-term:hover .assistant-turn-echo-term-exclude,
.assistant-turn-echo-term:focus-within .assistant-turn-echo-term-exclude {
  opacity: 1;
  pointer-events: auto;
}

.assistant-turn-echo-term-exclude:hover,
.assistant-turn-echo-term-exclude:focus-visible {
  color: var(--on-surface);
  background: var(--surface-chrome);
}

.assistant-turn-echo-term-exclude:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

/*
 * 已排除芯片行：固定行高几何；无项不挂载。
 * 有项出现时只推下方内容（定高 chip），禁空槽占位。
 */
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

.assistant-turn-excluded-chip {
  display: inline-flex;
  align-items: center;
  gap: var(--space-3xs);
  box-sizing: border-box;
  min-height: 24px;
  max-width: 100%;
  padding: var(--space-3xs) var(--space-3xs) var(--space-3xs) var(--space-2xs);
  border-radius: var(--radius-sm);
  background: var(--surface-chrome);
  color: var(--on-surface);
}

.assistant-turn-excluded-chip__label {
  min-width: 0;
  overflow-wrap: anywhere;
}

.assistant-turn-excluded-chip__remove {
  --app-icon-button-size: 24px;
  flex: 0 0 auto;
  color: var(--on-surface-muted);
}

.assistant-turn-echo-prefix {
  flex: 0 0 auto;
  font-weight: var(--font-weight-semibold);
  letter-spacing: 0.01em;
}
.assistant-turn-echo-sep {
  color: var(--on-surface-muted);
  opacity: 0.55;
}

.assistant-turn-echo-chip {
  position: relative;
  display: inline-flex;
  align-items: baseline;
  min-width: 0;
  margin: 0;
  padding: 0;
  border: none;
  font-family: inherit;
  font-size: inherit;
  line-height: inherit;
  color: var(--on-surface);
  background: transparent;
  overflow-wrap: anywhere;
}

.assistant-turn-echo-chip--correctable {
  display: inline-flex;
  align-items: center;
  min-height: 24px;
  padding: var(--space-3xs) var(--space-2xs);
  border-radius: var(--radius-sm);
  text-decoration: underline;
  cursor: pointer;
  text-decoration-style: dotted;
  text-underline-offset: 0.18em;
}

.assistant-turn-echo-chip--correctable:hover {
  background: var(--surface-chrome);
}

.assistant-turn-echo-chip--correctable:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

/*
 * 纠错菜单：popover=auto + 每芯片唯一 anchor-name（inline）；
 * 光驱退 / Esc 关由 UA；方向键 roving 仍 JS。
 */
.assistant-turn-echo-menu {
  z-index: var(--z-popover);
  display: flex;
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

/* 焦点：list-selection-item--roving */

.assistant-turn-deeper-tip {
  max-width: 42ch;
  margin: 0;
  font-size: var(--text-caption);
  line-height: var(--leading-snug);
  color: var(--on-surface-muted);
}

.assistant-turn-promote {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--space-2xs);
  max-width: 42ch;
}

.assistant-turn-copy {
  max-width: 42ch;
  margin: 0;
  font-size: var(--text-body);
  line-height: var(--leading-relaxed);
  white-space: pre-wrap;
  color: var(--on-surface);
  text-wrap: pretty;
}

/*
 * 有邻域卡时：说明书退居卡后，略降字号/对比，不抢扫读。
 * 固定两行盒高 + clamp：与卡同帧挂载后，文案到达只填充、不撑高（CLS 源：after-cards）。
 * grid 子项须钉死 min/max + contain:size，禁内容最小贡献撑高行（残留跳位）。
 */
.assistant-turn-copy--after-cards {
  display: -webkit-box;
  box-sizing: border-box;
  height: calc(var(--text-meta) * var(--leading-relaxed) * 2);
  min-height: calc(var(--text-meta) * var(--leading-relaxed) * 2);
  max-height: calc(var(--text-meta) * var(--leading-relaxed) * 2);
  margin-top: var(--space-2xs);
  overflow: hidden;
  font-size: var(--text-meta);
  line-height: var(--leading-relaxed);
  color: var(--on-surface-muted);
  /* 覆盖 .assistant-turn-copy 的 pre-wrap，否则 line-clamp / 定高失效 */
  white-space: normal;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  contain: size layout;
}

.assistant-turn-inline-link {
  display: inline;
  margin: 0;
  padding: 0;
  border: none;
  font-family: inherit;
  line-height: inherit;
  text-decoration: underline;
  color: var(--accent);
  background: none;
  cursor: pointer;
  text-underline-offset: 0.12em;
}

.assistant-turn-inline-link:hover,
.assistant-turn-inline-link:focus-visible {
  outline: none;
  color: var(--accent);
  opacity: 0.85;
}

.assistant-turn-neighborhood {
  display: grid;
  gap: var(--space-xs);
  min-width: 0;
}

/*
 * 有卡前导：理解成 + 共几条 同一视觉层；
 * 单行定高 + nowrap：有卡即挂空槽，echo/count 只填充，禁 wrap/晚插顶移邻域。
 */
.assistant-turn-leading {
  display: flex;
  box-sizing: border-box;
  flex-wrap: nowrap;
  align-items: baseline;
  gap: var(--space-2xs) var(--space-sm);
  min-width: 0;
  height: calc(var(--text-caption) * var(--leading-snug));
  min-height: calc(var(--text-caption) * var(--leading-snug));
  max-height: calc(var(--text-caption) * var(--leading-snug));
  overflow: hidden;
  contain: size layout;
}

.assistant-turn-echo--inline {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.assistant-turn-neighborhood-count {
  flex: 0 0 auto;
  margin: 0;
  font-size: var(--text-caption);
  font-weight: var(--font-weight-semibold);
  letter-spacing: 0.01em;
  color: var(--on-surface-muted);
}

.assistant-turn-related-guess {
  display: grid;
  gap: var(--space-xs);
  min-width: 0;
  padding-top: var(--space-3xs);
  animation: recall-result-card-enter var(--motion-duration-short) var(--motion-easing-standard)
    both;
}

.assistant-turn-related-guess-label {
  margin: 0;
  font-size: var(--text-caption);
  font-weight: var(--font-weight-semibold);
  letter-spacing: 0.01em;
  color: var(--on-surface-muted);
}

.assistant-turn-candidates-block {
  display: grid;
  gap: var(--space-xs);
  min-width: 0;
  padding-top: var(--space-3xs);
}

.assistant-turn-candidates-label {
  margin: 0;
  font-size: var(--text-caption);
  font-weight: var(--font-weight-semibold);
  letter-spacing: 0.01em;
  color: var(--on-surface-muted);
}

.assistant-turn-copy--error {
  color: var(--danger);
}

.assistant-turn-primary {
  display: grid;
  gap: var(--space-xs);
  padding-top: var(--space-3xs);
  animation: recall-result-card-enter var(--motion-duration-short) var(--motion-easing-standard)
    both;
}

/*
 * 与 pill 行齐的固定盒高（有卡同帧挂载；无芯片时空槽）。
 * border-box：padding-top + pill(--space-xl) = 盒高；单行 nowrap 防 wrap 撑高（CLS 源：quick-feedback）。
 */
.assistant-turn-quick-feedback {
  display: flex;
  box-sizing: border-box;
  flex-wrap: nowrap;
  gap: var(--space-xs) var(--space-sm);
  align-items: center;
  height: calc(var(--space-xl) + var(--space-2xs));
  min-height: calc(var(--space-xl) + var(--space-2xs));
  max-height: calc(var(--space-xl) + var(--space-2xs));
  padding-top: var(--space-2xs);
  overflow: hidden;
  contain: size layout;
}

.assistant-turn-pill {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  height: var(--space-xl);
  min-height: var(--space-xl);
  padding: 0 var(--space-sm);
  border: 1px solid var(--border);
  border-radius: var(--radius-full);
  font: inherit;
  font-size: var(--text-meta);
  line-height: 1;
  color: var(--on-surface);
  background: var(--surface-card);
  cursor: pointer;
}

.assistant-turn-pill:hover {
  background: var(--surface-chrome);
}

.assistant-turn-pill:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

/*
 * 否定反馈：无边框幽灵 text 钮；密度低于追问芯片与卡内「打开原文」（后者有 border + chrome 底）。
 */
/*
 * 「都不是」挂 AppButton 根 class → 子根可无 :deep；
 * 密度走 --app-button-text-*（与组件 text 变体接口对齐）。
 */
.assistant-turn-dismiss {
  --app-button-text-min-height: 28px;
  --app-button-text-padding: 0 var(--space-2xs);
  --app-button-text-font-size: var(--text-caption);

  font-weight: var(--font-weight-medium);
  line-height: 1;
  color: var(--on-surface-muted);
}

.assistant-turn-candidates {
  display: grid;
  gap: var(--space-xs);
  margin: 0;
  padding: 0;
  list-style: none;
}

/*
 * SANE lock/floor 标记类（五轮）：真高度改由 --chrome-reserve 与 pending 共用；
 * 此处仅保留 overflow / 弱地板，禁再单独 4.5rem×5=392 与 chrome-reserve 双基准阶跃。
 */
.assistant-turn-candidates--sane-geometry {
  box-sizing: border-box;
  overflow: hidden;
}

.assistant-turn-candidates--sane-geometry-floor {
  box-sizing: border-box;
}

/*
 * 四轮机制：candidates 长高推三槽。
 * 作用元素 = ol；定高用 height（同 SANE；禁仅 min-height——内容可顶开推 show-more）。
 * 槽高 = 卡结构 token + 残差段（附注 clamp + 打开原文底边抬高）；禁盲加 rem。
 * 三槽同帧挂：data-cls-chrome-reserve + --recall-candidates-n 首帧即在。
 */
.assistant-turn-candidates--chrome-reserve {
  /* 残差：附注行（顶卡 2 行 meta / 余卡 1 行 caption）+ 打开原文底边 space-xl */
  --recall-candidate-residual-note-top: calc(
    var(--text-meta) * var(--leading-snug) * 2 + var(--space-2xs)
  );
  --recall-candidate-residual-note-compact: calc(
    var(--text-caption) * var(--leading-snug) + var(--space-2xs)
  );
  --recall-candidate-residual-open-source: var(--space-xl);

  /* 首卡 top-pick：非 compact · body 4 行 · reason 2 行 + 残差 */
  --recall-candidate-slot-top: calc(
    2px + var(--space-xs) + var(--space-lg) + var(--space-2xs) + var(--space-sm) +
      var(--text-body) * var(--leading-snug) + var(--space-xs) + var(--text-body) *
      var(--leading-relaxed) * 4 + var(--space-xs) + var(--space-2xs) + var(--text-meta) *
      var(--leading-relaxed) * 2 + var(--text-caption) * var(--leading-snug) + var(--space-2xs) +
      var(--recall-candidate-residual-note-top) + var(--recall-candidate-residual-open-source)
  );
  /* 余卡 compact：body 2 行 meta · reason 1 行 + 残差 */
  --recall-candidate-slot-compact: calc(
    2px + var(--space-xs) + var(--space-lg) + var(--space-2xs) + var(--space-sm) +
      var(--text-body) * var(--leading-snug) + var(--space-xs) + var(--text-meta) *
      var(--leading-relaxed) * 2 + var(--space-xs) + var(--space-2xs) + var(--text-meta) *
      var(--leading-relaxed) + var(--text-caption) * var(--leading-snug) + var(--space-2xs) +
      var(--recall-candidate-residual-note-compact) + var(--recall-candidate-residual-open-source)
  );

  box-sizing: border-box;
  /* 固定 height：落定只填充/裁切，禁顶开推三槽 */
  height: calc(
    var(--recall-candidate-slot-top) + (var(--recall-candidates-n, 1) - 1) *
      var(--recall-candidate-slot-compact) + (var(--recall-candidates-n, 1) - 1) * var(--space-xs)
  );
  overflow: hidden;
  contain: size layout;
}

/* 初筛：每卡 clamp 到占位槽高，内容溢出裁切，不撑高定高容器 */
.assistant-turn-candidates--sane-screening > li {
  max-height: 4.5rem;
  overflow: hidden;
}

/* SANE 缺省占位：仅 pending；与紧凑结果卡同槽高 */
.assistant-turn-candidate-slot--placeholder {
  min-height: 4.5rem;
  height: 4.5rem;
  border-radius: var(--radius-md, 8px);
  background: color-mix(in srgb, var(--on-surface-muted) 18%, transparent);
  opacity: 0.45;
}

/* 邻域入场：仅 opacity stagger；禁止几何变换（设计标准 §5.3–5.4） */
.assistant-turn-candidates > li {
  animation: recall-result-card-enter var(--motion-duration-medium) var(--motion-easing-standard)
    both;
}

.assistant-turn-candidates > li:nth-child(1) {
  animation-delay: 0ms;
}

.assistant-turn-candidates > li:nth-child(2) {
  animation-delay: var(--motion-stagger-step);
}

.assistant-turn-candidates > li:nth-child(3) {
  animation-delay: calc(var(--motion-stagger-step) * 2);
}

.assistant-turn-candidates > li:nth-child(4) {
  animation-delay: calc(var(--motion-stagger-step) * 3);
}

.assistant-turn-candidates > li:nth-child(5) {
  animation-delay: calc(var(--motion-stagger-step) * 4);
}

.assistant-turn-candidates > li:nth-child(n + 6) {
  animation-delay: calc(var(--motion-stagger-step) * 5);
}

/*
 * 与 AppButton text（36px = --space-xl + --space-2xs）齐的固定行高。
 * border-box：padding-top + 钮高 = 盒高；无溢出空槽、有溢出只填充；禁晚挂 / 禁撑高（CLS 源：show-more）。
 */
.assistant-turn-show-more {
  display: flex;
  box-sizing: border-box;
  flex-wrap: nowrap;
  gap: var(--space-2xs) var(--space-sm);
  align-items: center;
  height: calc(var(--space-2xs) + var(--space-xl) + var(--space-2xs));
  min-height: calc(var(--space-2xs) + var(--space-xl) + var(--space-2xs));
  max-height: calc(var(--space-2xs) + var(--space-xl) + var(--space-2xs));
  padding-top: var(--space-2xs);
  overflow: hidden;
  contain: size layout;
}

.assistant-turn-show-more__toggle {
  flex: 0 0 auto;
  min-width: 0;
}

@keyframes recall-result-card-enter {
  from {
    opacity: 0;
  }

  to {
    opacity: 1;
  }
}

@keyframes pending-pulse {
  0%,
  80%,
  100% {
    opacity: 0.28;
  }

  40% {
    opacity: 0.9;
  }
}

@media (prefers-reduced-motion: reduce) {
  .assistant-turn-primary,
  .assistant-turn-related-guess,
  .assistant-turn-candidates > li {
    animation: none;
  }

  .pending-dot,
  .pending-label {
    animation: none;
  }
}
</style>

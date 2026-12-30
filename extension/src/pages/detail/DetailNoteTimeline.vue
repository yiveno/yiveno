<script setup lang="ts">
/**
 * 摘录/书签共用附注时间轴（antd Timeline 形态）：左时间、中圆点竖线、右正文。
 * 展开收起为末端折叠节点；新增墨迹进场；点正文内联编辑（失焦保存退出 / Esc 取消）；
 * 删除在数据行尾纯 icon（delete_key）对齐首行，点击走破坏性确认弹窗。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'

import AppButton from '@/ui/AppButton.vue'
import AppButtonGroup from '@/ui/AppButtonGroup.vue'
import AppConfirmModal from '@/ui/AppConfirmModal.vue'
import AppIcon from '@/ui/icons/AppIcon.vue'
import AppIconButton from '@/ui/AppIconButton.vue'
import AppMicroConfirm from '@/ui/AppMicroConfirm.vue'
import AppTextarea from '@/ui/AppTextarea.vue'
import { triggerMicroConfirm } from '@/ui/use-micro-confirm'
import {
  deleteNoteEntry,
  listNoteEntries,
  updateNoteEntry
} from '@/infrastructure/messaging/background-client'
import { t } from '@/infrastructure/i18n/t'
import { tMemoryError } from '@/infrastructure/i18n/memory-error'
import type { NoteEntry } from '@/core/memory/note-entry'
import { isNoteEntryAlive } from '@/core/memory/note-entry'
import {
  formatNoteTimelineCreatedAt,
  formatNoteTimelineFullAt
} from '@/pages/detail/format-note-timeline-created-at'
import DetailNoteFormModal from '@/pages/detail/DetailNoteFormModal.vue'
import { logger } from '@/infrastructure/logging/logger'

defineOptions({ name: 'DetailNoteTimeline' })

const props = defineProps<{
  memoryItemId: string
  /** 新写上限（摘录 500 / 书签 5000） */
  clientMax: number
  /** 弹窗顶部上下文：摘录/书签标题摘要 */
  contextTitle: string
}>()

const emit = defineEmits<{
  /** 投影刷新后父组件可重读 item */
  changed: []
}>()

const DEFAULT_VISIBLE = 3
const BODY_CLAMP_LINES = 4
const loading = ref(true)
const loadError = ref('')
const entries = ref<NoteEntry[]>([])
const expandedList = ref(false)

/** 新增弹窗（编辑改为节点内联） */
const formOpen = ref(false)

/** 内联编辑：单条；失焦保存退出；Esc 恢复原文；空内容红框不保存 */
const editingId = ref<string | null>(null)
const editDraft = ref('')
const editBaseline = ref('')
const editSaving = ref(false)
const editError = ref('')
/** Esc / 点删除时跳过失焦自动保存 */
let suppressBlurSave = false
const deleteConfirmOpen = ref(false)
const deleteConfirmError = ref('')
/** 待删条目（与编辑态解耦；确认弹窗用） */
const pendingDeleteId = ref<string | null>(null)
/** 拖选判定：pointerdown 坐标；移动超阈值或选区非空则不进编辑 */
let bodyPointerDown: { x: number; y: number } | null = null
const BODY_DRAG_THRESHOLD_PX = 4
/** 与展示态同高起步，靠 field-sizing 随内容长高，避免进编辑跳三行 */
const EDIT_COMPOSE_ROWS = 1
/** 清空 / 空失焦：红框不写库，留在编辑态 */
const editEmptyInvalid = ref(false)

const expandedBodies = ref<Set<string>>(new Set())
const overflowIds = ref<Set<string>>(new Set())

/** idle | expanding | collapsing：展开收起相位，连点抬世代清残留 */
const listPhase = ref<'idle' | 'expanding' | 'collapsing'>('idle')
let listPhaseGen = 0
let listPhaseTimer: ReturnType<typeof setTimeout> | null = null
/**
 * 展开时线段目标 scale 是否已武装为 1。
 * 先以 0 上屏再 rAF 置 1，才能走出 scaleY(0→1)；与下一节点错峰同源。
 */
const railExpandArmed = ref(false)

/** 新增成功后圆点回弹 + 墨迹闪 */
const popDotId = ref<string | null>(null)
let popDotTimer: ReturnType<typeof setTimeout> | null = null
const inkEntryId = ref<string | null>(null)
let inkTimer: ReturnType<typeof setTimeout> | null = null

/** 编辑保存后正文短暂交叉淡入 */
const bodyFadeIds = ref<Set<string>>(new Set())
const bodyFadeTimers = new Map<string, ReturnType<typeof setTimeout>>()

/** 正在删除（离场+API）的节点 id；允许多条并行 */
const deletingIds = ref<Set<string>>(new Set())

const alive = computed(() => entries.value.filter(isNoteEntryAlive))
const visibleEntries = computed(() =>
  expandedList.value ? alive.value : alive.value.slice(0, DEFAULT_VISIBLE)
)
const hiddenCount = computed(() => Math.max(0, alive.value.length - DEFAULT_VISIBLE))
const showFoldNode = computed(() => alive.value.length > DEFAULT_VISIBLE)
/** 列表首条 = 最新（createdAt 倒序由服务保证） */
const latestAliveId = computed(() => alive.value[0]?.id ?? null)

/** 进场 240ms / 离场 200ms / 错峰 40ms / 墨迹 ≤600ms */
const NOTE_ENTER_DUR_MS = 240
const NOTE_LEAVE_DUR_MS = 200
const NOTE_STAGGER_MS = 40
const NOTE_POP_DUR_MS = 280
const NOTE_FADE_DUR_MS = 200
const NOTE_INK_DUR_MS = 560
/** TransitionGroup 强制收尾上限（含错峰余量） */
const NOTE_TRANSITION_BUDGET_MS = NOTE_ENTER_DUR_MS + 12 * NOTE_STAGGER_MS

const animationsEnabled = computed(() => !prefersReducedMotion())
const listTransitionDuration = computed(() =>
  animationsEnabled.value
    ? { enter: NOTE_TRANSITION_BUDGET_MS, leave: NOTE_TRANSITION_BUDGET_MS }
    : 0
)

/**
 * 高度模型：容器高 = min(内容高, 上限)。
 * 上限 = 视口高 − 顶边距视口顶（实测）− 页壳底边距 − 附注底到卡片底（实测净空）。
 * 上方间距含在顶边距离；下方 gap/操作栏/卡片 padding 含在「附注→卡片底」净空；禁止逐项手算。
 * 下限 = 标题行 + 至多三条；下限 > rawCap 时取下限并允许页面滚动。
 * 展开前同步测一次，避免动画期旧顶边/无上限把页面顶出滚动条。
 */
const rootRef = ref<HTMLElement | null>(null)
const scrollRef = ref<HTMLElement | null>(null)
/** 上限 px；null = 尚未测量 */
const capPx = ref<number | null>(null)
/** 滚动层上限 = 根上限 − 标题 − padding − gap（展示态内滚） */
const scrollCapPx = ref<number | null>(null)
let capRaf = 0
let capResizeObserver: ResizeObserver | null = null
/** 上方内容区（阅读壳）：尺寸变 / 图片 load 时重测 */
let capAboveEl: Element | null = null
let lastCapLogAt = 0
/** RO 最近 borderBox 块高（减 getBoundingClientRect 二次读） */
const borderBoxBlockByEl = new WeakMap<Element, number>()

function readBorderBoxBlockSize(el: Element): number | null {
  return borderBoxBlockByEl.get(el) ?? null
}

function rememberBorderBoxSizes(roEntries: readonly ResizeObserverEntry[]): void {
  for (const entry of roEntries) {
    const box = entry.borderBoxSize?.[0]
    if (box && Number.isFinite(box.blockSize)) {
      borderBoxBlockByEl.set(entry.target, box.blockSize)
    }
  }
}

const rootCapStyle = computed(() => {
  if (capPx.value == null) return undefined
  const style: Record<string, string> = {
    '--detail-note-cap': `${Math.round(capPx.value)}px`
  }
  if (scrollCapPx.value != null) {
    style['--detail-note-scroll-cap'] = `${Math.round(scrollCapPx.value)}px`
  }
  return style
})

function parseCssPx(raw: string): number {
  const n = Number.parseFloat(raw)
  return Number.isFinite(n) ? n : 0
}

/** 页壳底边距：读 shell 实测 paddingBottom */
function readShellBottomPad(el: HTMLElement): number {
  const shell = el.closest('.detail-shell')
  if (shell instanceof HTMLElement) {
    return parseCssPx(getComputedStyle(shell).paddingBottom)
  }
  return parseCssPx(
    getComputedStyle(document.documentElement).getPropertyValue('--page-shell-padding-bottom')
  )
}

/**
 * 附注底边 → 白色卡片底边的实测净空（含 grid gap、操作栏、卡片 padding-bottom）。
 * 一次测距，不拆项手算。
 */
function measureClearanceBelowNote(el: HTMLElement): number {
  const article = el.closest('.detail-article')
  if (!(article instanceof HTMLElement)) return 0
  const noteBottom = el.getBoundingClientRect().bottom
  const articleBottom = article.getBoundingClientRect().bottom
  return Math.max(0, articleBottom - noteBottom)
}

/**
 * 最小高度：padding + 标题行 + gap + 至多三条节点（含行距）。
 * 无节点时用空态/骨架实测，再不行用 token 估算三条行高。
 */
function measureMinCapHeight(el: HTMLElement): number {
  const style = getComputedStyle(el)
  const padY = parseCssPx(style.paddingTop) + parseCssPx(style.paddingBottom)
  const gap = parseCssPx(style.rowGap || style.gap)
  const head = el.querySelector('.detail-note-head')
  const headH =
    head instanceof HTMLElement
      ? (readBorderBoxBlockSize(head) ?? head.getBoundingClientRect().height)
      : 0

  const scroll = scrollRef.value
  const items = scroll?.querySelectorAll(
    '.detail-note-item:not(.detail-note-item-leave-active):not(.detail-note-item--skeleton)'
  )
  if (items && items.length > 0) {
    const n = Math.min(DEFAULT_VISIBLE, items.length)
    let itemsH = 0
    for (let i = 0; i < n; i++) {
      const item = items[i]
      if (!(item instanceof HTMLElement)) continue
      itemsH += readBorderBoxBlockSize(item) ?? item.getBoundingClientRect().height
      if (i > 0) itemsH += parseCssPx(getComputedStyle(item).marginBlockStart)
    }
    return padY + headH + gap + itemsH
  }

  const empty = scroll?.querySelector('.detail-note-empty, .detail-note-loading')
  if (empty instanceof HTMLElement) {
    return (
      padY + headH + gap + (readBorderBoxBlockSize(empty) ?? empty.getBoundingClientRect().height)
    )
  }

  const rootStyle = getComputedStyle(document.documentElement)
  const textBody = parseCssPx(rootStyle.getPropertyValue('--text-body')) || 14
  const leading = parseCssPx(rootStyle.getPropertyValue('--leading-relaxed')) || 1.5
  const textMeta = parseCssPx(rootStyle.getPropertyValue('--text-meta')) || 13
  const snug = parseCssPx(rootStyle.getPropertyValue('--leading-snug')) || 1.4
  const spaceMd = parseCssPx(rootStyle.getPropertyValue('--space-md')) || 16
  const rowH = Math.max(textMeta * snug * 2, textBody * leading * 2)
  const itemsH = rowH * DEFAULT_VISIBLE + spaceMd * (DEFAULT_VISIBLE - 1)
  return padY + headH + gap + itemsH
}

/**
 * 布局后再读终态证据：容器底 / 视口底 / 差值；页面 scrollHeight vs clientHeight。
 * 短正文展开封顶：bottomSlackPx ≥ -1 且 pageOverflowPx ≤ 0。
 */
function logCapEvidence(args: {
  vh: number
  bottomPad: number
  clearanceBelow: number
  topFromViewport: number
  rawCap: number
  minCap: number
  appliedCap: number
}): void {
  const el = rootRef.value
  if (!el) return
  const now = Date.now()
  if (now - lastCapLogAt < 400) return
  lastCapLogAt = now
  const rect = el.getBoundingClientRect()
  const viewportBottom = args.vh
  const bottomSlackPx = Math.round(viewportBottom - args.bottomPad - rect.bottom)
  const doc = document.documentElement
  const pageScrollHeight = doc.scrollHeight
  const pageClientHeight = doc.clientHeight
  const pageOverflowPx = pageScrollHeight - pageClientHeight
  logger.info('NoteEntry', '附注上限实测', {
    topFromViewportPx: Math.round(args.topFromViewport),
    viewportHeightPx: Math.round(args.vh),
    viewportBottomPx: Math.round(viewportBottom),
    bottomPadPx: Math.round(args.bottomPad),
    clearanceBelowPx: Math.round(args.clearanceBelow),
    rawCapPx: Math.round(args.rawCap),
    minCapPx: Math.round(args.minCap),
    appliedCapPx: args.appliedCap,
    containerBottomPx: Math.round(rect.bottom),
    bottomSlackPx,
    pageScrollHeight,
    pageClientHeight,
    pageOverflowPx,
    expandedList: expandedList.value
  })
}

/**
 * 上限：vh − 顶边 − 页壳底边距 − 附注→卡片底净空。
 * 仅当圆整后变化才写 CSS 变量，避免 RO 反馈环与高度跳变。
 */
function measureCap(): void {
  const el = rootRef.value
  if (!el || typeof window === 'undefined') return
  const vv = window.visualViewport
  const vh = vv?.height ?? window.innerHeight
  const rect = el.getBoundingClientRect()
  const topFromViewport = Math.max(0, rect.top)
  const bottomPad = readShellBottomPad(el)
  const clearanceBelow = measureClearanceBelowNote(el)
  const rawCap = vh - topFromViewport - bottomPad - clearanceBelow
  const minCap = measureMinCapHeight(el)
  // 下限与剩余冲突 → 取下限，允许页面滚动（短视口保标题+三条）
  const next = Math.max(0, Math.round(Math.max(minCap, rawCap)))
  const changed = capPx.value !== next
  if (changed) capPx.value = next

  // 滚动层显式上限：避免仅靠父级 max-height 时内容被裁切却无滚动条
  const head = el.querySelector('.detail-note-head')
  const headH =
    head instanceof HTMLElement
      ? (readBorderBoxBlockSize(head) ?? head.getBoundingClientRect().height)
      : 0
  const rootStyle = getComputedStyle(el)
  const padY = parseCssPx(rootStyle.paddingTop) + parseCssPx(rootStyle.paddingBottom)
  const gap = parseCssPx(rootStyle.rowGap || rootStyle.gap)
  const nextScrollCap = Math.max(0, Math.round(next - headH - padY - gap))
  if (scrollCapPx.value !== nextScrollCap) scrollCapPx.value = nextScrollCap

  const evidence = {
    vh,
    bottomPad,
    clearanceBelow,
    topFromViewport,
    rawCap,
    minCap,
    appliedCap: next
  }
  if (changed) {
    void nextTick(() => {
      window.requestAnimationFrame(() => logCapEvidence(evidence))
    })
  } else {
    logCapEvidence(evidence)
  }
}

/** rAF 合并同帧多次触发，避免缩放/滚动时布局抖动 */
function scheduleMeasureCap(): void {
  if (typeof window === 'undefined') return
  if (capRaf !== 0) return
  capRaf = window.requestAnimationFrame(() => {
    capRaf = 0
    measureCap()
  })
}

function onAboveContentLoad(ev: Event): void {
  const target = ev.target
  if (target instanceof HTMLImageElement || target instanceof HTMLVideoElement) {
    scheduleMeasureCap()
  }
}

function bindCapObservers(): void {
  unbindCapObservers()
  capResizeObserver = new ResizeObserver(roEntries => {
    rememberBorderBoxSizes(roEntries)
    scheduleMeasureCap()
  })
  const el = rootRef.value
  if (el) {
    capResizeObserver.observe(el)
    if (el.parentElement) capResizeObserver.observe(el.parentElement)
    const head = el.querySelector('.detail-note-head')
    if (head) capResizeObserver.observe(head)
    // measureMinCapHeight 读条目 / 空态高度：须观察，否则仅骨架→实条时 RO 不触发
    const scroll = scrollRef.value
    if (scroll) {
      for (const node of scroll.querySelectorAll(
        '.detail-note-item, .detail-note-empty, .detail-note-loading'
      )) {
        capResizeObserver.observe(node)
      }
    }
  }
  // 上方正文变高 / 图片撑开 → reading 尺寸变
  const reading = el?.closest('.detail-reading') ?? null
  capAboveEl = reading
  if (reading) {
    capResizeObserver.observe(reading)
    reading.addEventListener('load', onAboveContentLoad, true)
  }
}

function unbindCapObservers(): void {
  if (capAboveEl) {
    capAboveEl.removeEventListener('load', onAboveContentLoad, true)
    capAboveEl = null
  }
  capResizeObserver?.disconnect()
  capResizeObserver = null
}

/** 是否已封顶（内部可滚） */
function isScrollCapped(): boolean {
  const scroll = scrollRef.value
  if (!scroll) return false
  return scroll.scrollHeight > scroll.clientHeight + 1
}

/** 节点是否相对滚动容器完全在可视区外（部分可见不算） */
function isFullyOutsideScrollPort(scroll: HTMLElement, item: HTMLElement): boolean {
  const sRect = scroll.getBoundingClientRect()
  const iRect = item.getBoundingClientRect()
  return iRect.bottom <= sRect.top + 0.5 || iRect.top >= sRect.bottom - 0.5
}

function scrollBehavior(): ScrollBehavior {
  return prefersReducedMotion() ? 'auto' : 'smooth'
}

/**
 * 仅在滚动容器内最小位移，使目标刚好可见；禁止 scrollIntoView 以免带动页面。
 * 完全在下方 → 底边对齐容器底；完全在上方 → 顶边对齐容器顶；能整条放下则整条可见。
 */
function scrollItemJustIntoView(scroll: HTMLElement, item: HTMLElement): void {
  if (!isFullyOutsideScrollPort(scroll, item)) return
  const sRect = scroll.getBoundingClientRect()
  const iRect = item.getBoundingClientRect()
  let delta = 0
  if (iRect.top >= sRect.bottom - 0.5) {
    delta = iRect.height <= sRect.height ? iRect.bottom - sRect.bottom : iRect.top - sRect.top
  } else if (iRect.bottom <= sRect.top + 0.5) {
    delta = iRect.height <= sRect.height ? iRect.top - sRect.top : iRect.bottom - sRect.bottom
  }
  if (Math.abs(delta) < 1) return
  scroll.scrollBy({ top: delta, behavior: scrollBehavior() })
}

/**
 * 展开后：保持原 scrollTop；仅当「第一条新展开节点」（index=DEFAULT_VISIBLE）
 * 完全在可视区外时，滚到它刚好可见——禁止滚到时间轴最底部。
 * 收起：不改 scrollTop（不跳顶不跳底）。
 */
function scrollFirstNewlyExpandedIntoView(): void {
  const scroll = scrollRef.value
  if (!scroll || !isScrollCapped()) return
  const items = scroll.querySelectorAll(
    '.detail-note-item:not(.detail-note-item-leave-active):not(.detail-note-item--skeleton)'
  )
  const firstNew = items[DEFAULT_VISIBLE]
  if (!(firstNew instanceof HTMLElement)) return
  scrollItemJustIntoView(scroll, firstNew)
}

/** 新增节点：若完全在可视区外则刚好滚入（通常在顶部，无需滚） */
function scrollNewEntryIntoViewIfNeeded(entryId: string): void {
  const scroll = scrollRef.value
  if (!scroll || !isScrollCapped()) return
  const body = document.getElementById(`detail-note-body-${entryId}`)
  const item = body?.closest('.detail-note-item')
  if (!(item instanceof HTMLElement)) return
  scrollItemJustIntoView(scroll, item)
}

function formatCreatedAt(raw: string): string {
  return formatNoteTimelineCreatedAt(raw)
}

/** 口径不变：updatedAt 字面晚于 createdAt 即视为已编辑 */
function isEdited(entry: NoteEntry): boolean {
  return entry.updatedAt > entry.createdAt
}

/** hover / 键盘：创建于…；已编辑再附编辑于… */
function timeColumnA11y(entry: NoteEntry): string {
  const created = t('detail_note_created_at_title', [formatNoteTimelineFullAt(entry.createdAt)])
  if (!isEdited(entry)) return created
  const edited = t('detail_note_edited_at_title', [formatNoteTimelineFullAt(entry.updatedAt)])
  return `${created}\n${edited}`
}

function prefersReducedMotion(): boolean {
  return (
    typeof globalThis.matchMedia === 'function' &&
    globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

function clearListPhaseTimer(): void {
  if (listPhaseTimer != null) {
    clearTimeout(listPhaseTimer)
    listPhaseTimer = null
  }
}

function clearPopDotTimer(): void {
  if (popDotTimer != null) {
    clearTimeout(popDotTimer)
    popDotTimer = null
  }
}

function clearInkTimer(): void {
  if (inkTimer != null) {
    clearTimeout(inkTimer)
    inkTimer = null
  }
}

function clearBodyFade(entryId: string): void {
  const timer = bodyFadeTimers.get(entryId)
  if (timer != null) {
    clearTimeout(timer)
    bodyFadeTimers.delete(entryId)
  }
  if (bodyFadeIds.value.has(entryId)) {
    const next = new Set(bodyFadeIds.value)
    next.delete(entryId)
    bodyFadeIds.value = next
  }
}

function resetMotionState(): void {
  listPhaseGen += 1
  clearListPhaseTimer()
  clearPopDotTimer()
  clearInkTimer()
  for (const id of bodyFadeTimers.keys()) {
    clearBodyFade(id)
  }
  listPhase.value = 'idle'
  railExpandArmed.value = false
  popDotId.value = null
  inkEntryId.value = null
  bodyFadeIds.value = new Set()
}

/** 展开/收起：抬世代；与删除离场可并存（各走 TransitionGroup） */
function setExpandedList(next: boolean): void {
  if (expandedList.value === next && listPhase.value === 'idle') return
  listPhaseGen += 1
  const gen = listPhaseGen
  clearListPhaseTimer()
  // 展开前先封顶：避免节点进场期间无上限把页面顶出滚动条
  if (next) measureCap()
  if (prefersReducedMotion()) {
    listPhase.value = 'idle'
    railExpandArmed.value = false
    expandedList.value = next
    void nextTick(() => {
      scheduleMeasureCap()
      // 收起不改滚动；展开仅在首条新节点完全在区外时刚好滚入
      if (next) scrollFirstNewlyExpandedIntoView()
    })
    return
  }
  listPhase.value = next ? 'expanding' : 'collapsing'
  railExpandArmed.value = false
  expandedList.value = next
  if (next) {
    // 下一帧再武装 scale→1，保证从 0 过渡（与节点 enter 同帧起算）
    void nextTick(() => {
      requestAnimationFrame(() => {
        if (gen !== listPhaseGen) return
        railExpandArmed.value = true
      })
    })
  }
  const extra = Math.max(0, alive.value.length - DEFAULT_VISIBLE)
  const itemDur = next ? NOTE_ENTER_DUR_MS : NOTE_LEAVE_DUR_MS
  const totalMs = itemDur + extra * NOTE_STAGGER_MS + NOTE_STAGGER_MS
  listPhaseTimer = setTimeout(() => {
    if (gen !== listPhaseGen) return
    listPhase.value = 'idle'
    railExpandArmed.value = false
    listPhaseTimer = null
    scheduleMeasureCap()
    // 展开：首条新节点刚好可见（禁止滚底）；收起：不碰 scrollTop
    if (next) scrollFirstNewlyExpandedIntoView()
  }, totalMs)
}

function toggleFold(): void {
  setExpandedList(!expandedList.value)
}

function staggerIndex(index: number): number {
  return Math.max(0, index - DEFAULT_VISIBLE)
}

/**
 * 收起错峰：与展开镜像——列表越靠后越先走（末条 stagger=0）。
 * 必须在仍展开、item 仍在 v-for 时写入 style，leave 节点会保留该值。
 */
function leaveStaggerIndex(index: number): number {
  const last = Math.max(0, alive.value.length - 1)
  return Math.max(0, last - index)
}

/**
 * 可见末条不画线（不靠 :last-child）。
 * 收起过程中存活末条仍保留线段，与下一离场节点同步 scaleY→0；idle 后再灭线。
 */
function isRailEnd(index: number): boolean {
  if (listPhase.value === 'collapsing') return false
  return index === visibleEntries.value.length - 1
}

/**
 * 本段竖线连接 index → index+1。
 * 时序只跟「下一节点」：展开 delay=stagger(index+1)、收起 delay=leaveStagger(index+1)；
 * 时长与下一节点 enter/leave 相同。禁止跟自身错峰（否则线先到、节点后到 → 半截/空段）。
 */
function railStaggerForNext(index: number): number {
  if (listPhase.value === 'expanding') {
    return staggerIndex(index + 1)
  }
  // idle 展开态预写 leave 错峰，离场节点冻结 style 时仍带正确 delay
  return Math.max(0, alive.value.length - 1 - (index + 1))
}

/** 下一节点是否处于本轮展开/收起动画集合（index+1 ≥ 默认可见） */
function railConnectsToAnimatingNext(index: number): boolean {
  const next = index + 1
  if (next >= alive.value.length) return false
  if (listPhase.value === 'expanding') {
    return next >= DEFAULT_VISIBLE && next < visibleEntries.value.length
  }
  if (listPhase.value === 'collapsing') {
    return next >= DEFAULT_VISIBLE
  }
  return false
}

/**
 * 线段目标 scale：展开武装后 →1；收起 →0；其余 →1。
 * 起止：与下一节点同 delay 起、同 dur 止（见 --rail-stagger-i / --rail-dur）。
 */
function railScale(index: number): number {
  if (isRailEnd(index)) return 0
  if (listPhase.value === 'expanding' && railConnectsToAnimatingNext(index)) {
    return railExpandArmed.value ? 1 : 0
  }
  if (listPhase.value === 'collapsing' && railConnectsToAnimatingNext(index)) {
    return 0
  }
  return 1
}

function railDurVar(): string {
  return listPhase.value === 'collapsing'
    ? 'var(--detail-note-dur)'
    : 'var(--detail-note-enter-dur)'
}

/**
 * 进/离场高度：CSS `interpolate-size: allow-keywords` + Transition 类
 * （height 0↔auto / margin）；离场前摘掉「最新」实心点，避免双实心。
 */
function onBeforeLeave(el: Element): void {
  el.classList.remove('detail-note-item--latest')
  el.querySelector('.detail-note-dot--latest')?.classList.remove('detail-note-dot--latest')
}

function triggerPopDot(entryId: string): void {
  if (prefersReducedMotion()) return
  clearPopDotTimer()
  popDotId.value = entryId
  popDotTimer = setTimeout(() => {
    if (popDotId.value === entryId) popDotId.value = null
    popDotTimer = null
  }, NOTE_POP_DUR_MS)
}

function triggerInk(entryId: string): void {
  clearInkTimer()
  inkEntryId.value = entryId
  if (prefersReducedMotion()) {
    inkTimer = setTimeout(() => {
      if (inkEntryId.value === entryId) inkEntryId.value = null
      inkTimer = null
    }, 0)
    return
  }
  inkTimer = setTimeout(() => {
    if (inkEntryId.value === entryId) inkEntryId.value = null
    inkTimer = null
  }, NOTE_INK_DUR_MS)
}

function triggerBodyFade(entryId: string): void {
  if (prefersReducedMotion()) return
  clearBodyFade(entryId)
  const next = new Set(bodyFadeIds.value)
  next.add(entryId)
  bodyFadeIds.value = next
  bodyFadeTimers.set(
    entryId,
    setTimeout(() => {
      clearBodyFade(entryId)
    }, NOTE_FADE_DUR_MS)
  )
}

/**
 * 拉列表。silent：已有内容时不切骨架，便于 TransitionGroup 删改动画不被打断。
 */
async function loadEntries(options?: { silent?: boolean }): Promise<void> {
  const silent = options?.silent === true && entries.value.length > 0
  if (!silent) {
    loading.value = true
  }
  loadError.value = ''
  try {
    const response = await listNoteEntries({ memoryItemId: props.memoryItemId })
    if (!response.ok || !('noteEntries' in response)) {
      loadError.value = response.ok
        ? t('detail_note_load_failed')
        : tMemoryError(response.errorCode)
      entries.value = []
      return
    }
    entries.value = response.noteEntries
    await nextTick()
    measureOverflows()
    scheduleMeasureCap()
  } catch {
    loadError.value = t('detail_note_load_failed')
    entries.value = []
  } finally {
    if (!silent) {
      loading.value = false
    }
    scheduleMeasureCap()
  }
}

function measureOverflows(): void {
  const next = new Set<string>()
  for (const entry of visibleEntries.value) {
    const el = document.getElementById(`detail-note-body-${entry.id}`)
    if (!el) continue
    if (el.scrollHeight > el.clientHeight + 1) {
      next.add(entry.id)
    }
  }
  overflowIds.value = next
}

function openAddForm(): void {
  cancelInlineEdit()
  formOpen.value = true
}

function isDeleting(entryId: string): boolean {
  return deletingIds.value.has(entryId)
}

function closeForm(): void {
  formOpen.value = false
}

function isEditing(entryId: string): boolean {
  return editingId.value === entryId
}

const editEffectiveMax = computed(() =>
  Math.max(props.clientMax, editBaseline.value.length, editDraft.value.length)
)

function cancelInlineEdit(options?: { force?: boolean }): void {
  if (editSaving.value && !options?.force) return
  editingId.value = null
  editDraft.value = ''
  editBaseline.value = ''
  editError.value = ''
  editEmptyInvalid.value = false
  bodyPointerDown = null
}

function beginInlineEdit(entry: NoteEntry): void {
  if (deletingIds.value.has(entry.id) || editSaving.value) return
  if (editingId.value === entry.id) return
  if (editingId.value && editingId.value !== entry.id) {
    cancelInlineEdit()
  }
  formOpen.value = false
  editingId.value = entry.id
  editBaseline.value = entry.body ?? ''
  editDraft.value = entry.body ?? ''
  editError.value = ''
  editEmptyInvalid.value = false
  suppressBlurSave = false
  void nextTick(() => {
    const el = document.getElementById(`detail-note-edit-${entry.id}`)
    if (el instanceof HTMLTextAreaElement) {
      el.focus()
      const len = el.value.length
      el.setSelectionRange(len, len)
    }
  })
}

function onBodyPointerDown(event: PointerEvent): void {
  bodyPointerDown = { x: event.clientX, y: event.clientY }
}

function shouldIgnoreBodyActivate(event: MouseEvent): boolean {
  const sel = typeof window.getSelection === 'function' ? window.getSelection() : null
  if (sel && !sel.isCollapsed && (sel.toString() || '').length > 0) {
    return true
  }
  if (bodyPointerDown) {
    const dx = Math.abs(event.clientX - bodyPointerDown.x)
    const dy = Math.abs(event.clientY - bodyPointerDown.y)
    if (dx > BODY_DRAG_THRESHOLD_PX || dy > BODY_DRAG_THRESHOLD_PX) {
      return true
    }
  }
  return false
}

function onBodyActivate(entry: NoteEntry, event: MouseEvent): void {
  if (shouldIgnoreBodyActivate(event)) {
    bodyPointerDown = null
    return
  }
  bodyPointerDown = null
  beginInlineEdit(entry)
}

/** 弹窗新增成功：reload + 进场墨迹 + 原地微确认 */
async function onFormSaved(
  payload: { mode: 'add' } | { mode: 'edit'; noteEntryId: string }
): Promise<void> {
  if (payload.mode !== 'add') {
    return
  }
  setExpandedList(false)
  const beforeIds = new Set(alive.value.map(e => e.id))
  await loadEntries({ silent: true })
  const newest = alive.value[0]
  if (newest && !beforeIds.has(newest.id)) {
    triggerPopDot(newest.id)
    triggerInk(newest.id)
    void nextTick(() => {
      requestAnimationFrame(() => scrollNewEntryIntoViewIfNeeded(newest.id))
    })
  }
  triggerMicroConfirm('detail:note-add', 'success', {
    label: t('micro_confirm_saved'),
    labelIcon: 'check',
    announce: t('selection_toolbar_note_save')
  })
  emit('changed')
}

async function saveInlineEdit(): Promise<void> {
  const entryId = editingId.value
  if (!entryId || editSaving.value) return

  const body = editDraft.value.trim()
  // 空：红框留编辑态，不写库、不退出
  if (!body) {
    editEmptyInvalid.value = true
    return
  }
  editEmptyInvalid.value = false
  // 未改动：恢复原文退出
  if (body === editBaseline.value.trim()) {
    cancelInlineEdit()
    return
  }
  if (body.length > editEffectiveMax.value) {
    editError.value = tMemoryError('MEMORY_NOTE_TOO_LONG')
    triggerMicroConfirm(`detail:note-edit:${entryId}`, 'error', {
      label: t('micro_confirm_save_failed'),
      labelIcon: 'circle_alert',
      announce: editError.value
    })
    return
  }

  editSaving.value = true
  editError.value = ''
  try {
    const response = await updateNoteEntry({
      memoryItemId: props.memoryItemId,
      noteEntryId: entryId,
      body
    })
    if (!response.ok) {
      editError.value = tMemoryError(response.errorCode)
      triggerMicroConfirm(`detail:note-edit:${entryId}`, 'error', {
        label: t('micro_confirm_save_failed'),
        labelIcon: 'circle_alert',
        announce: editError.value
      })
      return
    }
    // force：editSaving 仍为 true 时也须退出，否则失焦保存后卡在编辑框
    cancelInlineEdit({ force: true })
    await loadEntries({ silent: true })
    triggerBodyFade(entryId)
    await nextTick()
    triggerMicroConfirm(`detail:note-edit:${entryId}`, 'success', {
      label: t('micro_confirm_saved'),
      labelIcon: 'check',
      announce: t('selection_toolbar_note_save')
    })
    emit('changed')
  } catch {
    editError.value = t('detail_note_save_failed')
    triggerMicroConfirm(`detail:note-edit:${entryId}`, 'error', {
      label: t('micro_confirm_save_failed'),
      labelIcon: 'circle_alert',
      announce: editError.value
    })
  } finally {
    editSaving.value = false
  }
}

function onClearInlineEdit(): void {
  if (editSaving.value) return
  editDraft.value = ''
  editEmptyInvalid.value = true
  editError.value = ''
  void nextTick(() => {
    const id = editingId.value
    if (!id) return
    const el = document.getElementById(`detail-note-edit-${id}`)
    if (el instanceof HTMLTextAreaElement) {
      el.focus()
    }
  })
}

function onInlineDraftInput(): void {
  if (editDraft.value.trim()) {
    editEmptyInvalid.value = false
  }
}

function onInlineEditKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    event.preventDefault()
    suppressBlurSave = true
    cancelInlineEdit()
  }
}

/** 失焦自动保存；Esc / 删除入口会置 suppress 跳过 */
async function onInlineEditBlur(): Promise<void> {
  await nextTick()
  if (suppressBlurSave) {
    suppressBlurSave = false
    return
  }
  if (!editingId.value || editSaving.value) return
  await saveInlineEdit()
}

function openDeleteConfirm(entryId: string): void {
  if (editSaving.value || isDeleting(entryId)) return
  if (editingId.value === entryId) {
    suppressBlurSave = true
    cancelInlineEdit({ force: true })
  }
  pendingDeleteId.value = entryId
  deleteConfirmError.value = ''
  deleteConfirmOpen.value = true
}

function closeDeleteConfirm(): void {
  if (editSaving.value) return
  if (pendingDeleteId.value && isDeleting(pendingDeleteId.value)) return
  deleteConfirmOpen.value = false
  pendingDeleteId.value = null
  deleteConfirmError.value = ''
}

/**
 * 确认删除：本地墓碑（离场）+ API；多条可并行。
 */
async function commitDelete(entryId: string): Promise<void> {
  if (deletingIds.value.has(entryId)) return
  const prior = entries.value.find(e => e.id === entryId)
  if (!prior || prior.deletedAt) return

  if (editingId.value === entryId) {
    cancelInlineEdit({ force: true })
  }

  const nextDeleting = new Set(deletingIds.value)
  nextDeleting.add(entryId)
  deletingIds.value = nextDeleting

  const tombstonedAt = new Date().toISOString()
  entries.value = entries.value.map(e => (e.id === entryId ? { ...e, deletedAt: tombstonedAt } : e))

  try {
    const response = await deleteNoteEntry({
      memoryItemId: props.memoryItemId,
      noteEntryId: entryId
    })
    if (!response.ok) {
      entries.value = entries.value.map(e => (e.id === entryId ? prior : e))
      loadError.value = tMemoryError(response.errorCode)
      return
    }
    emit('changed')
    if (!prefersReducedMotion()) {
      await new Promise<void>(resolve => {
        setTimeout(resolve, NOTE_LEAVE_DUR_MS + NOTE_STAGGER_MS)
      })
    }
  } catch {
    entries.value = entries.value.map(e => (e.id === entryId ? prior : e))
    loadError.value = t('detail_note_save_failed')
  } finally {
    const cleared = new Set(deletingIds.value)
    cleared.delete(entryId)
    deletingIds.value = cleared
    if (cleared.size === 0) {
      await loadEntries({ silent: true })
    }
  }
}

async function confirmDeleteNote(): Promise<void> {
  const entryId = pendingDeleteId.value
  if (!entryId) return
  deleteConfirmError.value = ''
  loadError.value = ''
  // 成功前不关窗：失败写 error 切重试
  await commitDelete(entryId)
  if (loadError.value) {
    deleteConfirmError.value = loadError.value
    return
  }
  deleteConfirmOpen.value = false
  pendingDeleteId.value = null
  deleteConfirmError.value = ''
}

/**
 * 正文展开/收起：只改展开集合；高度由 clip 的 CSS
 * interpolate-size（clamped 定长 ↔ auto）过渡；保留封顶时滚入修正。
 */
async function toggleBody(entryId: string): Promise<void> {
  const expanding = !expandedBodies.value.has(entryId)
  const next = new Set(expandedBodies.value)
  if (expanding) next.add(entryId)
  else next.delete(entryId)
  expandedBodies.value = next
  await nextTick()
  measureOverflows()
  scheduleMeasureCap()
  if (!expanding || !isScrollCapped()) return
  const clip = document.querySelector(
    `.detail-note-body-clip[data-note-id="${CSS.escape(entryId)}"]`
  )
  if (!(clip instanceof HTMLElement)) return
  clip.scrollIntoView({
    block: 'nearest',
    behavior: scrollBehavior()
  })
}

watch(
  () => props.memoryItemId,
  () => {
    // 切换条目：清动效与弹窗/内联编辑；在途删除仍各自完成 API
    void (async () => {
      deletingIds.value = new Set()
      resetMotionState()
      expandedList.value = false
      formOpen.value = false
      cancelInlineEdit()
      await loadEntries()
    })()
  }
)

watch(visibleEntries, () => {
  void nextTick(() => {
    // 条目/空态节点换批后重绑 RO，供 measureMinCapHeight 读高
    bindCapObservers()
    measureOverflows()
    scheduleMeasureCap()
  })
})

/** 总数 ≤3 时自动收起折叠态（折叠节点已不渲染） */
watch(showFoldNode, show => {
  if (!show && expandedList.value) {
    expandedList.value = false
    listPhase.value = 'idle'
  }
})

onMounted(() => {
  void loadEntries()
  void nextTick(() => {
    bindCapObservers()
    scheduleMeasureCap()
  })
  window.addEventListener('resize', scheduleMeasureCap)
  window.addEventListener('scroll', scheduleMeasureCap, { passive: true, capture: true })
  const vv = window.visualViewport
  vv?.addEventListener('resize', scheduleMeasureCap)
  vv?.addEventListener('scroll', scheduleMeasureCap)
})

onBeforeUnmount(() => {
  unbindCapObservers()
  window.removeEventListener('resize', scheduleMeasureCap)
  window.removeEventListener('scroll', scheduleMeasureCap, true)
  const vv = window.visualViewport
  vv?.removeEventListener('resize', scheduleMeasureCap)
  vv?.removeEventListener('scroll', scheduleMeasureCap)
  if (capRaf !== 0) {
    window.cancelAnimationFrame(capRaf)
    capRaf = 0
  }
  resetMotionState()
  deletingIds.value = new Set()
})

// 供模板：折叠 aria
function foldAriaLabel(): string {
  return expandedList.value
    ? t('detail_note_fold_collapse')
    : t('detail_note_fold_remaining', [String(hiddenCount.value)])
}
</script>

<template>
  <section
    ref="rootRef"
    class="detail-note"
    :style="rootCapStyle"
    :aria-label="t('detail_note_label')"
  >
    <div class="detail-note-head">
      <h2 class="detail-note-label">
        {{ t('detail_note_label') }}
        <span v-if="!loading && !loadError" class="detail-note-count" aria-live="polite">
          {{ alive.length }}
        </span>
      </h2>
      <!--
        右：新增钮首帧恒在（loading/error 禁用同几何）；展开收起仅 >3 才挂（单态不空槽）。
      -->
      <div class="detail-note-head-actions">
        <AppButtonGroup>
          <AppIconButton
            v-if="!loading && !loadError && showFoldNode"
            type="button"
            class="detail-note-fold"
            :class="{ 'detail-note-fold--expanded': expandedList }"
            :title="foldAriaLabel()"
            :aria-label="foldAriaLabel()"
            :aria-expanded="expandedList"
            @click="toggleFold"
          >
            <AppIcon
              name="expand_more"
              size="18px"
              class="ui-dual-toggle-chevron"
              :class="{ 'ui-dual-toggle-chevron--expanded': expandedList }"
            />
          </AppIconButton>
          <AppIconButton
            type="button"
            class="detail-note-add"
            :title="t('detail_note_add_aria')"
            :aria-label="t('detail_note_add_aria')"
            :disabled="loading || Boolean(loadError)"
            @click="openAddForm"
          >
            <AppMicroConfirm channel="detail:note-add" size="18px">
              <AppIcon name="message_square_plus" size="18px" />
            </AppMicroConfirm>
          </AppIconButton>
        </AppButtonGroup>
      </div>
    </div>

    <!--
      标题行在滚动区外常驻。展示态：展开保持原位；收起不跳顶不跳底。
      新增走 DetailNoteFormModal；编辑点正文内联。
    -->
    <div ref="scrollRef" class="detail-note-scroll">
      <div v-if="loading" class="detail-note-loading" aria-hidden="true">
        <div class="detail-note-item detail-note-item--skeleton">
          <div
            class="detail-note-time detail-value-slot detail-value-slot--note-time ui-focus-ring--radius-sm"
          />
          <div class="detail-note-rail" aria-hidden="true">
            <span class="detail-note-dot detail-note-dot--skeleton" />
          </div>
          <div class="detail-note-content">
            <div class="detail-value-slot detail-value-slot--note-body" />
          </div>
        </div>
        <div class="detail-note-item detail-note-item--skeleton">
          <div
            class="detail-note-time detail-value-slot detail-value-slot--note-time ui-focus-ring--radius-sm"
          />
          <div class="detail-note-rail" aria-hidden="true">
            <span class="detail-note-dot detail-note-dot--skeleton" />
          </div>
          <div class="detail-note-content">
            <div class="detail-value-slot detail-value-slot--note-body" />
          </div>
        </div>
        <div class="detail-note-item detail-note-item--skeleton">
          <div
            class="detail-note-time detail-value-slot detail-value-slot--note-time ui-focus-ring--radius-sm"
          />
          <div class="detail-note-rail" aria-hidden="true">
            <span class="detail-note-dot detail-note-dot--skeleton" />
          </div>
          <div class="detail-note-content">
            <div class="detail-value-slot detail-value-slot--note-body" />
          </div>
        </div>
      </div>

      <div v-else-if="loadError" class="detail-note-error" role="alert">
        <p class="detail-inline-error">{{ loadError }}</p>
        <AppButton
          type="button"
          variant="outlined"
          :title="t('detail_retry')"
          :aria-label="t('detail_retry')"
          @click="loadEntries()"
        >
          <AppIcon name="refresh" size="18px" />
          <span>{{ t('detail_retry') }}</span>
        </AppButton>
      </div>

      <template v-else>
        <button
          v-if="alive.length === 0"
          type="button"
          class="detail-note-empty detail-note-empty--action"
          :title="t('detail_note_add_aria')"
          :aria-label="t('detail_note_add_aria')"
          @click="openAddForm"
        >
          {{ t('detail_note_empty') }}
        </button>

        <template v-else>
          <TransitionGroup
            tag="ul"
            name="detail-note-item"
            class="detail-note-list"
            :css="animationsEnabled"
            :duration="listTransitionDuration"
            :class="{
              'detail-note-list--expanding': listPhase === 'expanding',
              'detail-note-list--collapsing': listPhase === 'collapsing'
            }"
            @before-leave="onBeforeLeave"
          >
            <li
              v-for="(entry, index) in visibleEntries"
              :key="entry.id"
              class="detail-note-item"
              :class="{
                'detail-note-item--latest': entry.id === latestAliveId,
                'detail-note-item--ink': inkEntryId === entry.id,
                'detail-note-item--rail-end': isRailEnd(index),
                'detail-note-item--rail-sync': railConnectsToAnimatingNext(index)
              }"
              :style="{
                '--stagger-i': String(staggerIndex(index)),
                '--leave-stagger-i': String(leaveStaggerIndex(index)),
                '--rail-stagger-i': String(railStaggerForNext(index)),
                '--rail-scale': String(railScale(index)),
                '--rail-dur': railDurVar()
              }"
            >
              <div
                class="detail-note-time ui-focus-ring--radius-sm"
                tabindex="0"
                :title="timeColumnA11y(entry)"
                :aria-label="timeColumnA11y(entry)"
              >
                <time class="detail-note-time__created" :datetime="entry.createdAt">{{
                  formatCreatedAt(entry.createdAt)
                }}</time>
                <time
                  v-if="isEdited(entry)"
                  class="detail-note-time__edited"
                  :datetime="entry.updatedAt"
                >
                  {{ formatCreatedAt(entry.updatedAt) }}
                </time>
                <span
                  v-else
                  class="detail-note-time__edited detail-note-time__edited--spacer"
                  aria-hidden="true"
                />
              </div>
              <div class="detail-note-rail" aria-hidden="true">
                <span
                  class="detail-note-dot"
                  :class="{
                    'detail-note-dot--latest': entry.id === latestAliveId,
                    'detail-note-dot--pop': popDotId === entry.id
                  }"
                />
              </div>
              <div class="detail-note-content">
                <div class="detail-note-body-row">
                  <div class="detail-note-body-wrap">
                    <div
                      v-if="isEditing(entry.id)"
                      class="detail-note-inline-edit"
                      data-testid="detail-note-inline-edit"
                    >
                      <AppTextarea
                        :id="`detail-note-edit-${entry.id}`"
                        v-model="editDraft"
                        class="detail-note-inline-textarea"
                        :class="{ 'detail-note-inline-textarea--empty': editEmptyInvalid }"
                        :rows="EDIT_COMPOSE_ROWS"
                        :maxlength="editEffectiveMax"
                        :invalid="editEmptyInvalid"
                        :disabled="editSaving || isDeleting(entry.id)"
                        :aria-label="t('detail_note_edit_aria')"
                        resize="none"
                        @keydown="onInlineEditKeydown"
                        @blur="onInlineEditBlur"
                        @update:model-value="onInlineDraftInput"
                      />
                      <AppIconButton
                        v-if="editDraft.length > 0"
                        type="button"
                        class="detail-note-inline-clear"
                        data-testid="detail-note-inline-clear"
                        :title="t('common_close')"
                        :aria-label="t('common_close')"
                        :disabled="editSaving || isDeleting(entry.id)"
                        @mousedown.prevent="onClearInlineEdit"
                      >
                        <AppIcon name="close" size="14px" />
                      </AppIconButton>
                      <p v-if="editError" class="detail-note-inline-error" role="alert">
                        {{ editError }}
                      </p>
                    </div>
                    <div v-else class="detail-note-body-stack">
                      <div
                        class="detail-note-body-clip"
                        :class="{
                          'detail-note-body-clip--expanded': expandedBodies.has(entry.id),
                          'detail-note-body-clip--clamped':
                            !expandedBodies.has(entry.id) && overflowIds.has(entry.id)
                        }"
                        :data-note-id="entry.id"
                      >
                        <button
                          :id="`detail-note-body-${entry.id}`"
                          type="button"
                          class="detail-note-body detail-note-body--editable"
                          :title="t('detail_note_edit_aria')"
                          :aria-label="t('detail_note_edit_aria')"
                          :class="{
                            'detail-note-body--expanded': expandedBodies.has(entry.id),
                            'detail-note-body--fade': bodyFadeIds.has(entry.id)
                          }"
                          @pointerdown="onBodyPointerDown"
                          @click="onBodyActivate(entry, $event)"
                        >
                          {{ entry.body }}
                        </button>
                      </div>
                      <!--
                        展开全文：截断下方独立行放 icon；双态单入口 chevron 翻转。
                      -->
                      <AppIconButton
                        v-if="overflowIds.has(entry.id) || expandedBodies.has(entry.id)"
                        type="button"
                        class="detail-note-body-toggle"
                        :title="
                          expandedBodies.has(entry.id)
                            ? t('detail_note_collapse_body')
                            : t('detail_note_expand_body')
                        "
                        :aria-label="
                          expandedBodies.has(entry.id)
                            ? t('detail_note_collapse_body')
                            : t('detail_note_expand_body')
                        "
                        :aria-expanded="expandedBodies.has(entry.id)"
                        @click="toggleBody(entry.id)"
                      >
                        <AppIcon
                          name="expand_more"
                          size="18px"
                          class="ui-dual-toggle-chevron"
                          :class="{
                            'ui-dual-toggle-chevron--expanded': expandedBodies.has(entry.id)
                          }"
                        />
                      </AppIconButton>
                    </div>
                  </div>
                  <div class="detail-note-item-actions">
                    <AppMicroConfirm
                      mode="slot"
                      :channel="`detail:note-edit:${entry.id}`"
                      size="16px"
                    />
                    <AppIconButton
                      type="button"
                      tone="danger"
                      class="detail-note-delete"
                      data-testid="detail-note-delete"
                      :disabled="editSaving || isDeleting(entry.id)"
                      :title="t('detail_note_delete_aria')"
                      :aria-label="t('detail_note_delete_aria')"
                      @click="openDeleteConfirm(entry.id)"
                    >
                      <AppIcon name="delete_key" size="16px" />
                    </AppIconButton>
                  </div>
                </div>
              </div>
            </li>
          </TransitionGroup>
        </template>
      </template>
    </div>

    <DetailNoteFormModal
      :open="formOpen"
      mode="add"
      :context-title="contextTitle"
      :memory-item-id="memoryItemId"
      :client-max="clientMax"
      @close="closeForm"
      @saved="onFormSaved"
    />

    <AppConfirmModal
      :open="deleteConfirmOpen"
      :title="t('detail_note_delete_confirm')"
      :cancel-label="t('common_cancel')"
      :confirm-label="t('detail_note_delete_confirm_aria')"
      confirm-tone="danger"
      confirm-icon="delete"
      :error="deleteConfirmError || undefined"
      :loading="Boolean(pendingDeleteId && isDeleting(pendingDeleteId))"
      @close="closeDeleteConfirm"
      @confirm="confirmDeleteNote"
    />
  </section>
</template>

<style scoped>
/* 自包含：父页 scoped 盖不到子组件内部 */
.detail-note {
  /* 几何 */
  --detail-note-time-col: 12ch;
  --detail-note-rail-col: var(--space-md);
  --detail-note-dot-size: var(--space-sm);

  /* 线宽 = 圆点边框宽（共用，避免粗细不一致） */
  --detail-note-line: var(--space-3xs);

  /* 圆点相对时间行垂直居中偏移；竖线 top 与之共用，禁止两处各算 */
  --detail-note-dot-offset: calc(
    (var(--text-meta) * var(--leading-snug) - var(--detail-note-dot-size)) / 2
  );

  /* 本行圆心距行顶 = offset + 半径 */
  --detail-note-line-top: calc(var(--detail-note-dot-offset) + var(--detail-note-dot-size) / 2);

  /*
   * 竖线向下伸出量：行间距 + 下一行圆心距行顶，才能接到下一圆心。
   * 旧 bottom: -space-md 只跨过 gap，在下一圆上方留下宽 = line-top 的缝
   * （约 offset+半径；space-sm=12 时半径 6，再加 meta 行居中 offset）。
   */
  --detail-note-line-span-below: calc(var(--space-md) + var(--detail-note-line-top));
  --detail-note-surface: var(--detail-note-bg-override, var(--surface-raised));

  /* 动画局部时长（私有档；勿升全局 motion.css） */
  --detail-note-enter-dur: 240ms;
  --detail-note-dur: 200ms;
  --detail-note-stagger: var(--motion-stagger-step);
  --detail-note-pop-dur: 280ms;
  --detail-note-ink-dur: 560ms;
  --detail-note-ease: var(--motion-easing-emphasized);

  /* 与 AppIconButton 热区同宽（≥32）；供首行对齐与操作列预留算式 */
  --detail-note-action-size: 40px;

  /*
   * 仅 loading 三条骨架下限（时间行≈meta+caption + 正文槽 2×body + 两档 gap）。
   * 空附注不复用本下限，避免无批注时出现大面积空白。
   */
  --detail-note-pending-list-min: calc(
    3 *
      (
        var(--text-meta) * var(--leading-snug) + var(--text-caption) * var(--leading-snug) +
          var(--text-body) * var(--leading-relaxed) * 2
      ) +
      2 * var(--space-md)
  );

  /* 进/离场与正文展开：允许 height 定长 ↔ auto 插值（Chrome 129+；下限 148） */
  interpolate-size: allow-keywords;

  /*
   * 高度模型：高 = min(内容, --detail-note-cap)。
   * cap = vh − 顶边实测 − 页壳底边距 − 附注→卡片底净空；禁逐项手算间距。
   * 未封顶随内容贴合；封顶内滚。禁定高、禁 calc(100vh−…)。
   */
  display: flex;
  flex-direction: column;
  gap: var(--space-md);
  box-sizing: border-box;
  min-height: 0;
  max-height: var(--detail-note-cap, 100vh);
  padding: var(--space-md);
  border: 1px solid var(--detail-note-border-override, transparent);
  border-radius: var(--radius-lg);
  background: var(--detail-note-surface);
  overflow: hidden;
}

.detail-note-head {
  display: flex;
  flex-shrink: 0;
  justify-content: space-between;
  align-items: center;
  gap: var(--space-xs);
  min-width: 0;
  min-height: 40px;
}

/*
 * 内部滚动：--detail-note-scroll-cap 为显式上限（根 cap − 标题 − 边距）。
 * 未超限无条、无 scrollbar-gutter。样式跟全局 scrollbar。
 */
.detail-note-scroll {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  gap: var(--space-md);
  min-height: 0;
  max-height: var(--detail-note-scroll-cap, none);
  overflow: hidden auto;
  overscroll-behavior: contain;
}

.detail-note-label {
  flex: 1 1 auto;
  min-width: 0;
  margin: 0;
  font-size: var(--text-caption);
  font-weight: var(--font-weight-semibold);
  color: var(--detail-note-muted-override, var(--on-surface-muted));
}

.detail-note-count {
  margin-inline-start: var(--space-2xs);
  font-weight: var(--font-weight-semibold);
  color: var(--detail-note-accent-override, inherit);
  opacity: var(--detail-note-count-opacity, 0.7);
}

.detail-note-head-actions {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  gap: 0;
  min-height: 40px;
}

.detail-note-fold,
.detail-note-add {
  flex-shrink: 0;
}

.detail-note-empty {
  /* 空态按内容定高（标题行 + 一句空文案），禁止复用骨架下限或撑满 */
  box-sizing: border-box;
  min-height: 0;
  margin: 0;
  padding: 0;
  border: 0;
  font-family: inherit;
  font-size: var(--text-meta);
  line-height: var(--leading-relaxed);
  text-align: start;
  color: var(--detail-note-muted-override, var(--on-surface-muted));
  background: transparent;
}

.detail-note-empty--action {
  width: 100%;
  cursor: pointer;
}

.detail-note-empty--action:hover,
.detail-note-empty--action:focus-visible {
  outline: none;
  color: var(--on-surface);
}

.detail-note-loading {
  display: grid;
  gap: var(--space-md);
  min-height: var(--detail-note-pending-list-min);
}

.detail-note-list {
  position: relative;
  display: grid;

  /* 行距用相邻 margin，leave/enter 可同帧收到 0；gap 在 height:0 时仍占位 */
  gap: 0;
  margin: 0;
  padding: 0;
  overflow: visible;
  list-style: none;
}

.detail-note-item {
  display: grid;
  align-items: start;
  column-gap: var(--space-sm);
  grid-template-columns: var(--detail-note-time-col) var(--detail-note-rail-col) minmax(0, 1fr);
  min-width: 0;
  border-radius: var(--radius);
  overflow: visible;
}

.detail-note-item + .detail-note-item {
  margin-block-start: var(--space-md);
}

/*
 * 时间列恒定两行高：上行创建（对齐圆点）、下行编辑或等高占位。
 * 取舍：预留两行，有无编辑不撑高整行、不挤竖线；圆点仍按上行 meta 行居中。
 */
.detail-note-time {
  display: grid;
  align-content: start;
  grid-template-rows:
    calc(var(--text-meta) * var(--leading-snug))
    calc(var(--text-caption) * var(--leading-snug));
  min-width: 0;
  padding-block-start: 0;
  font-size: var(--text-meta);
  line-height: var(--leading-snug);
  text-align: end;
  white-space: nowrap;
  color: var(--detail-note-muted-override, var(--on-surface-muted));
  cursor: default;
  transition: opacity var(--detail-note-dur) var(--detail-note-ease);
}

.detail-note-time__created {
  display: block;
  min-height: calc(var(--text-meta) * var(--leading-snug));
  overflow: hidden;
}

.detail-note-time__edited {
  display: block;
  min-height: calc(var(--text-caption) * var(--leading-snug));
  font-size: var(--text-caption);
  line-height: var(--leading-snug);
  color: var(--detail-note-muted-override, var(--on-surface-muted));
  opacity: 0.65;
  overflow: hidden;
}

.detail-note-time__edited--spacer {
  visibility: hidden;
}

.detail-note-rail {
  position: relative;
  display: flex;
  justify-content: center;
  align-self: stretch;
  width: 100%;
  min-height: var(--detail-note-dot-size);
  overflow: visible;
}

/*
 * 竖线：top = 本行圆心；bottom 负伸出 = gap + 下一圆心距行顶 → 圆心到圆心。
 * scale 时序：线段在节点 i，接到 i+1；delay=stagger(i+1)、dur=下一节点
 * enter/leave；禁止 inherit 自身错峰。空心/实心圆点用底色遮圆内线段。
 */
.detail-note-rail::after {
  position: absolute;
  top: var(--detail-note-line-top);
  bottom: calc(-1 * var(--detail-note-line-span-below));
  left: 50%;
  width: var(--detail-note-line);
  background: var(--detail-note-line-override, var(--border));
  transform: translateX(-50%) scaleY(var(--rail-scale, 1));
  transform-origin: top center;
  transition: transform var(--rail-dur, var(--detail-note-enter-dur)) var(--detail-note-ease);
  transition-delay: calc(var(--rail-stagger-i, 0) * var(--detail-note-stagger));
  content: '';
}

.detail-note-item--rail-sync .detail-note-rail::after {
  content: '';
}

/*
 * 收起闪线根源：leave 节点仍在 DOM 末位 → :last-child 落在离场项上，
 * 原第三条瞬间失去「末条」身份、画出通向已离场区的线段，节点淡出后才灭。
 * 修法：可见末条用 --rail-end（随 expandedList 同帧切换），不靠 :last-child。
 */
.detail-note-item--rail-end .detail-note-rail::after {
  content: none;
}

.detail-note-dot {
  position: relative;
  z-index: calc(var(--z-base) + 1);
  display: flex;
  flex-shrink: 0;
  justify-content: center;
  align-items: center;
  box-sizing: border-box;
  width: var(--detail-note-dot-size);
  height: var(--detail-note-dot-size);
  margin-block-start: var(--detail-note-dot-offset);
  border: var(--detail-note-line) solid var(--detail-note-accent-override, var(--asset-bookmark));
  border-radius: 50%;

  /* 空心用容器底色遮竖线；禁止 transparent；遮罩仅圆盘本身 */
  background: var(--detail-note-surface);
  background-clip: border-box;
  transition: transform var(--detail-note-dur) var(--detail-note-ease);
}

.detail-note-dot--latest {
  background: var(--detail-note-accent-override, var(--asset-bookmark));
}

.detail-note-dot--skeleton {
  border-color: var(--border);
  background: var(--detail-note-surface);
}

.detail-note-dot--pop {
  animation: detail-note-dot-pop var(--detail-note-pop-dur) var(--detail-note-ease);
}

.detail-note-content {
  min-width: 0;
}

.detail-note-body-row {
  display: grid;
  align-items: start;
  column-gap: var(--space-sm);
  grid-template-columns: minmax(0, 1fr) auto;
  min-width: 0;
}

.detail-note-body-wrap {
  min-width: 0;
}

.detail-note-body-stack {
  display: grid;
  justify-items: start;
  gap: var(--space-2xs);
  min-width: 0;
}

/*
 * 行尾操作：微确认槽 + 纯 icon 删除；热区 28 与正文首行光学对齐；
 * 有 hover 时默认淡出，hover/focus-within 显现。
 */
.detail-note-item-actions {
  --detail-note-action-size: 28px;
  --app-icon-button-size: var(--detail-note-action-size);

  display: flex;
  flex-shrink: 0;
  flex-direction: row;
  align-items: center;
  gap: var(--space-2xs);
  margin-block-start: calc(
    (var(--text-body) * var(--leading-relaxed) - var(--detail-note-action-size)) / 2
  );
  opacity: 1;
}

@media (hover: hover) and (pointer: fine) {
  .detail-note-item-actions {
    opacity: 0;
  }

  .detail-note-body-row:hover .detail-note-item-actions,
  .detail-note-body-row:focus-within .detail-note-item-actions {
    opacity: 1;
  }
}

.detail-note-inline-edit {
  position: relative;
  display: grid;
  gap: var(--space-2xs);
  min-width: 0;
}

/*
 * 零偏移：与 .detail-note-body 同字号/行高/内边距；仅边框示意可输入。
 * 展示态预留透明 1px 边，进编辑换色不推内容。
 */
.detail-note-inline-textarea {
  --app-textarea-padding: 0;
  --app-textarea-padding-right: 28px;
  --app-textarea-border: 1px solid var(--detail-note-control-border-override, var(--border-control));
  --app-textarea-border-hover: var(--detail-note-border-hover-override, var(--border-strong));
  --app-textarea-focus-border: var(--detail-note-focus-ring-override, var(--focus-ring));
  --app-textarea-radius: var(--radius-xs);
  --app-textarea-max-height: calc(var(--text-body) * var(--leading-relaxed) * 8);
  --app-textarea-overflow-y: auto;
  --app-textarea-bg: transparent;
  --app-textarea-bg-hover: transparent;
  --app-textarea-focus-bg: transparent;
  --app-textarea-focus-shadow: none;

  box-sizing: border-box;
  width: 100%;
  max-width: 100%;
  font-size: var(--text-body);
  line-height: var(--leading-relaxed);
}

.detail-note-inline-textarea :deep(.app-textarea) {
  font-size: var(--text-body);
  line-height: var(--leading-relaxed);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.detail-note-inline-clear {
  --app-icon-button-size: 28px;

  position: absolute;
  top: 0;
  right: 0;
  z-index: calc(var(--z-base) + 1);
}

.detail-note-inline-error {
  margin: 0;
  font-size: var(--text-meta);
  line-height: var(--leading-snug);
  color: var(--danger);
}

/*
 * 正文展开高度：溢出折叠态定长（4 行）↔ expanded 的 auto；
 * 短文无 overflow 不挂 --clamped，避免空高。line-clamp 与高度同帧切换。
 */
.detail-note-body-clip {
  min-width: 0;
  height: auto;

  /* layout-transition 白名单：正文 clip 须真实塌 height（§5.5） */
  transition: height var(--detail-note-enter-dur) var(--detail-note-ease);
  overflow: hidden;
}

.detail-note-body-clip--clamped {
  height: calc(var(--text-body) * var(--leading-relaxed) * v-bind(BODY_CLAMP_LINES));
}

.detail-note-body-clip--expanded {
  height: auto;
}

.detail-note-body {
  display: -webkit-box;
  margin: 0;
  font-size: var(--text-body);
  line-height: var(--leading-relaxed);
  white-space: pre-wrap;
  color: var(--detail-note-text-override, var(--on-surface));
  transition: opacity var(--detail-note-dur) var(--detail-note-ease);
  overflow: hidden;
  overflow-wrap: anywhere;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: v-bind(BODY_CLAMP_LINES);
}

.detail-note-body--editable {
  display: -webkit-box;
  box-sizing: border-box;
  width: 100%;
  padding: 0;

  /* 预留 1px，与编辑态边框同盒，进编辑零偏移 */
  border: 1px solid transparent;
  border-radius: var(--radius-xs);
  font: inherit;
  text-align: start;
  color: var(--detail-note-text-override, inherit);
  background: transparent;
  cursor: text;
  appearance: none;
}

.detail-note-body--editable:focus-visible {
  outline: 2px solid var(--detail-note-focus-ring-override, var(--focus-ring));
  outline-offset: 2px;
}

.detail-note-body--expanded {
  display: block;
  overflow: visible;
  -webkit-line-clamp: unset;
}

.detail-note-body--fade {
  animation: detail-note-body-fade var(--detail-note-dur) var(--detail-note-ease);
}

/* AppIconButton 热区 ≥32；截断下方独立行，不改正文行高 */
.detail-note-body-toggle {
  justify-self: start;
}

.detail-note-item--ink {
  animation: detail-note-ink-flash var(--detail-note-ink-dur) var(--detail-note-ease);
}

.detail-note-error {
  display: grid;
  gap: var(--space-sm);
  justify-items: start;
  min-width: 0;
}

.detail-inline-error {
  margin: 0;
  font-size: var(--text-meta);
  line-height: var(--leading-snug);
  color: var(--danger);
}

.detail-value-slot--note-time {
  height: calc(var(--text-meta) * var(--leading-snug));
  border-radius: var(--radius-sm);
  background: var(--surface-card);
}

.detail-value-slot--note-body {
  height: calc(var(--text-body) * var(--leading-relaxed) * 2);
  border-radius: var(--radius-sm);
  background: var(--surface-card);
}

/* 骨架：末条不画线；圆点用不透明底色遮线 */
.detail-note-item--skeleton:last-child .detail-note-rail::after {
  content: none;
}

/*
 * TransitionGroup：展开/收起严格镜像。
 * height 0↔auto + margin：靠根上 interpolate-size；enter-from / @starting-style
 * 定起点，禁 JS 量高钩子；行距用相邻 margin（gap:0）。
 */
.detail-note-item-enter-active {
  height: auto;

  /* overflow:hidden 裁 bottom 负伸出 → 半截线；扩底 padding 纳入 clip，负 margin 抵布局 */
  margin-bottom: calc(-1 * var(--detail-note-line-span-below));
  padding-bottom: var(--detail-note-line-span-below);

  /* layout-transition 白名单：列表进离场须真实塌 height/margin（§5.5） */
  transition:
    height var(--detail-note-enter-dur) var(--detail-note-ease),
    margin-block-start var(--detail-note-enter-dur) var(--detail-note-ease),
    opacity var(--detail-note-enter-dur) var(--detail-note-ease),
    transform var(--detail-note-enter-dur) var(--detail-note-ease);
  transition-delay: calc(var(--stagger-i, 0) * var(--detail-note-stagger));
  overflow: hidden;
}

.detail-note-item-leave-active {
  height: auto;

  /* layout-transition 白名单：列表进离场须真实塌 height/margin（§5.5） */
  transition:
    height var(--detail-note-dur) var(--detail-note-ease),
    margin-block-start var(--detail-note-dur) var(--detail-note-ease),
    opacity var(--detail-note-dur) var(--detail-note-ease),
    transform var(--detail-note-dur) var(--detail-note-ease);
  transition-delay: calc(var(--leave-stagger-i, 0) * var(--detail-note-stagger));
  overflow: hidden;
}

.detail-note-item-enter-from {
  height: 0;
  margin-block-start: 0;
  opacity: 0;
  transform: translateY(var(--space-xs));
}

.detail-note-item-enter-to {
  height: auto;
}

@starting-style {
  .detail-note-item-enter-active {
    height: 0;
    margin-block-start: 0;
    opacity: 0;
  }
}

.detail-note-item-leave-from {
  height: auto;
}

.detail-note-item-leave-to {
  height: 0;
  margin-block-start: 0;
  opacity: 0;
  transform: translateY(calc(-1 * var(--space-2xs)));
}

.detail-note-item-leave-active .detail-note-dot,
.detail-note-item-leave-to .detail-note-dot {
  transition: transform var(--detail-note-dur) var(--detail-note-ease);
  transition-delay: inherit;
}

.detail-note-item-leave-to .detail-note-dot {
  transform: scale(0);
}

.detail-note-item-move {
  transition: transform var(--detail-note-enter-dur) var(--detail-note-ease);
}

/* 离场项：leave-to 再钉 scale 0，防止卸载前回弹 */
.detail-note-item-leave-to .detail-note-rail::after {
  transform: translateX(-50%) scaleY(0);
}

@keyframes detail-note-dot-pop {
  0% {
    transform: scale(1);
  }

  40% {
    transform: scale(1.25);
  }

  100% {
    transform: scale(1);
  }
}

@keyframes detail-note-body-fade {
  0% {
    opacity: 0.35;
  }

  100% {
    opacity: 1;
  }
}

@keyframes detail-note-ink-flash {
  0% {
    background-color: color-mix(
      in srgb,
      var(--detail-note-accent-override, var(--asset-bookmark)) 18%,
      transparent
    );
  }

  55% {
    background-color: color-mix(
      in srgb,
      var(--detail-note-accent-override, var(--asset-bookmark)) 10%,
      transparent
    );
  }

  100% {
    background-color: transparent;
  }
}

@media (prefers-reduced-motion: reduce) {
  .detail-note-item-enter-active,
  .detail-note-item-leave-active,
  .detail-note-item-move,
  .detail-note-rail::after,
  .detail-note-time,
  .detail-note-body,
  .detail-note-body-clip,
  .detail-note-dot {
    transition: none !important;
  }

  .detail-note-dot--pop,
  .detail-note-body--fade,
  .detail-note-item--ink {
    animation: none !important;
  }

  .detail-note-item-enter-from,
  .detail-note-item-leave-to {
    height: auto;
    opacity: 1;
    transform: none;
  }

  .detail-note-item-enter-from:not(:first-child),
  .detail-note-item-leave-to:not(:first-child) {
    margin-block-start: var(--space-md);
  }

  .detail-note-rail::after,
  .detail-note-item-leave-to .detail-note-rail::after {
    transform: translateX(-50%) scaleY(1);
  }
}
</style>

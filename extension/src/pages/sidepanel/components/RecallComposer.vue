<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, toRef, watch } from 'vue'

import { RECALL_CLUE_MAX_CHARS } from '@/core/recall/recall-clue-limits'
import {
  clampRecallClueText,
  remainingRecallClueInsertCapacity
} from '@/core/recall/clamp-recall-clue-text'
import { t } from '@/infrastructure/i18n/t'
import { navigateActiveTab } from '@/infrastructure/messaging/background-client'
import { releaseFocusFromSubtree } from '@/ui/a11y-release-focus'
import AppIconButton from '@/ui/AppIconButton.vue'
import AppIcon from '@/ui/icons/AppIcon.vue'
import { useAppToast } from '@/ui/use-app-toast'
import {
  CLUE_URL_CHIP_ATTR,
  ensureClueEditorCaretSlots,
  ensureZwspAfterClueUrlChip,
  findClueUrlChipContainingSelection,
  getClueEditorPlainCaretOffset,
  insertPlainTextAtClueCaret,
  maybeRebuildClueEditorChips,
  serializeClueEditorPlain,
  setClueEditorFromPlainText,
  setClueEditorPlainCaretOffset
} from '@/pages/sidepanel/composer/clue-editor-dom'
import { enrichClueUrlChipsInEditor } from '@/pages/sidepanel/composer/enrich-clue-url-chips'
import { normalizeClueUrl } from '@/pages/sidepanel/composer/clue-url'
import {
  resolveComposerSpeechSilenceStopMs,
  voiceShortcutSilenceStartsAfterFirstResult
} from '@/core/speech/speech-dictation'
import {
  shouldToastSpeechSilenceStop,
  useComposerSpeechDictation
} from '@/pages/sidepanel/use-composer-speech-dictation'
import { useVoiceInputMeter } from '@/pages/sidepanel/use-voice-input-meter'

import '@/pages/sidepanel/composer/clue-url-chip.css'

defineOptions({ name: 'RecallComposer' })

const props = defineProps<{
  ariaLabel: string
  placeholder: string
  sendLabel: string
  /** 麦克风开始听写 */
  voiceStartLabel: string
  /** 麦克风停止听写 */
  voiceStopLabel: string
  /** 不可用时 title（无 SpeechRecognition） */
  voiceUnavailableLabel: string
  disabled?: boolean
  /** 空线程时加重阴影（高度与有字态一致，避免跳变） */
  prominent?: boolean
  /**
   * 语音快捷键面板 fallback：静默停且有文案时自动 emit send。
   * 普通点麦听写保持 false（只写入 composer）。
   */
  autoSubmitOnSilence?: boolean
}>()

const emit = defineEmits<{
  send: []
  /** 取消 / 拒权等：父级清零语音快捷键自动提交/自动打开标志 */
  'voice-auto-flags-clear': []
}>()
const model = defineModel<string>({ required: true })
const editorRef = ref<HTMLDivElement | null>(null)
/** 听写态焦点落点（编辑器 v-show 隐藏后避免焦点落 body） */
const listeningSurfaceRef = ref<HTMLElement | null>(null)

/** 外部写 model（prefill / 听写）时跳过 DOM→model 回写环。 */
let syncingFromModel = false
/** IME 组字中不收芯片。 */
let isComposing = false
/** 异步标题 enrich 代数；过期结果丢弃。 */
let enrichGeneration = 0
/** 超长 tip 节流，避免连按刷屏。 */
let lastClueTooLongTipAt = 0

const toast = useAppToast()

/** 线索超长 tip（与 RECALL_WITH_CLUE 上限一致）。 */
function notifyClueTooLong(): void {
  const now = Date.now()
  if (now - lastClueTooLongTipAt < 2500) {
    return
  }
  lastClueTooLongTipAt = now
  toast.warning(t('sidepanel_clue_too_long', String(RECALL_CLUE_MAX_CHARS)))
}

/** 选区将被替换的近似纯文本长度（芯片选中时偏短，靠事后 clamp 兜底）。 */
function approxSelectedPlainLength(root: HTMLElement): number {
  const selection = window.getSelection()
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) {
    return 0
  }
  if (!root.contains(selection.anchorNode) || !root.contains(selection.focusNode)) {
    return 0
  }
  return selection.toString().length
}

/**
 * 按剩余容量插入纯文本；超限则截断并 tip。
 * @returns 实际插入长度
 */
function insertPlainTextWithinClueLimit(el: HTMLElement, piece: string): number {
  if (!piece) {
    return 0
  }
  const plainLen = serializeClueEditorPlain(el).length
  const selected = approxSelectedPlainLength(el)
  const room = remainingRecallClueInsertCapacity(plainLen, selected)
  if (room <= 0) {
    notifyClueTooLong()
    return 0
  }
  if (piece.length <= room) {
    insertPlainTextAtClueCaret(el, piece)
    return piece.length
  }
  insertPlainTextAtClueCaret(el, piece.slice(0, room))
  notifyClueTooLong()
  return room
}

/** 若 DOM/model 已超上限，截回并 tip（IME / 旁路兜底）。 */
function enforceClueLengthCap(el: HTMLElement): string {
  const plain = serializeClueEditorPlain(el)
  const clamped = clampRecallClueText(plain)
  if (!clamped.truncated) {
    return plain
  }
  notifyClueTooLong()
  const caret = getClueEditorPlainCaretOffset(el)
  syncingFromModel = true
  try {
    setClueEditorFromPlainText(el, clamped.text, { chipTrailing: false })
    updateEmptyAttr()
    setClueEditorPlainCaretOffset(
      el,
      caret !== null ? Math.min(caret, clamped.text.length) : clamped.text.length
    )
  } finally {
    syncingFromModel = false
  }
  return clamped.text
}

/** 粘贴/重建芯片后异步补库内/tab 标题（不阻塞输入）。 */
function scheduleEnrichUrlChipTitles(): void {
  const el = editorRef.value
  if (!el) {
    return
  }
  const generation = ++enrichGeneration
  void enrichClueUrlChipsInEditor(el).then(() => {
    if (generation !== enrichGeneration || editorRef.value !== el) {
      return
    }
    resizeInput()
  })
}

const disabledRef = toRef(props, 'disabled')
/**
 * 点麦 mousedown 时快照的插入偏移（click 抢焦前）。
 * startListening 消费后清空。
 */
let pendingSpeechInsertOffset: number | null = null

function captureSpeechInsertOffsetFromEditor(): void {
  const el = editorRef.value
  if (!el) {
    pendingSpeechInsertOffset = model.value.length
    return
  }
  const offset = getClueEditorPlainCaretOffset(el)
  pendingSpeechInsertOffset = offset ?? model.value.length
}

const speech = useComposerSpeechDictation({
  model,
  disabled: computed(() => Boolean(disabledRef.value)),
  // 快捷键自动提交：短静默 + 等首句；手动点麦：12s 开麦即计
  silenceStopMs: computed(() =>
    resolveComposerSpeechSilenceStopMs(Boolean(props.autoSubmitOnSilence))
  ),
  silenceStartsAfterSpeech: computed(() =>
    voiceShortcutSilenceStartsAfterFirstResult(Boolean(props.autoSubmitOnSilence))
  ),
  getInsertOffset: () => {
    if (pendingSpeechInsertOffset !== null) {
      const offset = pendingSpeechInsertOffset
      pendingSpeechInsertOffset = null
      return offset
    }
    const el = editorRef.value
    if (!el) {
      return model.value.length
    }
    return getClueEditorPlainCaretOffset(el) ?? model.value.length
  }
})

/** 语音快捷键 fallback：静默停且有终稿 → 自动提交（与点发送同路径）。 */
watch(
  () => speech.lastStopReason.value,
  reason => {
    if (!props.autoSubmitOnSilence || reason !== 'silence') {
      return
    }
    if (!model.value.trim()) {
      return
    }
    // 先关会话，挡住 recognition.stop() 迟到 onresult 把已清空的 clue 回填
    speech.endSessionForSend()
    emit('send')
  }
)

const isListening = computed(() => speech.status.value === 'listening')
/** 波形复用听写会话麦流，禁止二次占麦 */
const voiceMeter = useVoiceInputMeter(isListening, speech.micStream)

const voiceButtonLabel = computed(() => {
  if (!speech.supported) {
    return props.voiceUnavailableLabel
  }
  return isListening.value ? props.voiceStopLabel : props.voiceStartLabel
})

/** 听写中只读预览：已进 model 的转写；空时 UI 一行占位「正在听…」。 */
const dictationPreviewText = computed(() => {
  const live = model.value.trim()
  return live.length > 0 ? model.value : ''
})

/**
 * 听写壳三态：empty / transcribing / complete 共用「转写行 + 底栏」两行几何（对齐输入态）。
 * 盒内只换转写文案；多行才长高（上限 3）。完成 = 有文案且电平回氛围。
 */
const voicePhase = computed<'empty' | 'transcribing' | 'complete'>(() => {
  if (!dictationPreviewText.value) {
    return 'empty'
  }
  return voiceMeter.ambientOnly.value ? 'complete' : 'transcribing'
})

const showMicPermissionStrip = computed(
  () => speech.supported && speech.status.value === 'requesting_permission'
)

const voiceTitle = computed(() => {
  if (!speech.supported) {
    return props.voiceUnavailableLabel
  }
  const errorKey = speech.lastErrorKey.value
  if (errorKey) {
    return t(errorKey)
  }
  return voiceButtonLabel.value
})

/** 柱高：与底栏按钮同量级（28px）；氛围态交给 CSS keyframes。 */
const METER_BAR_MAX_PX = 28
const meterBarStyles = computed(() => {
  if (voiceMeter.ambientOnly.value) {
    return voiceMeter.barLevels.value.map((_, index) => ({
      '--meter-bar-i': String(index)
    }))
  }
  const minPx = 5
  return voiceMeter.barLevels.value.map(ratio => {
    const h = minPx + ratio * (METER_BAR_MAX_PX - minPx)
    return {
      transform: `scaleY(${Math.max(0.01, h / METER_BAR_MAX_PX)})`
    }
  })
})

/** 与 CSS `.recall-input` 单行行高对齐；多行由 scrollHeight 撑开，空态固定单行。 */
const INPUT_MIN_HEIGHT_PX = 22
const INPUT_MAX_HEIGHT_PX = 160

/**
 * 随内容长高（仅 JS，不用 field-sizing）。
 * Edge Side Panel 窄栏下 field-sizing:content 会按长 placeholder 撑高，
 * 首字输入后回落并触发 focus scroll，整页下移、底栏贴边裁切；Chrome 宽栏不易复现。
 * 空态固定单行；有字再按 scrollHeight 长高。长高后钉死文档滚动，防止 Edge 滚视口。
 * 键入路径经 rAF 合并，避免每键同步读 layout 触发全量回流。
 */
function pinDocumentScroll(): void {
  if (typeof window === 'undefined') {
    return
  }
  if (window.scrollY !== 0 || document.documentElement.scrollTop !== 0) {
    window.scrollTo(0, 0)
  }
  if (document.body.scrollTop !== 0) {
    document.body.scrollTop = 0
  }
}

function isEditorEmpty(): boolean {
  const el = editorRef.value
  if (!el) {
    return true
  }
  return serializeClueEditorPlain(el).trim().length === 0
}

function updateEmptyAttr(): void {
  const el = editorRef.value
  if (!el) {
    return
  }
  if (isEditorEmpty()) {
    el.setAttribute('data-empty', 'true')
  } else {
    el.removeAttribute('data-empty')
  }
}

/** 上一帧已应用高度；同高跳过写与 pin，减回流。 */
let lastAppliedInputHeightPx: number | null = null
let resizeInputRafId = 0

function resizeInputNow(): void {
  const el = editorRef.value
  if (!el) {
    return
  }
  if (isEditorEmpty()) {
    if (lastAppliedInputHeightPx !== INPUT_MIN_HEIGHT_PX) {
      el.style.height = `${INPUT_MIN_HEIGHT_PX}px`
      lastAppliedInputHeightPx = INPUT_MIN_HEIGHT_PX
    }
    updateEmptyAttr()
    pinDocumentScroll()
    return
  }
  el.style.height = 'auto'
  const next = Math.min(Math.max(el.scrollHeight, INPUT_MIN_HEIGHT_PX), INPUT_MAX_HEIGHT_PX)
  if (lastAppliedInputHeightPx !== next) {
    el.style.height = `${next}px`
    lastAppliedInputHeightPx = next
  } else {
    el.style.height = `${next}px`
  }
  updateEmptyAttr()
  pinDocumentScroll()
}

/** 合并同帧多次键入的 layout 读写；立即路径（粘贴 / 外部写入）仍直调 resizeInputNow。 */
function resizeInput(): void {
  if (typeof requestAnimationFrame !== 'function') {
    resizeInputNow()
    return
  }
  if (resizeInputRafId !== 0) {
    return
  }
  resizeInputRafId = requestAnimationFrame(() => {
    resizeInputRafId = 0
    resizeInputNow()
  })
}

/**
 * DOM → model。
 * @param formatUrls 是否扫描收 URL 芯片。键入 / IME **禁止**；仅 blur / 发送 / 粘贴路径为 true。
 */
function syncModelFromEditor(options?: { chipTrailing?: boolean; formatUrls?: boolean }): void {
  const el = editorRef.value
  if (!el || syncingFromModel) {
    return
  }
  const caret = getClueEditorPlainCaretOffset(el)
  let plain = enforceClueLengthCap(el)
  const chipTrailing = options?.chipTrailing === true
  const formatUrls = options?.formatUrls === true
  // 手动键入保持纯文本；不在 @input 路径做 URL→芯片
  if (!isComposing && formatUrls) {
    const rebuilt = maybeRebuildClueEditorChips(el, plain, { chipTrailing })
    if (rebuilt) {
      plain = enforceClueLengthCap(el)
      if (caret !== null) {
        setClueEditorPlainCaretOffset(el, Math.min(caret, plain.length))
      }
      scheduleEnrichUrlChipTitles()
    }
  }
  if (plain !== model.value) {
    model.value = plain
  }
  resizeInput()
}

/**
 * 外部 clue 写入编辑器（听写 / prefill / 取消还原）。
 * @param caret 重建后光标；听写结束用转写段末偏移，勿一律 `'end'`（否则会跳过光标后原文）。
 */
function applyModelToEditor(
  plain: string,
  chipTrailing: boolean,
  options?: { caret?: 'end' | 'start' | number }
): void {
  const el = editorRef.value
  if (!el) {
    return
  }
  const clamped = clampRecallClueText(plain)
  if (clamped.truncated) {
    notifyClueTooLong()
    if (clamped.text !== model.value) {
      model.value = clamped.text
    }
  }
  const nextPlain = clamped.text
  syncingFromModel = true
  try {
    setClueEditorFromPlainText(el, nextPlain, { chipTrailing })
    updateEmptyAttr()
    const caretMode = options?.caret ?? 'end'
    if (caretMode === 'end') {
      setClueEditorPlainCaretOffset(el, nextPlain.length)
    } else if (caretMode === 'start') {
      setClueEditorPlainCaretOffset(el, 0)
    } else {
      setClueEditorPlainCaretOffset(el, Math.min(caretMode, nextPlain.length))
    }
  } finally {
    syncingFromModel = false
  }
  resizeInput()
  scheduleEnrichUrlChipTitles()
}

/** focus 后再钉光标（部分浏览器 focus contenteditable 会甩到开头）。 */
function focusWithCaretAt(offset: number): void {
  const el = editorRef.value
  focus()
  if (!el) {
    return
  }
  setClueEditorPlainCaretOffset(el, offset)
}

function handleKeydown(event: KeyboardEvent): void {
  if (props.disabled) {
    return
  }
  // Enter 发送；Shift+Enter 换行；IME 组字中不拦截（避免拼音选词误发）
  if (event.key === 'Enter' && !event.shiftKey) {
    if (event.isComposing || isComposing) {
      return
    }
    event.preventDefault()
    // 听写中 model 已是终稿；编辑器仍是点麦前快照，禁止 sync 回写清空
    if (speech.status.value === 'listening') {
      speech.endSessionForSend()
      emit('send')
      return
    }
    // 发送前收文末 URL 芯片（手打完整 URL 的收口）
    syncModelFromEditor({ chipTrailing: true, formatUrls: true })
    emit('send')
    return
  }
}

function handleBeforeInput(event: InputEvent): void {
  if (props.disabled) {
    event.preventDefault()
    return
  }
  const el = editorRef.value
  if (!el) {
    return
  }
  const insertType =
    event.inputType === 'insertText' ||
    event.inputType === 'insertCompositionText' ||
    event.inputType === 'insertFromPaste' ||
    event.inputType === 'insertParagraph' ||
    event.inputType === 'insertLineBreak'
  // 粘贴由 @paste 统一处理（含截断）；此处跳过以免双插
  if (event.inputType === 'insertFromPaste') {
    return
  }

  const data =
    event.data ??
    (event.inputType === 'insertParagraph' || event.inputType === 'insertLineBreak' ? '\n' : '')

  // 选区落在 ce=false 芯片内时，浏览器仍可能把字打进芯片 → 改插到芯片后
  const insideChip = findClueUrlChipContainingSelection(el)
  if (insideChip) {
    if (!insertType) {
      return
    }
    event.preventDefault()
    const slot = ensureZwspAfterClueUrlChip(insideChip)
    const selection = window.getSelection()
    if (selection) {
      const range = document.createRange()
      range.setStart(slot, Math.min(1, slot.data.length))
      range.collapse(true)
      selection.removeAllRanges()
      selection.addRange(range)
    }
    if (!data) {
      return
    }
    insertPlainTextWithinClueLimit(el, data)
    const next = serializeClueEditorPlain(el)
    if (next !== model.value) {
      model.value = next
    }
    resizeInput()
    return
  }

  // 普通键入：超限物理拦截（截断可写入部分）
  if (!insertType || !data) {
    return
  }
  const plainLen = serializeClueEditorPlain(el).length
  const selected = approxSelectedPlainLength(el)
  const room = remainingRecallClueInsertCapacity(plainLen, selected)
  if (data.length <= room) {
    return
  }
  event.preventDefault()
  if (room > 0) {
    insertPlainTextWithinClueLimit(el, data)
    const next = serializeClueEditorPlain(el)
    if (next !== model.value) {
      model.value = next
    }
    resizeInput()
  } else {
    notifyClueTooLong()
  }
}

function handleInput(): void {
  if (syncingFromModel) {
    return
  }
  const el = editorRef.value
  if (el) {
    ensureClueEditorCaretSlots(el)
  }
  // 键入：只同步纯文本 model，不做 URL→芯片
  syncModelFromEditor()
}

function handleCompositionStart(): void {
  isComposing = true
}

function handleCompositionEnd(): void {
  isComposing = false
  syncModelFromEditor()
}

function handlePaste(event: ClipboardEvent): void {
  event.preventDefault()
  if (props.disabled) {
    return
  }
  const el = editorRef.value
  if (!el) {
    return
  }
  const piece = event.clipboardData?.getData('text/plain') ?? ''
  if (!piece) {
    return
  }
  const caretBefore = getClueEditorPlainCaretOffset(el)
  const insertedLen = insertPlainTextWithinClueLimit(el, piece)
  if (insertedLen === 0) {
    return
  }
  let plain = serializeClueEditorPlain(el)
  maybeRebuildClueEditorChips(el, plain, { chipTrailing: true })
  plain = enforceClueLengthCap(el)
  if (plain !== model.value) {
    model.value = plain
  }
  if (caretBefore !== null) {
    setClueEditorPlainCaretOffset(el, Math.min(caretBefore + insertedLen, plain.length))
  }
  resizeInput()
  scheduleEnrichUrlChipTitles()
}

function handleBlur(): void {
  // 失焦收文末完整 URL（粘贴为主；手打打完失焦也可成芯片）
  syncModelFromEditor({ chipTrailing: true, formatUrls: true })
}

/** 点在 URL 芯片上：避免 contenteditable 抢 caret；返回芯片根。 */
function chipFromEventTarget(target: EventTarget | null): Element | null {
  if (!(target instanceof Element) || !editorRef.value) {
    return null
  }
  const chip = target.closest(`[${CLUE_URL_CHIP_ATTR}]`)
  if (!chip || !editorRef.value.contains(chip)) {
    return null
  }
  return chip
}

/**
 * mousedown 先拦住：否则 Chrome contenteditable 会先改选区，click 像「没点开」。
 */
function handleEditorMouseDown(event: MouseEvent): void {
  const chip = chipFromEventTarget(event.target)
  if (!chip) {
    return
  }
  event.preventDefault()
}

function handleEditorClick(event: MouseEvent): void {
  const chip = chipFromEventTarget(event.target)
  if (!chip) {
    return
  }
  event.preventDefault()
  event.stopPropagation()
  const href = normalizeClueUrl(chip.getAttribute(CLUE_URL_CHIP_ATTR) ?? '')
  if (!href) {
    return
  }
  // 芯片像超链接：默认新开前台标签（活动标签已是同 URL 时 currentTab 无感）
  // Shift+点击 → 当前活动标签（对齐结果卡默认）
  const disposition =
    event.shiftKey && !event.metaKey && !event.ctrlKey ? 'currentTab' : 'newForegroundTab'
  void navigateActiveTab({
    url: href,
    disposition
  }).catch(() => {
    // 忽略：导航失败不打断输入
  })
}

/**
 * 听写中编辑器隐藏：Esc / Enter 挂在 window（焦点在听写面）。
 * Enter 发送当前转写；IME 组字中不拦截。
 */
function handleListeningKeydown(event: KeyboardEvent): void {
  if (!isListening.value || props.disabled) {
    return
  }
  if (event.key === 'Escape') {
    event.preventDefault()
    speech.cancelListening()
    emit('voice-auto-flags-clear')
    return
  }
  if (event.key !== 'Enter' || event.shiftKey) {
    return
  }
  if (event.isComposing || isComposing) {
    return
  }
  event.preventDefault()
  // 听写中 model 已是终稿；禁止 sync 回写清空
  speech.endSessionForSend()
  emit('send')
}

function focus(): void {
  const el = editorRef.value
  if (!el) {
    return
  }
  try {
    el.focus({ preventScroll: true })
  } catch {
    el.focus()
  }
  pinDocumentScroll()
}

/**
 * 点麦前 mousedown：禁止按钮抢焦（保住 contenteditable 选区），并快照插入偏移。
 * 停止听写时不必快照。
 */
function handleVoiceMouseDown(event: MouseEvent): void {
  if (props.disabled) {
    return
  }
  // 避免 mic 按钮拿到 focus → 编辑器选区丢失
  event.preventDefault()
  if (!isListening.value) {
    captureSpeechInsertOffsetFromEditor()
  }
}

function handleVoiceClick(): void {
  if (!speech.supported || props.disabled) {
    return
  }
  speech.toggleListening()
}

function handleCancelVoice(): void {
  if (props.disabled) {
    return
  }
  speech.cancelListening()
  emit('voice-auto-flags-clear')
}

function handleSendClick(): void {
  if (props.disabled || !model.value.trim()) {
    return
  }
  if (speech.status.value === 'listening') {
    // 关闭前 model 仍是发送文案；abort 防 stop 迟到回填。
    // 听写中编辑器未跟 model 同步，切勿 syncModelFromEditor（会用空 DOM 盖掉 clue）。
    speech.endSessionForSend()
    emit('send')
    return
  }
  syncModelFromEditor({ chipTrailing: true })
  emit('send')
}

watch(model, async (next, prev) => {
  // 听写中编辑器隐藏，结束时再一次性重建（避免 interim 把 caret 钉到全文末）
  if (isListening.value) {
    return
  }
  const el = editorRef.value
  if (!el) {
    return
  }
  const current = serializeClueEditorPlain(el)
  // 外部写入（prefill / 取消还原 / 清空）才重建；用户键入已由 input 同步
  if (next === current) {
    await nextTick()
    resizeInput()
    return
  }
  if (next === prev) {
    return
  }
  applyModelToEditor(next, true, { caret: 'end' })
  await nextTick()
  resizeInput()
})

watch(
  () => props.disabled,
  disabled => {
    const el = editorRef.value
    if (!el) {
      return
    }
    el.contentEditable = disabled ? 'false' : 'true'
  }
)

/**
 * 语音快捷键一次性标志：听写退出 finally 清零（单一入口 emit）。
 * 保留标志仅当：自动提交路径（静默/发送关会话）且仍有文案 → 交 SidePanel Recall finally / 开页消费。
 */
watch(
  () => speech.status.value,
  (status, prev) => {
    if (status === 'requesting_permission') {
      emit('voice-auto-flags-clear')
      return
    }
    if (prev !== 'listening' || status !== 'idle') {
      return
    }
    const reason = speech.lastStopReason.value
    const keepForAutoSubmit =
      Boolean(props.autoSubmitOnSilence) &&
      Boolean(model.value.trim()) &&
      (reason === 'silence' || reason === 'submit')
    if (keepForAutoSubmit) {
      return
    }
    emit('voice-auto-flags-clear')
  }
)

watch(
  () => props.prominent,
  async () => {
    await nextTick()
    resizeInput()
  }
)

watch(
  () => props.placeholder,
  () => {
    const el = editorRef.value
    if (!el) {
      return
    }
    el.setAttribute('data-placeholder', props.placeholder)
  }
)

watch(isListening, async (listening, wasListening) => {
  if (listening) {
    window.addEventListener('keydown', handleListeningKeydown)
    await nextTick()
    // 编辑器隐藏后把焦点移到听写面，禁止落 body
    listeningSurfaceRef.value?.focus()
    return
  }
  window.removeEventListener('keydown', handleListeningKeydown)
  // 听写面即将 aria-hidden：同步移焦离开，禁止 hidden 子树滞留焦点
  releaseFocusFromSubtree(listeningSurfaceRef.value, editorRef.value)
  // 静默超时停：轻提示一次（手动停 / 取消不提示）
  if (
    shouldToastSpeechSilenceStop(
      Boolean(wasListening),
      speech.lastStopReason.value,
      Boolean(props.autoSubmitOnSilence)
    )
  ) {
    toast.info(t('sidepanel_voice_silence_stopped'))
  }
  await nextTick()
  // 听写结束：光标钉在转写段末尾（其后仍是点麦时的原文，如 URL 芯片）
  const caretOffset = speech.caretAfterInsert.value
  const caret = caretOffset !== null ? caretOffset : 'end'
  applyModelToEditor(model.value, true, { caret })
  resizeInput()
  await nextTick()
  const plainLen = model.value.length
  focusWithCaretAt(caretOffset !== null ? Math.min(caretOffset, plainLen) : plainLen)
  // 听写面卸载后若仍落 body，再抢一次编辑器焦点
  if (
    document.activeElement === document.body ||
    document.activeElement === document.documentElement
  ) {
    focusWithCaretAt(caretOffset !== null ? Math.min(caretOffset, plainLen) : plainLen)
  }
})

onMounted(() => {
  const el = editorRef.value
  if (el) {
    el.setAttribute('data-placeholder', props.placeholder)
    el.contentEditable = props.disabled ? 'false' : 'true'
    applyModelToEditor(model.value, true)
  }
  resizeInput()
})

onUnmounted(() => {
  window.removeEventListener('keydown', handleListeningKeydown)
  if (resizeInputRafId !== 0) {
    cancelAnimationFrame(resizeInputRafId)
    resizeInputRafId = 0
  }
})

/**
 * 供语音快捷键面板 fallback：外部触发开始听写。
 * @returns true = 已进入 listening；false = 不支持 / 忙 / disabled（调用方须清自动标志）
 */
function startVoiceDictation(): boolean {
  if (!speech.supported || props.disabled || speech.status.value === 'listening') {
    return false
  }
  speech.toggleListening()
  // toggle 后读当前态（勿依赖 listening 窄化：守卫已排除 listening）
  const status = speech.status.value
  return status !== 'idle'
}

defineExpose({ focus, startVoiceDictation })
</script>

<template>
  <div class="recall-form" :class="{ 'recall-form--prominent': prominent }">
    <div v-if="showMicPermissionStrip" class="recall-voice-permission" role="status">
      <p class="recall-voice-permission__text">{{ t('sidepanel_voice_permission_hint') }}</p>
      <div class="recall-voice-permission__actions">
        <button
          type="button"
          class="recall-voice-permission__allow"
          :disabled="props.disabled || speech.permissionBusy.value"
          @click="speech.allowMicrophoneFromPanel()"
        >
          {{
            speech.permissionBusy.value
              ? t('sidepanel_voice_permission_busy')
              : t('sidepanel_voice_permission_allow')
          }}
        </button>
        <button
          type="button"
          class="recall-voice-permission__dismiss"
          :aria-label="t('sidepanel_voice_permission_dismiss')"
          :disabled="speech.permissionBusy.value"
          @click="speech.dismissPermissionPrompt()"
        >
          <AppIcon name="close" size="16px" />
        </button>
      </div>
    </div>
    <div class="recall-composer-shell" :class="{ 'recall-composer-shell--listening': isListening }">
      <!-- 编辑器 / 听写面均 v-show 常驻：态切换同帧显隐，禁 v-if 卸挂致壳高坍缩 CLS -->
      <div v-show="!isListening" class="recall-composer-main">
        <div
          ref="editorRef"
          class="recall-input"
          role="textbox"
          aria-multiline="true"
          :aria-label="props.ariaLabel"
          :aria-disabled="props.disabled ? 'true' : undefined"
          data-empty="true"
          spellcheck="true"
          @keydown="handleKeydown"
          @beforeinput="handleBeforeInput"
          @input="handleInput"
          @paste="handlePaste"
          @compositionstart="handleCompositionStart"
          @compositionend="handleCompositionEnd"
          @blur="handleBlur"
          @focus="pinDocumentScroll"
          @mousedown="handleEditorMouseDown"
          @click.stop="handleEditorClick"
        />
      </div>

      <div
        v-show="isListening"
        ref="listeningSurfaceRef"
        class="recall-voice-listening"
        role="status"
        tabindex="-1"
        :data-voice-phase="voicePhase"
        :aria-label="t('sidepanel_voice_listening')"
        :aria-hidden="isListening ? undefined : 'true'"
      >
        <p class="recall-voice-transcript" :data-empty="dictationPreviewText ? 'false' : 'true'">
          <span v-if="!dictationPreviewText" class="recall-voice-transcript__placeholder">{{
            t('sidepanel_voice_listening')
          }}</span>
          <template v-else>{{ dictationPreviewText }}</template>
        </p>
        <!-- 波形始终在底栏中列，与关闭/停止/发送同排；不独立占行 -->
        <div
          class="recall-voice-meter"
          :class="{ 'recall-voice-meter--ambient': voiceMeter.ambientOnly.value }"
          role="presentation"
          aria-hidden="true"
        >
          <span
            v-for="(style, index) in meterBarStyles"
            :key="index"
            class="recall-voice-meter__bar"
            :style="style"
          />
        </div>
        <AppIconButton
          class="recall-voice-action recall-voice-cancel"
          :aria-label="t('sidepanel_voice_cancel')"
          :title="t('sidepanel_voice_cancel')"
          :disabled="props.disabled"
          @click="handleCancelVoice"
        >
          <AppIcon name="close" size="18px" />
        </AppIconButton>
        <div class="recall-voice-actions__end">
          <AppIconButton
            class="recall-voice-action recall-voice-button"
            :aria-label="voiceButtonLabel"
            :title="voiceTitle"
            :aria-pressed="true"
            :disabled="props.disabled || !speech.supported"
            @mousedown="handleVoiceMouseDown"
            @click="handleVoiceClick"
          >
            <span class="recall-voice-stop-glyph" aria-hidden="true" />
          </AppIconButton>
          <button
            type="button"
            class="recall-send-button recall-voice-action"
            :aria-label="props.sendLabel"
            :title="props.sendLabel"
            :disabled="props.disabled || !model.trim()"
            @click="handleSendClick"
          >
            <AppIcon name="arrow_upward" size="18px" />
          </button>
        </div>
      </div>

      <div v-show="!isListening" class="recall-composer-toolbar">
        <slot name="leading" />
        <div class="recall-composer-toolbar__end">
          <button
            type="button"
            class="recall-voice-button"
            :aria-label="voiceButtonLabel"
            :title="voiceTitle"
            :aria-pressed="speech.supported ? false : undefined"
            :disabled="props.disabled || !speech.supported"
            @mousedown="handleVoiceMouseDown"
            @click="handleVoiceClick"
          >
            <AppIcon name="mic" size="18px" />
          </button>
          <button
            type="button"
            class="recall-send-button"
            :aria-label="props.sendLabel"
            :title="props.sendLabel"
            :disabled="props.disabled || !model.trim()"
            @click="handleSendClick"
          >
            <AppIcon name="arrow_upward" size="18px" />
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.recall-form {
  flex-shrink: 0;
  margin-top: var(--space-xs);
  padding-top: var(--space-2xs);
}

.recall-form--prominent {
  margin-top: 0;
  padding-top: 0;
}

.recall-voice-permission {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: var(--space-2xs) var(--space-xs);
  margin: 0 0 var(--space-2xs);
  padding: var(--space-2xs) var(--space-xs);
  border: 1px solid color-mix(in srgb, var(--accent) 28%, var(--border));
  border-radius: var(--radius);
  background: color-mix(in srgb, var(--accent) 8%, var(--surface-card));
}

.recall-voice-permission__text {
  flex: 1 1 10rem;
  margin: 0;
  font-size: var(--text-caption);
  line-height: var(--leading-snug);
  color: var(--on-surface);
}

.recall-voice-permission__actions {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  gap: var(--space-2xs);
}

.recall-voice-permission__allow {
  margin: 0;
  padding: var(--space-2xs) var(--space-xs);
  border: 0;
  border-radius: var(--radius-full);
  font-family: inherit;
  font-size: var(--text-caption);
  font-weight: var(--font-weight-semibold);
  color: var(--on-accent);
  background: var(--accent);
  cursor: pointer;
}

.recall-voice-permission__allow:hover:not(:disabled) {
  background: color-mix(in srgb, var(--accent) 88%, var(--on-surface) 12%);
}

.recall-voice-permission__allow:active:not(:disabled) {
  background: color-mix(in srgb, var(--accent-hover) 88%, var(--on-surface));
}

.recall-voice-permission__allow:disabled {
  filter: var(--disabled-filter);
  cursor: default;
}

.recall-voice-permission__allow:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.recall-voice-permission__dismiss {
  display: inline-flex;
  justify-content: center;
  align-items: center;
  width: 28px;
  height: 28px;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: var(--radius);
  color: var(--accent);
  background: transparent;
  cursor: pointer;
}

.recall-voice-permission__dismiss:hover:not(:disabled) {
  color: var(--accent-hover);
  background: color-mix(
    in srgb,
    var(--on-surface) calc(var(--state-hover-opacity) * 100%),
    transparent
  );
}

.recall-voice-permission__dismiss:active:not(:disabled) {
  color: var(--accent-hover);
  background: color-mix(
    in srgb,
    var(--on-surface) calc(var(--state-pressed-opacity) * 100%),
    transparent
  );
}

.recall-voice-permission__dismiss:disabled {
  filter: var(--disabled-filter);
  cursor: default;
}

.recall-voice-permission__dismiss:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.recall-composer-shell {
  /*
   * 空态 / 单行输入 / 听写空态同骨架高（pad + 22 行 + gap + 36 底栏）。
   * 禁 min-height:0：听写显隐或 resize 瞬时不得坍壳，避免 float-dock 顶缘跳。
   */
  --recall-composer-chrome-min: calc(
    var(--space-sm) + var(--space-xs) + 22px + var(--space-2xs) + 36px
  );

  /* 页上下文 dialog 全宽贴壳顶缘 */
  anchor-name: --recall-composer-shell;
  position: relative;
  display: flex;
  flex-direction: column;
  gap: var(--space-2xs);
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  min-height: var(--recall-composer-chrome-min);
  max-height: calc(160px + 36px + var(--space-2xs) + 2 * var(--space-sm));
  padding: var(--space-sm) var(--space-sm) var(--space-xs);
  border: 1px solid color-mix(in srgb, var(--border) 85%, var(--surface-ink));
  border-radius: var(--radius-xl);

  /* 毛玻璃放 ::before：backdrop-filter 会为 fixed 子孙建 containing block，困住设置遮罩 */
  background: transparent;
  box-shadow: none;

  /* 可见：壳内 leading 的悬浮设置面板可向上溢出 */
  overflow: visible;
}

.recall-composer-shell::before {
  position: absolute;
  inset: 0;
  z-index: var(--z-base);
  border-radius: inherit;
  background: color-mix(in srgb, var(--surface-card) 62%, transparent);
  box-shadow: none;
  backdrop-filter: blur(18px) saturate(1.15);
  pointer-events: none;
  content: '';
}

.recall-composer-shell > * {
  position: relative;
  z-index: calc(var(--z-base) + 1);
}

/* 听写：单层描边 + token 柔阴影（禁 inset 双层） */
.recall-composer-shell--listening {
  max-height: none;
  border-color: color-mix(in srgb, var(--accent) 36%, var(--border));
  box-shadow: var(--shadow-card-sm);
}

.recall-form--prominent .recall-composer-shell {
  box-shadow: none;
}

.recall-form--prominent .recall-composer-shell--listening {
  box-shadow: var(--shadow-card-sm);
}

/* focus：只加浓边框一层，禁止 outline 环叠成双圈 */
.recall-composer-shell:focus-within {
  border-color: color-mix(in srgb, var(--accent) 45%, var(--border));
  outline: none;
  box-shadow: none;
}

.recall-composer-shell--listening:focus-within {
  border-color: color-mix(in srgb, var(--accent) 52%, var(--border));
  outline: none;
  box-shadow: var(--shadow-card-sm);
}

.recall-composer-main {
  display: flex;
  flex: 1 1 auto;
  align-items: stretch;
  min-width: 0;
  min-height: 22px;
}

.recall-composer-toolbar {
  display: flex;
  flex-shrink: 0;
  justify-content: space-between;
  align-items: center;
  gap: var(--space-2xs);
  min-width: 0;
  min-height: 36px;
}

.recall-composer-toolbar__end {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  gap: var(--space-3xs);
  margin-left: auto;
}

.recall-input {
  flex: 1 1 auto;
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  height: 22px;
  min-height: 22px;
  max-height: 160px;
  margin: 0;
  padding: 0;
  border: 0;
  outline: none;
  font-family: inherit;
  font-size: var(--text-body);
  line-height: var(--leading-relaxed);
  white-space: pre-wrap;
  color: inherit;
  background: transparent;
  overflow: hidden auto;
  overscroll-behavior: contain;
  overflow-anchor: none;
  overflow-wrap: anywhere;
  caret-color: var(--on-surface);
}

.recall-input:focus {
  outline: none;
}

.recall-input[data-empty='true']::before {
  height: 0;
  color: var(--on-surface-muted);
  pointer-events: none;
  content: attr(data-placeholder);
  float: left;
}

.recall-input[aria-disabled='true'] {
  filter: var(--disabled-filter);
  cursor: default;
}

/*
 * 听写壳几何（对齐输入态，三态同骨架）：
 * 行1 转写：单行 22（= .recall-input）；多行才长高，上限 3×22；空态「正在听…」占同行
 * 行2 底栏：关闭 | 波形居中 | 停/发；高 36；波形柱 28（按钮量级）；gap = shell --space-2xs
 * 禁止波形独立占行（曾致空态 ~150 vs 输入 ~90 跳位）
 */
.recall-voice-listening {
  --voice-transcript-line: 22px;
  --voice-transcript-max-h: calc(var(--voice-transcript-line) * 3);
  --voice-action-h: 36px;
  --voice-meter-bar-h: 28px;
  --app-icon-button-size: 36px;

  display: grid;
  flex: 1 1 auto;
  gap: var(--space-2xs) var(--space-2xs);
  grid-template-columns: auto 1fr auto;
  grid-template-rows: auto var(--voice-action-h);
  grid-template-areas:
    'transcript transcript transcript'
    'cancel meter end';
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  outline: none;
}

.recall-voice-transcript {
  grid-area: transcript;
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  height: auto;
  min-height: var(--voice-transcript-line);
  max-height: var(--voice-transcript-max-h);
  margin: 0;
  font-size: var(--text-body);
  line-height: var(--voice-transcript-line);
  white-space: pre-wrap;
  color: var(--on-surface);
  overflow: hidden auto;
  overscroll-behavior: contain;
  overflow-wrap: anywhere;
}

.recall-voice-transcript__placeholder {
  color: var(--on-surface-muted);
}

.recall-voice-meter {
  display: flex;
  justify-content: center;
  align-items: center;
  place-self: center center;
  gap: var(--space-2xs);
  grid-area: meter;
  box-sizing: border-box;
  width: auto;
  min-width: 56px;
  height: var(--voice-action-h);
  pointer-events: none;
}

.recall-voice-meter__bar {
  display: block;
  flex: 0 0 auto;
  width: 3px;
  height: var(--voice-meter-bar-h);
  min-height: 5px;
  border-radius: var(--radius-full);
  background: var(--voice-meter-bar);
  transform-origin: center bottom;
  transition: transform var(--motion-duration-fast) var(--motion-easing-linear);
}

.recall-voice-cancel {
  place-self: center start;
  grid-area: cancel;
}

.recall-voice-actions__end {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  place-self: center end;
  gap: var(--space-3xs);
  grid-area: end;
}

.recall-voice-action {
  flex-shrink: 0;
  width: var(--voice-action-h);
  height: var(--voice-action-h);
}

/* 待机假波形：CSS 错峰；真实麦电平关掉 ambient 类后走 JS scaleY */
@keyframes recall-voice-meter-ambient {
  0%,
  100% {
    transform: scaleY(0.22);
  }

  50% {
    transform: scaleY(0.62);
  }
}

.recall-voice-meter--ambient {
  /* 电平柱错峰私有档（约 90ms；勿升全局） */
  --recall-meter-bar-stagger: 90ms;
}

.recall-voice-meter--ambient .recall-voice-meter__bar {
  transition: none;
  animation: recall-voice-meter-ambient var(--motion-duration-pulse) var(--motion-easing-symmetric)
    infinite;
  animation-delay: calc(var(--meter-bar-i, 0) * var(--recall-meter-bar-stagger));
}

@media (prefers-reduced-motion: reduce) {
  .recall-voice-meter__bar {
    opacity: 0.7;
    transform: scaleY(0.36) !important;
    transition: none;
  }

  .recall-voice-meter--ambient .recall-voice-meter__bar {
    animation: none;
  }
}

.recall-voice-button {
  display: inline-flex;
  flex-shrink: 0;
  justify-content: center;
  align-items: center;
  width: 36px;
  height: 36px;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: var(--radius);

  /* 麦克风 icon 吃 accent，随强调色预设切换 */
  color: var(--accent);
  background: transparent;
  cursor: pointer;
  transition:
    background-color var(--motion-duration-short) var(--motion-easing-emphasized),
    color var(--motion-duration-short) var(--motion-easing-emphasized);
}

.recall-voice-button:hover:not(:disabled) {
  color: var(--accent-hover);
  background: color-mix(
    in srgb,
    var(--accent) calc(var(--state-hover-opacity) * 100%),
    transparent
  );
}

.recall-voice-button:active:not(:disabled) {
  color: var(--accent-hover);
  background: color-mix(
    in srgb,
    var(--accent) calc(var(--state-pressed-opacity) * 100%),
    transparent
  );
}

.recall-voice-stop-glyph {
  display: block;
  width: 10px;
  height: 10px;
  border-radius: var(--radius-2xs);
  background: currentColor;
}

/* disabled 置末：保留 accent 色相 + 蒙版滤镜（批 V5.1 · 取代中性灰） */
.recall-voice-button:disabled {
  filter: var(--disabled-filter);
  cursor: default;
}

.recall-voice-button:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.recall-send-button {
  display: inline-flex;
  flex-shrink: 0;
  justify-content: center;
  align-items: center;
  width: 36px;
  height: 36px;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: var(--radius);

  /* 发送：accent 底 + on-accent 前景，随强调色预设切换 */
  color: var(--on-accent);
  background: var(--accent);
  cursor: pointer;
  transition: background-color var(--motion-duration-short) var(--motion-easing-emphasized);
}

/* disabled 置末：保留 accent 底 + 蒙版滤镜（批 V5.1 · 取代中性灰） */
.recall-send-button:disabled {
  filter: var(--disabled-filter);
  cursor: default;
}

.recall-send-button:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.recall-send-button:hover:not(:disabled) {
  background: var(--accent-hover);
}

.recall-send-button:active:not(:disabled) {
  background: color-mix(in srgb, var(--accent-hover) 88%, var(--on-surface));
}

@media (prefers-reduced-motion: reduce) {
  .recall-voice-button,
  .recall-send-button {
    transition: none;
  }
}
</style>

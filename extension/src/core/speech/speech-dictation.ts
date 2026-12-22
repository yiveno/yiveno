/**
 * Composer 语音转写（dictation）纯函数：语言、转写拼接、结果归并、快捷键静默策略。
 * 不碰 Chrome / DOM；浏览器 SpeechRecognition 接线在 infrastructure / pages。
 */

import type { UiLocaleId } from '@/core/i18n/ui-locale'

/**
 * 语音转写会话状态（UI）。
 * - idle：未听
 * - listening：正在听
 * - requesting_permission：壳内轻条引导授权（页内 getUserMedia / 站点设置）
 */
export type SpeechDictationStatus =
  | 'idle' // 未听
  | 'listening' // 正在听
  | 'requesting_permission' // 壳内轻条引导授权

/**
 * 手动点麦听写：无新转写自动停止的静默窗口。
 * 等同点停止：保留已写入文案；不 cancel。浏览器 `no-speech` 另计。
 */
export const SPEECH_DICTATION_SILENCE_STOP_MS = 12_000

/**
 * 语音快捷键「说完不管」：说完后无新转写的静默窗口（集中常量；非设置项）。
 * 仅在**已有转写活动**后起算；开麦等首句用 `VOICE_SHORTCUT_LEADING_TIMEOUT_MS`。
 */
export const VOICE_SHORTCUT_SILENCE_STOP_MS = 2_500

/**
 * 语音快捷键：开麦后等待首句的上限。
 * 超时且仍无转写 → no_speech；有转写后改走说完静默窗。
 */
export const VOICE_SHORTCUT_LEADING_TIMEOUT_MS = 8_000

/**
 * composer 静默窗口：快捷键自动提交路径用短窗，手动点麦用长窗。
 */
export function resolveComposerSpeechSilenceStopMs(autoSubmitOnSilence: boolean): number {
  return autoSubmitOnSilence ? VOICE_SHORTCUT_SILENCE_STOP_MS : SPEECH_DICTATION_SILENCE_STOP_MS
}

/**
 * 快捷键听写是否等首句后再开说完静默计时。
 * true = 开麦不立刻用短窗截断（防短句 / 未开口被误截）。
 */
export function voiceShortcutSilenceStartsAfterFirstResult(autoSubmitOnSilence: boolean): boolean {
  return autoSubmitOnSilence
}

/**
 * 静默收口取终稿：定稿优先；仅有 interim 时晋升，避免短句卡在 interim 被当成 no_speech。
 */
export function resolveSilenceStopTranscript(committed: string, interim: string): string {
  const finalText = committed.trim()
  if (finalText) {
    return finalText
  }
  return interim.trim()
}

/**
 * 语音快捷键会话占用态（SW 侧重入决策）。
 * - idle：可开听写
 * - listening：听写中；再按键 = 取消
 */
export type VoiceShortcutSessionPhase =
  | 'idle' // 空闲
  | 'listening' // 听写进行中

/**
 * 重入：听写中再按快捷键 → 取消；空闲 → 开听。
 */
export function resolveVoiceShortcutReentryAction(
  phase: VoiceShortcutSessionPhase
): 'start' | 'cancel' {
  return phase === 'listening' ? 'cancel' : 'start'
}

/**
 * 启动即时反馈：按下快捷键后应立刻进入 listening 反馈态（页内横幅 / 通知）。
 */
export function resolveVoiceShortcutStartupFeedbackPhase(
  action: 'start' | 'cancel'
): 'listening' | 'cancelled' {
  return action === 'cancel' ? 'cancelled' : 'listening'
}

/**
 * UI locale → SpeechRecognition `lang`（BCP 47）的**默认**映射。
 * `speechLocale` 与 `uiLocale` 为独立轴（见 `Yiveno-国际化-CN-NA.md` §5.2）：
 * 当前无独立设置，默认跟随 UI；禁止在存储/类型层把二者焊死为同一字段。
 * 产品 clue 质量仍以美式英语为主；zh_CN UI 默认中文识别，仍走同一 composer 路径。
 */
export function speechRecognitionLangForUiLocale(locale: UiLocaleId): string {
  return locale === 'zh_CN' ? 'zh-CN' : 'en-US'
}

/**
 * 把一段转写拼进已有 clue 文案。
 * 空底直接写入；有字时按需补空格，避免粘连。
 */
export function mergeSpeechTranscriptIntoClue(base: string, transcript: string): string {
  const trimmedTranscript = transcript.trim()
  if (!trimmedTranscript) {
    return base
  }
  const trimmedBase = base.replace(/\s+$/u, '')
  if (!trimmedBase) {
    return trimmedTranscript
  }
  const needsSpace = !/[\s([{]/u.test(trimmedBase.slice(-1))
  return needsSpace ? `${trimmedBase} ${trimmedTranscript}` : `${trimmedBase}${trimmedTranscript}`
}

/** 单次 SpeechRecognition `result` 事件里的一条结果。 */
export type SpeechRecognitionResultPiece = {
  transcript: string
  isFinal: boolean
}

/**
 * 从 result 列表归并：已定稿串 + 当前临时串（供 interim 预览）。
 * `committedPrefix` = 本轮听写开始时光标前原文 + 已定稿片段。
 */
export function composeSpeechDictationPreview(
  committedPrefix: string,
  pieces: readonly SpeechRecognitionResultPiece[]
): { nextCommittedPrefix: string; displayText: string; interimText: string; hasFinal: boolean } {
  let nextCommitted = committedPrefix
  let interim = ''
  let hasFinal = false
  for (const piece of pieces) {
    const text = piece.transcript.trim()
    if (!text) {
      continue
    }
    if (piece.isFinal) {
      hasFinal = true
      nextCommitted = mergeSpeechTranscriptIntoClue(nextCommitted, text)
    } else {
      interim = interim ? `${interim} ${text}` : text
    }
  }
  const displayText = interim
    ? mergeSpeechTranscriptIntoClue(nextCommitted, interim)
    : nextCommitted
  return {
    nextCommittedPrefix: nextCommitted,
    displayText,
    interimText: interim,
    hasFinal
  }
}

/**
 * 听写头（光标前+转写）与光标后原文拼接；边界无空白时补空格，避免粘连 URL。
 */
export function joinSpeechHeadAndCaretSuffix(head: string, caretSuffix: string): string {
  if (!caretSuffix) {
    return head
  }
  if (!head) {
    return caretSuffix
  }
  if (/\s$/u.test(head) || /^\s/u.test(caretSuffix)) {
    return `${head}${caretSuffix}`
  }
  return `${head} ${caretSuffix}`
}

/**
 * 听写插入光标处：前缀+转写 与 光标后原文（suffix）拼接。
 * `caretEnd` = 转写段末尾偏移（不含 suffix），供结束后钉光标。
 */
export function composeSpeechDictationWithCaretSuffix(
  committedPrefix: string,
  pieces: readonly SpeechRecognitionResultPiece[],
  caretSuffix: string
): {
  nextCommittedPrefix: string
  displayText: string
  caretEnd: number
  hasFinal: boolean
} {
  const merged = composeSpeechDictationPreview(committedPrefix, pieces)
  return {
    nextCommittedPrefix: merged.nextCommittedPrefix,
    displayText: joinSpeechHeadAndCaretSuffix(merged.displayText, caretSuffix),
    caretEnd: merged.displayText.length,
    hasFinal: merged.hasFinal
  }
}

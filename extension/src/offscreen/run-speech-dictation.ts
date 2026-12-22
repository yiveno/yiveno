/**
 * Offscreen 内跑一轮 Web Speech 听写。
 * 说完不管：等首句（leading）→ 说完静默窗 → 自动交终稿；interim 可晋升；支持重入取消。
 */

import {
  VOICE_SHORTCUT_LEADING_TIMEOUT_MS,
  VOICE_SHORTCUT_SILENCE_STOP_MS,
  composeSpeechDictationPreview,
  resolveSilenceStopTranscript
} from '@/core/speech/speech-dictation'
import type { OffscreenSpeechDictationResponse } from '@/core/messaging/offscreen-speech'
import { requestExtensionMicrophoneAccess } from '@/infrastructure/browser/microphone-permission'
import { logger } from '@/infrastructure/logging/logger'
import {
  createBrowserSpeechRecognition,
  extractSpeechRecognitionPieces,
  isBrowserSpeechRecognitionAvailable
} from '@/infrastructure/speech/browser-speech-recognition'

/** 当前进行中的听写（供 CANCEL 重入取消）。 */
let activeAbort: (() => void) | null = null

/**
 * 取消进行中听写。
 * @returns true = 已发出取消；false = 当时无会话
 */
export function cancelOffscreenSpeechDictation(): boolean {
  if (!activeAbort) {
    return false
  }
  activeAbort()
  return true
}

/** 在当前文档（offscreen）跑听写，Promise 在静默停 / 错误 / 结束 / 取消时 resolve。 */
export async function runOffscreenSpeechDictation(
  lang: string
): Promise<OffscreenSpeechDictationResponse> {
  if (!isBrowserSpeechRecognitionAvailable()) {
    logger.warn('VoiceRecall', 'offscreen 听写不可用：无 SpeechRecognition')
    return { ok: false, error: 'unavailable' }
  }

  // 已授权则立刻放行；未授权时 offscreen 通常弹不出提示 → not_allowed → SW fallback 面板
  const mic = await requestExtensionMicrophoneAccess()
  if (mic !== 'granted') {
    logger.info('VoiceRecall', 'offscreen 麦克风未授予，交面板 fallback')
    return { ok: false, error: 'not_allowed' }
  }

  const recognition = createBrowserSpeechRecognition({
    lang,
    continuous: true,
    interimResults: true
  })
  if (!recognition) {
    return { ok: false, error: 'unavailable' }
  }

  return await new Promise<OffscreenSpeechDictationResponse>(resolve => {
    let committed = ''
    let interim = ''
    let settled = false
    let silenceTimer: ReturnType<typeof setTimeout> | null = null
    let leadingTimer: ReturnType<typeof setTimeout> | null = null
    let sawResult = false

    const clearTimers = () => {
      if (silenceTimer !== null) {
        clearTimeout(silenceTimer)
        silenceTimer = null
      }
      if (leadingTimer !== null) {
        clearTimeout(leadingTimer)
        leadingTimer = null
      }
    }

    const finish = (response: OffscreenSpeechDictationResponse) => {
      if (settled) {
        return
      }
      settled = true
      if (activeAbort !== null) {
        activeAbort = null
      }
      clearTimers()
      recognition.onresult = null
      recognition.onerror = null
      recognition.onend = null
      try {
        recognition.stop()
      } catch {
        // 已结束
      }
      resolve(response)
    }

    activeAbort = () => {
      logger.info('VoiceRecall', 'offscreen 听写被重入取消')
      // 先 finish 置 settled，避免 abort 同步 onerror(aborted) 抢先收尾
      finish({ ok: false, error: 'cancelled' })
      try {
        recognition.abort()
      } catch {
        // 已结束
      }
    }

    /** 说完静默：仅在已有转写活动后起算。 */
    const bumpSilence = () => {
      if (silenceTimer !== null) {
        clearTimeout(silenceTimer)
      }
      silenceTimer = setTimeout(() => {
        silenceTimer = null
        const transcript = resolveSilenceStopTranscript(committed, interim)
        logger.info('VoiceRecall', 'offscreen 听写静默停', {
          silenceMs: VOICE_SHORTCUT_SILENCE_STOP_MS,
          hasTranscript: transcript.length > 0,
          hadInterimOnly: committed.trim().length === 0 && interim.trim().length > 0
        })
        if (!transcript) {
          finish({ ok: false, error: 'no_speech' })
          return
        }
        finish({ ok: true, transcript, path: 'offscreen' })
      }, VOICE_SHORTCUT_SILENCE_STOP_MS)
    }

    /** 开麦等首句；有转写后清掉，改走说完静默。 */
    const startLeadingWatch = () => {
      if (leadingTimer !== null) {
        clearTimeout(leadingTimer)
      }
      leadingTimer = setTimeout(() => {
        leadingTimer = null
        if (sawResult) {
          return
        }
        logger.info('VoiceRecall', 'offscreen 等首句超时', {
          leadingMs: VOICE_SHORTCUT_LEADING_TIMEOUT_MS
        })
        finish({ ok: false, error: 'no_speech' })
      }, VOICE_SHORTCUT_LEADING_TIMEOUT_MS)
    }

    recognition.onresult = event => {
      const pieces = extractSpeechRecognitionPieces(event)
      const hasText = pieces.some(piece => piece.transcript.trim().length > 0)
      if (!hasText) {
        return
      }
      sawResult = true
      if (leadingTimer !== null) {
        clearTimeout(leadingTimer)
        leadingTimer = null
      }
      const merged = composeSpeechDictationPreview(committed, pieces)
      committed = merged.nextCommittedPrefix
      interim = merged.interimText
      bumpSilence()
    }

    recognition.onerror = event => {
      const code = event.error
      logger.warn('VoiceRecall', 'offscreen 听写错误', { error: code })
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        finish({ ok: false, error: 'not_allowed' })
        return
      }
      if (code === 'no-speech') {
        const transcript = resolveSilenceStopTranscript(committed, interim)
        if (transcript) {
          finish({ ok: true, transcript, path: 'offscreen' })
        } else {
          finish({ ok: false, error: 'no_speech' })
        }
        return
      }
      if (code === 'aborted') {
        if (settled) {
          return
        }
        const transcript = resolveSilenceStopTranscript(committed, interim)
        logger.warn('VoiceRecall', 'offscreen 听写 aborted 收尾', {
          sawResult,
          committedLength: committed.length,
          hasTranscript: transcript.length > 0
        })
        if (transcript) {
          finish({ ok: true, transcript, path: 'offscreen' })
        } else {
          finish({ ok: false, error: 'aborted' })
        }
        return
      }
      finish({
        ok: false,
        error: 'failed',
        message: event.message ?? code
      })
    }

    recognition.onend = () => {
      if (settled) {
        return
      }
      const transcript = resolveSilenceStopTranscript(committed, interim)
      if (transcript) {
        finish({ ok: true, transcript, path: 'offscreen' })
        return
      }
      finish({ ok: false, error: sawResult ? 'failed' : 'no_speech' })
    }

    try {
      recognition.start()
      startLeadingWatch()
      logger.info('VoiceRecall', 'offscreen 听写开始', {
        lang,
        silenceStopMs: VOICE_SHORTCUT_SILENCE_STOP_MS,
        leadingTimeoutMs: VOICE_SHORTCUT_LEADING_TIMEOUT_MS
      })
    } catch (error) {
      finish({
        ok: false,
        error: 'failed',
        message: error instanceof Error ? error.message : String(error)
      })
    }
  })
}

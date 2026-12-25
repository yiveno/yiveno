/**
 * Side Panel composer：麦克风听写 → 写入 clue 文案（不自动提交）。
 * 转写插入**点麦时光标位置**；取消还原整段；结束后由 UI 把 caret 钉在转写段末尾。
 * 无新转写超过静默窗口 → 自动 stop（保留文案）。
 * Side Panel 常无法弹出麦克风授权 → 壳内轻条引导；页内 getUserMedia，再不行开站点设置。
 */

import { onUnmounted, ref, toValue, type MaybeRefOrGetter, type Ref } from 'vue'

import { RECALL_CLUE_MAX_CHARS } from '@/core/recall/recall-clue-limits'
import { clampRecallClueText } from '@/core/recall/clamp-recall-clue-text'
import {
  composeSpeechDictationWithCaretSuffix,
  SPEECH_DICTATION_SILENCE_STOP_MS,
  VOICE_SHORTCUT_LEADING_TIMEOUT_MS,
  speechRecognitionLangForUiLocale,
  type SpeechDictationStatus
} from '@/core/speech/speech-dictation'
import { t } from '@/infrastructure/i18n/t'
import { showAppToast } from '@/ui/use-app-toast'
import {
  openExtensionMicrophoneSiteSettings,
  requestExtensionMicrophoneAccess
} from '@/infrastructure/browser/microphone-permission'
import { getEffectiveUiLocale } from '@/infrastructure/i18n/t'
import { logger } from '@/infrastructure/logging/logger'
import {
  createBrowserSpeechRecognition,
  extractSpeechRecognitionPieces,
  isBrowserSpeechRecognitionAvailable,
  type BrowserSpeechRecognition
} from '@/infrastructure/speech/browser-speech-recognition'

export type UseComposerSpeechDictationOptions = {
  /** clue 双向绑定 */
  model: Ref<string>
  /** 与 composer 同禁（召回中等） */
  disabled: Ref<boolean>
  /**
   * 点麦瞬间的纯文本光标偏移（与 contenteditable 序列化同规）。
   * 缺省 / 非法 → 插到文末。
   */
  getInsertOffset?: () => number
  /**
   * 无新转写自动停的静默窗口（ms）。
   * 缺省 = 手动点麦 12s；语音快捷键自动提交路径传短窗常量。
   */
  silenceStopMs?: MaybeRefOrGetter<number>
  /**
   * true = 等首句后再开说完静默（快捷键说完不管）；开麦用 leading 超时。
   * false / 缺省 = 开麦即开静默计时（手动点麦）。
   */
  silenceStartsAfterSpeech?: MaybeRefOrGetter<boolean>
}

/** 听写停止原因：静默超时 / 手动停 / 取消（还原） / 发送前关会话。 */
export type SpeechDictationStopReason = 'silence' | 'manual' | 'cancel' | 'submit'

/**
 * 听写中→静默停时是否弹「已停止，文案留着」轻提示。
 * 手动/取消不弹；**自动提交静默停**也不弹（已在发 Recall，再说「留着」会误导）。
 */
export function shouldToastSpeechSilenceStop(
  wasListening: boolean,
  reason: SpeechDictationStopReason | null,
  autoSubmitOnSilence = false
): boolean {
  if (autoSubmitOnSilence) {
    return false
  }
  return wasListening === true && reason === 'silence'
}

export function useComposerSpeechDictation(options: UseComposerSpeechDictationOptions) {
  const supported = isBrowserSpeechRecognitionAvailable()
  const status = ref<SpeechDictationStatus>('idle')
  const lastErrorKey = ref<
    | null
    | 'sidepanel_voice_error_not_allowed'
    | 'sidepanel_voice_error_no_speech'
    | 'sidepanel_voice_error_generic'
  >(null)
  /** 最近一次听写停止原因（供 UI 轻提示；idle 后仍可读一轮）。 */
  const lastStopReason = ref<SpeechDictationStopReason | null>(null)
  /** 页内点「允许」进行中 */
  const permissionBusy = ref(false)
  /**
   * 本轮听写结束后建议的 caret 偏移（转写段末尾，不含光标后原文）。
   * idle 时为 null。
   */
  const caretAfterInsert = ref<number | null>(null)

  let recognition: BrowserSpeechRecognition | null = null
  /** 本轮听写开始时的完整 clue（取消时还原） */
  let sessionStartText = ''
  /** 点麦时光标前原文 + 已定稿转写 */
  let committedPrefix = ''
  /** 点麦时光标后原文（听写过程中不变） */
  let caretSuffix = ''
  let intentionalStop = false
  /**
   * Stop / 取消 / 发送关会话意图世代号。
   * getUserMedia 在途点 Stop 后抬世代；权限返回时若世代已变 → 立刻释放轨道、不开录。
   */
  let stopIntentGeneration = 0
  /** 本轮 recognition.start 是否已成功调用（未 start 时 stop() 常无 onend）。 */
  let recognitionStarted = false
  /**
   * 本轮听写是否仍接受 onresult 写 model。
   * 发送前 endSessionForSend 置 false，挡住 recognition.stop() 迟到的终稿回填。
   */
  let sessionAcceptsResults = false
  /** 无转写静默自动停 */
  let silenceTimer: ReturnType<typeof setTimeout> | null = null
  /** 听写超长 tip 节流 */
  let lastClueTooLongTipAt = 0
  /** 等首句计时（仅 silenceStartsAfterSpeech） */
  let leadingTimer: ReturnType<typeof setTimeout> | null = null
  /** 本轮是否已见转写（决定是否从 leading 切到说完静默） */
  let sawSpeechResult = false
  /**
   * 听写会话持有的麦流：供波形 meter 复用，禁止 meter 二次 getUserMedia。
   * SpeechRecognition 仍走浏览器自有通道；本流只服务电平。
   */
  const micStream = ref<MediaStream | null>(null)

  /** 抬 Stop 意图世代（在途 getUserMedia / start 一律作废）。 */
  function bumpStopIntentGeneration(): void {
    stopIntentGeneration += 1
  }

  /** 释放未持有的临时麦流轨道（权限返回时已取消）。 */
  function stopMediaStreamTracks(stream: MediaStream): void {
    for (const track of stream.getTracks()) {
      track.stop()
    }
  }

  function clearSilenceWatch(): void {
    if (silenceTimer !== null) {
      clearTimeout(silenceTimer)
      silenceTimer = null
    }
  }

  function clearLeadingWatch(): void {
    if (leadingTimer !== null) {
      clearTimeout(leadingTimer)
      leadingTimer = null
    }
  }

  function releaseMicStream(): void {
    const stream = micStream.value
    micStream.value = null
    if (!stream) {
      return
    }
    for (const track of stream.getTracks()) {
      track.stop()
    }
  }

  /** 解析本轮静默窗口（支持 Ref / getter）。 */
  function resolveSilenceStopMs(): number {
    if (options.silenceStopMs === undefined) {
      return SPEECH_DICTATION_SILENCE_STOP_MS
    }
    const ms = toValue(options.silenceStopMs)
    return typeof ms === 'number' && Number.isFinite(ms) && ms > 0
      ? ms
      : SPEECH_DICTATION_SILENCE_STOP_MS
  }

  function resolveSilenceStartsAfterSpeech(): boolean {
    if (options.silenceStartsAfterSpeech === undefined) {
      return false
    }
    return Boolean(toValue(options.silenceStartsAfterSpeech))
  }

  /** 有转写活动时重置说完静默；超时 → stop（保留文案）。 */
  function bumpSilenceWatch(): void {
    clearSilenceWatch()
    if (status.value !== 'listening') {
      return
    }
    const silenceMs = resolveSilenceStopMs()
    silenceTimer = setTimeout(() => {
      silenceTimer = null
      if (status.value !== 'listening') {
        return
      }
      logger.info('SidePanel', '语音转写静默超时，自动停止', {
        silenceMs
      })
      stopListening('silence')
    }, silenceMs)
  }

  /** 开麦等首句；超时且无转写 → 静默停（空文案）。 */
  function bumpLeadingWatch(): void {
    clearLeadingWatch()
    if (status.value !== 'listening' || !resolveSilenceStartsAfterSpeech()) {
      return
    }
    leadingTimer = setTimeout(() => {
      leadingTimer = null
      if (status.value !== 'listening' || sawSpeechResult) {
        return
      }
      logger.info('SidePanel', '语音转写等首句超时，自动停止', {
        leadingMs: VOICE_SHORTCUT_LEADING_TIMEOUT_MS
      })
      stopListening('silence')
    }, VOICE_SHORTCUT_LEADING_TIMEOUT_MS)
  }

  /** 开麦：手动路径立刻开静默；快捷键路径等首句。 */
  function armInitialSilenceWatch(): void {
    if (resolveSilenceStartsAfterSpeech()) {
      bumpLeadingWatch()
      return
    }
    bumpSilenceWatch()
  }

  /**
   * 开共享麦流供波形复用（在 SpeechRecognition.start 之前调用，避免二次占麦竞态）。
   * 失败则 meter 走氛围，不挡听写。
   * @param intentGeneration 开麦时 Stop 意图世代；权限返回后若已变 → 释放轨道返回 false。
   */
  async function acquireMicStreamForMeter(intentGeneration: number): Promise<boolean> {
    if (!navigator.mediaDevices?.getUserMedia) {
      return false
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        },
        video: false
      })
      // Stop 意图优先：权限返回时若已取消，立刻释放轨道、不开录
      if (intentGeneration !== stopIntentGeneration) {
        stopMediaStreamTracks(stream)
        logger.info('SidePanel', '听写共享麦流权限返回时已 Stop，释放轨道不开录', {
          intentGeneration,
          stopIntentGeneration
        })
        return false
      }
      releaseMicStream()
      micStream.value = stream
      logger.info('SidePanel', '听写共享麦流已就绪（供波形）')
      return true
    } catch (error) {
      logger.info('SidePanel', '听写共享麦流未开，波形用氛围', {
        error: error instanceof Error ? error.message : String(error)
      })
      return false
    }
  }

  function clearRecognitionHandlers(instance: BrowserSpeechRecognition): void {
    instance.onresult = null
    instance.onerror = null
    instance.onend = null
  }

  function teardownRecognition(): void {
    clearSilenceWatch()
    clearLeadingWatch()
    sessionAcceptsResults = false
    recognitionStarted = false
    releaseMicStream()
    if (!recognition) {
      return
    }
    clearRecognitionHandlers(recognition)
    try {
      recognition.abort()
    } catch {
      // 已结束时 abort 可能抛；忽略
    }
    recognition = null
  }

  /**
   * 发送前关闭听写会话：清静默计时、卸 handlers 并 abort、status→idle。
   * 不改 model（发送文案取关闭前内容）；迟到 onresult 不再写回。
   */
  function endSessionForSend(): void {
    bumpStopIntentGeneration()
    clearSilenceWatch()
    clearLeadingWatch()
    sessionAcceptsResults = false
    intentionalStop = true
    lastStopReason.value = 'submit'
    releaseMicStream()
    if (recognition) {
      clearRecognitionHandlers(recognition)
      try {
        recognition.abort()
      } catch {
        // 已结束
      }
      recognition = null
    }
    if (status.value === 'listening' || status.value === 'requesting_permission') {
      status.value = 'idle'
    }
    logger.info('SidePanel', '语音转写会话已为发送关闭（防迟到 onresult 回填）')
  }

  function resolveInsertOffset(full: string): number {
    const raw = options.getInsertOffset?.()
    if (typeof raw !== 'number' || !Number.isFinite(raw)) {
      return full.length
    }
    return Math.max(0, Math.min(full.length, Math.floor(raw)))
  }

  function stopListening(reason: Exclude<SpeechDictationStopReason, 'cancel'> = 'manual'): void {
    // Stop 意图世代优先于在途 getUserMedia / 未 start 的 recognition
    bumpStopIntentGeneration()
    clearSilenceWatch()
    clearLeadingWatch()
    lastStopReason.value = reason
    intentionalStop = true
    if (!recognition || status.value !== 'listening') {
      releaseMicStream()
      if (status.value !== 'requesting_permission') {
        status.value = 'idle'
      }
      return
    }
    // 尚未 start：stop() 常无 onend → 直接收口，防权限返回后误开录
    if (!recognitionStarted) {
      teardownRecognition()
      status.value = 'idle'
      return
    }
    try {
      recognition.stop()
    } catch (error) {
      logger.warn('SidePanel', '停止语音转写失败', {
        error: error instanceof Error ? error.message : String(error)
      })
      teardownRecognition()
      status.value = 'idle'
    }
  }

  /** 取消听写：丢弃本轮转写，还原点麦前 clue。 */
  function cancelListening(): void {
    if (status.value !== 'listening' && status.value !== 'requesting_permission') {
      return
    }
    bumpStopIntentGeneration()
    lastStopReason.value = 'cancel'
    intentionalStop = true
    options.model.value = sessionStartText
    caretAfterInsert.value = null
    teardownRecognition()
    status.value = 'idle'
    lastErrorKey.value = null
    logger.info('SidePanel', '语音转写已取消，还原 clue')
  }

  /** 听写遇无权限：壳内轻条，不新开扩展页。 */
  function enterPermissionNeeded(): void {
    clearSilenceWatch()
    status.value = 'requesting_permission'
    lastErrorKey.value = 'sidepanel_voice_error_not_allowed'
    logger.info('SidePanel', '语音转写需麦克风授权，显示壳内提示')
  }

  function dismissPermissionPrompt(): void {
    if (status.value === 'requesting_permission') {
      status.value = 'idle'
    }
  }

  /**
   * 轻条「允许」：先在 Side Panel 内 getUserMedia；仍失败则打开浏览器站点设置。
   */
  async function allowMicrophoneFromPanel(): Promise<void> {
    if (permissionBusy.value || options.disabled.value) {
      return
    }
    permissionBusy.value = true
    try {
      const result = await requestExtensionMicrophoneAccess()
      if (result === 'granted') {
        lastErrorKey.value = null
        status.value = 'idle'
        logger.info('SidePanel', '壳内麦克风已授权，可再点麦听写')
        return
      }
      logger.info('SidePanel', '壳内授权失败，打开站点设置兜底')
      await openExtensionMicrophoneSiteSettings()
    } catch (error) {
      logger.warn('SidePanel', '壳内麦克风授权流程失败', {
        error: error instanceof Error ? error.message : String(error)
      })
      try {
        await openExtensionMicrophoneSiteSettings()
      } catch (settingsError) {
        logger.warn('SidePanel', '打开麦克风站点设置失败', {
          error: settingsError instanceof Error ? settingsError.message : String(settingsError)
        })
      }
    } finally {
      permissionBusy.value = false
    }
  }

  function startListening(): void {
    if (!supported || options.disabled.value) {
      return
    }
    if (status.value === 'listening') {
      stopListening()
      return
    }

    lastErrorKey.value = null
    lastStopReason.value = null
    intentionalStop = false
    recognitionStarted = false
    sawSpeechResult = false
    const intentGeneration = stopIntentGeneration
    sessionStartText = options.model.value
    const insertAt = resolveInsertOffset(sessionStartText)
    committedPrefix = sessionStartText.slice(0, insertAt)
    caretSuffix = sessionStartText.slice(insertAt)
    caretAfterInsert.value = insertAt
    const lang = speechRecognitionLangForUiLocale(getEffectiveUiLocale())
    const instance = createBrowserSpeechRecognition({ lang })
    if (!instance) {
      lastErrorKey.value = 'sidepanel_voice_error_generic'
      return
    }

    recognition = instance
    sessionAcceptsResults = true
    instance.onresult = event => {
      // 发送后 / abort 后：忽略 stop() 补送的终稿，避免清空的 clue 被回填
      if (!sessionAcceptsResults || recognition !== instance) {
        return
      }
      const pieces = extractSpeechRecognitionPieces(event)
      const hasText = pieces.some(piece => piece.transcript.trim().length > 0)
      if (hasText) {
        sawSpeechResult = true
        clearLeadingWatch()
        bumpSilenceWatch()
      }
      const merged = composeSpeechDictationWithCaretSuffix(committedPrefix, pieces, caretSuffix)
      const clamped = clampRecallClueText(merged.displayText)
      if (clamped.truncated) {
        const now = Date.now()
        if (now - lastClueTooLongTipAt >= 2500) {
          lastClueTooLongTipAt = now
          showAppToast({
            tone: 'warning',
            message: t('sidepanel_clue_too_long', String(RECALL_CLUE_MAX_CHARS))
          })
        }
        // 定稿前缀也压到上限内，避免后续 interim 继续涨
        committedPrefix = clampRecallClueText(merged.nextCommittedPrefix).text
        caretAfterInsert.value = Math.min(merged.caretEnd, clamped.text.length)
        options.model.value = clamped.text
        return
      }
      committedPrefix = merged.nextCommittedPrefix
      caretAfterInsert.value = merged.caretEnd
      options.model.value = merged.displayText
    }

    instance.onerror = event => {
      const code = event.error
      logger.warn('SidePanel', '语音转写错误', { error: code, message: event.message })
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        teardownRecognition()
        enterPermissionNeeded()
        return
      }
      if (code === 'no-speech') {
        lastErrorKey.value = 'sidepanel_voice_error_no_speech'
        // 浏览器判定无声：收口听写壳（保留已有转写），不依赖仅改 title
        if (status.value === 'listening') {
          stopListening('manual')
        }
        return
      }
      if (code === 'aborted') {
        return
      }
      // network / audio-capture / 其它：收口并标错，供 UI 清语音自动标志
      lastErrorKey.value = 'sidepanel_voice_error_generic'
      if (status.value === 'listening') {
        stopListening('manual')
      }
    }

    instance.onend = () => {
      clearSilenceWatch()
      clearLeadingWatch()
      recognitionStarted = false
      releaseMicStream()
      clearRecognitionHandlers(instance)
      if (recognition === instance) {
        recognition = null
      }
      if (status.value === 'requesting_permission') {
        return
      }
      status.value = 'idle'
      if (!intentionalStop) {
        logger.info('SidePanel', '语音转写会话结束', {
          insertAt,
          caretEnd: caretAfterInsert.value
        })
      }
      intentionalStop = false
    }

    // 先进入 listening（即时反馈）→ 开共享麦流 → 再 start 识别，避免 meter 后置二次占麦
    status.value = 'listening'
    void (async () => {
      await acquireMicStreamForMeter(intentGeneration)
      if (
        intentGeneration !== stopIntentGeneration ||
        recognition !== instance ||
        status.value !== 'listening'
      ) {
        releaseMicStream()
        return
      }
      try {
        instance.start()
        recognitionStarted = true
        armInitialSilenceWatch()
        logger.info('SidePanel', '语音转写开始', {
          lang,
          insertAt,
          suffixLen: caretSuffix.length,
          silenceStopMs: resolveSilenceStopMs(),
          silenceStartsAfterSpeech: resolveSilenceStartsAfterSpeech(),
          hasSharedMicStream: micStream.value !== null
        })
      } catch (error) {
        logger.warn('SidePanel', '语音转写 start 失败', {
          error: error instanceof Error ? error.message : String(error)
        })
        lastStopReason.value = 'manual'
        teardownRecognition()
        lastErrorKey.value = 'sidepanel_voice_error_generic'
        status.value = 'idle'
        caretAfterInsert.value = null
      }
    })()
  }

  function toggleListening(): void {
    if (status.value === 'listening') {
      stopListening('manual')
      return
    }
    startListening()
  }

  onUnmounted(() => {
    bumpStopIntentGeneration()
    intentionalStop = true
    teardownRecognition()
    status.value = 'idle'
    caretAfterInsert.value = null
  })

  return {
    supported,
    status,
    lastErrorKey,
    lastStopReason,
    permissionBusy,
    caretAfterInsert,
    /** 听写会话麦流（波形复用；勿二次 getUserMedia） */
    micStream,
    toggleListening,
    stopListening,
    cancelListening,
    endSessionForSend,
    allowMicrophoneFromPanel,
    dismissPermissionPrompt
  }
}

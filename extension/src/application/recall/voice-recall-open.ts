/**
 * 语音快捷键主流程：听写 → Recall → 高置信自动开新标签 / 低置信交接通知。
 * Recall 直接调 recallService.recallWithClue（不经 Side Panel activeRecall 命名空间）。
 *
 * 手势铁律：异步阶段永不调 sidePanel.open。开面板只允许：
 * - 命令同步前缀（缓存 ready 且麦未授予）
 * - 通知点击
 * - 用户自己按 Alt+Shift+Y / 点工具栏
 *
 * 产品决策：须过信度/分差门才自动开前台；need_a_clue / 仅 alsoPossible / 分差不足 → 通知交接，不强开。
 * P1：启动即时反馈、听写重入=取消、offscreen 生命周期收口、说完静默可靠化。
 * P1 批二「结果瞥一眼」：不过门通知标题含头名候选截断；点击=开面板消费 handoff（定位邻域），非开原页；
 *   失败/零候选保留转写进 composer；零候选文案与可点行为诚实一致。
 */

import { recordMemoryOpen } from '@/application/memory/record-memory-open'
import { recallService } from '@/application/recall/recall-service'
import {
  resolveVoiceShortcutReentryAction,
  resolveVoiceShortcutStartupFeedbackPhase,
  speechRecognitionLangForUiLocale,
  type VoiceShortcutSessionPhase
} from '@/core/speech/speech-dictation'
import { getMemoryItemOpenHref } from '@/core/recall/memory-open-href'
import { shouldAutoOpenRecallResult } from '@/core/recall/recall-auto-open'
import {
  isVoiceRecallEmptyNoMatch,
  pickVoiceRecallOpenCandidate
} from '@/core/recall/pick-voice-recall-open-candidate'
import { buildVoiceRecallHandoffNotificationTitle } from '@/core/recall/voice-recall-glance'
import type { RecallMatch, RecallResult } from '@/core/recall/recall-result'

export { isVoiceRecallEmptyNoMatch, pickVoiceRecallOpenCandidate, shouldAutoOpenRecallResult }
import { resolveUiLocale } from '@/core/i18n/ui-locale'
import type { OffscreenSpeechDictationResponse } from '@/core/messaging/offscreen-speech'
import {
  getVoiceCommandCacheSnapshot,
  loadVoiceCommandCache,
  patchVoiceCommandCacheMicGranted
} from '@/infrastructure/browser/voice-command-cache'
import {
  closeOffscreenDocumentIfPresent,
  ensureOffscreenDocumentForUserMedia
} from '@/infrastructure/browser/ensure-offscreen-document'
import { navigateTabToUrl } from '@/infrastructure/browser/navigate-tab'
import { openRecallSidePanel } from '@/infrastructure/browser/side-panel'
import { showVoiceRecallNotification } from '@/infrastructure/browser/voice-recall-notification'
import { showVoiceRecallPageOrNotify } from '@/infrastructure/browser/voice-recall-page-feedback'
import { logger } from '@/infrastructure/logging/logger'
import { getUserSettings } from '@/infrastructure/settings/user-settings-service'
import { writeVoiceMicGranted } from '@/infrastructure/storage/voice-mic-granted-storage'
import {
  writeVoiceRecallHandoff,
  type VoiceRecallHandoffOwnership,
  type VoiceRecallHandoffPayload
} from '@/infrastructure/storage/voice-recall-handoff-storage'

/** 听写路径观测（日志 / 真机确认用）。 */
export type VoiceDictationPath = 'offscreen'

/** SW 侧重入锁：听写进行中再按快捷键 → 取消。 */
let voiceShortcutSessionPhase: VoiceShortcutSessionPhase = 'idle'

/**
 * 语音快捷键会话世代号：取消 / 新开均递增。
 * 启动 / Recall 返回 / 开页 / 写 handoff 前校验；失效即中止且不写副作用。
 */
let voiceShortcutSessionGeneration = 0

/** 测试用：读会话相位。 */
export function getVoiceShortcutSessionPhaseForTests(): VoiceShortcutSessionPhase {
  return voiceShortcutSessionPhase
}

/** 测试用：复位会话相位与世代。 */
export function resetVoiceShortcutSessionPhaseForTests(): void {
  voiceShortcutSessionPhase = 'idle'
  voiceShortcutSessionGeneration = 0
}

/** 开新会话：抬世代 + 占 listening。 */
function beginVoiceShortcutSession(): number {
  voiceShortcutSessionGeneration += 1
  voiceShortcutSessionPhase = 'listening'
  return voiceShortcutSessionGeneration
}

/** 取消：抬世代使在途会话失效，相位回 idle。 */
function invalidateVoiceShortcutSession(): void {
  voiceShortcutSessionGeneration += 1
  voiceShortcutSessionPhase = 'idle'
}

function isVoiceShortcutSessionCurrent(sessionId: number): boolean {
  return sessionId === voiceShortcutSessionGeneration
}

/**
 * 解析 handoff 窗口/会话归属（跨窗防抢；与语音会话世代对齐）。
 * getLastFocused 失败则只带 sessionId。
 */
async function resolveVoiceHandoffOwnership(
  sessionId?: number
): Promise<Partial<VoiceRecallHandoffOwnership>> {
  const ownership: Partial<VoiceRecallHandoffOwnership> = {}
  const sid =
    typeof sessionId === 'number' && sessionId > 0
      ? sessionId
      : voiceShortcutSessionGeneration > 0
        ? voiceShortcutSessionGeneration
        : null
  if (sid !== null) {
    ownership.ownerSessionId = sid
  }
  try {
    const win = await chrome.windows.getLastFocused()
    if (typeof win?.id === 'number') {
      ownership.ownerWindowId = win.id
    }
  } catch {
    // 无窗口上下文时仍写 handoff；消费侧无 ownerWindowId 则旧口径放行
  }
  return ownership
}

/** 写 handoff 并附带归属字段。 */
async function writeVoiceRecallHandoffWithOwnership(
  base: VoiceRecallHandoffPayload,
  sessionId?: number
): Promise<void> {
  const ownership = await resolveVoiceHandoffOwnership(sessionId)
  await writeVoiceRecallHandoff({ ...base, ...ownership })
}

function getMessage(key: string, substitutions?: string | string[]): string {
  try {
    return chrome.i18n.getMessage(key, substitutions) || key
  } catch {
    return key
  }
}

/** 解析 UI locale → SpeechRecognition lang。 */
async function resolveSpeechLang(): Promise<string> {
  try {
    const settings = await getUserSettings()
    const locale = resolveUiLocale(settings.uiLocalePreference, chrome.i18n.getUILanguage())
    return speechRecognitionLangForUiLocale(locale)
  } catch {
    return speechRecognitionLangForUiLocale('en')
  }
}

/** offscreen 返回 not_allowed 时置麦授权记忆为 false（不翻转 true→false 以外路径）。 */
async function markMicNotGrantedFromOffscreen(): Promise<void> {
  patchVoiceCommandCacheMicGranted(false)
  await writeVoiceMicGranted(false)
}

/** 启动即时反馈：页内横幅优先，回落通知。 */
function emitVoiceShortcutStartupListeningFeedback(): void {
  void showVoiceRecallPageOrNotify({
    title: getMessage('app_name'),
    message: getMessage('voice_recall_notification_listening')
  })
}

/** 重入取消反馈。 */
function emitVoiceShortcutCancelledFeedback(): void {
  void showVoiceRecallPageOrNotify({
    title: getMessage('app_name'),
    message: getMessage('voice_recall_notification_cancelled')
  })
}

/**
 * 向 offscreen 发取消；无文档 / 失败仅日志。
 */
async function requestCancelOffscreenDictation(): Promise<void> {
  try {
    await chrome.runtime.sendMessage({
      scope: 'offscreen',
      type: 'CANCEL_SPEECH_DICTATION'
    })
  } catch (error) {
    logger.info('VoiceRecall', '取消 offscreen 听写消息未送达（可忽略）', {
      error: error instanceof Error ? error.message : String(error)
    })
  }
}

/**
 * 仅 offscreen 听写；失败一律通知，绝不调 sidePanel.open。
 * @param sessionId 调用方世代；await 前后校验，失效则 cancelled 且不开麦消息。
 */
export async function runVoiceDictationPreferOffscreen(
  sessionId?: number
): Promise<
  | { ok: true; transcript: string; dictationPath: VoiceDictationPath }
  | { ok: false; reason: 'unclear' | 'not_allowed' | 'disabled' | 'cancelled' }
> {
  const guardSession = typeof sessionId === 'number'
  if (guardSession && !isVoiceShortcutSessionCurrent(sessionId)) {
    return { ok: false, reason: 'cancelled' }
  }

  const lang = await resolveSpeechLang()
  if (guardSession && !isVoiceShortcutSessionCurrent(sessionId)) {
    return { ok: false, reason: 'cancelled' }
  }

  const offscreenReady = await ensureOffscreenDocumentForUserMedia()
  if (guardSession && !isVoiceShortcutSessionCurrent(sessionId)) {
    if (offscreenReady) {
      await closeOffscreenDocumentIfPresent()
    }
    logger.info('VoiceRecall', '听写启动窗口世代已失效，中止')
    return { ok: false, reason: 'cancelled' }
  }
  if (!offscreenReady) {
    logger.info('VoiceRecall', 'offscreen 不可用，只通知')
    return { ok: false, reason: 'unclear' }
  }

  try {
    if (guardSession && !isVoiceShortcutSessionCurrent(sessionId)) {
      return { ok: false, reason: 'cancelled' }
    }

    const response = (await chrome.runtime.sendMessage({
      scope: 'offscreen',
      type: 'RUN_SPEECH_DICTATION',
      payload: { lang }
    })) as OffscreenSpeechDictationResponse

    if (guardSession && !isVoiceShortcutSessionCurrent(sessionId)) {
      return { ok: false, reason: 'cancelled' }
    }

    if (response?.ok === true && response.transcript.trim()) {
      logger.info('VoiceRecall', '听写完成', {
        dictationPath: 'offscreen',
        transcriptPreview: response.transcript.slice(0, 80)
      })
      return {
        ok: true,
        transcript: response.transcript.trim(),
        dictationPath: 'offscreen'
      }
    }

    const errorCode = response && 'error' in response ? response.error : 'empty'
    logger.info('VoiceRecall', 'offscreen 听写未成功', { error: errorCode })

    if (errorCode === 'cancelled') {
      return { ok: false, reason: 'cancelled' }
    }

    if (errorCode === 'not_allowed') {
      await markMicNotGrantedFromOffscreen()
      return { ok: false, reason: 'not_allowed' }
    }

    // aborted / no_speech / failed / unavailable / empty → unclear 通知
    return { ok: false, reason: 'unclear' }
  } catch (error) {
    logger.warn('VoiceRecall', 'offscreen 听写消息失败', {
      error: error instanceof Error ? error.message : String(error)
    })
    return { ok: false, reason: 'unclear' }
  } finally {
    await closeOffscreenDocumentIfPresent()
  }
}

/**
 * 打开首选候选新标签。
 * 自动打开 ≠ 用户点击确认：不写 open_confirm 正例、不晋升画像；仅导航成功后记 memory open。
 */
export async function autoOpenRecallCandidate(
  candidate: RecallMatch,
  heardText: string
): Promise<{ opened: boolean; tabId?: number }> {
  const detailPageUrl = chrome.runtime.getURL('detail.html')
  const openUrl = getMemoryItemOpenHref(candidate.item, { detailPageUrl })

  try {
    const tab = await navigateTabToUrl(openUrl, 'newForegroundTab')
    // 导航成功后才记打开（行为信号）；不写 open_confirm（那是结果卡点击确认语义）
    void recordMemoryOpen({ id: candidate.item.id }).catch(() => {})
    const title =
      candidate.item.type === 'bookmark'
        ? candidate.item.payload.title || openUrl
        : candidate.item.payload.pageTitle || openUrl
    void showVoiceRecallNotification({
      title: title.slice(0, 120) || getMessage('app_name'),
      message: getMessage('voice_recall_notification_opened_body', heardText.slice(0, 80)),
      ...(typeof tab?.id === 'number' ? { tabId: tab.id } : {})
    })
    logger.info('VoiceRecall', '自动打开完成', {
      memoryItemId: candidate.item.id,
      tabId: tab?.id ?? null,
      score: candidate.score
    })
    return { opened: true, ...(typeof tab?.id === 'number' ? { tabId: tab.id } : {}) }
  } catch (error) {
    logger.warn('VoiceRecall', '自动打开导航失败', {
      error: error instanceof Error ? error.message : String(error),
      memoryItemId: candidate.item.id
    })
    return { opened: false }
  }
}

/**
 * 低置信 / 导航失败退路：写 show_result handoff +「瞥一眼」通知（标题=头名候选截断）。
 * 不调 sidePanel.open（异步阶段手势已过期）。
 * 点击通知语义：开 Side Panel 消费 handoff → 定位邻域（含头名）；**不是**开原页、不写 open_confirm。
 * （开原页仅过门自动打开成功路径；该路径通知带 tabId 聚焦。）
 * 文案不写「点此打开」——页内横幅不可开面板；通知虽可点开，共用句只说「打开侧栏」。
 */
export async function handoffLowConfidenceAndNotify(
  clue: string,
  result: RecallResult,
  sessionId?: number
): Promise<void> {
  await writeVoiceRecallHandoffWithOwnership({ kind: 'show_result', clue, result }, sessionId)
  const appName = getMessage('app_name')
  const title = buildVoiceRecallHandoffNotificationTitle(result, appName)
  void showVoiceRecallPageOrNotify({
    title,
    message: getMessage('voice_recall_notification_candidates_ready'),
    openSidePanelOnClick: true
  })
  logger.info('VoiceRecall', '低置信退路：已写交接并发页内反馈（不开面板）', {
    outcome: result.outcome,
    alsoPossibleCount: result.alsoPossible.length,
    topScore: result.topPick?.score ?? null,
    glanceTitlePreview: title.slice(0, 40)
  })
}

/**
 * 零候选：写 handoff（restoreComposerClue）+ 通知；点击开面板看空态并把原文填回 composer。
 * 文案与面板 miss 同义，且只说「打开侧栏」——不谎称横幅可点、不谎称侧栏已开。
 */
export async function handoffNoMatchAndNotify(
  clue: string,
  result: RecallResult,
  sessionId?: number
): Promise<void> {
  await writeVoiceRecallHandoffWithOwnership(
    {
      kind: 'show_result',
      clue,
      result,
      restoreComposerClue: true
    },
    sessionId
  )
  void showVoiceRecallPageOrNotify({
    title: getMessage('app_name'),
    message: getMessage('voice_recall_notification_no_match'),
    openSidePanelOnClick: true
  })
  logger.info('VoiceRecall', '零候选：已写交接并发反馈（保留转写）', {
    outcome: result.outcome,
    cluePreview: clue.slice(0, 80)
  })
}

/**
 * Recall 抛错：保留转写进 restore_clue handoff；通知诚实说找失败（不用「没听清」）。
 * 点击开面板 → composer 可编辑重试。
 */
export async function handoffRecallFailedAndNotify(
  clue: string,
  sessionId?: number
): Promise<void> {
  const trimmed = clue.trim()
  if (trimmed) {
    await writeVoiceRecallHandoffWithOwnership({ kind: 'restore_clue', clue: trimmed }, sessionId)
  }
  void showVoiceRecallPageOrNotify({
    title: getMessage('app_name'),
    message: getMessage('voice_recall_notification_recall_failed'),
    openSidePanelOnClick: Boolean(trimmed)
  })
  logger.info('VoiceRecall', 'Recall 失败：已写 restore_clue 交接', {
    cluePreview: trimmed.slice(0, 80),
    hasClue: Boolean(trimmed)
  })
}

/** 同步前缀：未授予麦 → 赶手势开面板并写 start_dictation。 */
async function openPanelForMicGrantOnGesture(sessionId?: number): Promise<void> {
  // 先调用、后 await：把 open 压在手势同步链上
  const openPromise = openRecallSidePanel()
  try {
    await writeVoiceRecallHandoffWithOwnership({ kind: 'start_dictation' }, sessionId)
  } catch (error) {
    logger.warn('VoiceRecall', '写 start_dictation handoff 失败', {
      error: error instanceof Error ? error.message : String(error)
    })
  }
  try {
    await openPromise
    logger.info('VoiceRecall', '同步前缀已开面板请求麦授权听写')
  } catch (error) {
    logger.warn('VoiceRecall', '同步前缀开面板失败', {
      error: error instanceof Error ? error.message : String(error)
    })
    void showVoiceRecallNotification({
      title: getMessage('app_name'),
      message: getMessage('voice_recall_notification_mic_grant_guide'),
      openSidePanelOnClick: true,
      bypassResultMute: true
    })
  }
}

/**
 * offscreen 听写 → Recall → 信度门 → 开标签或交接通知（永不 open 面板）。
 * 调用前须已 beginVoiceShortcutSession；世代失效则零开页 / 零 handoff / 零 memoryOpen。
 */
async function runOffscreenRecallFlow(sessionId: number): Promise<void> {
  try {
    if (!isVoiceShortcutSessionCurrent(sessionId)) {
      return
    }

    const dictation = await runVoiceDictationPreferOffscreen(sessionId)
    if (!isVoiceShortcutSessionCurrent(sessionId)) {
      logger.info('VoiceRecall', '听写返回后世代已失效，丢弃')
      return
    }
    if (!dictation.ok) {
      if (dictation.reason === 'cancelled') {
        // 重入路径已发取消反馈
        return
      }
      if (dictation.reason === 'not_allowed') {
        void showVoiceRecallNotification({
          title: getMessage('app_name'),
          message: getMessage('voice_recall_notification_mic_grant_guide'),
          openSidePanelOnClick: true,
          bypassResultMute: true
        })
      } else if (dictation.reason === 'unclear') {
        void showVoiceRecallPageOrNotify({
          title: getMessage('app_name'),
          message: getMessage('voice_recall_notification_unclear')
        })
      }
      return
    }

    logger.info('VoiceRecall', '开始 Recall（语音快捷键）', {
      dictationPath: dictation.dictationPath,
      cluePreview: dictation.transcript.slice(0, 80),
      sessionId
    })

    let result: RecallResult
    try {
      result = await recallService.recallWithClue(dictation.transcript, { entry: 'sidepanel' })
    } catch (error) {
      if (!isVoiceShortcutSessionCurrent(sessionId)) {
        logger.info('VoiceRecall', 'Recall 抛错后世代已失效，不写 handoff')
        return
      }
      logger.error('VoiceRecall', 'Recall 失败', error)
      await handoffRecallFailedAndNotify(dictation.transcript, sessionId)
      return
    }

    if (!isVoiceShortcutSessionCurrent(sessionId)) {
      logger.info('VoiceRecall', 'Recall 返回后世代已失效，不开页不写 handoff', {
        sessionId
      })
      return
    }

    if (shouldAutoOpenRecallResult(result) && result.topPick) {
      if (!isVoiceShortcutSessionCurrent(sessionId)) {
        return
      }
      const open = await autoOpenRecallCandidate(result.topPick, dictation.transcript)
      if (open.opened) {
        return
      }
      if (!isVoiceShortcutSessionCurrent(sessionId)) {
        return
      }
      // 导航失败：不写学习正例；交接完整结果
      await handoffLowConfidenceAndNotify(dictation.transcript, result, sessionId)
      return
    }

    if (isVoiceRecallEmptyNoMatch(result)) {
      await handoffNoMatchAndNotify(dictation.transcript, result, sessionId)
      return
    }

    // need_a_clue / 分差不足 / 仅 alsoPossible → 通知呈现，不强开
    await handoffLowConfidenceAndNotify(dictation.transcript, result, sessionId)
  } finally {
    if (isVoiceShortcutSessionCurrent(sessionId)) {
      voiceShortcutSessionPhase = 'idle'
    }
  }
}

/**
 * 命令入口。
 * 同步前缀（第一个 await 前）完成分流决策；异步阶段永不 sidePanel.open。
 * 顶层捕获意外异常，命令分发不得再报失败。
 */
export async function handleVoiceRecallOpenCommand(): Promise<void> {
  let sessionId: number | null = null
  try {
    const cache = getVoiceCommandCacheSnapshot()

    // —— 同步分流（此块在第一个 await 之前）——
    if (cache.ready && cache.voiceRecallOpenEnabled === false) {
      logger.info('VoiceRecall', '语音快捷键已关（缓存），忽略')
      return
    }

    // 重入：听写中再按 = 取消，抬世代使在途失效，不叠开
    const reentry = resolveVoiceShortcutReentryAction(voiceShortcutSessionPhase)
    if (reentry === 'cancel') {
      const feedback = resolveVoiceShortcutStartupFeedbackPhase('cancel')
      logger.info('VoiceRecall', '语音快捷键重入取消', {
        feedback,
        invalidatedGeneration: voiceShortcutSessionGeneration
      })
      invalidateVoiceShortcutSession()
      emitVoiceShortcutCancelledFeedback()
      await requestCancelOffscreenDictation()
      return
    }

    if (cache.ready && cache.voiceRecallOpenEnabled && cache.micGranted !== true) {
      await openPanelForMicGrantOnGesture()
      return
    }

    if (cache.ready && cache.voiceRecallOpenEnabled && cache.micGranted === true) {
      sessionId = beginVoiceShortcutSession()
      // 启动即时反馈：按键当下就知道在听（不 await）
      emitVoiceShortcutStartupListeningFeedback()
      await runOffscreenRecallFlow(sessionId)
      return
    }

    // 缓存未 ready：先占会话世代（防双击并发），异步补载后只走 offscreen / 通知，禁止开面板
    logger.info('VoiceRecall', '语音命令缓存未 ready，异步补载后仅 offscreen')
    sessionId = beginVoiceShortcutSession()
    emitVoiceShortcutStartupListeningFeedback()
    await loadVoiceCommandCache()
    if (!isVoiceShortcutSessionCurrent(sessionId)) {
      logger.info('VoiceRecall', '冷启动补载后世代已失效，中止')
      return
    }
    const after = getVoiceCommandCacheSnapshot()
    if (!after.voiceRecallOpenEnabled) {
      logger.info('VoiceRecall', '语音快捷键已关（补载后），忽略')
      if (isVoiceShortcutSessionCurrent(sessionId)) {
        voiceShortcutSessionPhase = 'idle'
      }
      return
    }
    await runOffscreenRecallFlow(sessionId)
  } catch (error) {
    if (sessionId !== null && isVoiceShortcutSessionCurrent(sessionId)) {
      voiceShortcutSessionPhase = 'idle'
    } else if (sessionId === null) {
      voiceShortcutSessionPhase = 'idle'
    }
    logger.warn('VoiceRecall', '语音快捷键命令意外失败（已吞，不抛命令分发）', {
      error: error instanceof Error ? error.message : String(error)
    })
    void showVoiceRecallPageOrNotify({
      title: getMessage('app_name'),
      message: getMessage('voice_recall_notification_unclear')
    })
  }
}

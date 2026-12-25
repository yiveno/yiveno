/**
 * Side Panel 语音快捷键交接 + 面板自动标志。
 * 从 use-sidepanel-page 机械抽出；经 DI 调 composer/recall，零行为。
 *
 * P1-15②：handoff 带窗口归属校验；New find 抬消费世代，作废在途 apply 副作用（防跨会话串台）。
 */
import { nextTick, type Ref } from 'vue'
import { useVoiceRecallPanelAutoFlags } from '@/pages/sidepanel/voice-recall-panel-auto-flags'
import {
  consumeVoiceRecallHandoff,
  VOICE_RECALL_HANDOFF_SESSION_KEY,
  type VoiceRecallHandoffPayload
} from '@/infrastructure/storage/voice-recall-handoff-storage'
import type { RecallResult } from '@/core/recall/recall-result'
import type RecallComposer from '@/pages/sidepanel/components/RecallComposer.vue'
import { logger } from '@/infrastructure/logging/logger'

export type UseSidepanelVoiceOptions = {
  clue: Ref<string>
  clueInputRef: Ref<InstanceType<typeof RecallComposer> | null>
  /**
   * 真正推入用户气泡并召回。
   * assembler 可先注入占位，Recall 就绪后改写 box.current（与原 autoSubmitPrefill 同模式）。
   */
  commitSendTurnBox: {
    current: (trimmedClue: string, options?: { seedResult?: RecallResult }) => Promise<void>
  }
}

/** 解析本 Side Panel 所在窗口 id（失败 → null，消费时按无归属旧载荷放行）。 */
async function resolveSidePanelWindowId(): Promise<number | null> {
  try {
    const win = await chrome.windows.getCurrent()
    return typeof win?.id === 'number' ? win.id : null
  } catch {
    return null
  }
}

/** Side Panel 语音：handoff 消费 + 一次性自动听写/开页标志。 */
export function useSidepanelVoice(options: UseSidepanelVoiceOptions) {
  const { clue, clueInputRef, commitSendTurnBox } = options

  const {
    voiceDictationAutoSubmit,
    voiceOpenAutoOpenAfterResult,
    clearVoiceRecallAutoFlags,
    armVoiceRecallAutoFlags,
    settleStartDictationAttempt
  } = useVoiceRecallPanelAutoFlags()

  /**
   * handoff 消费世代：New find / 关会话抬升。
   * apply 入口捕获；await 后若已变 → 丢弃后续副作用（防跨会话污染）。
   */
  let handoffConsumerGeneration = 0

  /** New find / 会话复位：作废在途 handoff apply。 */
  function bumpHandoffConsumerGeneration(): void {
    handoffConsumerGeneration += 1
  }

  /** 测试用：读消费世代。 */
  function getHandoffConsumerGenerationForTests(): number {
    return handoffConsumerGeneration
  }

  /** 消费语音快捷键交接（start_dictation / show_result / restore_clue）；一次性，防重复。 */
  async function applyVoiceRecallHandoff(payload: VoiceRecallHandoffPayload): Promise<void> {
    const generation = handoffConsumerGeneration
    if (payload.kind === 'start_dictation') {
      if (generation !== handoffConsumerGeneration) {
        return
      }
      armVoiceRecallAutoFlags()
      await nextTick()
      if (generation !== handoffConsumerGeneration) {
        clearVoiceRecallAutoFlags()
        return
      }
      const started = clueInputRef.value?.startVoiceDictation?.() === true
      // 不支持 / 面板忙：立即清零，绝不留下自动提交/开页标志
      settleStartDictationAttempt(started)
      return
    }
    if (payload.kind === 'restore_clue') {
      if (generation !== handoffConsumerGeneration) {
        return
      }
      // Recall 失败退路：原文进 composer，可改再发；不 seed 空结果
      clue.value = payload.clue
      await nextTick()
      if (generation !== handoffConsumerGeneration) {
        return
      }
      clueInputRef.value?.focus()
      return
    }
    if (payload.kind === 'show_result') {
      if (generation !== handoffConsumerGeneration) {
        return
      }
      await commitSendTurnBox.current(payload.clue, { seedResult: payload.result })
      // New find 在 await 期间抬世代 → 不回填 / 不二次污染新会话
      if (generation !== handoffConsumerGeneration) {
        logger.info('SidePanel', '语音 handoff show_result 世代已失效，丢弃后续副作用')
        return
      }
      if (payload.restoreComposerClue) {
        // 零候选：结果区已诚实空态；线索填回 composer 供改写重试（commitSendTurn 会清空）
        clue.value = payload.clue
        await nextTick()
        if (generation !== handoffConsumerGeneration) {
          return
        }
        clueInputRef.value?.focus()
      }
    }
  }

  /** 带窗口归属的消费；非本窗结果不 remove、不串台。 */
  async function consumeAndApplyVoiceRecallHandoff(): Promise<boolean> {
    try {
      const windowId = await resolveSidePanelWindowId()
      const payload = await consumeVoiceRecallHandoff(
        typeof windowId === 'number' ? { windowId } : undefined
      )
      if (!payload) {
        return false
      }
      await applyVoiceRecallHandoff(payload)
      return true
    } catch {
      return false
    }
  }

  /** session 写入语音 handoff 时消费（面板已开时通知点击不会 remount）。 */
  function handleVoiceRecallHandoffStorageChanged(
    changes: Record<string, chrome.storage.StorageChange>,
    areaName: string
  ): void {
    if (areaName !== 'session') {
      return
    }
    const change = changes[VOICE_RECALL_HANDOFF_SESSION_KEY]
    if (!change || change.newValue == null) {
      return
    }
    void consumeAndApplyVoiceRecallHandoff()
  }

  return {
    voiceDictationAutoSubmit,
    voiceOpenAutoOpenAfterResult,
    clearVoiceRecallAutoFlags,
    armVoiceRecallAutoFlags,
    settleStartDictationAttempt,
    applyVoiceRecallHandoff,
    consumeAndApplyVoiceRecallHandoff,
    bumpHandoffConsumerGeneration,
    getHandoffConsumerGenerationForTests,
    handleVoiceRecallHandoffStorageChanged
  }
}

/**
 * Side Panel 语音快捷键交接 + 面板自动标志。
 * 从 use-sidepanel-page 机械抽出；经 DI 调 composer/recall，零行为。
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

  /** 消费语音快捷键交接（start_dictation / show_result / restore_clue）；一次性，防重复。 */
  async function applyVoiceRecallHandoff(payload: VoiceRecallHandoffPayload): Promise<void> {
    if (payload.kind === 'start_dictation') {
      armVoiceRecallAutoFlags()
      await nextTick()
      const started = clueInputRef.value?.startVoiceDictation?.() === true
      // 不支持 / 面板忙：立即清零，绝不留下自动提交/开页标志
      settleStartDictationAttempt(started)
      return
    }
    if (payload.kind === 'restore_clue') {
      // Recall 失败退路：原文进 composer，可改再发；不 seed 空结果
      clue.value = payload.clue
      await nextTick()
      clueInputRef.value?.focus()
      return
    }
    if (payload.kind === 'show_result') {
      await commitSendTurnBox.current(payload.clue, { seedResult: payload.result })
      if (payload.restoreComposerClue) {
        // 零候选：结果区已诚实空态；线索填回 composer 供改写重试（commitSendTurn 会清空）
        clue.value = payload.clue
        await nextTick()
        clueInputRef.value?.focus()
      }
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
    void (async () => {
      try {
        const payload = await consumeVoiceRecallHandoff()
        if (!payload) {
          return
        }
        await applyVoiceRecallHandoff(payload)
      } catch {
        // 忽略：交接失败不阻塞主路径
      }
    })()
  }

  return {
    voiceDictationAutoSubmit,
    voiceOpenAutoOpenAfterResult,
    clearVoiceRecallAutoFlags,
    armVoiceRecallAutoFlags,
    settleStartDictationAttempt,
    applyVoiceRecallHandoff,
    handleVoiceRecallHandoffStorageChanged
  }
}

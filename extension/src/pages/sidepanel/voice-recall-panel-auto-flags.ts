/**
 * Side Panel：语音快捷键面板 fallback 的一次性自动标志。
 * 仅当轮语音手势内有效；任意退出路径必须经 clearVoiceRecallAutoFlags（finally 语义）。
 */

import { ref, type Ref } from 'vue'

export type VoiceRecallPanelAutoFlags = {
  /** 静默停后自动提交 */
  voiceDictationAutoSubmit: Ref<boolean>
  /** 结果过信度门则自动新开标签 */
  voiceOpenAutoOpenAfterResult: Ref<boolean>
  clearVoiceRecallAutoFlags: () => void
  armVoiceRecallAutoFlags: () => void
  /** start_dictation 后：未真正开麦则立即清零 */
  settleStartDictationAttempt: (started: boolean) => void
}

/** 创建语音快捷键面板一次性自动标志（单一清零入口）。 */
export function useVoiceRecallPanelAutoFlags(): VoiceRecallPanelAutoFlags {
  const voiceDictationAutoSubmit = ref(false)
  const voiceOpenAutoOpenAfterResult = ref(false)

  function clearVoiceRecallAutoFlags(): void {
    voiceDictationAutoSubmit.value = false
    voiceOpenAutoOpenAfterResult.value = false
  }

  function armVoiceRecallAutoFlags(): void {
    voiceDictationAutoSubmit.value = true
    voiceOpenAutoOpenAfterResult.value = true
  }

  function settleStartDictationAttempt(started: boolean): void {
    if (!started) {
      clearVoiceRecallAutoFlags()
    }
  }

  return {
    voiceDictationAutoSubmit,
    voiceOpenAutoOpenAfterResult,
    clearVoiceRecallAutoFlags,
    armVoiceRecallAutoFlags,
    settleStartDictationAttempt
  }
}

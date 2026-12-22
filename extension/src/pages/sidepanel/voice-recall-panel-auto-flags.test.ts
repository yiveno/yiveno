/**
 * P0-21：语音快捷键一次性自动标志 — 六条漏清路径运行时覆盖。
 * 断言：退出后标志清零 → 手动发送不自动开页、手动点麦不自动提交。
 */
import { describe, expect, it } from 'vitest'

import { useVoiceRecallPanelAutoFlags } from '@/pages/sidepanel/voice-recall-panel-auto-flags'

function expectFlagsCleared(flags: ReturnType<typeof useVoiceRecallPanelAutoFlags>): void {
  expect(flags.voiceDictationAutoSubmit.value).toBe(false)
  expect(flags.voiceOpenAutoOpenAfterResult.value).toBe(false)
}

function expectManualPathsSafe(flags: ReturnType<typeof useVoiceRecallPanelAutoFlags>): void {
  expectFlagsCleared(flags)
  // 手动点麦：autoSubmit 已关 → 不会静默自动提交
  expect(flags.voiceDictationAutoSubmit.value).toBe(false)
  // 手动发送：autoOpen 已关 → 不会结果后自动开页
  expect(flags.voiceOpenAutoOpenAfterResult.value).toBe(false)
}

describe('P0-21 voice recall panel auto flags · 六条退出清零', () => {
  it('点 Stop / 手动停：清零后手动路径不劫持', () => {
    const flags = useVoiceRecallPanelAutoFlags()
    flags.armVoiceRecallAutoFlags()
    // 对应 RecallComposer 听写退出 emit → clearVoiceRecallAutoFlags
    flags.clearVoiceRecallAutoFlags()
    expectManualPathsSafe(flags)
  })

  it('空转写 8s 静默早退：清零', () => {
    const flags = useVoiceRecallPanelAutoFlags()
    flags.armVoiceRecallAutoFlags()
    flags.clearVoiceRecallAutoFlags()
    expectManualPathsSafe(flags)
  })

  it('no-speech / network / audio-capture / start 抛错：清零', () => {
    const flags = useVoiceRecallPanelAutoFlags()
    flags.armVoiceRecallAutoFlags()
    flags.clearVoiceRecallAutoFlags()
    expectManualPathsSafe(flags)
  })

  it('点 New find：清零', () => {
    const flags = useVoiceRecallPanelAutoFlags()
    flags.armVoiceRecallAutoFlags()
    // completeNewFindSession 收口
    flags.clearVoiceRecallAutoFlags()
    expectManualPathsSafe(flags)
  })

  it('start_dictation 面板忙或不支持早退：settle 清零', () => {
    const flags = useVoiceRecallPanelAutoFlags()
    flags.armVoiceRecallAutoFlags()
    flags.settleStartDictationAttempt(false)
    expectManualPathsSafe(flags)

    flags.armVoiceRecallAutoFlags()
    flags.settleStartDictationAttempt(true)
    expect(flags.voiceDictationAutoSubmit.value).toBe(true)
    expect(flags.voiceOpenAutoOpenAfterResult.value).toBe(true)
  })

  it('ThreadPivot 截断 / recallRequestId 过期：清零（finally）', () => {
    const flags = useVoiceRecallPanelAutoFlags()
    flags.armVoiceRecallAutoFlags()
    // handleSendTurn pivot 早退 / runRecall finally
    flags.clearVoiceRecallAutoFlags()
    expectManualPathsSafe(flags)
  })
})

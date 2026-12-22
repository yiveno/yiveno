/**
 * P0-21：RecallComposer 语音一次性自动标志 — 退出路径运行时必须 emit 清零。
 * 现有静态正则断言保留但不算覆盖证据。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { createApp, h, nextTick, ref, type App, type Ref } from 'vue'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

const composerSource = readFileSync(resolve(import.meta.dirname, 'RecallComposer.vue'), 'utf8')

type SpeechStatus = 'idle' | 'listening' | 'requesting_permission'
type StopReason = 'silence' | 'manual' | 'cancel' | 'submit' | null

const speechHarness = vi.hoisted(() => {
  const box: {
    status: Ref<SpeechStatus> | null
    lastStopReason: Ref<StopReason> | null
    lastErrorKey: Ref<string | null> | null
    supported: boolean
    toggleListening: ReturnType<typeof vi.fn>
    cancelListening: ReturnType<typeof vi.fn>
    endSessionForSend: ReturnType<typeof vi.fn>
  } = {
    status: null,
    lastStopReason: null,
    lastErrorKey: null,
    supported: true,
    toggleListening: vi.fn(),
    cancelListening: vi.fn(),
    endSessionForSend: vi.fn()
  }
  return box
})

vi.mock('@/pages/sidepanel/use-composer-speech-dictation', async () => {
  const vue = await import('vue')
  const status = vue.ref<SpeechStatus>('idle')
  const lastStopReason = vue.ref<StopReason>(null)
  const lastErrorKey = vue.ref<string | null>(null)
  speechHarness.status = status
  speechHarness.lastStopReason = lastStopReason
  speechHarness.lastErrorKey = lastErrorKey
  speechHarness.toggleListening = vi.fn(() => {
    if (status.value === 'listening') {
      lastStopReason.value = 'manual'
      status.value = 'idle'
      return
    }
    lastStopReason.value = null
    status.value = 'listening'
  })
  speechHarness.cancelListening = vi.fn(() => {
    lastStopReason.value = 'cancel'
    status.value = 'idle'
  })
  speechHarness.endSessionForSend = vi.fn(() => {
    lastStopReason.value = 'submit'
    status.value = 'idle'
  })
  return {
    shouldToastSpeechSilenceStop: () => false,
    useComposerSpeechDictation: () => ({
      supported: speechHarness.supported,
      status,
      lastStopReason,
      lastErrorKey,
      caretAfterInsert: vue.ref(null),
      permissionBusy: vue.ref(false),
      micStream: vue.ref(null),
      endSessionForSend: speechHarness.endSessionForSend,
      cancelListening: speechHarness.cancelListening,
      toggleListening: speechHarness.toggleListening,
      allowMicrophoneFromPanel: vi.fn(),
      dismissPermissionPrompt: vi.fn()
    })
  }
})

vi.mock('@/pages/sidepanel/use-voice-input-meter', async () => {
  const vue = await import('vue')
  return {
    useVoiceInputMeter: () => ({
      level: vue.ref(0.3),
      barLevels: vue.ref([0.2, 0.4, 0.3]),
      ambientOnly: vue.ref(false)
    })
  }
})

vi.mock('@/ui/use-app-toast', () => ({
  useAppToast: () => ({
    info: vi.fn(),
    warning: vi.fn(),
    error: vi.fn()
  })
}))

vi.mock('@/infrastructure/i18n/t', () => ({
  t: (key: string) => key
}))

vi.mock('@/infrastructure/messaging/background-client', () => ({
  navigateActiveTab: vi.fn()
}))

beforeAll(() => {
  vi.stubGlobal('chrome', {
    runtime: { getURL: (path: string) => `chrome-extension://test/${path}` },
    i18n: {
      getMessage: (key: string) => key,
      getUILanguage: () => 'en'
    }
  })
})

import RecallComposer from '@/pages/sidepanel/components/RecallComposer.vue'

describe('RecallComposer 语音自动标志 · 源码契约（保留，非覆盖证据）', () => {
  it('仍 emit voice-auto-flags-clear', () => {
    expect(composerSource).toContain("emit('voice-auto-flags-clear')")
  })
})

describe('RecallComposer 语音自动标志 · 运行时退出清零', () => {
  const mounts: Array<{ app: App; root: HTMLElement }> = []

  afterEach(() => {
    speechHarness.supported = true
    if (speechHarness.status) {
      speechHarness.status.value = 'idle'
    }
    if (speechHarness.lastStopReason) {
      speechHarness.lastStopReason.value = null
    }
    if (speechHarness.lastErrorKey) {
      speechHarness.lastErrorKey.value = null
    }
    speechHarness.toggleListening.mockClear()
    speechHarness.cancelListening.mockClear()
    speechHarness.endSessionForSend.mockClear()
    for (const m of mounts.splice(0)) {
      m.app.unmount()
      m.root.remove()
    }
  })

  async function mountWithAutoFlags(): Promise<{
    root: HTMLElement
    model: Ref<string>
    autoSubmit: Ref<boolean>
    clearCount: { n: number }
    sendCount: { n: number }
    composerRef: Ref<{ startVoiceDictation: () => boolean } | null>
  }> {
    const root = document.createElement('div')
    document.body.appendChild(root)
    const model = ref('')
    const autoSubmit = ref(true)
    const clearCount = { n: 0 }
    const sendCount = { n: 0 }
    const composerRef = ref<{ startVoiceDictation: () => boolean } | null>(null)

    const app = createApp({
      setup() {
        return () =>
          h(RecallComposer, {
            ref: composerRef,
            modelValue: model.value,
            'onUpdate:modelValue': (value: string) => {
              model.value = value
            },
            ariaLabel: 'Clue',
            placeholder: 'Type a clue',
            sendLabel: 'Send',
            voiceStartLabel: 'Start voice',
            voiceStopLabel: 'Stop voice',
            voiceUnavailableLabel: 'Unavailable',
            autoSubmitOnSilence: autoSubmit.value,
            'onVoice-auto-flags-clear': () => {
              clearCount.n += 1
              autoSubmit.value = false
            },
            onSend: () => {
              sendCount.n += 1
            }
          })
      }
    })
    app.mount(root)
    mounts.push({ app, root })
    await nextTick()
    return { root, model, autoSubmit, clearCount, sendCount, composerRef }
  }

  async function enterListening(root: HTMLElement): Promise<void> {
    const voiceButton = root.querySelector('.recall-voice-button') as HTMLButtonElement | null
    expect(voiceButton).toBeTruthy()
    voiceButton!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    voiceButton!.click()
    await nextTick()
    await nextTick()
    expect(speechHarness.status?.value).toBe('listening')
  }

  it('点 Stop 钮：emit 清零；之后不会因 autoSubmit 自动发送', async () => {
    const { root, autoSubmit, clearCount, sendCount } = await mountWithAutoFlags()
    await enterListening(root)

    const stopButton = root.querySelector('.recall-voice-button') as HTMLButtonElement
    stopButton.click()
    await nextTick()
    await nextTick()

    expect(speechHarness.status?.value).toBe('idle')
    expect(clearCount.n).toBeGreaterThanOrEqual(1)
    expect(autoSubmit.value).toBe(false)
    expect(sendCount.n).toBe(0)
  })

  it('空转写静默早退：emit 清零且不自动发送', async () => {
    const { autoSubmit, clearCount, sendCount, model } = await mountWithAutoFlags()
    speechHarness.status!.value = 'listening'
    await nextTick()
    model.value = ''
    speechHarness.lastStopReason!.value = 'silence'
    speechHarness.status!.value = 'idle'
    await nextTick()
    await nextTick()

    expect(clearCount.n).toBeGreaterThanOrEqual(1)
    expect(autoSubmit.value).toBe(false)
    expect(sendCount.n).toBe(0)
  })

  it('no-speech 类错误收口：emit 清零', async () => {
    const { clearCount, autoSubmit } = await mountWithAutoFlags()
    speechHarness.status!.value = 'listening'
    await nextTick()
    speechHarness.lastErrorKey!.value = 'sidepanel_voice_error_no_speech'
    speechHarness.lastStopReason!.value = 'manual'
    speechHarness.status!.value = 'idle'
    await nextTick()
    await nextTick()

    expect(clearCount.n).toBeGreaterThanOrEqual(1)
    expect(autoSubmit.value).toBe(false)
  })

  it('startVoiceDictation 不支持早退：返回 false（供面板 settle 清零）', async () => {
    speechHarness.supported = false
    const { composerRef, clearCount } = await mountWithAutoFlags()
    expect(composerRef.value?.startVoiceDictation).toBeTypeOf('function')
    const started = composerRef.value!.startVoiceDictation()
    expect(started).toBe(false)
    // 清零由 SidePanel settleStartDictationAttempt(false) 负责；组件须返回 false
    expect(clearCount.n).toBe(0)
  })

  it('有文案静默自动提交：保留标志（不在此清），仍 emit send', async () => {
    const { clearCount, sendCount, model, autoSubmit } = await mountWithAutoFlags()
    speechHarness.status!.value = 'listening'
    await nextTick()
    model.value = 'retention notes'
    speechHarness.lastStopReason!.value = 'silence'
    speechHarness.status!.value = 'idle'
    await nextTick()
    await nextTick()

    expect(sendCount.n).toBe(1)
    // 成功自动提交路径：标志留给 SidePanel runRecall finally / 开页消费
    expect(autoSubmit.value).toBe(true)
    expect(clearCount.n).toBe(0)
  })
})

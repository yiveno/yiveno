/**
 * P1-15①：getUserMedia 在途点 Stop → 不得开录；Stop 意图世代号优先。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick, ref } from 'vue'

import type { BrowserSpeechRecognition } from '@/infrastructure/speech/browser-speech-recognition'

const createBrowserSpeechRecognition = vi.fn()
const isBrowserSpeechRecognitionAvailable = vi.fn()
const requestExtensionMicrophoneAccess = vi.fn()

vi.mock('@/infrastructure/speech/browser-speech-recognition', async () => {
  const actual = await vi.importActual<
    typeof import('@/infrastructure/speech/browser-speech-recognition')
  >('@/infrastructure/speech/browser-speech-recognition')
  return {
    ...actual,
    createBrowserSpeechRecognition: (...args: unknown[]) => createBrowserSpeechRecognition(...args),
    isBrowserSpeechRecognitionAvailable: (...args: unknown[]) =>
      isBrowserSpeechRecognitionAvailable(...args)
  }
})

vi.mock('@/infrastructure/browser/microphone-permission', () => ({
  requestExtensionMicrophoneAccess: (...args: unknown[]) =>
    requestExtensionMicrophoneAccess(...args),
  openExtensionMicrophoneSiteSettings: vi.fn()
}))

vi.mock('@/infrastructure/i18n/t', () => ({
  t: (key: string) => key,
  getEffectiveUiLocale: () => 'en'
}))

vi.mock('@/ui/use-app-toast', () => ({
  showAppToast: vi.fn()
}))

vi.mock('@/infrastructure/logging/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}))

function makeRecognition(): BrowserSpeechRecognition {
  return {
    continuous: true,
    interimResults: true,
    lang: 'en-US',
    start: vi.fn(),
    stop: vi.fn(),
    abort: vi.fn(),
    onresult: null,
    onerror: null,
    onend: null
  }
}

describe('useComposerSpeechDictation Stop 意图世代（getUserMedia 在途）', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    isBrowserSpeechRecognitionAvailable.mockReturnValue(true)
    requestExtensionMicrophoneAccess.mockResolvedValue('granted')
  })

  it('getUserMedia 在途点 Stop：权限返回后释放轨道且 recognition.start 不调用', async () => {
    const recognition = makeRecognition()
    createBrowserSpeechRecognition.mockReturnValue(recognition)

    let resolveGetUserMedia: ((stream: MediaStream) => void) | undefined
    const trackStop = vi.fn()
    const pendingStream = {
      getTracks: () => [{ stop: trackStop }]
    } as unknown as MediaStream

    vi.stubGlobal('navigator', {
      mediaDevices: {
        getUserMedia: vi.fn(
          () =>
            new Promise<MediaStream>(resolve => {
              resolveGetUserMedia = resolve
            })
        )
      }
    })

    const { useComposerSpeechDictation } =
      await import('@/pages/sidepanel/use-composer-speech-dictation')
    const speech = useComposerSpeechDictation({
      model: ref(''),
      disabled: ref(false)
    })

    speech.toggleListening()
    expect(speech.status.value).toBe('listening')
    await nextTick()
    await Promise.resolve()
    expect(resolveGetUserMedia).toBeTypeOf('function')

    // 权限弹窗未关：用户点 Stop
    speech.stopListening('manual')
    expect(speech.lastStopReason.value).toBe('manual')

    resolveGetUserMedia!(pendingStream)
    await nextTick()
    await Promise.resolve()
    await Promise.resolve()

    expect(trackStop).toHaveBeenCalled()
    expect(recognition.start).not.toHaveBeenCalled()
    expect(speech.micStream.value).toBeNull()
    expect(speech.status.value).toBe('idle')
  })
})

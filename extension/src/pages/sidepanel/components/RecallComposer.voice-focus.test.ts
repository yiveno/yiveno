/**
 * RecallComposer：语音听写态焦点进出（源码契约 + 轻量挂载）。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { createApp, h, nextTick, ref, type App, type Ref } from 'vue'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

const composerSource = readFileSync(resolve(import.meta.dirname, 'RecallComposer.vue'), 'utf8')

type SpeechStatus = 'idle' | 'listening'

const speechHarness = vi.hoisted(() => {
  const box: {
    status: Ref<SpeechStatus> | null
    toggleListening: ReturnType<typeof vi.fn>
  } = {
    status: null,
    toggleListening: vi.fn()
  }
  return box
})

vi.mock('@/pages/sidepanel/use-composer-speech-dictation', async () => {
  const vue = await import('vue')
  const status = vue.ref<SpeechStatus>('idle')
  speechHarness.status = status
  speechHarness.toggleListening = vi.fn(() => {
    status.value = status.value === 'listening' ? 'idle' : 'listening'
  })
  return {
    shouldToastSpeechSilenceStop: () => false,
    useComposerSpeechDictation: () => ({
      supported: true,
      status,
      lastStopReason: vue.ref(null),
      lastErrorKey: vue.ref(null),
      caretAfterInsert: vue.ref(null),
      permissionBusy: vue.ref(false),
      endSessionForSend: vi.fn(),
      cancelListening: vi.fn(() => {
        status.value = 'idle'
      }),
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

describe('RecallComposer 语音焦点 · 源码契约', () => {
  it('听写面常驻 listening 态且 tabindex=-1，进入时 focus 听写面', () => {
    expect(composerSource).toContain('listeningSurfaceRef')
    expect(composerSource).toMatch(/v-if="isListening"/)
    expect(composerSource).toContain('tabindex="-1"')
    expect(composerSource).toContain('listeningSurfaceRef.value?.focus()')
    expect(composerSource).toContain('focusWithCaretAt')
  })
})

describe('RecallComposer 语音焦点 · 挂载', () => {
  const mounts: Array<{ app: App; root: HTMLElement }> = []

  afterEach(() => {
    if (speechHarness.status) {
      speechHarness.status.value = 'idle'
    }
    speechHarness.toggleListening.mockClear()
    for (const m of mounts.splice(0)) {
      m.app.unmount()
      m.root.remove()
    }
  })

  it('进入听写态焦点在听写面；退出后焦点回编辑器，不落 body', async () => {
    const root = document.createElement('div')
    document.body.appendChild(root)
    const model = ref('hello clue')
    const app = createApp({
      setup() {
        return () =>
          h(RecallComposer, {
            modelValue: model.value,
            'onUpdate:modelValue': (value: string) => {
              model.value = value
            },
            ariaLabel: 'Clue',
            placeholder: 'Type a clue',
            sendLabel: 'Send',
            voiceStartLabel: 'Start voice',
            voiceStopLabel: 'Stop voice',
            voiceUnavailableLabel: 'Unavailable'
          })
      }
    })
    app.mount(root)
    mounts.push({ app, root })
    await nextTick()

    const editor = root.querySelector('.recall-input') as HTMLElement | null
    expect(editor).toBeTruthy()
    editor!.focus()
    expect(document.activeElement).toBe(editor)

    const voiceButton = root.querySelector('.recall-voice-button') as HTMLButtonElement | null
    expect(voiceButton).toBeTruthy()
    voiceButton!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    voiceButton!.click()
    await nextTick()
    await nextTick()

    expect(speechHarness.status?.value).toBe('listening')
    const surface = root.querySelector('.recall-voice-listening') as HTMLElement | null
    expect(surface).toBeTruthy()
    expect(surface?.getAttribute('tabindex')).toBe('-1')
    expect(document.activeElement).toBe(surface)
    expect(document.activeElement).not.toBe(document.body)

    voiceButton!.click()
    await nextTick()
    await nextTick()
    expect(speechHarness.status?.value).toBe('idle')
    await vi.waitFor(() => {
      expect(document.activeElement).toBe(root.querySelector('.recall-input'))
    })
    expect(document.activeElement).not.toBe(document.body)
  })
})

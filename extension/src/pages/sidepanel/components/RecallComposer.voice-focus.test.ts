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
    // CLS：听写面 v-show 常驻（禁 v-if 卸挂致壳高坍缩）
    expect(composerSource).toMatch(/v-show="isListening"/)
    expect(composerSource).not.toMatch(/v-if="isListening"/)
    expect(composerSource).toContain('tabindex="-1"')
    expect(composerSource).toContain('listeningSurfaceRef.value?.focus()')
    expect(composerSource).toContain('focusWithCaretAt')
    expect(composerSource).toContain('data-voice-phase')
    expect(composerSource).toContain('recall-voice-transcript__placeholder')
  })

  it('听写中 window keydown：Enter 发送、Esc 取消并清语音自动标志', () => {
    expect(composerSource).toContain('handleListeningKeydown')
    expect(composerSource).toContain("event.key === 'Enter'")
    expect(composerSource).toContain("event.key === 'Escape'")
    expect(composerSource).toContain("emit('voice-auto-flags-clear')")
    expect(composerSource).toContain('endSessionForSend')
  })

  it('听写几何：两行骨架、禁英雄独立行、对齐输入单行 22；壳 chrome 定高', () => {
    expect(composerSource).toContain("'cancel meter end'")
    expect(composerSource).toContain('--voice-transcript-line: 22px')
    expect(composerSource).toContain('--voice-meter-bar-h: 28px')
    expect(composerSource).toContain('--recall-composer-chrome-min')
    expect(composerSource).toMatch(
      /\.recall-composer-shell\s*\{[\s\S]*?min-height:\s*var\(--recall-composer-chrome-min\)/
    )
    expect(composerSource).not.toContain('recall-voice-meter--hero')
    expect(composerSource).not.toContain('--voice-meter-hero-h')
    expect(composerSource).not.toContain('meter meter meter')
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

  it('退出听写前 releaseFocusFromSubtree（防 aria-hidden 滞留焦点）', () => {
    expect(composerSource).toContain('releaseFocusFromSubtree')
    expect(composerSource).toContain(
      'releaseFocusFromSubtree(listeningSurfaceRef.value, editorRef.value)'
    )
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
    expect(surface?.getAttribute('data-voice-phase')).toBe('transcribing')
    expect(surface?.querySelector('.recall-voice-transcript')).toBeTruthy()
    expect(document.activeElement).toBe(surface)
    expect(document.activeElement).not.toBe(document.body)

    // 听写壳重建停止钮：须重新查询，勿持 idle 态节点引用
    const stopButton = root.querySelector('.recall-voice-button') as HTMLButtonElement | null
    expect(stopButton).toBeTruthy()
    stopButton!.click()
    await nextTick()
    await nextTick()
    expect(speechHarness.status?.value).toBe('idle')
    await vi.waitFor(() => {
      expect(document.activeElement).toBe(root.querySelector('.recall-input'))
    })
    expect(document.activeElement).not.toBe(document.body)
  })

  it('空转写态：一行占位「正在听…」且 data-voice-phase=empty', async () => {
    const root = document.createElement('div')
    document.body.appendChild(root)
    const model = ref('')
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

    const voiceButton = root.querySelector('.recall-voice-button') as HTMLButtonElement | null
    voiceButton!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    voiceButton!.click()
    await nextTick()
    await nextTick()

    const surface = root.querySelector('.recall-voice-listening') as HTMLElement | null
    expect(surface?.getAttribute('data-voice-phase')).toBe('empty')
    const placeholder = surface?.querySelector('.recall-voice-transcript__placeholder')
    expect(placeholder?.textContent).toBe('sidepanel_voice_listening')
    const meter = surface?.querySelector('.recall-voice-meter')
    expect(meter).toBeTruthy()
    expect(meter?.classList.contains('recall-voice-meter--hero')).toBe(false)
    expect(surface?.querySelector('.recall-voice-cancel')).toBeTruthy()
    expect(surface?.querySelector('.recall-voice-actions__end')).toBeTruthy()
  })

  it('有转写：波形仍在底栏中列，几何类与空态同骨架', async () => {
    const root = document.createElement('div')
    document.body.appendChild(root)
    const model = ref('你在干什么')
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

    const voiceButton = root.querySelector('.recall-voice-button') as HTMLButtonElement | null
    voiceButton!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    voiceButton!.click()
    await nextTick()
    await nextTick()

    const surface = root.querySelector('.recall-voice-listening') as HTMLElement | null
    expect(surface?.getAttribute('data-voice-phase')).toBe('transcribing')
    const meter = surface?.querySelector('.recall-voice-meter')
    expect(meter?.classList.contains('recall-voice-meter--hero')).toBe(false)
    expect(meter?.classList.contains('recall-voice-meter--inline')).toBe(false)
    expect(composerSource).toContain('--voice-transcript-max-h')
    expect(composerSource).not.toContain('voice-transcript-expanded-h')
    expect(composerSource).toMatch(/\.recall-composer-shell:focus-within\s*\{[^}]*outline:\s*none/s)
  })
})

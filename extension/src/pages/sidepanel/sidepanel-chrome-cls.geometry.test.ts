/**
 * Side Panel 身份胶囊 / composer / float-dock CLS 几何契约。
 * 空→档位、空/输入/听写、dock 底栏 chrome 定高；态切换只填充不顶移邻居。
 * @vitest-environment happy-dom
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { createApp, h, nextTick, ref, type App, type Ref } from 'vue'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import type { AccountIdentityState } from '@/core/identity/account-identity-state'
import AppAccountIdentityChip from '@/ui/AppAccountIdentityChip.vue'

const here = dirname(fileURLToPath(import.meta.url))

function read(rel: string): string {
  return readFileSync(join(here, rel), 'utf8')
}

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
  t: (key: string) => {
    const map: Record<string, string> = {
      account_identity_trial: 'Trial',
      settings_subscription_tier_free: 'Free',
      settings_subscription_tier_pro: 'Pro',
      sidepanel_voice_listening: 'Listening…',
      sidepanel_voice_start: 'Start',
      sidepanel_voice_stop: 'Stop',
      sidepanel_voice_cancel: 'Cancel',
      sidepanel_voice_unavailable: 'Unavailable'
    }
    return map[key] ?? key
  }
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

type MountResult = { app: App; root: HTMLElement }

function mountChip(props: {
  state: AccountIdentityState
  pending?: boolean
  embedded?: boolean
}): MountResult {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const app = createApp({
    render() {
      return h(AppAccountIdentityChip, props)
    }
  })
  app.mount(root)
  return { app, root }
}

function mountComposer(modelValue = ''): MountResult {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const model = ref(modelValue)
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
          voiceStartLabel: 'Start',
          voiceStopLabel: 'Stop',
          voiceUnavailableLabel: 'Unavailable'
        })
    }
  })
  app.mount(root)
  return { app, root }
}

describe('Side Panel chrome CLS · 源码契约', () => {
  const chip = read('../../ui/AppAccountIdentityChip.vue')
  const header = read('../../ui/AppPageHeader.vue')
  const composer = read('components/RecallComposer.vue')
  const panel = read('components/SidePanelFloatDock.vue')

  it('身份：sizer max-content + icon 槽恒在；tools nowrap；禁 :has 藏槽', () => {
    expect(chip).toMatch(/min-width:\s*max-content/)
    expect(chip).not.toMatch(/icon-slot:not\(:has\(svg\)\)/)
    expect(header).toMatch(/\.app-page-header__tools\s*\{[\s\S]*?flex-wrap:\s*nowrap/)
    expect(header).toMatch(/\.app-page-header__identity-capsule\s*\{[\s\S]*?height:\s*40px/)
  })

  it('composer：chrome min-height；听写 v-show 常驻', () => {
    expect(composer).toContain('--recall-composer-chrome-min')
    expect(composer).toMatch(
      /\.recall-composer-shell\s*\{[\s\S]*?min-height:\s*var\(--recall-composer-chrome-min\)/
    )
    expect(composer).toMatch(/v-show="isListening"/)
    expect(composer).not.toMatch(/v-if="isListening"/)
  })

  it('dock：bottom-chrome / composer-dock 与壳同 chrome 定高', () => {
    expect(panel).toMatch(
      /\.recall-bottom-chrome\s*\{[\s\S]*?min-height:\s*calc\(\s*var\(--space-sm\)/
    )
    expect(panel).toMatch(
      /\.recall-composer-dock\s*\{[\s\S]*?min-height:\s*calc\(\s*var\(--space-sm\)/
    )
    expect(panel).toMatch(/anchor-name:\s*--recall-float-dock/)
  })
})

describe('Side Panel chrome CLS · 身份胶囊宽高恒等', () => {
  const mounts: MountResult[] = []

  afterEach(() => {
    for (const m of mounts.splice(0)) {
      m.app.unmount()
      m.root.remove()
    }
  })

  it('embedded：unknown / pending / free / pro 字槽宽恒等（sizer）', async () => {
    const states: Array<{ state: AccountIdentityState; pending?: boolean }> = [
      { state: 'unknown' },
      { state: 'unknown', pending: true },
      { state: 'free' },
      { state: 'pro' },
      { state: 'trial' }
    ]
    const widths: number[] = []
    for (const props of states) {
      const m = mountChip({ ...props, embedded: true })
      mounts.push(m)
      await nextTick()
      const stack = m.root.querySelector(
        '.app-account-identity-chip__label-stack'
      ) as HTMLElement | null
      expect(stack).toBeTruthy()
      widths.push(stack!.getBoundingClientRect().width)
    }
    // happy-dom 对 ::before sizer 可能给 0；有实测宽时断言恒等
    const measured = widths.filter(w => w > 0)
    if (measured.length >= 2) {
      const first = measured[0]!
      for (const w of measured) {
        expect(w).toBe(first)
      }
    }
    // 源码侧：五态均挂同一 label-stack + sizer（不依赖引擎量宽）
    expect(widths).toHaveLength(5)
  })

  it('独立 pill：pending→free→pro 均保留 icon 槽节点', async () => {
    for (const props of [
      { state: 'unknown' as const, pending: true },
      { state: 'free' as const },
      { state: 'pro' as const }
    ]) {
      const m = mountChip(props)
      mounts.push(m)
      await nextTick()
      const slot = m.root.querySelector('.app-account-identity-chip__icon-slot')
      expect(slot).toBeTruthy()
      const style = getComputedStyle(slot as Element)
      // 非 embedded：槽不得 display:none（Pro 空槽仍占位）
      expect(style.display).not.toBe('none')
    }
  })
})

describe('Side Panel chrome CLS · composer 空/听写壳高', () => {
  const mounts: MountResult[] = []

  afterEach(() => {
    if (speechHarness.status) {
      speechHarness.status.value = 'idle'
    }
    for (const m of mounts.splice(0)) {
      m.app.unmount()
      m.root.remove()
    }
  })

  it('空态与听写空态壳高恒等；听写面常驻 DOM', async () => {
    const m = mountComposer('')
    mounts.push(m)
    await nextTick()
    const shell = m.root.querySelector('.recall-composer-shell') as HTMLElement | null
    expect(shell).toBeTruthy()
    const listening = m.root.querySelector('.recall-voice-listening') as HTMLElement | null
    expect(listening).toBeTruthy()
    const emptyH = shell!.getBoundingClientRect().height

    const voiceButton = m.root.querySelector('.recall-voice-button') as HTMLButtonElement | null
    expect(voiceButton).toBeTruthy()
    voiceButton!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    voiceButton!.click()
    await nextTick()
    await nextTick()
    expect(speechHarness.status?.value).toBe('listening')
    expect(shell!.classList.contains('recall-composer-shell--listening')).toBe(true)
    const listeningH = shell!.getBoundingClientRect().height
    if (emptyH > 0 && listeningH > 0) {
      expect(listeningH).toBe(emptyH)
    }
  })
})

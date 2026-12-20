/**
 * @vitest-environment happy-dom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ACCENT_DOM_ATTR, ACCENT_LOCAL_STORAGE_KEY } from '@/core/settings/accent-preference'
import { COLOR_MODE_LOCAL_STORAGE_KEY, COLOR_SCHEME_DOM_ATTR } from '@/core/settings/color-mode'
import { USER_SETTINGS_STORAGE_KEY } from '@/core/settings/user-settings-model'

const getUserSettingsMock = vi.hoisted(() => vi.fn())
const addStorageListener = vi.hoisted(() => vi.fn())
const removeStorageListener = vi.hoisted(() => vi.fn())

vi.mock('@/infrastructure/settings/user-settings-service', () => ({
  getUserSettings: (...args: unknown[]) => getUserSettingsMock(...args)
}))

vi.stubGlobal('chrome', {
  storage: {
    onChanged: {
      addListener: addStorageListener,
      removeListener: removeStorageListener
    }
  }
})

import {
  installExtensionColorMode,
  resetExtensionColorModeForTests
} from '@/ui/color-mode/install-extension-color-mode'

type StorageChangedListener = (
  changes: Record<string, chrome.storage.StorageChange>,
  areaName: string
) => void

function getStorageChangedListeners(): StorageChangedListener[] {
  return addStorageListener.mock.calls.map(call => call[0] as StorageChangedListener)
}

describe('installExtensionColorMode 跨面同步', () => {
  beforeEach(() => {
    resetExtensionColorModeForTests()
    document.documentElement.removeAttribute(ACCENT_DOM_ATTR)
    document.documentElement.removeAttribute(COLOR_SCHEME_DOM_ATTR)
    localStorage.removeItem(ACCENT_LOCAL_STORAGE_KEY)
    localStorage.removeItem(COLOR_MODE_LOCAL_STORAGE_KEY)
    getUserSettingsMock.mockReset()
    getUserSettingsMock.mockResolvedValue({
      colorModePreference: 'system',
      accentPreference: 'sage'
    })
    addStorageListener.mockClear()
    removeStorageListener.mockClear()
  })

  afterEach(() => {
    resetExtensionColorModeForTests()
  })

  it('chrome.storage.onChanged 热切 Accent / 颜色模式', async () => {
    installExtensionColorMode()
    await Promise.resolve()

    const listeners = getStorageChangedListeners()
    expect(listeners.length).toBeGreaterThanOrEqual(1)

    listeners[0]!(
      {
        [USER_SETTINGS_STORAGE_KEY]: {
          newValue: {
            colorModePreference: 'dark',
            accentPreference: 'blue'
          }
        }
      },
      'local'
    )

    expect(document.documentElement.getAttribute(ACCENT_DOM_ATTR)).toBe('blue')
    expect(document.documentElement.getAttribute(COLOR_SCHEME_DOM_ATTR)).toBe('dark')
    expect(localStorage.getItem(ACCENT_LOCAL_STORAGE_KEY)).toBe('blue')
    expect(localStorage.getItem(COLOR_MODE_LOCAL_STORAGE_KEY)).toBe('dark')
  })

  it('window storage 镜像事件热切（乐观写其它页）', async () => {
    installExtensionColorMode()
    await Promise.resolve()

    window.dispatchEvent(
      new StorageEvent('storage', {
        key: ACCENT_LOCAL_STORAGE_KEY,
        newValue: 'rose'
      })
    )
    expect(document.documentElement.getAttribute(ACCENT_DOM_ATTR)).toBe('rose')

    window.dispatchEvent(
      new StorageEvent('storage', {
        key: COLOR_MODE_LOCAL_STORAGE_KEY,
        newValue: 'light'
      })
    )
    expect(document.documentElement.getAttribute(COLOR_SCHEME_DOM_ATTR)).toBe('light')
  })

  it('迟到的 getUserSettings 不得盖掉更新的 onChanged', async () => {
    let resolveGet:
      ((value: { colorModePreference: string; accentPreference: string }) => void) | null = null
    getUserSettingsMock.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          resolveGet = resolve
        })
    )

    installExtensionColorMode()
    await vi.waitFor(() => {
      expect(resolveGet).not.toBeNull()
    })

    const listeners = getStorageChangedListeners()
    expect(listeners.length).toBeGreaterThanOrEqual(1)

    // 首帧 get 仍在途时，权威变更先到
    listeners[0]!(
      {
        [USER_SETTINGS_STORAGE_KEY]: {
          newValue: {
            colorModePreference: 'dark',
            accentPreference: 'teal'
          }
        }
      },
      'local'
    )
    expect(document.documentElement.getAttribute(ACCENT_DOM_ATTR)).toBe('teal')

    // 迟到的旧快照
    resolveGet!({
      colorModePreference: 'system',
      accentPreference: 'sage'
    })
    await vi.waitFor(() => {
      expect(document.documentElement.getAttribute(ACCENT_DOM_ATTR)).toBe('teal')
    })
    expect(document.documentElement.getAttribute(COLOR_SCHEME_DOM_ATTR)).toBe('dark')
  })

  it('visibilitychange=visible 时重读 chrome.storage 自愈', async () => {
    installExtensionColorMode()
    await vi.waitFor(() => {
      expect(getUserSettingsMock).toHaveBeenCalledTimes(1)
    })
    await vi.waitFor(() => {
      expect(document.documentElement.getAttribute(ACCENT_DOM_ATTR)).toBe('sage')
    })

    getUserSettingsMock.mockResolvedValueOnce({
      colorModePreference: 'light',
      accentPreference: 'violet'
    })

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible'
    })
    document.dispatchEvent(new Event('visibilitychange'))

    await vi.waitFor(() => {
      expect(document.documentElement.getAttribute(ACCENT_DOM_ATTR)).toBe('violet')
    })
    expect(document.documentElement.getAttribute(COLOR_SCHEME_DOM_ATTR)).toBe('light')
  })
})

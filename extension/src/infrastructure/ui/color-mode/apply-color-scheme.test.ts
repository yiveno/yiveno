import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  applyColorModePreferenceToDocument,
  applyColorSchemeToElement,
  readColorModePreferenceMirror,
  resolveSchemeFromPreference,
  writeColorModePreferenceMirror
} from '@/infrastructure/ui/color-mode/apply-color-scheme'
import { COLOR_SCHEME_DOM_ATTR } from '@/core/settings/color-mode'

describe('apply-color-scheme', () => {
  afterEach(() => {
    document.documentElement.removeAttribute(COLOR_SCHEME_DOM_ATTR)
    document.documentElement.style.colorScheme = ''
    try {
      localStorage.clear()
    } catch {
      // ignore
    }
  })

  it('resolveSchemeFromPreference 尊重强制档与媒体', () => {
    expect(resolveSchemeFromPreference('light', true)).toBe('light')
    expect(resolveSchemeFromPreference('dark', false)).toBe('dark')
    expect(resolveSchemeFromPreference('system', true)).toBe('dark')
    expect(resolveSchemeFromPreference('system', false)).toBe('light')
  })

  it('applyColorSchemeToElement 写入属性与 colorScheme', () => {
    const el = document.createElement('div')
    applyColorSchemeToElement(el, 'dark')
    expect(el.getAttribute(COLOR_SCHEME_DOM_ATTR)).toBe('dark')
    expect(el.style.colorScheme).toBe('dark')
  })

  it('applyColorModePreferenceToDocument 写镜像并可强制浅色', () => {
    const matchMediaSpy = vi.spyOn(window, 'matchMedia').mockImplementation(
      (query: string) =>
        ({
          matches: query.includes('dark'),
          media: query,
          onchange: null,
          addListener: vi.fn(),
          removeListener: vi.fn(),
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          dispatchEvent: vi.fn()
        }) as MediaQueryList
    )

    const scheme = applyColorModePreferenceToDocument('light')
    expect(scheme).toBe('light')
    expect(document.documentElement.getAttribute(COLOR_SCHEME_DOM_ATTR)).toBe('light')
    expect(readColorModePreferenceMirror()).toBe('light')

    matchMediaSpy.mockRestore()
  })

  it('write/read 镜像往返', () => {
    writeColorModePreferenceMirror('dark')
    expect(readColorModePreferenceMirror()).toBe('dark')
  })
})

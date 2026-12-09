/**
 * @vitest-environment happy-dom
 */
import { afterEach, describe, expect, it } from 'vitest'

import { ACCENT_DOM_ATTR, ACCENT_LOCAL_STORAGE_KEY } from '@/core/settings/accent-preference'
import {
  ACCENT_CHANGED_EVENT,
  applyAccentPreferenceToDocument,
  applyAccentPreferenceToElement,
  readAccentPreferenceMirror,
  writeAccentPreferenceMirror
} from '@/infrastructure/ui/color-mode/apply-accent-preference'

describe('apply-accent-preference', () => {
  afterEach(() => {
    document.documentElement.removeAttribute(ACCENT_DOM_ATTR)
    try {
      localStorage.removeItem(ACCENT_LOCAL_STORAGE_KEY)
    } catch {
      // jsdom 隐私模式等
    }
  })

  it('applyAccentPreferenceToElement 写 data-accent', () => {
    const el = document.createElement('div')
    applyAccentPreferenceToElement(el, 'blue')
    expect(el.getAttribute(ACCENT_DOM_ATTR)).toBe('blue')
  })

  it('applyAccentPreferenceToDocument 写属性、镜像并广播', () => {
    let detail: unknown
    const onChange = (event: Event) => {
      detail = (event as CustomEvent).detail
    }
    document.addEventListener(ACCENT_CHANGED_EVENT, onChange)
    applyAccentPreferenceToDocument('rose')
    document.removeEventListener(ACCENT_CHANGED_EVENT, onChange)
    expect(document.documentElement.getAttribute(ACCENT_DOM_ATTR)).toBe('rose')
    expect(localStorage.getItem(ACCENT_LOCAL_STORAGE_KEY)).toBe('rose')
    expect(detail).toEqual({ preference: 'rose' })
  })

  it('镜像读写；缺省 sage', () => {
    expect(readAccentPreferenceMirror()).toBe('sage')
    writeAccentPreferenceMirror('graphite')
    expect(readAccentPreferenceMirror()).toBe('graphite')
  })
})

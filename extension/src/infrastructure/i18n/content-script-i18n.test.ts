/**
 * content script i18n：冷启动门禁不得把「占位符键未传 substitutions」误判为缺 key。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { warnIfSelectionToolbarMessagesMissing } from '@/infrastructure/i18n/content-script-i18n'
import { logger } from '@/infrastructure/logging/logger'

describe('content-script-i18n', () => {
  const getMessage = vi.fn()
  const originalChrome = globalThis.chrome

  beforeEach(() => {
    vi.clearAllMocks()
    Object.defineProperty(globalThis, 'chrome', {
      configurable: true,
      writable: true,
      value: {
        i18n: {
          getMessage,
          getUILanguage: () => 'en-US'
        }
      }
    })
  })

  afterEach(() => {
    Object.defineProperty(globalThis, 'chrome', {
      configurable: true,
      writable: true,
      value: originalChrome
    })
  })

  it('占位符键：无 substitutions 返空、有探测占位返文案时不 warn', () => {
    getMessage.mockImplementation((key: string, substitutions?: string | string[]) => {
      if (
        key === 'selection_toolbar_capture_echo_with_note' ||
        key === 'selection_toolbar_capture_echo_excerpt'
      ) {
        if (substitutions === undefined) {
          return ''
        }
        return `resolved:${key}`
      }
      return `resolved:${key}`
    })
    const warnSpy = vi.spyOn(logger, 'warn')
    warnIfSelectionToolbarMessagesMissing([
      'selection_toolbar_try_recall',
      'selection_toolbar_capture_echo_with_note',
      'selection_toolbar_capture_echo_excerpt'
    ])
    expect(warnSpy).not.toHaveBeenCalled()
    expect(getMessage).toHaveBeenCalledWith(
      'selection_toolbar_capture_echo_with_note',
      expect.arrayContaining([''])
    )
  })

  it('真缺 key（有探测占位仍空）时打 warn 并带 missingKeys', () => {
    getMessage.mockReturnValue('')
    const warnSpy = vi.spyOn(logger, 'warn')
    warnIfSelectionToolbarMessagesMissing(['selection_toolbar_try_recall'])
    expect(warnSpy).toHaveBeenCalledWith(
      'i18n',
      '关键 content script 文案未解析（将露出 message key）',
      expect.objectContaining({
        bundle: 'selection_toolbar',
        missingKeys: ['selection_toolbar_try_recall']
      })
    )
  })
})

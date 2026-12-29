import { describe, expect, it } from 'vitest'

import { testTranslateEn } from '@/core/i18n/test-translate-en'
import { resolveIdleEmptyCopyDisplay } from '@/pages/sidepanel/idle-empty-display'

describe('resolveIdleEmptyCopyDisplay', () => {
  it('idleEmptyCopy 为空 → slimInvite + 邀请文案，无标题', () => {
    const display = resolveIdleEmptyCopyDisplay(null, testTranslateEn)
    expect(display.slimInvite).toBe(true)
    expect(display.title).toBe('')
    expect(display.body).toBe("Say it however it comes to mind, I'll find it")
    expect(display.showRetry).toBe(false)
  })

  it('空库 copy → 非瘦身，保留标题', () => {
    const display = resolveIdleEmptyCopyDisplay(
      {
        title: 'Nothing in your vault yet',
        body: 'Save a highlight…'
      },
      testTranslateEn
    )
    expect(display.slimInvite).toBe(false)
    expect(display.title).toBe('Nothing in your vault yet')
    expect(display.body).toBe('Save a highlight…')
  })

  it('错误态 copy → 非瘦身（重试由调用方另挂）', () => {
    const display = resolveIdleEmptyCopyDisplay(
      {
        title: 'Couldn’t check your vault',
        body: 'Something went wrong'
      },
      testTranslateEn
    )
    expect(display.slimInvite).toBe(false)
    expect(display.title).toBeTruthy()
  })
})

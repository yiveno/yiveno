/**
 * GS composer Enter：IME 组字守卫。
 */
import { describe, expect, it } from 'vitest'

import { shouldSubmitGsComposerOnEnter } from '@/pages/getting-started/gs-composer-enter'

function makeEvent(
  partial: Partial<Pick<KeyboardEvent, 'key' | 'shiftKey' | 'isComposing' | 'keyCode'>>
): Pick<KeyboardEvent, 'key' | 'shiftKey' | 'isComposing' | 'keyCode'> {
  return {
    key: 'Enter',
    shiftKey: false,
    isComposing: false,
    keyCode: 13,
    ...partial
  }
}

describe('shouldSubmitGsComposerOnEnter', () => {
  it('普通 Enter 可提交', () => {
    expect(shouldSubmitGsComposerOnEnter(makeEvent({}))).toBe(true)
  })

  it('Shift+Enter 不提交（换行）', () => {
    expect(shouldSubmitGsComposerOnEnter(makeEvent({ shiftKey: true }))).toBe(false)
  })

  it('非 Enter 不提交', () => {
    expect(shouldSubmitGsComposerOnEnter(makeEvent({ key: 'a' }))).toBe(false)
  })

  it('isComposing 时不提交（拼音选词）', () => {
    expect(shouldSubmitGsComposerOnEnter(makeEvent({ isComposing: true }))).toBe(false)
  })

  it('keyCode 229 时不提交（IME 处理中）', () => {
    expect(shouldSubmitGsComposerOnEnter(makeEvent({ keyCode: 229 }))).toBe(false)
  })

  it('isComposing + keyCode 229 仍不提交', () => {
    expect(shouldSubmitGsComposerOnEnter(makeEvent({ isComposing: true, keyCode: 229 }))).toBe(
      false
    )
  })
})

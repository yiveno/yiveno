import { describe, expect, it } from 'vitest'

import { resolveVaultToolbarSearchA11y } from '@/pages/vault/vault-toolbar-search-a11y'

describe('resolveVaultToolbarSearchA11y', () => {
  it('折叠：input/清除均 tabindex=-1、aria-hidden、inert', () => {
    expect(resolveVaultToolbarSearchA11y(false)).toEqual({
      inputTabIndex: -1,
      clearTabIndex: -1,
      inputAriaHidden: true,
      clearAriaHidden: true,
      inputInert: true,
      clearInert: true
    })
  })

  it('展开：恢复可聚焦且不隐藏', () => {
    expect(resolveVaultToolbarSearchA11y(true)).toEqual({
      inputTabIndex: 0,
      clearTabIndex: 0,
      inputAriaHidden: false,
      clearAriaHidden: false,
      inputInert: false,
      clearInert: false
    })
  })
})

import { describe, expect, it } from 'vitest'

import { resolveVaultToolbarSearchA11y } from '@/pages/vault/vault-toolbar-search-a11y'

describe('resolveVaultToolbarSearchA11y', () => {
  it('折叠：input/清除均 tabindex=-1、aria-hidden、inert；清除 disabled', () => {
    expect(resolveVaultToolbarSearchA11y(false)).toEqual({
      inputTabIndex: -1,
      clearTabIndex: -1,
      clearDisabled: true,
      inputAriaHidden: true,
      clearAriaHidden: true,
      inputInert: true,
      clearInert: true
    })
    expect(resolveVaultToolbarSearchA11y(false, true)).toMatchObject({
      clearDisabled: true,
      clearAriaHidden: true
    })
  })

  it('展开+空查询：清除恒可见但 disabled，不进 Tab', () => {
    expect(resolveVaultToolbarSearchA11y(true, false)).toEqual({
      inputTabIndex: 0,
      clearTabIndex: -1,
      clearDisabled: true,
      inputAriaHidden: false,
      clearAriaHidden: false,
      inputInert: false,
      clearInert: false
    })
  })

  it('展开+有字：清除可点可聚焦', () => {
    expect(resolveVaultToolbarSearchA11y(true, true)).toEqual({
      inputTabIndex: 0,
      clearTabIndex: 0,
      clearDisabled: false,
      inputAriaHidden: false,
      clearAriaHidden: false,
      inputInert: false,
      clearInert: false
    })
  })
})

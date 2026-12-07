import { describe, expect, it } from 'vitest'

import { resolveGettingStartedExitVisibility } from '@/pages/getting-started/getting-started-exit-visibility'

describe('resolveGettingStartedExitVisibility', () => {
  it('footer 恒显，授权卡弱出口不同时双显', () => {
    expect(resolveGettingStartedExitVisibility()).toEqual({
      showFooterContinue: true,
      showAuthCardSkipContinue: false
    })
  })
})

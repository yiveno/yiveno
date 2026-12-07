import { describe, expect, it } from 'vitest'

import {
  HIDDEN_FILE_INPUT_A11Y,
  resolveHiddenFileInputA11y
} from '@/pages/settings/hidden-file-input-a11y'

describe('hidden file input a11y', () => {
  it('隐藏 input 用 tabindex=-1 + aria-hidden', () => {
    expect(HIDDEN_FILE_INPUT_A11Y.tabindex).toBe(-1)
    expect(HIDDEN_FILE_INPUT_A11Y['aria-hidden']).toBe(true)
    expect(resolveHiddenFileInputA11y()).toEqual({ tabindex: -1, ariaHidden: true })
  })
})

import { describe, expect, it } from 'vitest'

import { buildRegionConfirmSelection } from '@/core/capture/region-confirm'
import { TEXT_EXCERPT_SELECTED_TEXT_MAX_LENGTH } from '@/core/capture/text-excerpt-selection'

describe('buildRegionConfirmSelection', () => {
  it('空字符串返回 null', () => {
    expect(buildRegionConfirmSelection('', {})).toBeNull()
  })

  it('纯空白返回 null', () => {
    expect(buildRegionConfirmSelection('   \n\t  ', {})).toBeNull()
  })

  it('trim 两端空白', () => {
    expect(
      buildRegionConfirmSelection('  Hello region  ', {
        contextBefore: ' before ',
        contextAfter: ' after '
      })
    ).toEqual({
      selectedText: 'Hello region',
      contextBefore: 'before',
      contextAfter: 'after'
    })
  })

  it('超长截断走 normalize', () => {
    const longText = 'a'.repeat(TEXT_EXCERPT_SELECTED_TEXT_MAX_LENGTH + 40)
    const result = buildRegionConfirmSelection(longText, {})
    expect(result?.selectedText).toHaveLength(TEXT_EXCERPT_SELECTED_TEXT_MAX_LENGTH)
  })

  it('context 原样带入（由 normalize 再 trim）', () => {
    const result = buildRegionConfirmSelection('body', {
      contextBefore: '  ctx-before  ',
      contextAfter: '  ctx-after  '
    })
    expect(result).toEqual({
      selectedText: 'body',
      contextBefore: 'ctx-before',
      contextAfter: 'ctx-after'
    })
  })
})

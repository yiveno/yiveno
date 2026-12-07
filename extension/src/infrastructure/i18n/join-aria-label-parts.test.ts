import { describe, expect, it } from 'vitest'

import { joinAriaLabelParts } from '@/infrastructure/i18n/join-aria-label-parts'

describe('joinAriaLabelParts（UIUX-18）', () => {
  it('英文用 ". " 拼接；中文用「，」', () => {
    expect(joinAriaLabelParts('Only this site', 'example.com', 'en')).toBe(
      'Only this site. example.com'
    )
    expect(joinAriaLabelParts('只看本站', 'example.com', 'zh_CN')).toBe('只看本站，example.com')
  })

  it('hint 为空时只返回 label', () => {
    expect(joinAriaLabelParts('All sources', '', 'en')).toBe('All sources')
    expect(joinAriaLabelParts('全部来源', null, 'zh_CN')).toBe('全部来源')
  })
})

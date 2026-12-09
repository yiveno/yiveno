import { describe, expect, it } from 'vitest'

import {
  buildVaultCardActivateAriaLabel,
  VAULT_CARD_ARIA_LABEL_MAX,
  VAULT_CARD_ARIA_SUMMARY_MAX
} from '@/pages/vault/vault-card-activate-aria-label'

describe('buildVaultCardActivateAriaLabel', () => {
  it('3000 字摘录的 aria-label 总长不超过 120，且摘要段不超过 80', () => {
    const excerpt = '甲'.repeat(3000)
    const label = buildVaultCardActivateAriaLabel({
      summary: excerpt,
      sourceName: 'Example Page Title That Is Fairly Long',
      savedAtLabel: 'Dec 9, 2026, 03:00 PM'
    })
    expect(label.length).toBeLessThanOrEqual(VAULT_CARD_ARIA_LABEL_MAX)
    expect(label.length).toBeGreaterThan(0)
    // 摘要夹断后仍应出现省略或来源/时间之一
    expect(label.includes('Example') || label.includes('Dec') || label.includes('…')).toBe(true)
    const summaryPart = label.split('. ')[0] ?? label
    expect(summaryPart.length).toBeLessThanOrEqual(VAULT_CARD_ARIA_SUMMARY_MAX)
  })

  it('短摘要保留来源与时间，总长仍 ≤120', () => {
    const label = buildVaultCardActivateAriaLabel({
      summary: 'Short excerpt',
      sourceName: 'Docs',
      savedAtLabel: 'Jan 1',
      typePrefix: 'Excerpt'
    })
    expect(label).toBe('Excerpt. Short excerpt. Docs. Jan 1')
    expect(label.length).toBeLessThanOrEqual(VAULT_CARD_ARIA_LABEL_MAX)
  })

  it('书签口径：标题作摘要 + 域名 + 时间', () => {
    const label = buildVaultCardActivateAriaLabel({
      summary: 'My bookmark',
      sourceName: 'example.com',
      savedAtLabel: 'Jun 1'
    })
    expect(label).toBe('My bookmark. example.com. Jun 1')
  })
})

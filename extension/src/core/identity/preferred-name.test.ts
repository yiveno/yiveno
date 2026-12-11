import { describe, expect, it } from 'vitest'

import { normalizePreferredName, PREFERRED_NAME_MAX_LENGTH } from '@/core/identity/preferred-name'

describe('normalizePreferredName', () => {
  it('称呼三态：空 / 有值 / 纯空白；超长截断', () => {
    expect(normalizePreferredName('')).toBe('')
    expect(normalizePreferredName('Alex')).toBe('Alex')
    expect(normalizePreferredName('   ')).toBe('')
    expect(normalizePreferredName('  Ada  ')).toBe('Ada')
    expect(normalizePreferredName('a'.repeat(PREFERRED_NAME_MAX_LENGTH + 5))).toHaveLength(
      PREFERRED_NAME_MAX_LENGTH
    )
    expect(PREFERRED_NAME_MAX_LENGTH).toBe(20)
  })
})

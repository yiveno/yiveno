import { describe, expect, it } from 'vitest'

import {
  formatVaultBatchCountBadge,
  resolveVaultToolbarChromeGroup
} from '@/pages/vault/vault-toolbar-chrome'

describe('vault-toolbar-chrome（批 V3）', () => {
  describe('模式整组替换', () => {
    it('浏览模式 → browse 组；操作模式 → operation 组', () => {
      expect(resolveVaultToolbarChromeGroup(false)).toBe('browse')
      expect(resolveVaultToolbarChromeGroup(true)).toBe('operation')
    })
  })

  describe('计数角标', () => {
    it('可见字面为纯数字、无文案', () => {
      expect(formatVaultBatchCountBadge(0)).toBe('0')
      expect(formatVaultBatchCountBadge(3)).toBe('3')
      expect(formatVaultBatchCountBadge(12)).toBe('12')
      expect(formatVaultBatchCountBadge(-1)).toBe('0')
      expect(formatVaultBatchCountBadge(2.9)).toBe('2')
    })
  })
})

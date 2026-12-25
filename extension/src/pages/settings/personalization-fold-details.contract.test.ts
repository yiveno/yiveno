/**
 * F-11：Personalization 未确认/已失效折叠走原生 details，禁手写 expanded + AppFieldRow nav。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

const vue = readFileSync(resolve(import.meta.dirname, 'SettingsPersonalizationPanel.vue'), 'utf8')

describe('SettingsPersonalizationPanel · F-11 native details', () => {
  it('未确认 / 已失效用 details；无 toggle*Expanded 手写态', () => {
    expect(vue).toContain('data-testid="personalization-unconfirmed-fold"')
    expect(vue).toContain('data-testid="personalization-expired-fold"')
    expect(vue).toMatch(/<details[\s\S]*personalization-unconfirmed-fold/)
    expect(vue).toMatch(/<details[\s\S]*personalization-expired-fold/)
    expect(vue).not.toMatch(/unconfirmedInferredExpanded/)
    expect(vue).not.toMatch(/expiredUnderstandingExpanded/)
    expect(vue).not.toMatch(/toggleUnconfirmedInferred/)
    expect(vue).not.toMatch(/toggleExpiredUnderstanding/)
  })
})

import { describe, expect, it } from 'vitest'

import {
  REVIEW_OPEN_AI_SETTINGS_FAILED_KEY,
  shouldSkipOpenAiSettings
} from './open-ai-settings-guard'

describe('open-ai-settings-guard', () => {
  it('opening 时重入直接跳过；失败 toast 用 error_open_settings', () => {
    expect(shouldSkipOpenAiSettings(true)).toBe(true)
    expect(shouldSkipOpenAiSettings(false)).toBe(false)
    expect(REVIEW_OPEN_AI_SETTINGS_FAILED_KEY).toBe('error_open_settings')
  })
})

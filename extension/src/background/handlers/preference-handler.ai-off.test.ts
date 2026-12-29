/**
 * aiFeaturesEnabled=false：偏好 AI 解析 / 优化均不调云端。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const requestPreferenceAiParse = vi.fn()
const requestPreferenceOptimize = vi.fn()
const getCurrentOwnerId = vi.fn(async () => '11111111-1111-4111-8111-111111111111')
const listByOwner = vi.fn(async () => [])
const ensureMigrated = vi.fn(async () => 0)
const getUserSettings = vi.fn()

vi.mock('@/infrastructure/ai/preference-parse-api-client', () => ({
  requestPreferenceAiParse
}))
vi.mock('@/infrastructure/ai/preference-optimize-api-client', () => ({
  requestPreferenceOptimize
}))
vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  getCurrentOwnerId
}))
vi.mock('@/infrastructure/indexeddb/portrait-tombstones-repository', () => ({
  portraitTombstonesRepository: { listByOwner }
}))
vi.mock('@/infrastructure/storage/migrate-portrait-suppressions-to-tombstones', () => ({
  ensurePortraitSuppressionsMigratedToTombstones: ensureMigrated
}))
vi.mock('@/infrastructure/settings/user-settings-service', () => ({
  getUserSettings
}))
vi.mock('@/infrastructure/logging/flow-log', () => ({
  flowStart: () => 0,
  flowOk: () => undefined,
  flowFail: () => undefined
}))
vi.mock('@/infrastructure/logging/logger', () => ({
  logger: { warn: () => undefined, info: () => undefined }
}))

describe('preference-handler · aiFeaturesEnabled=false', () => {
  beforeEach(() => {
    requestPreferenceAiParse.mockReset()
    requestPreferenceOptimize.mockReset()
    listByOwner.mockResolvedValue([])
    ensureMigrated.mockResolvedValue(0)
    getUserSettings.mockReset()
  })

  it('parse confirmAi：关 AI → ai_fallback 且零调用', async () => {
    getUserSettings.mockResolvedValue({ aiFeaturesEnabled: false })
    const { handleParsePreferenceImport } = await import('@/background/handlers/preference-handler')
    const res = await handleParsePreferenceImport({
      text: 'just some free-form note about cats',
      confirmAi: true,
      locale: 'en'
    })
    expect(res).toEqual({
      ok: true,
      path: 'ai_fallback',
      candidates: [],
      unrecognized: [],
      statementTexts: ['just some free-form note about cats'],
      quotaCharged: false
    })
    expect(requestPreferenceAiParse).not.toHaveBeenCalled()
  })

  it('parse confirmAi：开 AI → 仍调云端', async () => {
    getUserSettings.mockResolvedValue({ aiFeaturesEnabled: true })
    requestPreferenceAiParse.mockResolvedValue({
      ok: false,
      errorCode: 'provider_failed'
    })
    const { handleParsePreferenceImport } = await import('@/background/handlers/preference-handler')
    await handleParsePreferenceImport({
      text: 'free-form note',
      confirmAi: true,
      locale: 'en'
    })
    expect(requestPreferenceAiParse).toHaveBeenCalledTimes(1)
  })

  it('optimize：关 AI → PREFERENCE_AI_OFF 且零调用', async () => {
    getUserSettings.mockResolvedValue({ aiFeaturesEnabled: false })
    const { handleOptimizePreferenceText } =
      await import('@/background/handlers/preference-handler')
    const res = await handleOptimizePreferenceText({
      text: 'raw preference text',
      confirmAi: true,
      locale: 'en'
    })
    expect(res).toEqual({ ok: false, errorCode: 'PREFERENCE_AI_OFF' })
    expect(requestPreferenceOptimize).not.toHaveBeenCalled()
  })

  it('optimize：开 AI → 仍调云端', async () => {
    getUserSettings.mockResolvedValue({ aiFeaturesEnabled: true })
    requestPreferenceOptimize.mockResolvedValue({
      ok: true,
      optimizedText: 'polished preference text'
    })
    const { handleOptimizePreferenceText } =
      await import('@/background/handlers/preference-handler')
    const res = await handleOptimizePreferenceText({
      text: 'raw preference text',
      confirmAi: true,
      locale: 'en'
    })
    expect(res).toEqual({
      ok: true,
      optimizedText: 'polished preference text',
      quotaCharged: true
    })
    expect(requestPreferenceOptimize).toHaveBeenCalledTimes(1)
  })
})

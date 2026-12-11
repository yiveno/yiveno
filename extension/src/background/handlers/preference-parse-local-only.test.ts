/**
 * A0：非模板文本 + localOnly → 不发 AI、不扣配额。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const requestPreferenceAiParse = vi.fn()
const getCurrentOwnerId = vi.fn(async () => '11111111-1111-4111-8111-111111111111')
const listByOwner = vi.fn(async () => [])
const ensureMigrated = vi.fn(async () => 0)

vi.mock('@/infrastructure/ai/preference-parse-api-client', () => ({
  requestPreferenceAiParse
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
vi.mock('@/infrastructure/logging/flow-log', () => ({
  flowStart: () => 0,
  flowOk: () => undefined,
  flowFail: () => undefined
}))
vi.mock('@/infrastructure/logging/logger', () => ({
  logger: { warn: () => undefined, info: () => undefined }
}))

describe('handleParsePreferenceImport · localOnly', () => {
  beforeEach(() => {
    requestPreferenceAiParse.mockReset()
    listByOwner.mockResolvedValue([])
    ensureMigrated.mockResolvedValue(0)
  })

  it('非模板文本 localOnly 返回 local_skip 且不调 AI', async () => {
    const { handleParsePreferenceImport } = await import('@/background/handlers/preference-handler')
    const res = await handleParsePreferenceImport({
      text: 'just some free-form note about cats',
      localOnly: true,
      locale: 'en'
    })
    expect(res).toEqual({
      ok: true,
      path: 'local_skip',
      candidates: [],
      unrecognized: [],
      statementTexts: [],
      quotaCharged: false
    })
    expect(requestPreferenceAiParse).not.toHaveBeenCalled()
  })
})

import { describe, expect, it } from 'vitest'

import { GS_SYNC_SUGGEST_FAILED_KEY, shouldShowSyncSuggestError } from './gs-sync-suggest-error'

describe('gs-sync-suggest-error', () => {
  it('response 不 ok 时置失败错误', () => {
    expect(shouldShowSyncSuggestError(false)).toBe(true)
    expect(shouldShowSyncSuggestError(true)).toBe(false)
    expect(GS_SYNC_SUGGEST_FAILED_KEY).toBe('getting_started_sync_suggest_failed')
  })
})

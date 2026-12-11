import { beforeEach, describe, expect, it } from 'vitest'

import {
  formatAccountDevicesError,
  tAccountSyncError,
  tChromeBookmarkImportError,
  tSettingsError
} from '@/infrastructure/i18n/background-error'
import { setUiLocaleCatalogForTests } from '@/infrastructure/i18n/t'

describe('background-error · 诚实归因映射', () => {
  beforeEach(() => {
    setUiLocaleCatalogForTests('en', {
      error_bookmark_import_read_failed: { message: 'read failed' },
      error_bookmark_import_write_failed: { message: 'write failed' },
      popup_import_failed_fallback: { message: 'import fallback' },
      settings_error_sync_incremental_offline: { message: 'sync offline' },
      settings_error_sync_incremental: { message: 'sync failed' },
      settings_error_sync_pull_limit_exceeded: { message: 'pull limit' },
      settings_error_sync_pull_count_mismatch: { message: 'pull mismatch' },
      settings_ai_quota_failed_offline: { message: 'quota offline' },
      settings_ai_quota_failed_server: { message: 'quota server' },
      settings_ai_quota_sign_in: { message: 'quota sign in' },
      settings_account_devices_load_failed: { message: 'devices failed' },
      settings_account_devices_offline: { message: 'devices offline' },
      settings_account_devices_unauthorized: { message: 'devices unauthorized' },
      settings_account_devices_anonymous_not_allowed: { message: 'devices anon' },
      settings_account_devices_unavailable: { message: 'devices unavailable' },
      settings_error_auth_state: { message: 'auth state' }
    })
  })

  it('书签导入 READ/WRITE/FAILED 各有具体文案', () => {
    expect(tChromeBookmarkImportError('BOOKMARK_IMPORT_READ_FAILED')).toBe('read failed')
    expect(tChromeBookmarkImportError('BOOKMARK_IMPORT_WRITE_FAILED')).toBe('write failed')
    expect(tChromeBookmarkImportError('BOOKMARK_IMPORT_FAILED')).toBe('import fallback')
  })

  it('增量同步离线有独立文案', () => {
    expect(tAccountSyncError('SYNC_INCREMENTAL_OFFLINE')).toBe('sync offline')
    expect(tAccountSyncError('SYNC_INCREMENTAL_FAILED')).toBe('sync failed')
  })

  it('pull 超限 / 条数不一致有独立文案', () => {
    expect(tAccountSyncError('SYNC_PULL_LIMIT_EXCEEDED')).toBe('pull limit')
    expect(tAccountSyncError('SYNC_PULL_COUNT_MISMATCH')).toBe('pull mismatch')
  })

  it('配额离线 / 服务端失败分流', () => {
    expect(tSettingsError('AI_HOSTED_QUOTA_OFFLINE')).toBe('quota offline')
    expect(tSettingsError('AI_HOSTED_QUOTA_FAILED')).toBe('quota server')
  })

  it('设备列表按 detail 诚实分流，不一律 load_failed', () => {
    expect(
      formatAccountDevicesError({ errorCode: 'ACCOUNT_DEVICES_FAILED', error: 'offline' })
    ).toBe('devices offline')
    expect(
      formatAccountDevicesError({ errorCode: 'ACCOUNT_DEVICES_FAILED', error: 'invalid_token' })
    ).toBe('devices unauthorized')
    expect(
      formatAccountDevicesError({
        errorCode: 'ACCOUNT_DEVICES_FAILED',
        error: 'anonymous_not_allowed'
      })
    ).toBe('devices anon')
    expect(
      formatAccountDevicesError({ errorCode: 'ACCOUNT_DEVICES_FAILED', error: 'kv_unavailable' })
    ).toBe('devices unavailable')
    expect(
      formatAccountDevicesError({
        errorCode: 'ACCOUNT_DEVICES_FAILED',
        error: 'devices_list_failed'
      })
    ).toBe('devices unavailable')
    expect(formatAccountDevicesError({ errorCode: 'ACCOUNT_DEVICES_FAILED' })).toBe(
      'devices failed'
    )
    expect(
      formatAccountDevicesError({
        errorCode: 'ACCOUNT_DEVICES_FAILED',
        error: 'something_else'
      })
    ).toBe('devices failed（something_else）')
    expect(formatAccountDevicesError({ errorCode: 'ACCOUNT_DEVICES_NOT_SIGNED_IN' })).toBe(
      'auth state'
    )
  })
})

import { describe, expect, it } from 'vitest'

import {
  isVaultBookmarkImportFailed,
  isVaultBookmarkImporting,
  resolveVaultBookmarkRetryBlockedReason
} from '@/pages/vault/vault-bookmark-import-ui'

describe('isVaultBookmarkImporting', () => {
  it('running / pending 为真', () => {
    expect(isVaultBookmarkImporting('running')).toBe(true)
    expect(isVaultBookmarkImporting('pending')).toBe(true)
  })

  it('completed / failed / 空 为假', () => {
    expect(isVaultBookmarkImporting('completed')).toBe(false)
    expect(isVaultBookmarkImporting('failed')).toBe(false)
    expect(isVaultBookmarkImporting(null)).toBe(false)
    expect(isVaultBookmarkImporting(undefined)).toBe(false)
  })
})

describe('isVaultBookmarkImportFailed', () => {
  it('failed → true', () => {
    expect(isVaultBookmarkImportFailed('failed')).toBe(true)
  })

  it('running / pending / completed → false', () => {
    expect(isVaultBookmarkImportFailed('running')).toBe(false)
    expect(isVaultBookmarkImportFailed('pending')).toBe(false)
    expect(isVaultBookmarkImportFailed('completed')).toBe(false)
  })
})

describe('resolveVaultBookmarkRetryBlockedReason', () => {
  it('false → ingest_off', () => {
    expect(resolveVaultBookmarkRetryBlockedReason(false)).toBe('ingest_off')
  })

  it('true → null', () => {
    expect(resolveVaultBookmarkRetryBlockedReason(true)).toBe(null)
  })

  it('undefined → null（fail-open）', () => {
    expect(resolveVaultBookmarkRetryBlockedReason(undefined)).toBe(null)
  })
})

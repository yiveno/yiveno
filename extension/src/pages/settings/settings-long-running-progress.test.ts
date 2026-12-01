/**
 * Settings 长任务进度条派生：G2 三态 + G3–G5 渲染条件。
 */
import { describe, expect, it } from 'vitest'

import type { ChromeBookmarkImportStatusView } from '@/pages/settings/chrome-bookmark-import-status-copy'
import {
  resolveChromeBookmarkImportProgressValue,
  resolveSyncProgressSlot,
  shouldShowBehaviorImportProgress,
  shouldShowThirdPartyImportProgress
} from '@/pages/settings/settings-long-running-progress'

describe('resolveChromeBookmarkImportProgressValue（G2 三态）', () => {
  it('running 且有 totalCount → 钳制 0–1 的确定进度', () => {
    const view: ChromeBookmarkImportStatusView = {
      kind: 'running',
      importedCount: 25,
      totalCount: 100
    }
    expect(resolveChromeBookmarkImportProgressValue(view)).toBe(0.25)
  })

  it('running 且 imported>total → 钳制到 1', () => {
    const view: ChromeBookmarkImportStatusView = {
      kind: 'running',
      importedCount: 120,
      totalCount: 100
    }
    expect(resolveChromeBookmarkImportProgressValue(view)).toBe(1)
  })

  it('running 且无 totalCount → undefined（不确定态）', () => {
    const view: ChromeBookmarkImportStatusView = {
      kind: 'running',
      importedCount: 3,
      totalCount: null
    }
    expect(resolveChromeBookmarkImportProgressValue(view)).toBeUndefined()
  })

  it('非 running → null（不渲染）', () => {
    expect(resolveChromeBookmarkImportProgressValue({ kind: 'none' })).toBeNull()
    expect(
      resolveChromeBookmarkImportProgressValue({ kind: 'completed', bookmarkCount: 10 })
    ).toBeNull()
    expect(resolveChromeBookmarkImportProgressValue({ kind: 'failed', errorCode: null })).toBeNull()
  })
})

describe('shouldShowBehaviorImportProgress（G3）', () => {
  it('busy 或 running → true；否则 false', () => {
    expect(shouldShowBehaviorImportProgress(true, undefined)).toBe(true)
    expect(shouldShowBehaviorImportProgress(false, 'running')).toBe(true)
    expect(shouldShowBehaviorImportProgress(true, 'running')).toBe(true)
    expect(shouldShowBehaviorImportProgress(false, 'completed')).toBe(false)
    expect(shouldShowBehaviorImportProgress(false, null)).toBe(false)
  })
})

describe('shouldShowThirdPartyImportProgress（G4）', () => {
  it('仅 importWorking 为 true 时渲染；删除 busy 不触发', () => {
    expect(shouldShowThirdPartyImportProgress(true)).toBe(true)
    expect(shouldShowThirdPartyImportProgress(false)).toBe(false)
  })
})

describe('resolveSyncProgressSlot（G5）', () => {
  it('savingSync 优先；否则 incremental；都无则 null', () => {
    expect(resolveSyncProgressSlot(true, true)).toBe('saving')
    expect(resolveSyncProgressSlot(true, false)).toBe('saving')
    expect(resolveSyncProgressSlot(false, true)).toBe('incremental')
    expect(resolveSyncProgressSlot(false, false)).toBeNull()
  })
})

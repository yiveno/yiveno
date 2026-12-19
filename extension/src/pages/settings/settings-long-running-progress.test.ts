/**
 * Settings 长任务进度派生：真计数 0–1 / 未知总量 null + spinner 条件。
 */
import { describe, expect, it } from 'vitest'

import type { ChromeBookmarkImportStatusView } from '@/pages/settings/chrome-bookmark-import-status-copy'
import {
  resolveChromeBookmarkImportProgressValue,
  shouldShowBehaviorImportProgress
} from '@/pages/settings/settings-long-running-progress'

describe('resolveChromeBookmarkImportProgressValue（真计数三态）', () => {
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

  it('running 且无 totalCount → null（旁侧 spinner，禁止 undefined→0%）', () => {
    const view: ChromeBookmarkImportStatusView = {
      kind: 'running',
      importedCount: 3,
      totalCount: null
    }
    expect(resolveChromeBookmarkImportProgressValue(view)).toBeNull()
  })

  it('running 且 totalCount≤0 → null', () => {
    const view: ChromeBookmarkImportStatusView = {
      kind: 'running',
      importedCount: 0,
      totalCount: 0
    }
    expect(resolveChromeBookmarkImportProgressValue(view)).toBeNull()
  })

  it('非 running → null（不渲染）', () => {
    expect(resolveChromeBookmarkImportProgressValue({ kind: 'none' })).toBeNull()
    expect(
      resolveChromeBookmarkImportProgressValue({ kind: 'completed', bookmarkCount: 10 })
    ).toBeNull()
    expect(resolveChromeBookmarkImportProgressValue({ kind: 'failed', errorCode: null })).toBeNull()
  })
})

describe('shouldShowBehaviorImportProgress', () => {
  it('busy 或 running → true；否则 false', () => {
    expect(shouldShowBehaviorImportProgress(true, undefined)).toBe(true)
    expect(shouldShowBehaviorImportProgress(false, 'running')).toBe(true)
    expect(shouldShowBehaviorImportProgress(true, 'running')).toBe(true)
    expect(shouldShowBehaviorImportProgress(false, 'completed')).toBe(false)
    expect(shouldShowBehaviorImportProgress(false, null)).toBe(false)
  })
})

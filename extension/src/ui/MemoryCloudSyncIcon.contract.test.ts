/**
 * 条目云同步 icon：三态 class / reduced-motion / 固定几何。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

const vue = readFileSync(resolve(import.meta.dirname, 'MemoryCloudSyncIcon.vue'), 'utf8')

describe('MemoryCloudSyncIcon 契约', () => {
  it('三态 icon + 固定 16×16 槽；syncing 有旋转且 reduced-motion 静止', () => {
    expect(vue).toContain('name="cloud_check"')
    expect(vue).toContain('name="cloud_off"')
    expect(vue).toContain('name="refresh"')
    expect(vue).toContain('memory-cloud-sync--synced')
    expect(vue).toContain('memory-cloud-sync--unsynced')
    expect(vue).toContain('memory-cloud-sync--syncing')
    expect(vue).toContain('width: 16px')
    expect(vue).toContain('height: 16px')
    expect(vue).toContain('memory-cloud-sync-spin')
    expect(vue).toMatch(/prefers-reduced-motion:\s*reduce[\s\S]*animation:\s*none/)
    expect(vue).toContain('t(labelKey[props.state])')
    expect(vue).toContain('memory_cloud_sync_synced')
    expect(vue).toContain('memory_cloud_sync_unsynced')
    expect(vue).toContain('memory_cloud_sync_syncing')
  })
})

/**
 * sync_runtime 读失败：页面 loadSyncRuntime 须 logger 归因且不把 rejection 漏到全局。
 * （对应 watchSyncRuntimeStorage → void loadSyncRuntime 周期链）
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it, vi } from 'vitest'

describe('settings · loadSyncRuntime 失败路径契约', () => {
  it('源码：catch 带 Settings logger 归因，禁止空 catch', () => {
    const src = readFileSync(
      resolve(import.meta.dirname, 'use-settings-page-sync-actions.ts'),
      'utf8'
    )
    const fnStart = src.indexOf('async function loadSyncRuntime(): Promise<void>')
    expect(fnStart).toBeGreaterThanOrEqual(0)
    const slice = src.slice(fnStart, fnStart + 800)
    expect(slice).toMatch(/logger\.warn\(\s*['"]Settings['"]/)
    expect(slice).not.toMatch(/} catch \{\s*\/\/ 未知态/)
  })

  it('getSyncRuntime 抛普通对象时 load 包装不漏 unhandledRejection', async () => {
    const unhandled: unknown[] = []
    const onUnhandled = (reason: unknown) => {
      unhandled.push(reason)
    }
    process.on('unhandledRejection', onUnhandled)

    const getSyncRuntime = vi.fn().mockRejectedValue({ code: 'storage_unavailable' })
    const warn = vi.fn()

    async function loadSyncRuntime(): Promise<void> {
      try {
        await getSyncRuntime()
      } catch (error) {
        warn('Settings', '读 sync_runtime 失败（保持未知态）', {
          errorName:
            error instanceof Error
              ? error.name
              : error && typeof error === 'object'
                ? 'Object'
                : typeof error
        })
      }
    }

    void loadSyncRuntime()
    await vi.waitFor(() => expect(warn).toHaveBeenCalled())
    await Promise.resolve()
    await Promise.resolve()

    process.off('unhandledRejection', onUnhandled)
    expect(unhandled).toEqual([])
    expect(warn.mock.calls[0]?.[0]).toBe('Settings')
  })
})

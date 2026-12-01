/**
 * 浏览习惯读取：分页游标、max 合并、去 fragment、http 过滤、失败跳过、开关意图与取消。
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  cancelBehaviorHistoryImport,
  clearBehaviorHistoryData,
  getBehaviorHistorySwitchStatus,
  importBehaviorHistory,
  resolveBehaviorHistoryIntent,
  writeBehaviorHistoryImportState
} from '@/application/behavior/import-behavior-history-service'
import { BEHAVIOR_HISTORY_IMPORT_STORAGE_KEY } from '@/core/behavior/behavior-history-import-state'
import { LOCAL_PROFILE_STORAGE_KEY, type LocalProfile } from '@/core/identity/local-profile'
import { USER_SETTINGS_STORAGE_KEY } from '@/core/settings/user-settings'
import { behaviorStatsRepository } from '@/infrastructure/indexeddb/behavior-stats-repository'
import { resetMemoryDatabaseInitializationForTests } from '@/infrastructure/indexeddb/memory-db'

import 'fake-indexeddb/auto'

type StorageMap = Record<string, unknown>

const localProfile: LocalProfile = {
  localProfileId: '11111111-1111-4111-8111-111111111111',
  createdAt: '2026-07-22T05:00:00.000Z',
  schemaVersion: 1
}

function createChromeMock(options: { granted: boolean; batches: chrome.history.HistoryItem[][] }) {
  const store: StorageMap = {
    [LOCAL_PROFILE_STORAGE_KEY]: localProfile
  }
  let batchIndex = 0
  return {
    storage: {
      local: {
        get: vi.fn(async (keys: string | string[] | Record<string, unknown>) => {
          if (typeof keys === 'string') {
            return { [keys]: store[keys] }
          }
          if (Array.isArray(keys)) {
            return Object.fromEntries(keys.map(key => [key, store[key]]))
          }
          return { ...store, ...keys }
        }),
        set: vi.fn(async (items: StorageMap) => {
          Object.assign(store, items)
        }),
        remove: vi.fn(async (keys: string | string[]) => {
          for (const key of Array.isArray(keys) ? keys : [keys]) {
            delete store[key]
          }
        })
      }
    },
    permissions: {
      contains: vi.fn(async () => options.granted),
      request: vi.fn(async () => options.granted)
    },
    history: {
      search: vi.fn(async () => {
        const batch = options.batches[batchIndex] ?? []
        batchIndex += 1
        return batch
      })
    },
    _store: store
  }
}

describe('importBehaviorHistory', () => {
  beforeEach(async () => {
    resetMemoryDatabaseInitializationForTests()
    for (const database of await indexedDB.databases()) {
      if (database.name) {
        indexedDB.deleteDatabase(database.name)
      }
    }
  })

  it('权限拒绝 → failed，不写行为行', async () => {
    const chromeMock = createChromeMock({ granted: false, batches: [] })
    vi.stubGlobal('chrome', chromeMock)
    const state = await importBehaviorHistory()
    expect(state.status).toBe('failed')
    expect(state.errorCode).toBe('BEHAVIOR_IMPORT_PERMISSION_DENIED')
    expect(chromeMock.history.search).not.toHaveBeenCalled()
    expect(await behaviorStatsRepository.listByOwner(localProfile.localProfileId)).toHaveLength(0)
  })

  it('已授权时 request 直通并继续 history.search', async () => {
    const now = Date.now()
    const chromeMock = createChromeMock({
      granted: true,
      batches: [
        [
          {
            id: 'ok',
            url: 'https://example.com/',
            visitCount: 2,
            lastVisitTime: now
          }
        ]
      ]
    })
    vi.stubGlobal('chrome', chromeMock)
    const state = await importBehaviorHistory()
    expect(chromeMock.permissions.contains).toHaveBeenCalledWith({ permissions: ['history'] })
    expect(chromeMock.permissions.request).not.toHaveBeenCalled()
    expect(chromeMock.history.search).toHaveBeenCalled()
    expect(state.status).toBe('completed')
    expect(state.importedCount).toBe(1)
  })

  it('分页游标 + 去 fragment + 跳过非 http + max 合并', async () => {
    const now = Date.now()
    // 第一批满 1000 才会继续翻页；单测用小批模拟末页 + 第二次导入测 max 合并
    const chromeMock = createChromeMock({
      granted: true,
      batches: [
        [
          {
            id: '1',
            url: 'https://github.com/yiveno#readme',
            visitCount: 5,
            lastVisitTime: now - 1000
          },
          {
            id: '2',
            url: 'chrome://extensions',
            visitCount: 9,
            lastVisitTime: now - 2000
          },
          {
            id: '3',
            url: 'https://example.com/a',
            visitCount: 2,
            lastVisitTime: now - 3000
          }
        ]
      ]
    })
    vi.stubGlobal('chrome', chromeMock)

    const state = await importBehaviorHistory()
    expect(state.status).toBe('completed')
    expect(state.importedCount).toBe(2)
    expect(chromeMock.history.search).toHaveBeenCalled()

    // 重导入：visitCount 更低但 lastVisitTime 更新 → 次数不降、时间取 max
    const chromeMock2 = createChromeMock({
      granted: true,
      batches: [
        [
          {
            id: '4',
            url: 'https://github.com/yiveno',
            visitCount: 3,
            lastVisitTime: now - 500
          }
        ]
      ]
    })
    vi.stubGlobal('chrome', chromeMock2)
    await importBehaviorHistory()

    const rows = await behaviorStatsRepository.listByOwner(localProfile.localProfileId)
    const github = rows.find(row => row.domain === 'github.com')
    expect(github?.url).toBe('https://github.com/yiveno')
    expect(github?.visitCount).toBe(5)
    expect(github?.lastVisitTime).toBe(now - 500)
    expect(rows.some(row => row.url.startsWith('chrome:'))).toBe(false)
  })

  it('满批后按 endTime 游标继续翻页', async () => {
    const now = Date.now()
    const fullBatch = Array.from({ length: 1000 }, (_, index) => ({
      id: `p${index}`,
      url: `https://page${index}.example/`,
      visitCount: 1,
      lastVisitTime: now - index
    }))
    const chromeMock = createChromeMock({
      granted: true,
      batches: [
        fullBatch,
        [
          {
            id: 'tail',
            url: 'https://tail.example/',
            visitCount: 1,
            lastVisitTime: now - 2000
          }
        ]
      ]
    })
    vi.stubGlobal('chrome', chromeMock)
    const state = await importBehaviorHistory()
    expect(state.status).toBe('completed')
    expect(chromeMock.history.search.mock.calls.length).toBeGreaterThanOrEqual(2)
    expect(state.importedCount).toBeGreaterThanOrEqual(1001)
  })

  it('清除行为数据删表并重置导入状态', async () => {
    const chromeMock = createChromeMock({
      granted: true,
      batches: [
        [
          {
            id: '1',
            url: 'https://example.com/',
            visitCount: 1,
            lastVisitTime: Date.now()
          }
        ],
        []
      ]
    })
    vi.stubGlobal('chrome', chromeMock)
    await importBehaviorHistory()
    expect(chromeMock._store[BEHAVIOR_HISTORY_IMPORT_STORAGE_KEY]).toBeTruthy()

    const { deleted } = await clearBehaviorHistoryData()
    expect(deleted).toBeGreaterThanOrEqual(1)
    expect(await behaviorStatsRepository.listByOwner(localProfile.localProfileId)).toHaveLength(0)
    expect(chromeMock._store[BEHAVIOR_HISTORY_IMPORT_STORAGE_KEY]).toBeUndefined()
  })

  it('去 fragment 后真实行数小于本轮 importedCount', async () => {
    const now = Date.now()
    const chromeMock = createChromeMock({
      granted: true,
      batches: [
        [
          {
            id: '1',
            url: 'https://github.com/yiveno#readme',
            visitCount: 2,
            lastVisitTime: now
          },
          {
            id: '2',
            url: 'https://github.com/yiveno#license',
            visitCount: 3,
            lastVisitTime: now - 1
          }
        ]
      ]
    })
    vi.stubGlobal('chrome', chromeMock)
    const state = await importBehaviorHistory()
    expect(state.importedCount).toBe(2)
    const status = await getBehaviorHistorySwitchStatus()
    expect(status.statsCount).toBe(1)
    expect(status.statsCount).toBeLessThan(state.importedCount)
  })

  it('字段缺失且有行且已授权时 intent 为 true；无行时 false；字段存在时以字段为准', async () => {
    const chromeMock = createChromeMock({
      granted: true,
      batches: [
        [
          {
            id: '1',
            url: 'https://example.com/',
            visitCount: 1,
            lastVisitTime: Date.now()
          }
        ]
      ]
    })
    vi.stubGlobal('chrome', chromeMock)

    expect(await resolveBehaviorHistoryIntent()).toBe(false)

    await importBehaviorHistory()
    expect(await resolveBehaviorHistoryIntent()).toBe(true)

    chromeMock._store[USER_SETTINGS_STORAGE_KEY] = { behaviorHistoryEnabled: false }
    expect(await resolveBehaviorHistoryIntent()).toBe(false)

    chromeMock._store[USER_SETTINGS_STORAGE_KEY] = { behaviorHistoryEnabled: true }
    expect(await resolveBehaviorHistoryIntent()).toBe(true)

    const status = await getBehaviorHistorySwitchStatus()
    expect(status.enabled).toBe(true)
    expect(status.permissionGranted).toBe(true)
    expect(status.statsCount).toBeGreaterThan(0)
  })

  it('取消后状态恢复进入前状态', async () => {
    const previous = {
      status: 'completed' as const,
      importedCount: 7,
      skippedCount: 0,
      scannedCount: 7,
      startedAt: '2026-11-01T00:00:00.000Z',
      completedAt: '2026-11-01T00:01:00.000Z'
    }
    const store: StorageMap = {
      [LOCAL_PROFILE_STORAGE_KEY]: localProfile,
      [BEHAVIOR_HISTORY_IMPORT_STORAGE_KEY]: previous
    }
    let searchCalls = 0
    const chromeMock = {
      storage: {
        local: {
          get: vi.fn(async (keys: string | string[] | Record<string, unknown>) => {
            if (typeof keys === 'string') {
              return { [keys]: store[keys] }
            }
            if (Array.isArray(keys)) {
              return Object.fromEntries(keys.map(key => [key, store[key]]))
            }
            return { ...store, ...keys }
          }),
          set: vi.fn(async (items: StorageMap) => {
            Object.assign(store, items)
          }),
          remove: vi.fn(async (keys: string | string[]) => {
            for (const key of Array.isArray(keys) ? keys : [keys]) {
              delete store[key]
            }
          })
        }
      },
      permissions: {
        contains: vi.fn(async () => true),
        request: vi.fn(async () => true)
      },
      history: {
        search: vi.fn(async () => {
          searchCalls += 1
          if (searchCalls === 1) {
            // 首批后让出事件循环，便于 cancel 置位
            await new Promise(resolve => setTimeout(resolve, 0))
            return Array.from({ length: 1000 }, (_, index) => ({
              id: `p${index}`,
              url: `https://page${index}.example/`,
              visitCount: 1,
              lastVisitTime: Date.now() - index
            }))
          }
          return []
        })
      }
    }
    vi.stubGlobal('chrome', chromeMock)
    await writeBehaviorHistoryImportState(previous)

    const importPromise = importBehaviorHistory()
    await new Promise(resolve => setTimeout(resolve, 5))
    const cancelled = await cancelBehaviorHistoryImport()
    const settled = await importPromise
    expect(cancelled).toEqual(previous)
    expect(settled).toEqual(previous)
    expect(store[BEHAVIOR_HISTORY_IMPORT_STORAGE_KEY]).toEqual(previous)
  })

  it('清除等在途落定后行数为 0', async () => {
    const store: StorageMap = {
      [LOCAL_PROFILE_STORAGE_KEY]: localProfile
    }
    let releaseSearch: () => void = () => undefined
    const searchGate = new Promise<void>(resolve => {
      releaseSearch = resolve
    })
    const chromeMock = {
      storage: {
        local: {
          get: vi.fn(async (keys: string | string[] | Record<string, unknown>) => {
            if (typeof keys === 'string') {
              return { [keys]: store[keys] }
            }
            if (Array.isArray(keys)) {
              return Object.fromEntries(keys.map(key => [key, store[key]]))
            }
            return { ...store, ...keys }
          }),
          set: vi.fn(async (items: StorageMap) => {
            Object.assign(store, items)
          }),
          remove: vi.fn(async (keys: string | string[]) => {
            for (const key of Array.isArray(keys) ? keys : [keys]) {
              delete store[key]
            }
          })
        }
      },
      permissions: {
        contains: vi.fn(async () => true),
        request: vi.fn(async () => true)
      },
      history: {
        search: vi.fn(async () => {
          await searchGate
          return [
            {
              id: '1',
              url: 'https://example.com/',
              visitCount: 1,
              lastVisitTime: Date.now()
            }
          ]
        })
      }
    }
    vi.stubGlobal('chrome', chromeMock)

    const importPromise = importBehaviorHistory()
    await new Promise(resolve => setTimeout(resolve, 5))
    const clearPromise = clearBehaviorHistoryData()
    releaseSearch()
    await importPromise
    const { deleted } = await clearPromise
    expect(deleted).toBeGreaterThanOrEqual(0)
    expect(await behaviorStatsRepository.listByOwner(localProfile.localProfileId)).toHaveLength(0)
    expect(store[BEHAVIOR_HISTORY_IMPORT_STORAGE_KEY]).toBeUndefined()
  })
})

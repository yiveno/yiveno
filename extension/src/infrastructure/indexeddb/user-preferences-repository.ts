/**
 * `user_preferences` 读写：按 id upsert、按 owner 列举 / 清空。
 * 本机-only；不上云。
 */

import {
  USER_PREFERENCE_COUNT_MAX,
  USER_PREFERENCE_TEXT_MAX,
  UserPreferenceRecordSchema,
  type UserPreferenceLimitErrorCode,
  type UserPreferenceRecord,
  type UserPreferenceSource
} from '@/core/preferences/user-preference'
import {
  USER_PREFERENCES_INDEX_BY_OWNER,
  USER_PREFERENCES_STORE
} from '@/infrastructure/indexeddb/constants'
import { initializeMemoryDatabase } from '@/infrastructure/indexeddb/memory-db'
import { indexedDBManager, requestToPromise } from '@/infrastructure/indexeddb/manager'
import { logger } from '@/infrastructure/logging/logger'

function parseRecord(raw: unknown): UserPreferenceRecord | null {
  const parsed = UserPreferenceRecordSchema.safeParse(raw)
  return parsed.success ? parsed.data : null
}

export class UserPreferenceLimitError extends Error {
  readonly errorCode: UserPreferenceLimitErrorCode

  constructor(errorCode: UserPreferenceLimitErrorCode, message?: string) {
    super(message ?? errorCode)
    this.name = 'UserPreferenceLimitError'
    this.errorCode = errorCode
  }
}

export class UserPreferencesRepository {
  async ensureReady(): Promise<void> {
    await initializeMemoryDatabase()
  }

  async getById(id: string): Promise<UserPreferenceRecord | null> {
    await this.ensureReady()
    return indexedDBManager.withTransaction(
      USER_PREFERENCES_STORE,
      'readonly',
      async transaction => {
        const raw = await requestToPromise(transaction.objectStore(USER_PREFERENCES_STORE).get(id))
        return parseRecord(raw)
      }
    )
  }

  async listByOwner(ownerId: string): Promise<UserPreferenceRecord[]> {
    await this.ensureReady()
    return indexedDBManager.withTransaction(
      USER_PREFERENCES_STORE,
      'readonly',
      async transaction => {
        const store = transaction.objectStore(USER_PREFERENCES_STORE)
        let rawList: unknown
        if (store.indexNames.contains(USER_PREFERENCES_INDEX_BY_OWNER)) {
          rawList = await requestToPromise(
            store.index(USER_PREFERENCES_INDEX_BY_OWNER).getAll(ownerId)
          )
        } else {
          rawList = await requestToPromise(store.getAll())
        }
        return (Array.isArray(rawList) ? rawList : [])
          .map(parseRecord)
          .filter((row): row is UserPreferenceRecord => row != null && row.ownerId === ownerId)
          .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0))
      }
    )
  }

  async countByOwner(ownerId: string): Promise<number> {
    const rows = await this.listByOwner(ownerId)
    return rows.length
  }

  /** 全表去重 ownerId（登录残留盘点：仅有偏好无条目的桶）。 */
  async listDistinctOwnerIds(): Promise<string[]> {
    await this.ensureReady()
    return indexedDBManager.withTransaction(
      USER_PREFERENCES_STORE,
      'readonly',
      async transaction => {
        const rawList = await requestToPromise(
          transaction.objectStore(USER_PREFERENCES_STORE).getAll()
        )
        const owners = new Set<string>()
        for (const raw of Array.isArray(rawList) ? rawList : []) {
          if (!raw || typeof raw !== 'object') {
            continue
          }
          const ownerId = (raw as { ownerId?: unknown }).ownerId
          if (typeof ownerId === 'string' && ownerId.length > 0) {
            owners.add(ownerId)
          }
        }
        return [...owners]
      }
    )
  }

  /**
   * 新建一段；超限抛 UserPreferenceLimitError（不静默截断）。
   */
  async create(input: {
    id: string
    ownerId: string
    text: string
    source: UserPreferenceSource
    sourceLabel?: string
    nowIso?: string
  }): Promise<UserPreferenceRecord> {
    const text = input.text.trim()
    if (text.length > USER_PREFERENCE_TEXT_MAX) {
      throw new UserPreferenceLimitError('PREFERENCE_TEXT_TOO_LONG')
    }
    if (!text) {
      throw new UserPreferenceLimitError('PREFERENCE_TEXT_TOO_LONG', 'empty')
    }
    const existingCount = await this.countByOwner(input.ownerId)
    if (existingCount >= USER_PREFERENCE_COUNT_MAX) {
      throw new UserPreferenceLimitError('PREFERENCE_COUNT_EXCEEDED')
    }
    const nowIso = input.nowIso ?? new Date().toISOString()
    const record = UserPreferenceRecordSchema.parse({
      id: input.id,
      ownerId: input.ownerId,
      kind: 'statement',
      text,
      source: input.source,
      ...(input.sourceLabel ? { sourceLabel: input.sourceLabel } : {}),
      createdAt: nowIso,
      updatedAt: nowIso
    })
    await this.put(record)
    logger.info('Preferences', '已新建亲写偏好段', {
      ownerId: input.ownerId,
      id: input.id,
      source: input.source,
      textLen: text.length
    })
    return record
  }

  /**
   * 更新原文；超限抛错；不改 source。
   */
  async updateText(input: {
    id: string
    ownerId: string
    text: string
    nowIso?: string
  }): Promise<UserPreferenceRecord> {
    const text = input.text.trim()
    if (text.length > USER_PREFERENCE_TEXT_MAX) {
      throw new UserPreferenceLimitError('PREFERENCE_TEXT_TOO_LONG')
    }
    if (!text) {
      throw new UserPreferenceLimitError('PREFERENCE_TEXT_TOO_LONG', 'empty')
    }
    const existing = await this.getById(input.id)
    if (!existing || existing.ownerId !== input.ownerId) {
      throw new Error('preference_not_found')
    }
    const nowIso = input.nowIso ?? new Date().toISOString()
    const next = UserPreferenceRecordSchema.parse({
      ...existing,
      text,
      updatedAt: nowIso
    })
    await this.put(next)
    return next
  }

  async put(record: UserPreferenceRecord): Promise<UserPreferenceRecord> {
    await this.ensureReady()
    const parsed = UserPreferenceRecordSchema.parse(record)
    return indexedDBManager.withTransaction(
      USER_PREFERENCES_STORE,
      'readwrite',
      async transaction => {
        await requestToPromise(transaction.objectStore(USER_PREFERENCES_STORE).put(parsed))
        return parsed
      }
    )
  }

  async putMany(records: readonly UserPreferenceRecord[]): Promise<number> {
    await this.ensureReady()
    if (records.length === 0) {
      return 0
    }
    return indexedDBManager.withTransaction(
      USER_PREFERENCES_STORE,
      'readwrite',
      async transaction => {
        const store = transaction.objectStore(USER_PREFERENCES_STORE)
        let written = 0
        for (const record of records) {
          const parsed = UserPreferenceRecordSchema.safeParse(record)
          if (!parsed.success) {
            logger.warn('Preferences', '跳过非法亲写偏好行', {
              idPreview: String((record as { id?: string }).id ?? '').slice(0, 80)
            })
            continue
          }
          await requestToPromise(store.put(parsed.data))
          written += 1
        }
        return written
      }
    )
  }

  async deleteById(ownerId: string, id: string): Promise<boolean> {
    await this.ensureReady()
    return indexedDBManager.withTransaction(
      USER_PREFERENCES_STORE,
      'readwrite',
      async transaction => {
        const store = transaction.objectStore(USER_PREFERENCES_STORE)
        const raw = await requestToPromise(store.get(id))
        const row = parseRecord(raw)
        if (!row || row.ownerId !== ownerId) {
          return false
        }
        await requestToPromise(store.delete(id))
        logger.info('Preferences', '已删除亲写偏好段', { ownerId, id })
        return true
      }
    )
  }

  /**
   * 硬清当前 owner。损坏行（Zod 失败）只要 raw.ownerId 匹配也删，禁止跳过。
   */
  async clearByOwner(ownerId: string): Promise<number> {
    await this.ensureReady()
    return indexedDBManager.withTransaction(
      USER_PREFERENCES_STORE,
      'readwrite',
      async transaction => {
        const store = transaction.objectStore(USER_PREFERENCES_STORE)
        const rawList = await requestToPromise(store.getAll())
        let deleted = 0
        for (const raw of Array.isArray(rawList) ? rawList : []) {
          if (!raw || typeof raw !== 'object') {
            continue
          }
          const bag = raw as Record<string, unknown>
          if (bag.ownerId !== ownerId) {
            continue
          }
          const id = typeof bag.id === 'string' ? bag.id : null
          if (!id) {
            continue
          }
          await requestToPromise(store.delete(id))
          deleted += 1
        }
        logger.info('Preferences', '已清除当前 owner 亲写偏好', { ownerId, deleted })
        return deleted
      }
    )
  }
}

export const userPreferencesRepository = new UserPreferencesRepository()

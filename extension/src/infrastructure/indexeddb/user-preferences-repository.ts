/**
 * `user_preferences` 读写：按 id upsert、按 owner 列举 / 清空。
 * 显式删除写墓碑（deletedAt）；list/count 默认排除墓碑；purge 硬清含墓碑。
 * 云同步经 getForSync / put 读写含墓碑行（ADR-033）。
 */

import { mergePreferenceTextParts } from '@/core/preferences/merge-preference-text'
import {
  USER_PREFERENCE_COUNT_MAX,
  USER_PREFERENCE_TEXT_MAX,
  UserPreferenceRecordSchema,
  isUserPreferenceTombstone,
  type UserPreferenceLimitErrorCode,
  type UserPreferenceRecord,
  type UserPreferenceSource
} from '@/core/preferences/user-preference'
import {
  USER_PREFERENCES_INDEX_BY_OWNER,
  USER_PREFERENCES_STORE
} from '@/infrastructure/indexeddb/constants'
import { reconcilePendingVaultPurgeAfterOwnerWrite } from '@/infrastructure/identity/reconcile-pending-vault-purge-on-owner-write'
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

export type ListUserPreferencesOptions = {
  /** 默认 false：排除墓碑（画像/UI/导出）；true = 含墓碑（同步/remap） */
  includeDeleted?: boolean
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

  async listByOwner(
    ownerId: string,
    options: ListUserPreferencesOptions = {}
  ): Promise<UserPreferenceRecord[]> {
    await this.ensureReady()
    const includeDeleted = options.includeDeleted === true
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
          .filter((row): row is UserPreferenceRecord => {
            if (row == null || row.ownerId !== ownerId) return false
            if (!includeDeleted && isUserPreferenceTombstone(row)) return false
            return true
          })
          .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0))
      }
    )
  }

  async countByOwner(ownerId: string): Promise<number> {
    const rows = await this.listByOwner(ownerId)
    return rows.length
  }

  /**
   * 同步用当前行：优先存活；否则最新墓碑；皆无 → null。
   * 偏好单例语义（每 owner 至多一段有效状态）。
   */
  async getForSync(ownerId: string): Promise<UserPreferenceRecord | null> {
    const alive = await this.listByOwner(ownerId)
    if (alive.length > 0) {
      return alive[0]!
    }
    const all = await this.listByOwner(ownerId, { includeDeleted: true })
    if (all.length === 0) {
      return null
    }
    return [...all].sort((a, b) =>
      a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0
    )[0]!
  }

  /** 全表去重 ownerId（登录残留盘点：仅有偏好无条目的桶；含墓碑 owner）。 */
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
   * 若仅有墓碑：硬清墓碑后再建（禁止墓碑与存活并存冒充两段）。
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
    // 仅墓碑残留：硬清后新建，避免双行
    const withTombs = await this.listByOwner(input.ownerId, { includeDeleted: true })
    for (const row of withTombs) {
      if (isUserPreferenceTombstone(row)) {
        await this.hardDeleteById(row.id)
      }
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
   * 若目标为墓碑 → 复活（清 deletedAt）。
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
    const { deletedAt: _drop, ...rest } = existing
    const next = UserPreferenceRecordSchema.parse({
      ...rest,
      text,
      updatedAt: nowIso
    })
    await this.put(next)
    return next
  }

  async put(record: UserPreferenceRecord): Promise<UserPreferenceRecord> {
    await this.ensureReady()
    const parsed = UserPreferenceRecordSchema.parse(record)
    const written = await indexedDBManager.withTransaction(
      USER_PREFERENCES_STORE,
      'readwrite',
      async transaction => {
        await requestToPromise(transaction.objectStore(USER_PREFERENCES_STORE).put(parsed))
        return parsed
      }
    )
    reconcilePendingVaultPurgeAfterOwnerWrite(written.ownerId)
    return written
  }

  async putMany(records: readonly UserPreferenceRecord[]): Promise<number> {
    await this.ensureReady()
    if (records.length === 0) {
      return 0
    }
    const result = await indexedDBManager.withTransaction(
      USER_PREFERENCES_STORE,
      'readwrite',
      async transaction => {
        const store = transaction.objectStore(USER_PREFERENCES_STORE)
        let written = 0
        const owners = new Set<string>()
        for (const record of records) {
          const parsed = UserPreferenceRecordSchema.safeParse(record)
          if (!parsed.success) {
            logger.warn('Preferences', '跳过非法亲写偏好行', {
              idPreview: String((record as { id?: string }).id ?? '').slice(0, 80)
            })
            continue
          }
          await requestToPromise(store.put(parsed.data))
          owners.add(parsed.data.ownerId)
          written += 1
        }
        return { written, owners }
      }
    )
    for (const ownerId of result.owners) {
      reconcilePendingVaultPurgeAfterOwnerWrite(ownerId)
    }
    return result.written
  }

  /**
   * 显式删除 → 写墓碑（text 清空、deletedAt=now）；已是墓碑则刷新时间。
   */
  async deleteById(ownerId: string, id: string): Promise<boolean> {
    await this.ensureReady()
    const deleted = await indexedDBManager.withTransaction(
      USER_PREFERENCES_STORE,
      'readwrite',
      async transaction => {
        const store = transaction.objectStore(USER_PREFERENCES_STORE)
        const raw = await requestToPromise(store.get(id))
        const row = parseRecord(raw)
        if (!row || row.ownerId !== ownerId) {
          return false
        }
        const nowIso = new Date().toISOString()
        const tombstone = UserPreferenceRecordSchema.parse({
          ...row,
          text: '',
          updatedAt: nowIso,
          deletedAt: nowIso
        })
        await requestToPromise(store.put(tombstone))
        logger.info('Preferences', '已墓碑化亲写偏好段', { ownerId, id })
        return true
      }
    )
    if (deleted) {
      reconcilePendingVaultPurgeAfterOwnerWrite(ownerId)
    }
    return deleted
  }

  /** 物理删除单行（create 清残留墓碑 / remap 去重用）。 */
  async hardDeleteById(id: string): Promise<void> {
    await this.ensureReady()
    await indexedDBManager.withTransaction(
      USER_PREFERENCES_STORE,
      'readwrite',
      async transaction => {
        await requestToPromise(transaction.objectStore(USER_PREFERENCES_STORE).delete(id))
      }
    )
  }

  /**
   * 硬清当前 owner（含墓碑）。损坏行（Zod 失败）只要 raw.ownerId 匹配也删，禁止跳过。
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

  /**
   * owner 桶迁移：源偏好迁入目标。
   * - 双桶存活且文本不同 → 并集合并（空行拼接 / 去完全包含）；超限抛 UserPreferenceLimitError
   * - 一侧墓碑一侧存活 → updatedAt LWW
   * - 合并失败不得假成功（抛错由 remapOwnerBucket 上抛）
   */
  async remapOwnerId(fromOwnerId: string, toOwnerId: string): Promise<number> {
    if (fromOwnerId === toOwnerId) {
      return 0
    }
    const fromRows = await this.listByOwner(fromOwnerId, { includeDeleted: true })
    if (fromRows.length === 0) {
      return 0
    }

    // 目标侧与 getForSync 一致：优先存活，否则按 updatedAt 降序取最新墓碑
    const toCurrent = await this.getForSync(toOwnerId)

    // 取源侧「当前」：优先存活，否则最新墓碑
    const fromAlive = fromRows.filter(r => !isUserPreferenceTombstone(r))
    const fromCurrent =
      fromAlive[0] ??
      [...fromRows].sort((a, b) =>
        a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0
      )[0]!

    let remapped = 0
    const nowIso = new Date().toISOString()

    if (toCurrent == null) {
      // 仅源有：改写 owner 迁入
      for (const row of fromRows) {
        const next = UserPreferenceRecordSchema.parse({
          ...row,
          ownerId: toOwnerId
        })
        await this.put(next)
        remapped += 1
      }
      // 源 id 已 put 到新 owner；同 id 无需再删（owner 字段已改）
      // 若 IDB put 同 id 覆盖，源桶自然空
    } else {
      const fromIsTomb = isUserPreferenceTombstone(fromCurrent)
      const toIsTomb = isUserPreferenceTombstone(toCurrent)

      if (!fromIsTomb && !toIsTomb) {
        if (fromCurrent.text.trim() === toCurrent.text.trim()) {
          // 同文：取较新 updatedAt 收敛到目标；硬清源
          if (fromCurrent.updatedAt > toCurrent.updatedAt) {
            await this.put(
              UserPreferenceRecordSchema.parse({
                ...toCurrent,
                updatedAt: fromCurrent.updatedAt,
                ...(fromCurrent.sourceLabel
                  ? { sourceLabel: fromCurrent.sourceLabel }
                  : toCurrent.sourceLabel
                    ? { sourceLabel: toCurrent.sourceLabel }
                    : {}),
                source:
                  fromCurrent.updatedAt >= toCurrent.updatedAt
                    ? fromCurrent.source
                    : toCurrent.source
              })
            )
          }
        } else {
          // 异文并集；超限抛错不截断
          let mergedText: string
          try {
            mergedText = mergePreferenceTextParts([toCurrent.text, fromCurrent.text])
          } catch {
            throw new UserPreferenceLimitError('PREFERENCE_TEXT_TOO_LONG')
          }
          await this.put(
            UserPreferenceRecordSchema.parse({
              ...toCurrent,
              text: mergedText,
              updatedAt: nowIso,
              source: fromCurrent.source === 'imported' ? 'imported' : toCurrent.source,
              ...(fromCurrent.source === 'imported' && fromCurrent.sourceLabel
                ? { sourceLabel: fromCurrent.sourceLabel }
                : toCurrent.sourceLabel
                  ? { sourceLabel: toCurrent.sourceLabel }
                  : {})
            })
          )
        }
      } else if (fromIsTomb && toIsTomb) {
        // 双墓碑：较新胜
        if (fromCurrent.updatedAt > toCurrent.updatedAt) {
          await this.put(
            UserPreferenceRecordSchema.parse({
              ...toCurrent,
              updatedAt: fromCurrent.updatedAt,
              deletedAt: fromCurrent.deletedAt,
              text: ''
            })
          )
        }
      } else {
        // 墓碑 vs 存活：updatedAt LWW
        const newerIsFrom = fromCurrent.updatedAt > toCurrent.updatedAt
        const winner = newerIsFrom ? fromCurrent : toCurrent
        if (isUserPreferenceTombstone(winner)) {
          await this.put(
            UserPreferenceRecordSchema.parse({
              id: toCurrent.id,
              ownerId: toOwnerId,
              kind: 'statement',
              text: '',
              source: toCurrent.source,
              ...(toCurrent.sourceLabel ? { sourceLabel: toCurrent.sourceLabel } : {}),
              createdAt: toCurrent.createdAt,
              updatedAt: winner.updatedAt,
              deletedAt: winner.deletedAt ?? winner.updatedAt
            })
          )
        } else if (newerIsFrom) {
          // 源存活较新 → 目标写存活（显式无 deletedAt，禁止残留墓碑字段）
          await this.put(
            UserPreferenceRecordSchema.parse({
              id: toCurrent.id,
              ownerId: toOwnerId,
              kind: 'statement',
              text: fromCurrent.text,
              source: fromCurrent.source,
              ...(fromCurrent.sourceLabel ? { sourceLabel: fromCurrent.sourceLabel } : {}),
              createdAt: toCurrent.createdAt,
              updatedAt: fromCurrent.updatedAt
            })
          )
        }
        // else：目标存活较新 → 不动目标
      }

      // 硬清源桶全部行
      for (const row of fromRows) {
        await this.hardDeleteById(row.id)
        remapped += 1
      }
    }

    logger.info('Preferences', '已 remap 亲写偏好 owner', {
      fromOwnerId,
      toOwnerId,
      remapped
    })
    return remapped
  }
}

export const userPreferencesRepository = new UserPreferencesRepository()

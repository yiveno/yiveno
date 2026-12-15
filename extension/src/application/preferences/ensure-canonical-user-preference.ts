/**
 * 将某 owner 的多段亲写偏好幂等合并为一段 canonical 文本。
 * 芯片旧 ref 失效可接受；合并后新芯片挂 canonical id。
 * 合并超上限 → 抛错且不改库（禁止 slice 静默丢弃）。
 */

import { mergePreferenceTextParts } from '@/core/preferences/merge-preference-text'
import {
  USER_PREFERENCE_TEXT_MAX,
  type UserPreferenceRecord
} from '@/core/preferences/user-preference'
import {
  UserPreferenceLimitError,
  userPreferencesRepository
} from '@/infrastructure/indexeddb/user-preferences-repository'
import { flowOk, flowStart } from '@/infrastructure/logging/flow-log'
import { logger } from '@/infrastructure/logging/logger'

/**
 * 按 createdAt 升序空行拼接（去完全包含）；保留最近一次导入来源签。
 * 0 段 → null；1 段 → 原样（幂等）；多段 → 合并写回并删其余（硬删，非墓碑）。
 * 只看存活行；墓碑不参与合并。
 */
export async function ensureCanonicalUserPreference(
  ownerId: string
): Promise<UserPreferenceRecord | null> {
  const startedAt = flowStart('Preferences', 'ensureCanonicalUserPreference', { ownerId })
  const rows = await userPreferencesRepository.listByOwner(ownerId)
  if (rows.length === 0) {
    flowOk('Preferences', 'ensureCanonicalUserPreference', startedAt, { count: 0 })
    return null
  }
  if (rows.length === 1) {
    flowOk('Preferences', 'ensureCanonicalUserPreference', startedAt, { count: 1 })
    return rows[0]!
  }

  // listByOwner 默认新→旧；合并按 createdAt 升序
  const ascending = [...rows].sort((a, b) =>
    a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0
  )
  let mergedText: string
  try {
    mergedText = mergePreferenceTextParts(ascending.map(r => r.text))
  } catch {
    logger.warn('Preferences', '多段合并超上限，拒绝截断、不改库', {
      ownerId,
      max: USER_PREFERENCE_TEXT_MAX
    })
    flowOk('Preferences', 'ensureCanonicalUserPreference', startedAt, {
      ok: false,
      errorCode: 'PREFERENCE_TEXT_TOO_LONG',
      count: ascending.length
    })
    throw new UserPreferenceLimitError('PREFERENCE_TEXT_TOO_LONG')
  }

  // 最近一次导入：createdAt 最大的 imported；否则用最新一段的 meta
  const imported = ascending.filter(r => r.source === 'imported')
  const latestImport = imported.length > 0 ? imported[imported.length - 1]! : null
  const keep = ascending[0]!
  const latest = ascending[ascending.length - 1]!
  const nowIso = new Date().toISOString()
  const canonical: UserPreferenceRecord = {
    id: keep.id,
    ownerId,
    kind: 'statement',
    text: mergedText || keep.text,
    source: latestImport != null ? 'imported' : latest.source,
    ...(latestImport?.sourceLabel
      ? { sourceLabel: latestImport.sourceLabel }
      : latest.sourceLabel
        ? { sourceLabel: latest.sourceLabel }
        : {}),
    createdAt: keep.createdAt,
    updatedAt: nowIso
  }

  await userPreferencesRepository.put(canonical)
  // 多余段硬删（合并收敛，非用户显式删除，不写墓碑）
  for (const row of ascending.slice(1)) {
    await userPreferencesRepository.hardDeleteById(row.id)
  }
  logger.info('Preferences', '已合并多段亲写为 canonical', {
    ownerId,
    keptId: canonical.id,
    removed: ascending.length - 1,
    textLen: canonical.text.length
  })
  flowOk('Preferences', 'ensureCanonicalUserPreference', startedAt, {
    count: ascending.length,
    keptId: canonical.id
  })
  return canonical
}

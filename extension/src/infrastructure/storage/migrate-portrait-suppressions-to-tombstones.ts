/**
 * 旧 chrome.storage 推断抑制 → IDB portrait_tombstones（幂等一次迁移）。
 * 方案：每条抑制规则写等价墓碑（themeInTextAtDelete=false）；迁完清空该 owner 旧规则。
 */

import { tombstoneFromLegacySuppression } from '@/core/portrait/portrait-tombstone'
import { portraitTombstonesRepository } from '@/infrastructure/indexeddb/portrait-tombstones-repository'
import {
  clearPortraitSuppressionsForOwner,
  listPortraitSuppressions
} from '@/infrastructure/storage/portrait-suppression-storage'
import { logger } from '@/infrastructure/logging/logger'

const migratedOwners = new Set<string>()

/**
 * 确保某 owner 的旧抑制已迁入墓碑。
 * @returns 新写入墓碑条数（已迁过或无旧规则 → 0）
 */
export async function ensurePortraitSuppressionsMigratedToTombstones(
  ownerId: string
): Promise<number> {
  if (migratedOwners.has(ownerId)) {
    return 0
  }
  const rules = await listPortraitSuppressions(ownerId)
  if (rules.length === 0) {
    migratedOwners.add(ownerId)
    return 0
  }
  // 同 value 多 sourceType 合并为一条墓碑
  const byValue = new Map<string, (typeof rules)[number]>()
  for (const rule of rules) {
    const key = rule.value.trim().toLowerCase()
    const prev = byValue.get(key)
    if (!prev || rule.createdAt < prev.createdAt) {
      byValue.set(key, rule)
    }
  }
  const toPut = [...byValue.values()].map(rule =>
    tombstoneFromLegacySuppression({
      ownerId: rule.ownerId,
      value: rule.value,
      createdAt: rule.createdAt
    })
  )
  // 已有墓碑不覆盖（保留更完整的亲写版本信息）
  const existing = await portraitTombstonesRepository.listByOwner(ownerId)
  const existingIds = new Set(existing.map(t => t.id))
  const fresh = toPut.filter(row => !existingIds.has(row.id))
  const written = await portraitTombstonesRepository.putMany(fresh)
  await clearPortraitSuppressionsForOwner(ownerId)
  migratedOwners.add(ownerId)
  logger.info('Portrait', '旧抑制规则已迁入墓碑', {
    ownerId,
    legacyRules: rules.length,
    written
  })
  return written
}

/** 测试用：清迁移缓存。 */
export function resetPortraitSuppressionMigrationCacheForTests(): void {
  migratedOwners.clear()
}

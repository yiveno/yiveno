/**
 * 打开确认 → B 层晋升；dismiss → B 层矛盾；批准 / 忽略。
 * 确认晋升**新建**前查墓碑：被抑制主题不复活（亲写再现规则同裁决管线）。
 */

import {
  applyPortraitApprove,
  applyPortraitContradiction,
  applyPortraitDecline,
  buildPortraitFactId,
  normalizePortraitValue,
  promoteConditionToPortraitFact,
  type PortraitFactRecord
} from '@/core/portrait/portrait-facts'
import {
  isPortraitThemeSuppressedByTombstone,
  type PortraitTombstoneRecord
} from '@/core/portrait/portrait-tombstone'
import type { ScoredCondition } from '@/core/recall/condition-credibility'
import { getCurrentOwnerId } from '@/infrastructure/identity/local-profile-service'
import { portraitFactsRepository } from '@/infrastructure/indexeddb/portrait-facts-repository'
import { portraitTombstonesRepository } from '@/infrastructure/indexeddb/portrait-tombstones-repository'
import { userPreferencesRepository } from '@/infrastructure/indexeddb/user-preferences-repository'
import { ensurePortraitSuppressionsMigratedToTombstones } from '@/infrastructure/storage/migrate-portrait-suppressions-to-tombstones'
import { logger } from '@/infrastructure/logging/logger'

async function resolvePreferenceText(ownerId: string): Promise<string> {
  const prefs = await userPreferencesRepository.listByOwner(ownerId)
  const sorted = [...prefs].sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  return sorted
    .map(p => p.text.trim())
    .filter(Boolean)
    .join('\n\n')
}

/** 确认晋升：对活跃条件逐条晋升；新建前过墓碑门（同管线复活规则）。 */
export async function promotePortraitOnConfirm(input: {
  conditions: readonly ScoredCondition[]
  sourceRef?: string
  /** 测试可注入亲写全文 */
  preferenceText?: string
}): Promise<{ promoted: number; skippedTombstone: number }> {
  const active = input.conditions.filter(c => c.active !== false)
  if (active.length === 0) {
    return { promoted: 0, skippedTombstone: 0 }
  }
  const ownerId = await getCurrentOwnerId()
  await ensurePortraitSuppressionsMigratedToTombstones(ownerId)
  const nowIso = new Date().toISOString()
  const sourceRef = input.sourceRef ?? `confirm:${nowIso}`
  const preferenceText =
    input.preferenceText != null ? input.preferenceText : await resolvePreferenceText(ownerId)
  const tombstones = await portraitTombstonesRepository.listByOwner(ownerId)
  const tombstoneById = new Map(tombstones.map(t => [t.id, t]))
  let promoted = 0
  let skippedTombstone = 0
  const tombstoneUpdates: PortraitTombstoneRecord[] = []
  const tombstonesToClear: string[] = []

  for (const condition of active) {
    const id = buildPortraitFactId(ownerId, condition.slot, condition.value)
    const existing = await portraitFactsRepository.getById(id)
    // 仅新建路径查墓碑；已有行走晋升更新
    if (!existing) {
      const tombstone = tombstoneById.get(id)
      const gate = isPortraitThemeSuppressedByTombstone(tombstone, preferenceText)
      if (gate.nextTombstone) {
        tombstoneUpdates.push(gate.nextTombstone)
        tombstoneById.set(id, gate.nextTombstone)
      }
      if (gate.suppressed) {
        skippedTombstone += 1
        logger.info('Portrait', '确认晋升跳过：墓碑抑制', {
          ownerId,
          value: normalizePortraitValue(condition.value),
          slot: condition.slot
        })
        continue
      }
      if (tombstoneById.has(id)) {
        tombstonesToClear.push(id)
      }
    }
    const next = promoteConditionToPortraitFact({
      existing,
      ownerId,
      condition,
      nowIso,
      sourceRef
    })
    await portraitFactsRepository.put(next)
    promoted += 1
  }

  if (tombstoneUpdates.length > 0) {
    await portraitTombstonesRepository.putMany(tombstoneUpdates)
  }
  for (const tid of tombstonesToClear) {
    await portraitTombstonesRepository.deleteById(tid)
  }

  logger.info('Portrait', '确认晋升完成', { ownerId, promoted, skippedTombstone })
  return { promoted, skippedTombstone }
}

/**
 * dismiss：按条件值或显式 factId 对 B 层施矛盾。
 * 找不到同行则跳过（A 层矛盾已在会话态另行施加）。
 */
export async function refutePortraitOnDismiss(input: {
  conditions?: readonly ScoredCondition[]
  factIds?: readonly string[]
  domainValues?: readonly string[]
}): Promise<{ refuted: number }> {
  const ownerId = await getCurrentOwnerId()
  const nowIso = new Date().toISOString()
  const ids = new Set<string>(input.factIds ?? [])
  for (const condition of input.conditions ?? []) {
    if (condition.active === false) {
      continue
    }
    ids.add(buildPortraitFactId(ownerId, condition.slot, condition.value))
  }
  for (const domain of input.domainValues ?? []) {
    ids.add(buildPortraitFactId(ownerId, 'contentTerm', domain))
  }
  let refuted = 0
  for (const id of ids) {
    const existing = await portraitFactsRepository.getById(id)
    if (!existing || existing.state === 'invalid') {
      continue
    }
    const next = applyPortraitContradiction(existing, nowIso)
    await portraitFactsRepository.put(next)
    refuted += 1
  }
  if (refuted > 0) {
    logger.info('Portrait', 'dismiss 矛盾已施加', { ownerId, refuted })
  }
  return { refuted }
}

/** 批准推断项。 */
export async function approvePortraitFact(factId: string): Promise<PortraitFactRecord | null> {
  const existing = await portraitFactsRepository.getById(factId)
  if (!existing || existing.state === 'invalid') {
    return null
  }
  const ownerId = await getCurrentOwnerId()
  if (existing.ownerId !== ownerId) {
    return null
  }
  const next = applyPortraitApprove(existing, new Date().toISOString())
  await portraitFactsRepository.put(next)
  logger.info('Portrait', '用户批准画像事实', {
    factId: next.id,
    value: normalizePortraitValue(next.value)
  })
  return next
}

/** 忽略推断项（行保留）。 */
export async function declinePortraitFact(factId: string): Promise<PortraitFactRecord | null> {
  const existing = await portraitFactsRepository.getById(factId)
  if (!existing) {
    return null
  }
  const ownerId = await getCurrentOwnerId()
  if (existing.ownerId !== ownerId) {
    return null
  }
  const next = applyPortraitDecline(existing, new Date().toISOString())
  await portraitFactsRepository.put(next)
  logger.info('Portrait', '用户忽略画像事实', { factId: next.id })
  return next
}

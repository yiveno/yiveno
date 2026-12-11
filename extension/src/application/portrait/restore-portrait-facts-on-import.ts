/**
 * Backup / 个性化 JSON 回导入：画像事实经写入裁决管线。
 * 墓碑 / 质量门槛不绕过；冲突亲写赢；矛盾标 contested；墓碑抑制不复活。
 * 双时间字段从文件保留（往返一致）。
 */

import {
  adjudicatePortraitEvidence,
  type PortraitEvidenceCandidate,
  type PortraitEvidenceChannel
} from '@/core/portrait/adjudicate-portrait-evidence'
import {
  shouldEnterPortrait,
  type PortraitFactRecord,
  type PortraitFactSource
} from '@/core/portrait/portrait-facts'
import type { PortraitTombstoneRecord } from '@/core/portrait/portrait-tombstone'
import type { ConditionSource } from '@/core/recall/condition-credibility'
import { portraitFactsRepository } from '@/infrastructure/indexeddb/portrait-facts-repository'
import { portraitTombstonesRepository } from '@/infrastructure/indexeddb/portrait-tombstones-repository'
import { flowOk, flowStart } from '@/infrastructure/logging/flow-log'
import { logger } from '@/infrastructure/logging/logger'

const USER_CONFIRMED = new Set<ConditionSource>(['manual', 'imported'])

function isUserConfirmedFact(fact: PortraitFactRecord): boolean {
  return fact.sources.some(s => USER_CONFIRMED.has(s.type))
}

function channelForSource(type: ConditionSource): PortraitEvidenceChannel {
  if (type === 'behavior') {
    return 'behavior'
  }
  if (type === 'manual' || type === 'imported' || type === 'statement' || type === 'correction') {
    return 'preference_chip'
  }
  return 'inference'
}

/** 选主证据源：亲写优先，否则最高分，否则首条。 */
function primarySource(fact: PortraitFactRecord): PortraitFactSource {
  const user = fact.sources.find(s => USER_CONFIRMED.has(s.type))
  if (user) {
    return user
  }
  if (fact.sources.length === 0) {
    return {
      type: 'inference',
      ref: `backup:${fact.id}`,
      score: fact.credibility,
      observedAt: fact.learnedAt || fact.createdAt
    }
  }
  let best = fact.sources[0]!
  for (const source of fact.sources) {
    if (source.score > best.score) {
      best = source
    }
  }
  return best
}

function candidateFromFact(fact: PortraitFactRecord): PortraitEvidenceCandidate {
  const source = primarySource(fact)
  return {
    ownerId: fact.ownerId,
    slot: fact.slot,
    value: fact.value,
    source,
    initialCredibility: fact.credibility,
    channel: channelForSource(source.type)
  }
}

/**
 * 裁决允许写入后：保留文件双时间 / 来源清单；亲写展示值优先；矛盾保持 contested。
 */
function mergeRestoredFact(input: {
  fileFact: PortraitFactRecord
  adjudicated: PortraitFactRecord
  forceContested: boolean
}): PortraitFactRecord {
  const { fileFact, adjudicated, forceContested } = input
  const handwrittenValue = isUserConfirmedFact(fileFact)
    ? fileFact.value
    : isUserConfirmedFact(adjudicated)
      ? adjudicated.value
      : fileFact.value
  const state =
    forceContested || fileFact.state === 'contested' || adjudicated.state === 'contested'
      ? 'contested'
      : adjudicated.state === 'invalid' || fileFact.state === 'invalid'
        ? 'invalid'
        : adjudicated.state
  const draft: PortraitFactRecord = {
    ...fileFact,
    ownerId: adjudicated.ownerId,
    id: adjudicated.id,
    value: handwrittenValue,
    // 亲写源优先用文件清单；否则用裁决归并结果
    sources: isUserConfirmedFact(fileFact) ? fileFact.sources : adjudicated.sources,
    credibility: isUserConfirmedFact(fileFact)
      ? Math.max(fileFact.credibility, adjudicated.credibility)
      : adjudicated.credibility,
    state,
    // 双时间：文件为准（往返）
    validFrom: fileFact.validFrom,
    validTo: fileFact.validTo,
    learnedAt: fileFact.learnedAt,
    lastDecayAt: fileFact.lastDecayAt ?? null,
    createdAt: fileFact.createdAt,
    updatedAt: adjudicated.updatedAt,
    inPortrait: false
  }
  draft.inPortrait = shouldEnterPortrait(draft)
  return draft
}

export type RestorePortraitFactsOnImportResult = {
  restored: number
  skipped: number
  contested: number
}

/**
 * 对已 schema 校验并重归属的画像事实跑裁决后落库。
 * 调用方须先恢复 tombstones 与亲写偏好（preferenceText 已含否定句）。
 */
export async function restorePortraitFactsOnImport(input: {
  ownerId: string
  facts: readonly PortraitFactRecord[]
  preferenceText: string
  nowIso?: string
}): Promise<RestorePortraitFactsOnImportResult> {
  const startedAt = flowStart('Import', 'restorePortraitFactsOnImport', {
    ownerId: input.ownerId,
    factCount: input.facts.length
  })
  if (input.facts.length === 0) {
    flowOk('Import', 'restorePortraitFactsOnImport', startedAt, {
      restored: 0,
      skipped: 0,
      contested: 0
    })
    return { restored: 0, skipped: 0, contested: 0 }
  }

  const nowIso = input.nowIso ?? new Date().toISOString()
  const [existing, tombstones] = await Promise.all([
    portraitFactsRepository.listByOwner(input.ownerId),
    portraitTombstonesRepository.listByOwner(input.ownerId)
  ])
  const working = new Map<string, PortraitFactRecord>()
  for (const row of existing) {
    working.set(row.id, row)
  }
  // 墓碑工作集：裁决过程中可更新 presence
  const tombWorking = new Map<string, PortraitTombstoneRecord>()
  for (const row of tombstones) {
    tombWorking.set(row.id, row)
  }

  const toPut = new Map<string, PortraitFactRecord>()
  const tombstoneUpdates = new Map<string, PortraitTombstoneRecord>()
  const clearTombstoneIds = new Set<string>()
  let restored = 0
  let skipped = 0
  let contested = 0

  for (const fileFact of input.facts) {
    const local = working.get(fileFact.id)
    // 冲突亲写赢：本地亲写且文件非亲写 → 不覆盖
    if (local != null && isUserConfirmedFact(local) && !isUserConfirmedFact(fileFact)) {
      skipped += 1
      logger.info('Import', '画像回导入跳过：本地亲写优先', {
        id: fileFact.id,
        value: fileFact.value
      })
      continue
    }

    const decision = await adjudicatePortraitEvidence({
      candidate: candidateFromFact(fileFact),
      existing: [...working.values()],
      tombstones: [...tombWorking.values()],
      preferenceText: input.preferenceText,
      nowIso
    })

    if (decision.tombstoneUpdate) {
      tombstoneUpdates.set(decision.tombstoneUpdate.id, decision.tombstoneUpdate)
      tombWorking.set(decision.tombstoneUpdate.id, decision.tombstoneUpdate)
    }

    if (decision.action === 'skip') {
      if (decision.reason === 'tombstone' || decision.reason === 'quality') {
        skipped += 1
        logger.info('Import', '画像回导入裁决跳过', {
          reason: decision.reason,
          value: fileFact.value,
          steps: decision.log.steps
        })
        continue
      }
      if (decision.reason === 'user_write_contradiction') {
        // 矛盾：标争议落库（含文件清单），不建对立正向
        for (const row of decision.contestedUpdates ?? []) {
          toPut.set(row.id, row)
          working.set(row.id, row)
          contested += 1
        }
        const contestedRecord = mergeRestoredFact({
          fileFact,
          adjudicated: {
            ...fileFact,
            ownerId: input.ownerId,
            state: 'contested',
            updatedAt: nowIso,
            inPortrait: false
          },
          forceContested: true
        })
        toPut.set(contestedRecord.id, contestedRecord)
        working.set(contestedRecord.id, contestedRecord)
        contested += 1
        restored += 1
        continue
      }
      // empty_value
      skipped += 1
      continue
    }

    if (decision.clearTombstoneId) {
      clearTombstoneIds.add(decision.clearTombstoneId)
      tombWorking.delete(decision.clearTombstoneId)
    }

    const merged = mergeRestoredFact({
      fileFact,
      adjudicated: decision.record,
      forceContested: false
    })
    toPut.set(merged.id, merged)
    working.set(merged.id, merged)
    if (merged.state === 'contested') {
      contested += 1
    }
    restored += 1
  }

  if (tombstoneUpdates.size > 0) {
    await portraitTombstonesRepository.putMany([...tombstoneUpdates.values()])
  }
  for (const tid of clearTombstoneIds) {
    await portraitTombstonesRepository.deleteById(tid)
  }
  if (toPut.size > 0) {
    await portraitFactsRepository.putMany([...toPut.values()])
  }

  const result = { restored, skipped, contested }
  flowOk('Import', 'restorePortraitFactsOnImport', startedAt, result)
  return result
}

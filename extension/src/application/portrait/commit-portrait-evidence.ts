/**
 * 画像证据统一写入入口（批 B）：所有芯片生成路径经裁决管线后落库。
 * Backup / 个性化 JSON 回导入走 `restore-portrait-facts-on-import`（同裁决、保留双时间）。
 * 用户批准忽略 / 删除撤销等非「新证据生成」路径不走本入口。
 */

import {
  adjudicatePortraitEvidenceBatch,
  type PortraitEvidenceCandidate,
  type PortraitSemanticMergeFn
} from '@/core/portrait/adjudicate-portrait-evidence'
import { portraitFactsRepository } from '@/infrastructure/indexeddb/portrait-facts-repository'
import { portraitTombstonesRepository } from '@/infrastructure/indexeddb/portrait-tombstones-repository'
import { userPreferencesRepository } from '@/infrastructure/indexeddb/user-preferences-repository'
import { ensurePortraitSuppressionsMigratedToTombstones } from '@/infrastructure/storage/migrate-portrait-suppressions-to-tombstones'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'
import { logger } from '@/infrastructure/logging/logger'

export type CommitPortraitEvidenceInput = {
  ownerId: string
  candidates: readonly PortraitEvidenceCandidate[]
  nowIso?: string
  /** 可选注入亲写全文（测复活 / 矛盾） */
  preferenceText?: string
  /**
   * 可选语义归并（接口预留 · 未生产落地）。
   * 生产 `writePreferenceChips` **不**传；缺省不调 LLM（相近未命中 → 新建）。
   */
  semanticMerge?: PortraitSemanticMergeFn
}

export type CommitPortraitEvidenceResult = {
  written: number
  created: number
  merged: number
  skipped: number
  skipReasons: Record<string, number>
}

async function resolvePreferenceText(ownerId: string, override?: string): Promise<string> {
  if (override != null) {
    return override
  }
  const prefs = await userPreferencesRepository.listByOwner(ownerId)
  const sorted = [...prefs].sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  return sorted
    .map(p => p.text.trim())
    .filter(Boolean)
    .join('\n\n')
}

/**
 * 统一写入：墓碑迁移 → 裁决 → putMany + 清墓碑。
 */
export async function commitPortraitEvidence(
  input: CommitPortraitEvidenceInput
): Promise<CommitPortraitEvidenceResult> {
  const startedAt = flowStart('Portrait', 'commitPortraitEvidence', {
    ownerId: input.ownerId,
    candidateCount: input.candidates.length
  })
  try {
    await ensurePortraitSuppressionsMigratedToTombstones(input.ownerId)
    const nowIso = input.nowIso ?? new Date().toISOString()
    const preferenceText = await resolvePreferenceText(input.ownerId, input.preferenceText)
    const [existing, tombstones] = await Promise.all([
      portraitFactsRepository.listByOwner(input.ownerId),
      portraitTombstonesRepository.listByOwner(input.ownerId)
    ])

    const batch = await adjudicatePortraitEvidenceBatch({
      candidates: input.candidates,
      existing,
      tombstones,
      preferenceText,
      nowIso,
      ...(input.semanticMerge ? { semanticMerge: input.semanticMerge } : {})
    })

    // 可审计：每条归并决策打日志
    for (const log of batch.logs) {
      logger.info('Portrait', '画像写入裁决', {
        ownerId: input.ownerId,
        channel: log.channel,
        value: log.value,
        mergeKey: log.mergeKey,
        mergeKind: log.mergeKind,
        semanticMerge: log.semanticMerge ?? null,
        steps: log.steps
      })
    }

    if (batch.tombstoneUpdates.length > 0) {
      await portraitTombstonesRepository.putMany(batch.tombstoneUpdates)
    }
    for (const tid of batch.clearTombstoneIds) {
      await portraitTombstonesRepository.deleteById(tid)
    }

    const toPut = [...batch.upserts]
    // contestedUpdates 已含在 upserts（batch 内 working 合并）
    const written = toPut.length > 0 ? await portraitFactsRepository.putMany(toPut) : 0

    const skipReasons: Record<string, number> = {}
    for (const s of batch.skipped) {
      skipReasons[s.reason] = (skipReasons[s.reason] ?? 0) + 1
    }

    const result: CommitPortraitEvidenceResult = {
      written,
      created: batch.created,
      merged: batch.merged,
      skipped: batch.skipped.length,
      skipReasons
    }
    flowOk('Portrait', 'commitPortraitEvidence', startedAt, result)
    return result
  } catch (error) {
    flowFail('Portrait', 'commitPortraitEvidence', startedAt, error)
    throw error
  }
}

/**
 * 画像夜间编译 tick：挂 Dreaming 闹钟节奏；失败 fail-open。
 */

import { compilePortraitFactsCore } from '@/core/portrait/compile-portrait-facts-core'
import { getCurrentOwnerId } from '@/infrastructure/identity/local-profile-service'
import { behaviorStatsRepository } from '@/infrastructure/indexeddb/behavior-stats-repository'
import { memoryNotesRepository } from '@/infrastructure/indexeddb/memory-notes-repository'
import { portraitFactsRepository } from '@/infrastructure/indexeddb/portrait-facts-repository'
import { portraitTombstonesRepository } from '@/infrastructure/indexeddb/portrait-tombstones-repository'
import { userPreferencesRepository } from '@/infrastructure/indexeddb/user-preferences-repository'
import { ensurePortraitSuppressionsMigratedToTombstones } from '@/infrastructure/storage/migrate-portrait-suppressions-to-tombstones'
import { listPortraitSuppressions } from '@/infrastructure/storage/portrait-suppression-storage'
import { logger } from '@/infrastructure/logging/logger'

/** 拼接当前 owner 亲写全文（供矛盾检测 / 墓碑复活门）。 */
async function resolvePreferenceText(ownerId: string): Promise<string> {
  const prefs = await userPreferencesRepository.listByOwner(ownerId)
  const sorted = [...prefs].sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  return sorted
    .map(p => p.text.trim())
    .filter(Boolean)
    .join('\n\n')
}

/** 编译命题扫描上限（避免一次扫爆）。 */
const NOTE_SCAN_LIMIT = 500

export type CompilePortraitFactsTickResult = {
  ok: boolean
  ownerId: string | null
  written: number
  stats: Awaited<ReturnType<typeof compilePortraitFactsCore>>['stats'] | null
  error?: string
}

/** 单次画像编译；幂等（同输入重跑只刷新）。 */
export async function compilePortraitFactsTick(
  nowMs: number = Date.now()
): Promise<CompilePortraitFactsTickResult> {
  let ownerId: string | null = null
  try {
    ownerId = await getCurrentOwnerId()
    await ensurePortraitSuppressionsMigratedToTombstones(ownerId)
    const [existing, behaviorRows, notes, suppressions, tombstones, preferenceText] =
      await Promise.all([
        portraitFactsRepository.listByOwner(ownerId),
        behaviorStatsRepository.listByOwner(ownerId),
        memoryNotesRepository.listByOwnerUpdated({
          ownerId,
          limit: NOTE_SCAN_LIMIT
        }),
        listPortraitSuppressions(ownerId),
        portraitTombstonesRepository.listByOwner(ownerId),
        resolvePreferenceText(ownerId)
      ])
    const nowIso = new Date(nowMs).toISOString()
    const compiled = await compilePortraitFactsCore({
      ownerId,
      existing,
      behaviorRows,
      notes,
      nowMs,
      nowIso,
      suppressions,
      tombstones,
      preferenceText
    })
    for (const log of compiled.adjudicationLogs) {
      logger.info('Portrait', '画像编译裁决', {
        ownerId,
        channel: log.channel,
        value: log.value,
        mergeKey: log.mergeKey,
        mergeKind: log.mergeKind,
        steps: log.steps
      })
    }
    const written = await portraitFactsRepository.putMany(compiled.upserts)
    logger.info('Portrait', '夜间编译完成', {
      ownerId,
      written,
      ...compiled.stats
    })
    return {
      ok: true,
      ownerId,
      written,
      stats: compiled.stats
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    logger.warn('Portrait', '夜间编译失败（fail-open）', { ownerId, error: message })
    return {
      ok: false,
      ownerId,
      written: 0,
      stats: null,
      error: message
    }
  }
}

/**
 * 将用户确认的芯片写入 portrait_facts（不参与 Recall 排序）。
 * 尊重 tombstone：被抑制主题不写；复活成功则清墓碑。
 * 用户确认 = 最高可信（verified / 0.8）。
 */

import {
  PORTRAIT_APPROVE_SCORE,
  buildPortraitFactId,
  normalizePortraitValue,
  type PortraitFactRecord
} from '@/core/portrait/portrait-facts'
import {
  isPortraitThemeSuppressedByTombstone,
  scanPortraitTombstonesForClearedFromText,
  type PortraitTombstoneRecord
} from '@/core/portrait/portrait-tombstone'
import { sanitizePreferenceChipValue } from '@/core/preferences/user-preference'
import { portraitFactsRepository } from '@/infrastructure/indexeddb/portrait-facts-repository'
import { portraitTombstonesRepository } from '@/infrastructure/indexeddb/portrait-tombstones-repository'
import { ensurePortraitSuppressionsMigratedToTombstones } from '@/infrastructure/storage/migrate-portrait-suppressions-to-tombstones'
import { userPreferencesRepository } from '@/infrastructure/indexeddb/user-preferences-repository'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'

export type PreferenceChipWriteInput = {
  ownerId: string
  /**
   * 亲写段 id（sources.ref = preference:${id}）。
   * 缺省：导入且未保存原文时用 imported:standalone。
   */
  preferenceId?: string
  /** 芯片文字列表 */
  values: readonly string[]
  /** 来源类型 */
  sourceType: 'manual' | 'imported'
  nowIso?: string
  /** 可选：注入当前亲写全文（测复活）；缺省读库拼接 */
  preferenceText?: string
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
 * Upsert 确认芯片：slot=contentTerm · verified · 0.8 · inPortrait=true。
 */
export async function writePreferenceChips(
  input: PreferenceChipWriteInput
): Promise<{ written: number; skipped: number }> {
  const startedAt = flowStart('Preferences', 'writePreferenceChips', {
    ownerId: input.ownerId,
    preferenceId: input.preferenceId ?? null,
    count: input.values.length
  })
  try {
    await ensurePortraitSuppressionsMigratedToTombstones(input.ownerId)
    const nowIso = input.nowIso ?? new Date().toISOString()
    const preferenceText = await resolvePreferenceText(input.ownerId, input.preferenceText)
    const tombstones = await portraitTombstonesRepository.listByOwner(input.ownerId)
    // 兜底：写芯片前先全量扫描缺席主题（主路径仍是偏好保存成功时 sync）
    const presenceUpdates = scanPortraitTombstonesForClearedFromText(tombstones, preferenceText)
    const tombstoneById = new Map(tombstones.map(t => [t.id, t]))
    for (const row of presenceUpdates) {
      tombstoneById.set(row.id, row)
    }
    const toPut: PortraitFactRecord[] = []
    const tombstoneUpdates: PortraitTombstoneRecord[] = [...presenceUpdates]
    const tombstonesToClear: string[] = []
    let skipped = 0
    const sourceRef =
      input.preferenceId != null && input.preferenceId.length > 0
        ? `preference:${input.preferenceId}`
        : `${input.sourceType}:standalone`
    for (const raw of input.values) {
      const sanitized = sanitizePreferenceChipValue(raw)
      if (!sanitized) {
        skipped += 1
        continue
      }
      const value = normalizePortraitValue(sanitized)
      const id = buildPortraitFactId(input.ownerId, 'contentTerm', value)
      const tombstone = tombstoneById.get(id)
      const gate = isPortraitThemeSuppressedByTombstone(tombstone, preferenceText)
      if (gate.nextTombstone) {
        tombstoneUpdates.push(gate.nextTombstone)
        tombstoneById.set(id, gate.nextTombstone)
      }
      if (gate.suppressed) {
        skipped += 1
        continue
      }
      if (tombstoneById.has(id)) {
        // 复活：清墓碑
        tombstonesToClear.push(id)
      }
      const existing = await portraitFactsRepository.getById(id)
      const source = {
        type: input.sourceType,
        ref: sourceRef,
        score: PORTRAIT_APPROVE_SCORE,
        observedAt: nowIso
      } as const
      if (!existing) {
        toPut.push({
          id,
          ownerId: input.ownerId,
          slot: 'contentTerm',
          value: sanitized.slice(0, 200),
          credibility: PORTRAIT_APPROVE_SCORE,
          state: 'verified',
          sources: [source],
          inPortrait: true,
          createdAt: nowIso,
          updatedAt: nowIso
        })
        continue
      }
      const hasRef = existing.sources.some(s => s.type === source.type && s.ref === source.ref)
      const sources = hasRef ? existing.sources : [...existing.sources, source].slice(0, 64)
      toPut.push({
        ...existing,
        credibility: Math.max(existing.credibility, PORTRAIT_APPROVE_SCORE),
        // 用户确认即最高可信；含 invalid 复活
        state: 'verified',
        sources,
        inPortrait: true,
        updatedAt: nowIso
      })
    }
    if (tombstoneUpdates.length > 0) {
      await portraitTombstonesRepository.putMany(tombstoneUpdates)
    }
    for (const tid of tombstonesToClear) {
      await portraitTombstonesRepository.deleteById(tid)
    }
    const written = await portraitFactsRepository.putMany(toPut)
    flowOk('Preferences', 'writePreferenceChips', startedAt, {
      written,
      skipped,
      tombstonesCleared: tombstonesToClear.length
    })
    return { written, skipped }
  } catch (error) {
    flowFail('Preferences', 'writePreferenceChips', startedAt, error)
    throw error
  }
}

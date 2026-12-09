/**
 * 将用户确认的芯片写入 portrait_facts（本批不参与 Recall 排序）。
 */

import {
  buildPortraitFactId,
  normalizePortraitValue,
  type PortraitFactRecord
} from '@/core/portrait/portrait-facts'
import { sanitizePreferenceChipValue } from '@/core/preferences/user-preference'
import { portraitFactsRepository } from '@/infrastructure/indexeddb/portrait-facts-repository'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'

export type PreferenceChipWriteInput = {
  ownerId: string
  /**
   * 亲写段 id（sources.ref = preference:${id}）。
   * 缺省：导入且未保存原文时用 imported:standalone（规格允许无段引用）。
   */
  preferenceId?: string
  /** 芯片文字列表 */
  values: readonly string[]
  /** 来源类型 */
  sourceType: 'manual' | 'imported'
  nowIso?: string
}

/**
 * Upsert 确认芯片：slot=contentTerm · corroborated · 0.7 · inPortrait=true。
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
    const nowIso = input.nowIso ?? new Date().toISOString()
    const toPut: PortraitFactRecord[] = []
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
      const existing = await portraitFactsRepository.getById(id)
      const source = {
        type: input.sourceType,
        ref: sourceRef,
        score: 0.7,
        observedAt: nowIso
      } as const
      if (!existing) {
        toPut.push({
          id,
          ownerId: input.ownerId,
          slot: 'contentTerm',
          value: sanitized.slice(0, 200),
          credibility: 0.7,
          state: 'corroborated',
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
        credibility: Math.max(existing.credibility, 0.7),
        state: existing.state === 'invalid' ? 'corroborated' : existing.state,
        sources,
        inPortrait: true,
        updatedAt: nowIso
      })
    }
    const written = await portraitFactsRepository.putMany(toPut)
    flowOk('Preferences', 'writePreferenceChips', startedAt, { written, skipped })
    return { written, skipped }
  } catch (error) {
    flowFail('Preferences', 'writePreferenceChips', startedAt, error)
    throw error
  }
}

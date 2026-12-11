/**
 * 将用户确认的芯片写入 portrait_facts（不参与 Recall 排序）。
 * 经统一裁决管线（墓碑 / 亲写矛盾 / 归并 / 质量 / 分级）。
 * 用户确认 = 最高可信（verified / 0.8）。
 */

import { PORTRAIT_APPROVE_SCORE } from '@/core/portrait/portrait-facts'
import type { PortraitEvidenceCandidate } from '@/core/portrait/adjudicate-portrait-evidence'
import { sanitizePreferenceChipValue } from '@/core/preferences/user-preference'
import { commitPortraitEvidence } from '@/application/portrait/commit-portrait-evidence'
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

/**
 * Upsert 确认芯片：slot=contentTerm · verified · 0.8 · inPortrait=true。
 * 全部经 commitPortraitEvidence 裁决管线，无旁路直写。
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
    const sourceRef =
      input.preferenceId != null && input.preferenceId.length > 0
        ? `preference:${input.preferenceId}`
        : `${input.sourceType}:standalone`

    const candidates: PortraitEvidenceCandidate[] = []
    let preSkipped = 0
    for (const raw of input.values) {
      const sanitized = sanitizePreferenceChipValue(raw)
      if (!sanitized) {
        preSkipped += 1
        continue
      }
      candidates.push({
        ownerId: input.ownerId,
        slot: 'contentTerm',
        value: sanitized,
        source: {
          type: input.sourceType,
          ref: sourceRef,
          score: PORTRAIT_APPROVE_SCORE,
          observedAt: nowIso
        },
        initialCredibility: PORTRAIT_APPROVE_SCORE,
        channel: 'preference_chip'
      })
    }

    const result = await commitPortraitEvidence({
      ownerId: input.ownerId,
      candidates,
      nowIso,
      ...(input.preferenceText != null ? { preferenceText: input.preferenceText } : {})
    })

    const skipped = preSkipped + result.skipped
    flowOk('Preferences', 'writePreferenceChips', startedAt, {
      written: result.written,
      skipped,
      created: result.created,
      merged: result.merged
    })
    return { written: result.written, skipped }
  } catch (error) {
    flowFail('Preferences', 'writePreferenceChips', startedAt, error)
    throw error
  }
}

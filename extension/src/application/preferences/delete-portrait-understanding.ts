/**
 * 删除单条了解：三选一语义。
 */

import { normalizePortraitValue } from '@/core/portrait/portrait-facts'
import type { ConditionSource } from '@/core/recall/condition-credibility'
import { deletePreferenceStatement } from '@/application/preferences/delete-preference-statement'
import { portraitFactsRepository } from '@/infrastructure/indexeddb/portrait-facts-repository'
import { addPortraitSuppression } from '@/infrastructure/storage/portrait-suppression-storage'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'

import {
  portraitFactHasNonDeletableSourceHere,
  type DeletePortraitUnderstandingMode
} from '@/core/preferences/delete-portrait-understanding-mode'

export type { DeletePortraitUnderstandingMode }
export { portraitFactHasNonDeletableSourceHere }

export type DeletePortraitUnderstandingResult =
  | { ok: true; mode: DeletePortraitUnderstandingMode }
  | {
      ok: false
      errorCode: 'FACT_NOT_FOUND' | 'SOURCE_NOT_DELETABLE_HERE' // 行为/命题源须去别处删
      hint?: 'behavior' | 'inference' | 'note'
    }

function preferenceIdFromSources(sources: readonly { type: string; ref: string }[]): string | null {
  for (const source of sources) {
    if (
      (source.type === 'manual' || source.type === 'imported') &&
      source.ref.startsWith('preference:')
    ) {
      return source.ref.slice('preference:'.length)
    }
  }
  return null
}

/**
 * 执行删除三选一。
 */
export async function deletePortraitUnderstanding(input: {
  ownerId: string
  factId: string
  mode: DeletePortraitUnderstandingMode
}): Promise<DeletePortraitUnderstandingResult> {
  const startedAt = flowStart('Preferences', 'deletePortraitUnderstanding', {
    ownerId: input.ownerId,
    factId: input.factId,
    mode: input.mode
  })
  try {
    const fact = await portraitFactsRepository.getById(input.factId)
    if (!fact || fact.ownerId !== input.ownerId) {
      flowOk('Preferences', 'deletePortraitUnderstanding', startedAt, { ok: false })
      return { ok: false, errorCode: 'FACT_NOT_FOUND' }
    }

    const nowIso = new Date().toISOString()

    if (input.mode === 'with_source') {
      const gate = portraitFactHasNonDeletableSourceHere(fact.sources)
      if (gate.blocked) {
        flowOk('Preferences', 'deletePortraitUnderstanding', startedAt, {
          ok: false,
          reason: 'source_elsewhere'
        })
        return {
          ok: false,
          errorCode: 'SOURCE_NOT_DELETABLE_HERE',
          hint: gate.hint
        }
      }
      const preferenceId = preferenceIdFromSources(fact.sources)
      await portraitFactsRepository.put({
        ...fact,
        state: 'invalid',
        inPortrait: false,
        credibility: 0.2,
        updatedAt: nowIso
      })
      if (preferenceId) {
        await deletePreferenceStatement({
          ownerId: input.ownerId,
          preferenceId,
          alsoDeleteChips: true
        })
      }
      flowOk('Preferences', 'deletePortraitUnderstanding', startedAt, { mode: 'with_source' })
      return { ok: true, mode: 'with_source' }
    }

    if (input.mode === 'suppress_source_type') {
      await portraitFactsRepository.put({
        ...fact,
        state: 'invalid',
        inPortrait: false,
        credibility: 0.2,
        updatedAt: nowIso
      })
      // 抑制认全部 sources 类型，不只首源
      const sourceTypes = [...new Set(fact.sources.map(s => s.type as ConditionSource))]
      for (const sourceType of sourceTypes) {
        await addPortraitSuppression({
          ownerId: input.ownerId,
          value: normalizePortraitValue(fact.value),
          sourceType,
          createdAt: nowIso
        })
      }
      flowOk('Preferences', 'deletePortraitUnderstanding', startedAt, {
        mode: 'suppress_source_type',
        sourceTypes: sourceTypes.length
      })
      return { ok: true, mode: 'suppress_source_type' }
    }

    await portraitFactsRepository.put({
      ...fact,
      state: 'invalid',
      inPortrait: false,
      credibility: 0.2,
      updatedAt: nowIso
    })
    flowOk('Preferences', 'deletePortraitUnderstanding', startedAt, { mode: 'fact_only' })
    return { ok: true, mode: 'fact_only' }
  } catch (error) {
    flowFail('Preferences', 'deletePortraitUnderstanding', startedAt, error)
    throw error
  }
}

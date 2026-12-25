/**
 * 交付佐证门只读诊断（DEV / 单测；零交付行为变更）。
 */

import type { MemoryItem } from '@/core/memory/memory-item'
import {
  resolveLowCosCorroboratedDeliveryGateOutcome,
  resolveStrongDeliveryGateOutcome,
  type DeliveryCorroborationGateOutcome,
  computeDistinctiveContentMeta,
  allDistinctiveContentTermsAbsentInCorpus,
  minDistinctiveCompactHitsForStrongDelivery,
  countCjkAbsentDistinctiveCoreTerms,
  normalizeContentTermsForCorroboration,
  type ContentTermCorroborationOptions
} from '@/core/recall/content-term-corroboration'
import { HYBRID_CORROBORATED_DELIVERY_MIN_COSINE } from '@/core/recall/hybrid-fusion'
import type { RecallClueIntent, RecallObjectType } from '@/core/recall/parse-recall-clue-types'
import type { RecallMatch, RecallResult } from '@/core/recall/recall-result'

export type { DeliveryCorroborationGateOutcome }

export type DiagnoseDeliveryCorroborationInput = {
  rawIntent?: RecallClueIntent | null
  resolvedIntent?: RecallClueIntent | null
  gateA?: string | null
  typeAnchor?: RecallObjectType
  clueEmbeddingText?: string
  contentTerms: readonly string[]
  bridgeTerms: readonly string[]
  candidates: readonly RecallMatch[]
  result: RecallResult
  corroborationOptions?: ContentTermCorroborationOptions
  semanticSimilarityById?: ReadonlyMap<string, number>
  corroboratedMinCosine?: number
  a0Outcome?: string
  saneOutcome?: string
  adjudicateOutcome?: string
  finalOutcome?: string
}

export type DiagnoseDeliveryCorroborationCandidateRow = {
  title: string
  gateOutcome: DeliveryCorroborationGateOutcome
  cosine: number | null
}

export type DiagnoseDeliveryCorroborationResult = {
  nDoc: number | null
  distinctiveTotalCount: number
  absentDistinctiveCount: number
  allDistinctiveAbsent: boolean
  minContentHits: number
  candidates: DiagnoseDeliveryCorroborationCandidateRow[]
  rawIntent?: RecallClueIntent | null
  resolvedIntent?: RecallClueIntent | null
  gateA?: string | null
  typeAnchor?: RecallObjectType
  clueEmbeddingText?: string
  a0Outcome?: string
  saneOutcome?: string
  adjudicateOutcome?: string
  finalOutcome?: string
}

function resolveDevTitle(item: MemoryItem): string {
  const fromClues = item.clues.title?.trim()
  if (fromClues) {
    return fromClues
  }
  if (item.type === 'bookmark') {
    return item.payload.title.trim() || item.id.slice(0, 12)
  }
  return item.payload.pageTitle.trim() || item.id.slice(0, 12)
}

/**
 * 只读复刻交付强佐证 + 低 cos 豁免，产出 gateOutcome 分支名。
 */
export function diagnoseDeliveryCorroboration(
  input: DiagnoseDeliveryCorroborationInput
): DiagnoseDeliveryCorroborationResult {
  const content = normalizeContentTermsForCorroboration(input.contentTerms)
  const opts: ContentTermCorroborationOptions | undefined = input.corroborationOptions
    ? {
        ...input.corroborationOptions,
        ...(input.bridgeTerms.length > 0 ? { bridgeTerms: [...input.bridgeTerms] } : {})
      }
    : input.bridgeTerms.length > 0
      ? { bridgeTerms: [...input.bridgeTerms] }
      : undefined
  const distinctivenessOpts =
    opts?.termDocumentFrequency != null && opts.corpusDocumentCount != null
      ? {
          termDocumentFrequency: opts.termDocumentFrequency,
          corpusDocumentCount: opts.corpusDocumentCount
        }
      : undefined
  const meta = computeDistinctiveContentMeta(content, distinctivenessOpts)
  const cjkAbsent = countCjkAbsentDistinctiveCoreTerms(content, distinctivenessOpts)
  const minHitsOpts =
    opts?.termDocumentFrequency != null
      ? { contentTerms: content, termDocumentFrequency: opts.termDocumentFrequency }
      : undefined
  const minContentHits = minDistinctiveCompactHitsForStrongDelivery(
    meta.distinctiveTotalCount,
    meta.absentDistinctiveCount,
    opts?.corpusDocumentCount,
    cjkAbsent,
    minHitsOpts
  )
  const allDistinctiveAbsent = allDistinctiveContentTermsAbsentInCorpus(
    content,
    distinctivenessOpts
  )
  const deliveredIds = new Set<string>()
  if (input.result.topPick) {
    deliveredIds.add(input.result.topPick.item.id)
  }
  for (const row of input.result.alsoPossible) {
    deliveredIds.add(row.item.id)
  }
  const corroboratedMinCosine =
    input.corroboratedMinCosine ?? HYBRID_CORROBORATED_DELIVERY_MIN_COSINE

  const candidates: DiagnoseDeliveryCorroborationCandidateRow[] = []
  for (const match of input.candidates) {
    const cosineRaw = input.semanticSimilarityById?.get(match.item.id)
    const cosine =
      cosineRaw != null && Number.isFinite(cosineRaw) ? Number(cosineRaw.toFixed(4)) : null
    const strong = resolveStrongDeliveryGateOutcome(match.item, content, undefined, opts)
    let gateOutcome = strong.gateOutcome
    if (
      !strong.pass &&
      cosine != null &&
      Number.isFinite(cosine) &&
      cosine < corroboratedMinCosine
    ) {
      gateOutcome = resolveLowCosCorroboratedDeliveryGateOutcome(
        match.item,
        content,
        cosine,
        corroboratedMinCosine,
        opts
      ).gateOutcome
    }
    if (strong.pass && !deliveredIds.has(match.item.id)) {
      gateOutcome = 'drop_not_delivered'
    }
    candidates.push({
      title: resolveDevTitle(match.item),
      gateOutcome,
      cosine
    })
  }

  return {
    nDoc: opts?.corpusDocumentCount ?? null,
    distinctiveTotalCount: meta.distinctiveTotalCount,
    absentDistinctiveCount: meta.absentDistinctiveCount,
    allDistinctiveAbsent,
    minContentHits,
    candidates,
    ...(input.rawIntent !== undefined ? { rawIntent: input.rawIntent } : {}),
    ...(input.resolvedIntent !== undefined ? { resolvedIntent: input.resolvedIntent } : {}),
    ...(input.gateA !== undefined ? { gateA: input.gateA } : {}),
    ...(input.typeAnchor !== undefined ? { typeAnchor: input.typeAnchor } : {}),
    ...(input.clueEmbeddingText !== undefined
      ? { clueEmbeddingText: input.clueEmbeddingText }
      : {}),
    ...(input.a0Outcome !== undefined ? { a0Outcome: input.a0Outcome } : {}),
    ...(input.saneOutcome !== undefined ? { saneOutcome: input.saneOutcome } : {}),
    ...(input.adjudicateOutcome !== undefined
      ? { adjudicateOutcome: input.adjudicateOutcome }
      : {}),
    ...(input.finalOutcome !== undefined ? { finalOutcome: input.finalOutcome } : {})
  }
}

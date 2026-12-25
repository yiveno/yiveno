import { deriveManualExcerptTitle } from '@/core/capture/manual-text-excerpt'
import type { ImportCandidate } from '@/core/import/import-candidate'
import type { CreateTextExcerptInput } from '@/core/memory/create-memory-item'

/** 候选 createdAt：合法且非未来才保留。 */
export function resolveImportCreatedAt(
  candidateCreatedAt: string | undefined,
  importNowIso: string
): string | undefined {
  if (!candidateCreatedAt?.trim()) {
    return undefined
  }
  const createdMs = Date.parse(candidateCreatedAt)
  const nowMs = Date.parse(importNowIso)
  if (Number.isNaN(createdMs) || Number.isNaN(nowMs) || createdMs > nowMs) {
    return undefined
  }
  return new Date(createdMs).toISOString()
}

export type MapImportCandidateOptions = {
  /** 附注溢出拼入正文后的 selectedText */
  selectedTextOverride?: string
}

/** ImportCandidate → createTextExcerpt 入参（不触发 LLM / 不走 capture 服务；附注走时间轴）。 */
export function mapImportCandidateToCreateInput(
  candidate: ImportCandidate,
  importNowIso: string,
  options?: MapImportCandidateOptions
): CreateTextExcerptInput {
  const titleTrimmed = candidate.title?.trim()
  const hasUserTitle = Boolean(titleTrimmed)
  const selectedText = options?.selectedTextOverride ?? candidate.text
  const derivedTitle = hasUserTitle ? titleTrimmed! : deriveManualExcerptTitle(selectedText)
  const sourceUrl = candidate.sourceUrl?.trim()
  const sourceLabel = candidate.sourceLabel?.trim()

  const payload: CreateTextExcerptInput['payload'] = {
    selectedText,
    pageTitle: hasUserTitle ? titleTrimmed! : ''
  }
  if (sourceUrl) {
    payload.sourceUrl = sourceUrl
  }
  if (sourceLabel) {
    payload.sourceLabel = sourceLabel
  }

  const clues: NonNullable<CreateTextExcerptInput['clues']> = {
    title: derivedTitle,
    titleSource: hasUserTitle ? 'user' : 'derived',
    ...(candidate.tags.length > 0 ? { tags: [...candidate.tags] } : {})
  }

  const createdAt = resolveImportCreatedAt(candidate.createdAt, importNowIso)

  return {
    payload,
    clues,
    captureEntry: 'import',
    ...(createdAt ? { createdAt } : {}),
    now: () => importNowIso
  }
}

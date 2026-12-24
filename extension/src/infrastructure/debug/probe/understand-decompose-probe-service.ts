/**
 * DEV 理解拆解探针：只跑 understandRecallClue，不写库、不触发检索。
 * 供 Probe Console 对照云端 / 本机两条路的槽位与耗时。
 */

import {
  getClueLlmCompleter,
  getClueLlmCompleterDetailed
} from '@/application/recall/clue-llm-completer-registry'
import { ensureClueLlmCompleterReady } from '@/application/recall/refresh-clue-llm-completer'
import { filterConceptGrainContentTerms } from '@/core/recall/content-term-concept-grain'
import type { ParsedRecallClue } from '@/core/recall/parse-recall-clue-types'
import {
  understandRecallClue,
  type ClueUnderstandingSource
} from '@/core/recall/understand/understand-recall-clue'
import type { ClueLlmFailureKind } from '@/core/recall/understand/clue-llm-failure-kind'

/** 探针对照路径。 */
export type UnderstandDecomposeProbePath = 'rules' | 'llm'

/** 单路径拆解快照（可 JSON 回传 Probe Console）。 */
export type UnderstandDecomposeProbePathResult = {
  path: UnderstandDecomposeProbePath
  /** 实际引擎（llm / rules / rules_fallback …） */
  source: ClueUnderstandingSource
  elapsedMs: number
  /** LLM 失败降级或无 completer 时 true */
  degraded: boolean
  understandErrorKind?: ClueLlmFailureKind
  contentTerms: string[]
  /** 展示护栏会丢掉的词（探针对照用；检索仍可能含原词） */
  grainDroppedContentTerms: string[]
  noteHint: boolean
  objectTypes: string[]
  behaviorHints: string[]
  timeLabel: string | null
  excludeContentTerms: string[]
  bridgeTerms: string[]
  confidence: string
  intent: string | null
}

export type UnderstandDecomposeProbeResult = {
  clue: string
  paths: UnderstandDecomposeProbePathResult[]
}

function summarizeParsed(
  parsed: ParsedRecallClue
): Omit<
  UnderstandDecomposeProbePathResult,
  'path' | 'source' | 'elapsedMs' | 'degraded' | 'understandErrorKind'
> {
  const contentTerms = [...(parsed.contentTerms ?? [])]
  const { dropped } = filterConceptGrainContentTerms(contentTerms)
  return {
    contentTerms,
    grainDroppedContentTerms: dropped,
    noteHint: parsed.noteHint === true,
    objectTypes: [...(parsed.objectTypes ?? [])],
    behaviorHints: [...(parsed.behaviorHints ?? [])],
    timeLabel: parsed.timeRange?.label ?? null,
    excludeContentTerms: [...(parsed.excludeContentTerms ?? [])],
    bridgeTerms: [...(parsed.bridgeTerms ?? [])],
    confidence: parsed.confidence,
    intent: parsed.intent ?? null
  }
}

/**
 * 跑本机规则和/或云端 LLM 理解；默认两条都跑（可并列对照）。
 * 无副作用：不 merge 会话、不检索、不写 IDB。
 */
export async function runUnderstandDecomposeProbe(input: {
  clue: string
  paths?: readonly UnderstandDecomposeProbePath[]
}): Promise<UnderstandDecomposeProbeResult> {
  const clue = input.clue.trim()
  const want = new Set<UnderstandDecomposeProbePath>(
    input.paths && input.paths.length > 0 ? input.paths : ['rules', 'llm']
  )
  const paths: UnderstandDecomposeProbePathResult[] = []

  if (want.has('rules')) {
    const started = Date.now()
    const understood = await understandRecallClue(clue, {
      forceMode: 'lexical',
      skipNoiseGateway: true,
      skipRulesIntent: false
    })
    paths.push({
      path: 'rules',
      source: understood.source,
      elapsedMs: Date.now() - started,
      degraded: false,
      ...summarizeParsed(understood.parsed)
    })
  }

  if (want.has('llm')) {
    await ensureClueLlmCompleterReady()
    const complete = getClueLlmCompleter() ?? undefined
    const completeDetailed = complete ? (getClueLlmCompleterDetailed() ?? undefined) : undefined
    const started = Date.now()
    if (!complete) {
      // 无 completer：仍跑规则并标注 degraded，避免探针空白
      const understood = await understandRecallClue(clue, {
        forceMode: 'lexical',
        skipNoiseGateway: true
      })
      paths.push({
        path: 'llm',
        source: understood.source,
        elapsedMs: Date.now() - started,
        degraded: true,
        ...summarizeParsed(understood.parsed)
      })
    } else {
      const understood = await understandRecallClue(clue, {
        complete,
        ...(completeDetailed ? { completeDetailed } : {}),
        forceMode: 'semantic',
        skipNoiseGateway: true
      })
      paths.push({
        path: 'llm',
        source: understood.source,
        elapsedMs: Date.now() - started,
        degraded: understood.source === 'rules_fallback',
        ...(understood.understandErrorKind
          ? { understandErrorKind: understood.understandErrorKind }
          : {}),
        ...summarizeParsed(understood.parsed)
      })
    }
  }

  return { clue, paths }
}

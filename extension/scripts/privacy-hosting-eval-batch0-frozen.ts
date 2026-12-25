/**
 * privacy-hosting-eval-batch0 冻结集装载（只读既有 eval 资产；不发明 clue 金标）。
 */

import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { buildRecallFramingFacts } from '@/core/recall/build-recall-framing-facts'
import { createBookmarkMemoryItem } from '@/core/memory/create-memory-item'
import type { RecallMatch, RecallResult } from '@/core/recall/recall-result'
import { renderRecallFramingRulesBody } from '@/core/recall/render-recall-framing'
import {
  buildLlmFramingMessages,
  type BuildLlmFramingPromptInput
} from '@/core/recall/understand/build-llm-framing-prompt'
import { buildLlmAdjudicateMessages } from '@/core/recall/adjudicate/build-llm-adjudicate-prompt'
import {
  DEFAULT_CLUE_CHAIN_FIXTURE_FILES,
  loadClueChainCasesFromFixtures
} from '../tests/eval/clue-chain/load-cases'
import { parseRecallClue } from '@/core/recall/parse-recall-clue'
import { RECALL_EVAL_CASES } from '../tests/eval/recall-eval-cases'
import { RECALL_EVAL_NOW_MS } from '../tests/eval/recall-eval-now'
import { RECALL_FRAMING_EVAL_CASES } from '../tests/eval/recall-framing-eval'
import type { EnrichmentCompleteRequest } from '@yiveno-worker/services/ai/memory-enrichment-proposal'
import {
  buildDreamingCompileSystemPrompt,
  buildDreamingCompileUserPrompt,
  type DreamingCompileSource
} from '@yiveno-worker/services/ai/dreaming-compile-proposal'
import {
  buildEnrichmentSystemPrompt,
  buildEnrichmentUserPrompt
} from '@yiveno-worker/services/ai/memory-enrichment-proposal'
import { DREAMING_OFFLINE_EVAL_BLUEPRINTS } from '../tests/eval/dreaming-offline-eval-cases'

const scriptDir = dirname(fileURLToPath(import.meta.url))
const extensionRoot = resolve(scriptDir, '..')

export const BATCH0_NOW_MS = 1784980800000

export type EvalTaskKind = 'nlu' | 'enrichment' | 'framing_nlg' | 'llm_adjudicate' | 'dreaming'

export type FrozenEvalTask = {
  id: string
  kind: EvalTaskKind
  maxTokens: number
  temperature: number
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>
  /** 仅 enrichment：wantTitle */
  wantTitle?: boolean
  /** 仅 dreaming：逐字校验引用 */
  dreamingSources?: DreamingCompileSource[]
  /** 仅 adjudicate：候选 id 闭集 */
  adjudicateCandidateIds?: string[]
  /** 仅 nlu：金标 id（评分用） */
  clueCaseId?: string
}

/** reranker-2b0 calibration 前 60 条 en_en 正例 query 轮询（与 generate-fixtures 一致）。 */
const CAL_POS_QUERY_CYCLE = [
  'songs that ease anxiety and lift mood',
  'recipe for weeknight tomato pasta',
  'notes on deep work focus blocks',
  'hiking trail near the lake with shade',
  'how to reset sleep schedule after travel'
] as const

const ADJUDICATE_FROZEN_CLUE_IDS: readonly string[] = [
  'cal-0001-pos',
  'cal-0002-pos',
  'cal-0003-pos',
  'cal-0004-pos',
  'cal-0005-pos',
  'cal-0006-pos',
  'cal-0007-pos',
  'cal-0008-pos',
  'cal-0009-pos',
  'cal-0010-pos',
  'cal-0011-pos',
  'cal-0012-pos',
  'cal-0013-pos',
  'cal-0014-pos',
  'cal-0015-pos'
] as const

function identityTranslate(key: string): string {
  return key
}

function framingTaskFromResult(input: {
  id: string
  result: RecallResult
  clue: string
  parsed: BuildLlmFramingPromptInput['parsed']
}): FrozenEvalTask {
  const facts = buildRecallFramingFacts(input.result)
  if (!facts) {
    throw new Error(`framing 无法构建 facts：${input.id}`)
  }
  const promptInput: BuildLlmFramingPromptInput = {
    clue: input.clue,
    parsed: input.parsed,
    outcome: input.result.outcome,
    facts,
    rulesBaseline: renderRecallFramingRulesBody(facts, identityTranslate),
    untrustedDataNonce: `batch0-framing-${input.id}`,
    replyLanguage: 'en'
  }
  if (input.result.outcome === 'need_a_clue') {
    promptInput.weakCandidateTitles = [
      ...(input.result.topPick ? [input.result.topPick.item.clues?.title ?? 'top'] : []),
      ...input.result.alsoPossible.slice(0, 4).map(m => m.item.clues?.title ?? m.item.id)
    ]
  }
  return {
    id: `framing:${input.id}`,
    kind: 'framing_nlg',
    maxTokens: 256,
    temperature: 0,
    messages: buildLlmFramingMessages(promptInput)
  }
}

/** Framing：2 条 recall-framing-eval 回归 + 13 条弱候选模板 × recall-eval clue（冻结口径）。 */
function buildFramingTasks(): FrozenEvalTask[] {
  const tasks: FrozenEvalTask[] = []

  for (const fc of RECALL_FRAMING_EVAL_CASES) {
    const result = fc.run()
    const clue = result.clue ?? result.parsed?.raw ?? 'eval'
    const parsed = result.parsed ?? parseRecallClue(clue, { nowMs: RECALL_EVAL_NOW_MS })
    tasks.push(framingTaskFromResult({ id: fc.id, result, clue, parsed }))
  }

  const weakTemplate = RECALL_FRAMING_EVAL_CASES[1]!.run()
  for (const evalCase of RECALL_EVAL_CASES) {
    if (tasks.length >= 15) break
    const parsed = parseRecallClue(evalCase.clue, { nowMs: RECALL_EVAL_NOW_MS })
    const result: RecallResult = {
      ...weakTemplate,
      clue: evalCase.clue,
      parsed
    }
    tasks.push(
      framingTaskFromResult({
        id: `framing-clue-${evalCase.id}`,
        result,
        clue: evalCase.clue,
        parsed
      })
    )
  }

  if (tasks.length !== 15) {
    throw new Error(`framing 冻结条数=${tasks.length}，预期 15`)
  }
  return tasks
}

type AdjudicateRunRow = {
  clueId: string
  top: Array<{ id: string; label: string; doc: Record<string, unknown> }>
  query?: string
}

function loadAdjudicateFrozenRows(): AdjudicateRunRow[] {
  const path = resolve(extensionRoot, 'tests/eval/llm-adjudicate-2b1/runs/latest-adjudicate.json')
  if (!existsSync(path)) {
    throw new Error(`adjudicate 冻结产物缺失: ${path}`)
  }
  const doc = JSON.parse(readFileSync(path, 'utf8')) as {
    results?: Array<{
      clueId: string
      top?: Array<{ id: string; label: string; doc: Record<string, unknown> }>
      triggerPreview?: { sel?: { top: AdjudicateRunRow['top'] } }
    }>
  }
  const byId = new Map<string, AdjudicateRunRow['top']>()
  for (const row of doc.results ?? []) {
    const top = row.top ?? row.triggerPreview?.sel?.top
    if (!top || top.length === 0) {
      continue
    }
    byId.set(row.clueId, top)
  }
  const out: AdjudicateRunRow[] = []
  for (const clueId of ADJUDICATE_CLUE_IDS) {
    const top = byId.get(clueId)
    if (!top) {
      throw new Error(`adjudicate 冻结行缺失: ${clueId}`)
    }
    out.push({ clueId, top })
  }
  return out
}

const ADJUDICATE_CLUE_IDS = ADJUDICATE_FROZEN_CLUE_IDS

const OWNER = '00000000-0000-4000-8000-000000000001'
const PROFILE = '00000000-0000-4000-8000-000000000002'

function adjudicateDocToMatch(row: { id: string; doc: Record<string, unknown> }): RecallMatch {
  const title = String(row.doc.title ?? 'title')
  const url = String(row.doc.url ?? 'https://example.com/eval')
  const note = typeof row.doc.note === 'string' ? row.doc.note : undefined
  const excerpt = typeof row.doc.excerpt === 'string' ? row.doc.excerpt : undefined
  return {
    item: createBookmarkMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      payload: { title, url, domain: 'example.com' },
      ...(note
        ? { clues: { note, textExcerpt: excerpt } }
        : excerpt
          ? { clues: { textExcerpt: excerpt } }
          : {})
    }),
    score: 10,
    matchedFields: ['title']
  }
}

function queryForCalClueId(clueId: string): string {
  const n = Number(/^cal-(\d+)/.exec(clueId)?.[1] ?? '1')
  return CAL_POS_QUERY_CYCLE[(n - 1) % CAL_POS_QUERY_CYCLE.length]!
}

function buildAdjudicateTasks(): FrozenEvalTask[] {
  const rows = loadAdjudicateFrozenRows()
  return rows.map(row => {
    const candidates = row.top.slice(0, 5).map(t => {
      const match = adjudicateDocToMatch(t)
      match.item.id = t.id
      return match
    })
    const clue = queryForCalClueId(row.clueId)
    const built = buildLlmAdjudicateMessages({
      clue,
      candidates,
      untrustedDataNonce: `batch0-adj-${row.clueId}`
    })
    return {
      id: `adjudicate:${row.clueId}`,
      kind: 'llm_adjudicate',
      maxTokens: 1600,
      temperature: 0,
      messages: built.messages,
      adjudicateCandidateIds: candidates.map(c => c.item.id)
    }
  })
}

function stripCorpusItem(item: Record<string, unknown>): EnrichmentCompleteRequest {
  const payload = (item.payload ?? {}) as Record<string, unknown>
  const clues = (item.clues ?? {}) as Record<string, unknown>
  const type = String(item.type ?? '')
  const text =
    (typeof payload.selectedText === 'string' && payload.selectedText) ||
    (typeof clues.textExcerpt === 'string' && clues.textExcerpt) ||
    ''
  const title =
    (typeof clues.title === 'string' && clues.title) ||
    (typeof payload.pageTitle === 'string' && payload.pageTitle) ||
    undefined
  const url = typeof payload.sourceUrl === 'string' ? payload.sourceUrl : undefined
  const domain = typeof payload.domain === 'string' ? payload.domain : undefined
  const note = typeof clues.note === 'string' ? clues.note : undefined
  if (!text.trim() && type !== 'bookmark') {
    throw new Error('enrichment 条目无正文')
  }
  return {
    ...(title ? { title } : {}),
    ...(text ? { text } : {}),
    ...(url ? { url } : {}),
    ...(domain ? { domain } : {}),
    ...(note ? { note } : {}),
    wantTitle: false
  }
}

function buildEnrichmentTasks(): { tasks: FrozenEvalTask[]; actualN: number } {
  const corpusPath = resolve(extensionRoot, 'tests/eval/behavior-ablation/fixtures/corpus.json')
  const corpus = JSON.parse(readFileSync(corpusPath, 'utf8')) as Array<Record<string, unknown>>
  const sorted = [...corpus].sort((a, b) => String(a.id).localeCompare(String(b.id)))
  const picked = sorted.slice(0, 30)
  const tasks: FrozenEvalTask[] = []
  for (let i = 0; i < picked.length; i += 1) {
    const item = picked[i]!
    const body = stripCorpusItem(item)
    const wantTitle = i % 2 === 0 ? true : Boolean(body.wantTitle)
    const req = { ...body, wantTitle }
    const messages = [
      { role: 'system' as const, content: buildEnrichmentSystemPrompt({ wantTitle }) },
      {
        role: 'user' as const,
        content: buildEnrichmentUserPrompt(req, { untrustedDataNonce: `batch0-enr-${i}` })
      }
    ]
    tasks.push({
      id: `enrichment:corpus-${i}`,
      kind: 'enrichment',
      maxTokens: 400,
      temperature: 0,
      messages,
      wantTitle
    })
  }
  return { tasks, actualN: picked.length }
}

function blueprintToSource(
  blueprint: (typeof DREAMING_OFFLINE_EVAL_BLUEPRINTS)[number]
): DreamingCompileSource {
  return {
    id: blueprint.group.sourceId,
    type: 'text_excerpt',
    title: blueprint.group.pageTitle,
    text: blueprint.group.selectedText,
    note: blueprint.noteText
  }
}

function buildDreamingTasks(): FrozenEvalTask[] {
  const blueprints = DREAMING_OFFLINE_EVAL_BLUEPRINTS
  const singles = blueprints.slice(0, 13)
  const batch4 = blueprints.slice(13, 17)
  const batch8 = blueprints.slice(0, 8)
  const tasks: FrozenEvalTask[] = []

  for (const bp of singles) {
    const sources = [blueprintToSource(bp)]
    tasks.push({
      id: `dreaming:single:${bp.id}`,
      kind: 'dreaming',
      maxTokens: 900,
      temperature: 0,
      messages: [
        { role: 'system', content: buildDreamingCompileSystemPrompt() },
        {
          role: 'user',
          content: buildDreamingCompileUserPrompt(sources, { untrustedDataNonce: bp.id })
        }
      ],
      dreamingSources: sources
    })
  }

  const sources4 = batch4.map(blueprintToSource)
  tasks.push({
    id: 'dreaming:batch4',
    kind: 'dreaming',
    maxTokens: 1800,
    temperature: 0,
    messages: [
      { role: 'system', content: buildDreamingCompileSystemPrompt() },
      {
        role: 'user',
        content: buildDreamingCompileUserPrompt(sources4, { untrustedDataNonce: 'batch0-dream-4' })
      }
    ],
    dreamingSources: sources4
  })

  const sources8 = batch8.map(blueprintToSource)
  tasks.push({
    id: 'dreaming:batch8',
    kind: 'dreaming',
    maxTokens: 3000,
    temperature: 0,
    messages: [
      { role: 'system', content: buildDreamingCompileSystemPrompt() },
      {
        role: 'user',
        content: buildDreamingCompileUserPrompt(sources8, { untrustedDataNonce: 'batch0-dream-8' })
      }
    ],
    dreamingSources: sources8
  })

  return tasks
}

export function loadBatch0FrozenTasks(): {
  tasks: FrozenEvalTask[]
  nluCaseCount: number
  enrichmentN: number
  fixtureFiles: string[]
} {
  const { cases: nluCases, fixtureFiles } = loadClueChainCasesFromFixtures(
    DEFAULT_CLUE_CHAIN_FIXTURE_FILES
  )
  if (nluCases.length !== 70) {
    throw new Error(`NLU 冻结集条数=${nluCases.length}，预期 70`)
  }

  const { tasks: enrichmentTasks, actualN } = buildEnrichmentTasks()
  const framingTasks = buildFramingTasks()
  const adjudicateTasks = buildAdjudicateTasks()
  const dreamingTasks = buildDreamingTasks()

  if (framingTasks.length !== 15 || adjudicateTasks.length !== 15 || dreamingTasks.length !== 15) {
    throw new Error(
      `冻结条数异常 framing=${framingTasks.length} adjudicate=${adjudicateTasks.length} dreaming=${dreamingTasks.length}`
    )
  }

  const nluTasks: FrozenEvalTask[] = nluCases.map(row => ({
    id: `nlu:${row.id}`,
    kind: 'nlu',
    clueCaseId: row.id,
    maxTokens: 400,
    temperature: 0,
    messages: [] // NLU 走 parseRecallClueWithLlm 生成 messages
  }))

  return {
    tasks: [...nluTasks, ...enrichmentTasks, ...framingTasks, ...adjudicateTasks, ...dreamingTasks],
    nluCaseCount: nluCases.length,
    enrichmentN: actualN,
    fixtureFiles
  }
}

export function loadNluClueCases() {
  const { cases } = loadClueChainCasesFromFixtures(DEFAULT_CLUE_CHAIN_FIXTURE_FILES)
  return cases
}

/**
 * privacy-hosting-eval-batch0：三托管对照评测（仅 eval · 不改生产）。
 *
 *   cd extension && bun scripts/privacy-hosting-eval-batch0.mjs
 *   bun scripts/privacy-hosting-eval-batch0.mjs --arm=A
 *
 * 环境：DEEPSEEK_API_KEY / CLOUDFLARE_API_TOKEN / DEEPINFRA_API_KEY（钥匙串或本地 env）
 * CLOUDFLARE_ACCOUNT_ID 可缺省 → 读 worker/wrangler.toml AI_GATEWAY_ACCOUNT_ID
 */

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { execSync } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { LlmFollowUpProposalSchema } from '@/core/recall/understand/llm-follow-up-proposal'
import { LlmParsedClueProposalSchema } from '@/core/recall/understand/llm-parsed-clue-proposal'
import { parseJsonObjectFromLlmText } from '@/core/recall/understand/extract-llm-json'
import { clearLlmParseCache } from '@/core/recall/understand/llm-parse-cache'
import { parseLlmChatUsage, type LlmChatUsage } from '@/core/recall/understand/llm-chat-usage'
import { buildLlmParseClueMessages } from '@/core/recall/understand/build-llm-parse-prompt'
import { mapLlmProposalToParsedClue } from '@/core/recall/understand/map-llm-proposal-to-parsed'
import type { LlmChatCompleterDetailed } from '@/core/recall/understand/parse-recall-clue-with-llm'
import { MemoryEnrichmentProposalSchema } from '@/core/memory/memory-enrichment-proposal'
import { parseAndValidateAdjudicationText } from '@/core/recall/adjudicate/validate-adjudication'
import {
  filterDreamingCompileResults,
  parseDreamingCompileText
} from '@yiveno-worker/services/ai/dreaming-compile-proposal'
import { parseEnrichmentProposalText } from '@yiveno-worker/services/ai/memory-enrichment-proposal'

import {
  judgeTopicSemantic,
  type ClueChainTopicJudgeResult
} from '../tests/eval/clue-chain/topic-judge'
import { scoreClueChainCase } from '../tests/eval/clue-chain/score-case'
import type { ClueChainCase, ClueChainParseRunCase } from '../tests/eval/clue-chain/types'
import { loadProbeEnv } from '../tests/eval/llm-adjudicate-2b1/lib/load-env.mjs'

import {
  BATCH0_NOW_MS,
  loadBatch0FrozenTasks,
  loadNluClueCases,
  type FrozenEvalTask
} from './privacy-hosting-eval-batch0-frozen'

const scriptDir = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(scriptDir, '../..')
const runsDir = resolve(scriptDir, '../tests/eval/privacy-hosting-eval-batch0/runs')
const docsReportDir = resolve(repoRoot, '../yiveno-docs/reports')

export type HostingArm = 'A' | 'B' | 'C'

const DEFAULT_COST_CAP_USD = 1
const C_ONLY_COST_CAP_USD = 0.5
const ARM_RPM: Record<HostingArm, number> = { A: 30, B: 15, C: 30 }

const PRICE_IN_PER_M = Number(process.env.DEEPSEEK_PRICE_IN_PER_M ?? 0.14)
const PRICE_OUT_PER_M = Number(process.env.DEEPSEEK_PRICE_OUT_PER_M ?? 0.28)
/** DeepInfra 目录价（deepseek-ai/DeepSeek-V4.1-Flash-1214，2026-12-26 页） */
const DEEPINFRA_C_PRICE_IN_PER_M = Number(process.env.DEEPINFRA_PRICE_IN_PER_M ?? 0.098)
const DEEPINFRA_C_PRICE_OUT_PER_M = Number(process.env.DEEPINFRA_PRICE_OUT_PER_M ?? 0.294)

const DEEPINFRA_C_MODEL = 'deepseek-ai/DeepSeek-V4.1-Flash-1214'

export type ProviderCallResult = {
  ok: boolean
  httpStatus: number
  latencyMs: number
  content: string
  reasoningContentPresent: boolean
  thinkTagInContent: boolean
  usage: LlmChatUsage
  cachedPromptTokens: number | null
  error?: string
}

type TaskRunRow = {
  taskId: string
  kind: FrozenEvalTask['kind']
  latencyMs: number
  httpStatus: number
  ok: boolean
  failureType: string | null
  reasoningLeak: boolean
  thinkTagInContent: boolean
  usage: LlmChatUsage
  cachedPromptTokens: number | null
}

function sleep(ms: number): Promise<void> {
  return new Promise(r => setTimeout(r, ms))
}

function percentile(sorted: number[], p: number): number | null {
  if (sorted.length === 0) return null
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))
  return sorted[idx]!
}

function thinkTagsInContent(text: string): boolean {
  return /<\s*think[\s>]|<\/\s*think\s*>/i.test(text)
}

function resolveCostCapUsd(armsToRun: HostingArm[]): number {
  const raw = process.env.PRIVACY_HOSTING_EVAL_COST_CAP?.trim()
  if (raw) {
    const n = Number(raw)
    if (Number.isFinite(n) && n > 0) return n
  }
  if (armsToRun.length === 1 && armsToRun[0] === 'C') return C_ONLY_COST_CAP_USD
  return DEFAULT_COST_CAP_USD
}

function estimateUsd(arm: HostingArm, usage: LlmChatUsage): number {
  const p = usage.promptTokens ?? 0
  const c = usage.completionTokens ?? 0
  if (arm === 'C') {
    return (p / 1e6) * DEEPINFRA_C_PRICE_IN_PER_M + (c / 1e6) * DEEPINFRA_C_PRICE_OUT_PER_M
  }
  return (p / 1e6) * PRICE_IN_PER_M + (c / 1e6) * PRICE_OUT_PER_M
}

function readCfAccountId(): string {
  const env = process.env.CLOUDFLARE_ACCOUNT_ID?.trim() || process.env.AI_GATEWAY_ACCOUNT_ID?.trim()
  if (env) return env
  const wrangler = readFileSync(resolve(repoRoot, 'worker/wrangler.toml'), 'utf8')
  const m = wrangler.match(/^\s*AI_GATEWAY_ACCOUNT_ID\s*=\s*"([^"]+)"/m)
  if (!m?.[1]) throw new Error('缺 CLOUDFLARE_ACCOUNT_ID / AI_GATEWAY_ACCOUNT_ID')
  return m[1]
}

function parseArmArg(): HostingArm[] {
  const arg = process.argv
    .find(a => a.startsWith('--arm='))
    ?.slice('--arm='.length)
    ?.trim()
  if (!arg || arg === 'all') return ['A', 'B', 'C']
  const upper = arg.toUpperCase()
  if (upper === 'A' || upper === 'B' || upper === 'C') return [upper as HostingArm]
  throw new Error('--arm=A|B|C|all')
}

function armCredentials(arm: HostingArm): { ok: boolean; reason?: string } {
  if (arm === 'A') {
    return process.env.DEEPSEEK_API_KEY?.trim()
      ? { ok: true }
      : { ok: false, reason: 'DEEPSEEK_API_KEY 缺失' }
  }
  if (arm === 'B') {
    if (!process.env.CLOUDFLARE_API_TOKEN?.trim()) {
      return { ok: false, reason: 'CLOUDFLARE_API_TOKEN 缺失' }
    }
    try {
      readCfAccountId()
      return { ok: true }
    } catch {
      return { ok: false, reason: 'CLOUDFLARE_ACCOUNT_ID 缺失且 wrangler 无 AI_GATEWAY_ACCOUNT_ID' }
    }
  }
  return process.env.DEEPINFRA_API_KEY?.trim()
    ? { ok: true }
    : { ok: false, reason: 'DEEPINFRA_API_KEY 缺失' }
}

function createRpmLimiter(maxRpm: number) {
  const starts: number[] = []
  return async function wait(): Promise<void> {
    for (;;) {
      const now = Date.now()
      while (starts.length > 0 && now - starts[0]! >= 60_000) starts.shift()
      if (starts.length < maxRpm) {
        starts.push(now)
        return
      }
      const waitMs = 60_000 - (now - starts[0]!) + 40
      await sleep(Math.max(waitMs, 200))
    }
  }
}

export async function callArm(
  arm: HostingArm,
  messages: Array<{ role: string; content: string }>,
  input: { temperature: number; maxTokens: number }
): Promise<ProviderCallResult> {
  const wait = createRpmLimiter(ARM_RPM[arm])
  await wait()
  const started = Date.now()
  if (arm === 'A') {
    const apiKey = process.env.DEEPSEEK_API_KEY!.trim()
    const base = (process.env.DEEPSEEK_API_BASE?.trim() || 'https://api.deepseek.com').replace(
      /\/$/,
      ''
    )
    const response = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${apiKey}`,
        'content-type': 'application/json'
      },
      body: JSON.stringify({
        model: 'deepseek-flash',
        messages,
        temperature: input.temperature,
        max_tokens: input.maxTokens,
        thinking: { type: 'disabled' }
      }),
      signal: AbortSignal.timeout(120_000)
    })
    const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>
    const usage = parseLlmChatUsage(payload.usage as LlmChatUsage)
    const choice = (payload.choices as Array<Record<string, unknown>> | undefined)?.[0]
    const message = (choice?.message ?? {}) as Record<string, unknown>
    const content = typeof message.content === 'string' ? message.content.trim() : ''
    const reasoning =
      typeof message.reasoning_content === 'string' && message.reasoning_content.trim().length > 0
    return {
      ok: response.ok && content.length > 0,
      httpStatus: response.status,
      latencyMs: Date.now() - started,
      content,
      reasoningContentPresent: reasoning,
      thinkTagInContent: thinkTagsInContent(content),
      usage,
      cachedPromptTokens: null,
      error: response.ok ? undefined : `http_${response.status}`
    }
  }

  if (arm === 'B') {
    const accountId = readCfAccountId()
    const token = process.env.CLOUDFLARE_API_TOKEN!.trim()
    const model = '@cf/deepseek-ai/deepseek-v4.1-flash-1214'
    const url = `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${model}`
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json'
      },
      body: JSON.stringify({
        messages,
        temperature: input.temperature,
        max_tokens: input.maxTokens,
        reasoning_effort: 'none'
      }),
      signal: AbortSignal.timeout(120_000)
    })
    const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>
    const result = (payload.result ?? payload) as Record<string, unknown>
    const usage = parseLlmChatUsage(result.usage as LlmChatUsage)
    const choice = (result.choices as Array<Record<string, unknown>> | undefined)?.[0]
    const message = (choice?.message ?? {}) as Record<string, unknown>
    const content = typeof message.content === 'string' ? message.content.trim() : ''
    const reasoning =
      typeof message.reasoning_content === 'string' && message.reasoning_content.trim().length > 0
    const rawUsage = result.usage as { cached_tokens?: number } | undefined
    const cached = typeof rawUsage?.cached_tokens === 'number' ? rawUsage.cached_tokens : null
    return {
      ok: response.ok && content.length > 0,
      httpStatus: response.status,
      latencyMs: Date.now() - started,
      content,
      reasoningContentPresent: reasoning,
      thinkTagInContent: thinkTagsInContent(content),
      usage,
      cachedPromptTokens: cached,
      error: response.ok ? undefined : `http_${response.status}`
    }
  }

  const apiKey = process.env.DEEPINFRA_API_KEY!.trim()
  const response = await fetch('https://api.deepinfra.com/v1/openai/chat/completions', {
    method: 'POST',
    headers: {
      authorization: `Bearer ${apiKey}`,
      'content-type': 'application/json'
    },
    body: JSON.stringify({
      model: DEEPINFRA_C_MODEL,
      messages,
      temperature: input.temperature,
      max_tokens: input.maxTokens,
      reasoning_effort: 'none'
    }),
    signal: AbortSignal.timeout(120_000)
  })
  const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>
  const usage = parseLlmChatUsage(payload.usage as LlmChatUsage)
  const choice = (payload.choices as Array<Record<string, unknown>> | undefined)?.[0]
  const message = (choice?.message ?? {}) as Record<string, unknown>
  const content = typeof message.content === 'string' ? message.content.trim() : ''
  const reasoning =
    typeof message.reasoning_content === 'string' && message.reasoning_content.trim().length > 0
  const rawUsage = payload.usage as
    { prompt_tokens_details?: { cached_tokens?: number } } | undefined
  const nestedCached = rawUsage?.prompt_tokens_details?.cached_tokens
  const cachedPromptTokens = typeof nestedCached === 'number' ? nestedCached : null
  return {
    ok: response.ok && content.length > 0,
    httpStatus: response.status,
    latencyMs: Date.now() - started,
    content,
    reasoningContentPresent: reasoning,
    thinkTagInContent: thinkTagsInContent(content),
    usage,
    cachedPromptTokens,
    error: response.ok ? undefined : `http_${response.status}`
  }
}

function createCompleter(arm: HostingArm, onCost: (usd: number) => void): LlmChatCompleterDetailed {
  return async (messages, options) => {
    const maxTokens =
      options.taskKind === 'nlu' ? 400 : options.taskKind === 'framing_nlg' ? 256 : 400
    const result = await callArm(arm, messages, { temperature: 0, maxTokens })
    onCost(estimateUsd(arm, result.usage))
    if (!result.ok) {
      throw new Error(result.error ?? 'provider_failed')
    }
    return {
      text: result.content,
      usage: result.usage
    }
  }
}

async function runNluForArm(
  arm: HostingArm,
  cases: ClueChainCase[],
  onCost: (usd: number) => void
): Promise<{
  rows: ClueChainParseRunCase[]
  topicJudges: Map<string, ClueChainTopicJudgeResult>
  providerRows: TaskRunRow[]
}> {
  const complete = createCompleter(arm, onCost)
  const providerRows: TaskRunRow[] = []
  const rows: ClueChainParseRunCase[] = []
  const topicJudges = new Map<string, ClueChainTopicJudgeResult>()

  for (const item of cases) {
    const messages = buildLlmParseClueMessages(item.clue, { replyLanguage: 'en' })
    const started = Date.now()
    let provider: ProviderCallResult | null = null
    let parsed: ClueChainParseRunCase['parsed'] = null
    let error: string | null = null
    let intentActual: ClueChainParseRunCase['intentActual'] = null
    try {
      provider = await callArm(arm, messages, { temperature: 0, maxTokens: 400 })
      onCost(estimateUsd(arm, provider.usage))
      if (!provider.ok) {
        throw new Error(provider.error ?? 'nlu_http_fail')
      }
      const rawJson = parseJsonObjectFromLlmText(provider.content)
      const proposal = LlmParsedClueProposalSchema.parse(rawJson)
      parsed = mapLlmProposalToParsedClue(item.clue, proposal, BATCH0_NOW_MS)
      intentActual = parsed.intent ?? null
    } catch (e) {
      error = e instanceof Error ? e.message : String(e)
    }

    const run: ClueChainParseRunCase = {
      id: item.id,
      category: item.category,
      clue: item.clue,
      note: item.note,
      difficulty: item.difficulty,
      expected: item.expected,
      parsed,
      source: 'llm',
      intentActual,
      topicTermsActual: parsed?.topic?.terms ?? parsed?.contentTerms ?? [],
      timeLabelActual: parsed?.timeLabel ?? null,
      timeConfidenceActual: parsed?.timeConfidence ?? null,
      objectTypesActual: parsed?.objectTypes ?? [],
      objectTypeOtherActual: parsed?.objectTypeOther ?? null,
      contentTermsActual: parsed?.contentTerms ?? [],
      excludeContentTermsActual: parsed?.excludeContentTerms ?? [],
      confidenceActual: parsed?.confidence ?? null,
      durationMs: provider?.latencyMs ?? Date.now() - started,
      attempts: 1,
      error,
      timedOut: false,
      skipped: false
    }
    rows.push(run)

    providerRows.push({
      taskId: `nlu:${item.id}`,
      kind: 'nlu',
      latencyMs: provider?.latencyMs ?? Date.now() - started,
      httpStatus: provider?.httpStatus ?? 0,
      ok: Boolean(provider?.ok && parsed),
      failureType: error,
      reasoningLeak: Boolean(provider?.reasoningContentPresent),
      thinkTagInContent: Boolean(provider?.thinkTagInContent),
      usage: provider?.usage ?? parseLlmChatUsage(null),
      cachedPromptTokens: provider?.cachedPromptTokens ?? null
    })

    if (!run.error && run.category !== 'C') {
      const judged = await judgeTopicSemantic({
        case: item,
        run,
        complete: async (msgs, _opts) => (await complete(msgs, { taskKind: 'nlu' })).text
      })
      topicJudges.set(item.id, judged)
    }
  }
  return { rows, topicJudges, providerRows }
}

function classifyParse(
  task: FrozenEvalTask,
  content: string
): { ok: boolean; failureType: string | null } {
  try {
    if (task.kind === 'enrichment') {
      const proposal = parseEnrichmentProposalText(content, {})
      const z = proposal ? MemoryEnrichmentProposalSchema.safeParse(proposal) : null
      return z?.success
        ? { ok: true, failureType: null }
        : { ok: false, failureType: 'zod_enrichment' }
    }
    if (task.kind === 'framing_nlg') {
      const raw = parseJsonObjectFromLlmText(content)
      LlmFollowUpProposalSchema.parse(raw)
      return { ok: true, failureType: null }
    }
    if (task.kind === 'llm_adjudicate') {
      const ids = task.adjudicateCandidateIds ?? []
      const parsed = parseAndValidateAdjudicationText(content, ids)
      return parsed.ok
        ? { ok: true, failureType: null }
        : { ok: false, failureType: 'zod_adjudicate' }
    }
    if (task.kind === 'dreaming' && task.dreamingSources) {
      const payload = parseDreamingCompileText(content)
      if (!payload) return { ok: false, failureType: 'dreaming_parse' }
      const allowedIds = new Set(task.dreamingSources.map(s => s.id))
      const filtered = filterDreamingCompileResults(payload, task.dreamingSources, allowedIds)
      const total = filtered.results.reduce((n, r) => n + r.propositions.length, 0)
      const dropped = filtered.droppedQuoteCount
      if (total === 0) return { ok: false, failureType: 'dreaming_empty' }
      const rate = total > 0 ? (total - dropped) / total : 0
      return rate >= 0.95
        ? { ok: true, failureType: null }
        : { ok: false, failureType: 'source_quote_survival' }
    }
    return { ok: true, failureType: null }
  } catch {
    return { ok: false, failureType: `${task.kind}_parse` }
  }
}

async function runGenericTasks(
  arm: HostingArm,
  tasks: FrozenEvalTask[],
  onCost: (usd: number) => void,
  budgetStop: () => boolean
): Promise<TaskRunRow[]> {
  const out: TaskRunRow[] = []
  for (const task of tasks) {
    if (budgetStop()) break
    const result = await callArm(arm, task.messages, {
      temperature: task.temperature,
      maxTokens: task.maxTokens
    })
    onCost(estimateUsd(arm, result.usage))
    const parsed = classifyParse(task, result.content)
    let failureType: string | null = parsed.failureType
    if (!result.ok) failureType = result.error ?? 'http_fail'
    if (result.reasoningContentPresent || result.thinkTagInContent) failureType = 'thinking_leak'

    out.push({
      taskId: task.id,
      kind: task.kind,
      latencyMs: result.latencyMs,
      httpStatus: result.httpStatus,
      ok: result.ok && parsed.ok && !result.reasoningContentPresent && !result.thinkTagInContent,
      failureType,
      reasoningLeak: result.reasoningContentPresent,
      thinkTagInContent: result.thinkTagInContent,
      usage: result.usage,
      cachedPromptTokens: result.cachedPromptTokens
    })
  }
  return out
}

export type ArmMetrics = {
  arm: HostingArm
  ran: boolean
  skipReason: string | null
  nluCore: number
  nluIntent: number
  nluZodFails: number
  intentPass: number
  parsePassRate: Record<string, number>
  thinkingLeaks: number
  http429Or5xx: number
  latencyNluP95: number | null
  latencyNluP100: number | null
  latencyFramingP95: number | null
  latencyDreaming8P95: number | null
  totalUsd: number
  promptTokens: number
  completionTokens: number
  cachedPromptTokens: number
  failures: Array<{ id: string; failureType: string | null }>
  gateVerdict: 'pass' | 'fail' | 'not_run'
  gateFailReasons: string[]
}

/** 从已落盘 run 产物重算指标（无 ClueChain 明细时用 nlu ok 计 core/intent，与 batch0 全绿臂一致） */
function summarizeArmFromPersistedRows(
  arm: HostingArm,
  taskRows: TaskRunRow[],
  totalUsd: number,
  metrics?: ArmMetrics
): ArmMetrics {
  if (metrics) return metrics
  const nluRows = taskRows.filter(r => r.kind === 'nlu')
  const nluOk = nluRows.filter(r => r.ok).length
  return summarizeArm(arm, true, null, [], new Map(), taskRows, totalUsd, {
    nluCore: nluOk,
    intentPass: nluOk,
    nluZodFails: nluRows.length - nluOk
  })
}

function loadPersistedArmRun(
  arm: HostingArm,
  headPrefix: string
): {
  rows: TaskRunRow[]
  armUsd: number
  metrics?: ArmMetrics
} | null {
  let candidates = readdirSync(runsDir)
    .filter(name => name.startsWith(`arm-${arm}-${headPrefix}`) && name.endsWith('.json'))
    .sort()
  if (candidates.length === 0) {
    candidates = readdirSync(runsDir)
      .filter(name => name.startsWith(`arm-${arm}-`) && name.endsWith('.json'))
      .sort()
  }
  const file = candidates.at(-1)
  if (!file) return null
  const raw = JSON.parse(readFileSync(resolve(runsDir, file), 'utf8')) as {
    rows?: TaskRunRow[]
    armUsd?: number
    metrics?: ArmMetrics
  }
  if (!Array.isArray(raw.rows)) return null
  return { rows: raw.rows, armUsd: raw.armUsd ?? 0, metrics: raw.metrics }
}

function summarizeArm(
  arm: HostingArm,
  ran: boolean,
  skipReason: string | null,
  nluRows: ClueChainParseRunCase[],
  topicJudges: Map<string, ClueChainTopicJudgeResult>,
  taskRows: TaskRunRow[],
  totalUsd: number,
  nluOverride?: { nluCore: number; intentPass: number; nluZodFails: number }
): ArmMetrics {
  const scored = nluRows.map(run => scoreClueChainCase(run, topicJudges.get(run.id) ?? null))
  const nluCore = nluOverride?.nluCore ?? scored.filter(s => s.corePassed).length
  const nluIntent =
    nluOverride?.intentPass ??
    scored.filter(s => s.fields.find(f => f.field === 'intent')?.passed === true).length
  const nluZodFails = nluOverride?.nluZodFails ?? nluRows.filter(r => r.error || !r.parsed).length

  const byKind = new Map<string, { ok: number; total: number }>()
  for (const row of taskRows) {
    const bucket = byKind.get(row.kind) ?? { ok: 0, total: 0 }
    bucket.total += 1
    if (row.ok) bucket.ok += 1
    byKind.set(row.kind, bucket)
  }

  const parsePassRate: Record<string, number> = {}
  for (const [kind, v] of byKind) {
    parsePassRate[kind] = v.total > 0 ? v.ok / v.total : 0
  }

  const thinkingLeaks = taskRows.filter(r => r.reasoningLeak || r.thinkTagInContent).length
  const http429Or5xx = taskRows.filter(r => r.httpStatus === 429 || r.httpStatus >= 500).length

  const nluLat = taskRows
    .filter(r => r.kind === 'nlu')
    .map(r => r.latencyMs)
    .sort((a, b) => a - b)
  const framingLat = taskRows
    .filter(r => r.kind === 'framing_nlg')
    .map(r => r.latencyMs)
    .sort((a, b) => a - b)
  const dream8 = taskRows.find(r => r.taskId === 'dreaming:batch8')

  const failures = taskRows
    .filter(r => !r.ok)
    .map(r => ({ id: r.taskId, failureType: r.failureType }))

  return {
    arm,
    ran,
    skipReason,
    nluCore,
    nluIntent,
    nluZodFails,
    intentPass: nluIntent,
    parsePassRate,
    thinkingLeaks,
    http429Or5xx,
    latencyNluP95: percentile(nluLat, 95),
    latencyNluP100: percentile(nluLat, 100),
    latencyFramingP95: percentile(framingLat, 95),
    latencyDreaming8P95: dream8?.latencyMs ?? null,
    totalUsd,
    promptTokens: taskRows.reduce((s, r) => s + (r.usage.promptTokens ?? 0), 0),
    completionTokens: taskRows.reduce((s, r) => s + (r.usage.completionTokens ?? 0), 0),
    cachedPromptTokens: taskRows.reduce((s, r) => s + (r.cachedPromptTokens ?? 0), 0),
    failures,
    gateVerdict: ran ? 'pass' : 'not_run',
    gateFailReasons: []
  }
}

function judgeGates(arms: ArmMetrics[]): void {
  const a = arms.find(x => x.arm === 'A' && x.ran)
  for (const m of arms) {
    m.gateFailReasons = []
    if (!m.ran) {
      m.gateVerdict = 'not_run'
      continue
    }
    m.gateVerdict = 'pass'
    if (m.thinkingLeaks > 0 || m.http429Or5xx > 0) {
      m.gateVerdict = 'fail'
      m.gateFailReasons.push('thinking_leak_or_http_error')
      continue
    }
    if (m.intentPass < 70) {
      m.gateVerdict = 'fail'
      m.gateFailReasons.push('intent_regression')
      continue
    }
    if (m.arm !== 'A' && a) {
      const floor = Math.max(a.nluCore - 1, 69)
      if (m.nluCore < floor) {
        m.gateVerdict = 'fail'
        m.gateFailReasons.push('nlu_core_below_floor')
        continue
      }
    }
    if (m.nluZodFails > (a?.nluZodFails ?? 0) + 1 || m.nluZodFails / 70 > 0.03) {
      m.gateVerdict = 'fail'
      m.gateFailReasons.push('nlu_zod_fail')
      continue
    }
    for (const kind of ['enrichment', 'framing_nlg', 'llm_adjudicate', 'dreaming'] as const) {
      const rate = m.parsePassRate[kind] ?? 0
      if (rate < 0.95) {
        m.gateVerdict = 'fail'
        m.gateFailReasons.push(`${kind}_parse_below_95`)
        break
      }
      if (a && m.arm !== 'A' && rate < (a.parsePassRate[kind] ?? 0) - 0.03) {
        m.gateVerdict = 'fail'
        m.gateFailReasons.push(`${kind}_parse_vs_a`)
        break
      }
    }
    if (a && m.latencyNluP95 != null && a.latencyNluP95 != null) {
      const cap = Math.min(a.latencyNluP95 * 1.5, 5000)
      if (m.latencyNluP95 > cap) {
        m.gateVerdict = 'fail'
        m.gateFailReasons.push(`nlu_p95_${m.latencyNluP95}ms_gt_cap_${Math.round(cap)}ms`)
      }
      if ((m.latencyNluP100 ?? 0) >= 9000) {
        m.gateVerdict = 'fail'
        m.gateFailReasons.push('nlu_p100_ge_9000ms')
      }
    }
    if ((m.latencyDreaming8P95 ?? 0) > 25_000) {
      m.gateVerdict = 'fail'
      m.gateFailReasons.push('dreaming_batch8_p95_gt_25s')
    }
  }
}

function writeReportMarkdown(input: {
  head: string
  arms: ArmMetrics[]
  totalUsd: number
  enrichmentN: number
  createdIso: string
}): string {
  const lines: string[] = []
  lines.push('---')
  lines.push(`created: ${input.createdIso}`)
  lines.push(`updated: ${input.createdIso}`)
  lines.push('author: agent:cursor')
  lines.push('scope: privacy-hosting-eval-batch0')
  lines.push('status: draft')
  lines.push('upstream: extension/scripts/privacy-hosting-eval-batch0.ts')
  lines.push('downstream: hosting-switch-decision')
  lines.push('---')
  lines.push('')
  lines.push('# privacy-hosting-eval-batch0 托管对照报告')
  lines.push('')
  lines.push(`- 代码 HEAD：\`${input.head}\``)
  lines.push(`- nowMs：\`${BATCH0_NOW_MS}\``)
  lines.push(`- enrichment 实际 N：${input.enrichmentN}`)
  lines.push(`- 花费合计（估算）：$${input.totalUsd.toFixed(4)}`)
  lines.push('')
  lines.push('## 三臂过线判定')
  lines.push('')
  lines.push('| 臂 | 跑数 | NLU Core | Intent | NLU p95 | 思考泄漏 | 429/5xx | 判定 | 红线摘要 |')
  lines.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- |')
  for (const m of input.arms) {
    lines.push(
      `| ${m.arm} | ${m.ran ? '是' : `否（${m.skipReason ?? ''}）`} | ${m.nluCore}/70 | ${m.intentPass}/70 | ${m.latencyNluP95 ?? 'n/a'} | ${m.thinkingLeaks} | ${m.http429Or5xx} | ${m.gateVerdict} | ${m.gateFailReasons.join('; ') || '—'} |`
    )
  }
  lines.push('')
  lines.push('## 解析通过率（按 kind）')
  lines.push('')
  for (const m of input.arms) {
    if (!m.ran) continue
    lines.push(`### ${m.arm}`)
    for (const [k, v] of Object.entries(m.parsePassRate)) {
      lines.push(`- ${k}：${(v * 100).toFixed(1)}%`)
    }
    lines.push(
      `- NLU Zod/解析失败：${m.nluZodFails}；墙钟 NLU p95=${m.latencyNluP95 ?? 'n/a'}ms；Dreaming batch8=${m.latencyDreaming8P95 ?? 'n/a'}ms`
    )
    lines.push(
      `- Token in/out≈${m.promptTokens}/${m.completionTokens}；cached≈${m.cachedPromptTokens}；USD≈$${m.totalUsd.toFixed(4)}`
    )
    lines.push('')
  }
  lines.push('## 失败样本（仅 id + 类型）')
  lines.push('')
  for (const m of input.arms) {
    lines.push(`### ${m.arm}`)
    if (m.failures.length === 0) lines.push('- （无）')
    for (const f of m.failures) {
      lines.push(`- ${f.id} → ${f.failureType ?? 'unknown'}`)
    }
    lines.push('')
  }
  lines.push('## 凭据与限流出处')
  lines.push('')
  lines.push('- A：DeepSeek API `deepseek-flash`，`thinking.type=disabled`')
  lines.push(
    '- B：Cloudflare Workers AI REST `@cf/deepseek-ai/deepseek-v4.1-flash-1214`，`reasoning_effort=none`；RPM 本批≤15（账号总上限 20 RPM）'
  )
  lines.push(
    `- C：DeepInfra OpenAI 兼容 \`${DEEPINFRA_C_MODEL}\`，\`reasoning_effort=none\`（[DeepInfra Reasoning Models](https://docs.deepinfra.com/chat/reasoning)）；本批节流≤30 RPM`
  )
  lines.push(
    '- C 臂官方限流：公共模型默认 **200 并发/模型**（非固定 RPM；详见 [Rate Limits](https://docs.deepinfra.com/account/rate-limits)）；账号 TPM 见 `GET /v1/me/rate_limit`（[API](https://docs.deepinfra.com/api-reference/account/account-rate-limit)）'
  )
  lines.push(
    `- C 模型目录：见 [模型页](https://deepinfra.com/deepseek-ai/DeepSeek-V4.1-Flash-1214)（标记 **Public** + **Zero retention**）；\`is_partner\` / \`zdr\` 以 [Models List API](https://docs.deepinfra.com/api-reference/models/models-list) 为准（\`zdr=true\` = DeepInfra 自托管零保留；\`is_partner=true\` = 合作伙伴基础设施）`
  )
  return `${lines.join('\n')}\n`
}

export async function runPrivacyHostingEvalBatch0(): Promise<void> {
  loadProbeEnv()
  clearLlmParseCache()

  const head = execSync('git rev-parse HEAD', { cwd: repoRoot, encoding: 'utf8' }).trim()
  const armsToRun = parseArmArg()
  const costCapUsd = resolveCostCapUsd(armsToRun)
  const { tasks, enrichmentN, fixtureFiles } = loadBatch0FrozenTasks()
  const nluCases = loadNluClueCases()
  const nonNlu = tasks.filter(t => t.kind !== 'nlu')

  mkdirSync(runsDir, { recursive: true })
  mkdirSync(docsReportDir, { recursive: true })

  let globalUsd = 0
  const budgetStop = () => globalUsd >= costCapUsd

  const armMetrics: ArmMetrics[] = []
  const headPrefix = head.slice(0, 8)

  for (const arm of ['A', 'B', 'C'] as HostingArm[]) {
    if (!armsToRun.includes(arm)) {
      const persisted = loadPersistedArmRun(arm, headPrefix)
      if (persisted) {
        armMetrics.push(
          summarizeArmFromPersistedRows(arm, persisted.rows, persisted.armUsd, persisted.metrics)
        )
      }
      continue
    }
    const cred = armCredentials(arm)
    if (!cred.ok) {
      armMetrics.push(summarizeArm(arm, false, cred.reason ?? 'missing', [], new Map(), [], 0))
      continue
    }
    let armUsd = 0
    const onCost = (usd: number) => {
      armUsd += usd
      globalUsd += usd
    }

    console.info(`[batch0] arm=${arm} start budget=$${globalUsd.toFixed(4)}`)
    if (budgetStop()) {
      armMetrics.push(summarizeArm(arm, false, 'cost_cap', [], new Map(), [], armUsd))
      continue
    }

    const { rows, topicJudges, providerRows } = await runNluForArm(arm, nluCases, onCost)
    if (budgetStop()) {
      armMetrics.push(summarizeArm(arm, false, 'cost_cap', rows, topicJudges, providerRows, armUsd))
      continue
    }
    const genericRows = await runGenericTasks(arm, nonNlu, onCost, budgetStop)
    const allRows = [...providerRows, ...genericRows]
    const metrics = summarizeArm(arm, true, null, rows, topicJudges, allRows, armUsd)
    armMetrics.push(metrics)

    writeFileSync(
      resolve(runsDir, `arm-${arm}-${headPrefix}.json`),
      JSON.stringify({ arm, head, rows: allRows, armUsd, metrics }, null, 2),
      'utf8'
    )
  }

  armMetrics.sort((a, b) => a.arm.localeCompare(b.arm))
  judgeGates(armMetrics)

  const totalUsdAllArms = armMetrics.filter(m => m.ran).reduce((s, m) => s + m.totalUsd, 0)

  const createdIso = new Date().toISOString()
  const reportName = `2026-12-26-privacy-hosting-eval-batch0.md`
  const reportPath = resolve(docsReportDir, reportName)
  writeFileSync(
    reportPath,
    writeReportMarkdown({
      head,
      arms: armMetrics,
      totalUsd: totalUsdAllArms,
      enrichmentN,
      createdIso
    }),
    'utf8'
  )

  const conclusion = armMetrics.map(m => `${m.arm}:${m.gateVerdict}`).join(' ')
  console.info(`[batch0] 结论 ${conclusion}`)
  console.info(`[batch0] 报告 ${reportPath}`)
  console.info(`[batch0] fixtures ${fixtureFiles.join(',')}`)
  console.info(`[batch0] 本批花费约 $${globalUsd.toFixed(4)} / cap $${costCapUsd}`)
  console.info(`[batch0] 三臂花费合计约 $${totalUsdAllArms.toFixed(4)}`)
}

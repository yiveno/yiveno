import { buildLlmParseClueMessages } from '@/core/recall/understand/build-llm-parse-prompt'
import { buildNonRecallCannedFallback } from '@/core/recall/understand/build-non-recall-canned-fallback'
import { type ClueFlowTrace, noopClueFlowTrace } from '@/core/recall/understand/clue-flow-trace'
import { parseJsonObjectFromLlmText } from '@/core/recall/understand/extract-llm-json'
import { getSessionEpoch, isSessionEpochCurrent } from '@/core/identity/session-epoch'
import { getCachedLlmParse, setCachedLlmParse } from '@/core/recall/understand/llm-parse-cache'
import { LlmParsedClueProposalSchema } from '@/core/recall/understand/llm-parsed-clue-proposal'
import { mapLlmProposalToParsedClue } from '@/core/recall/understand/map-llm-proposal-to-parsed'
import {
  completeOpenAiCompatibleChat,
  completeOpenAiCompatibleChatDetailed,
  type OpenAiCompatibleChatConfig
} from '@/core/recall/understand/openai-compatible-chat'
import type { ParsedRecallClue, RecallClueIntent } from '@/core/recall/parse-recall-clue-types'
import type { LlmChatCompleteOptions } from '@/core/recall/understand/ai-chat-task-kind'
import type { LlmChatDetailedResult } from '@/core/recall/understand/llm-chat-usage'
import type { LlmParsedClueProposal } from '@/core/recall/understand/llm-parsed-clue-proposal'
import { recordNlgGateOutcome } from '@/core/recall/understand/nlg-gate-metrics'
import type { StickyReplyLanguage } from '@/core/recall/understand/resolve-reply-language'
import { stripQuotedSpansForLanguageGate } from '@/core/recall/understand/resolve-reply-language'

/** 非召回意图：走 Gate A+ 短路，不进检索。 */
function isNonRecallIntent(
  intent: RecallClueIntent | undefined
): intent is 'chitchat' | 'question' | 'instruction' {
  return intent === 'chitchat' || intent === 'question' || intent === 'instruction'
}

const CJK_CHAR = /[\u3400-\u9fff]/
const DELETE_CLUE = /删|删除|delete|remove|清空/i
const DELETE_BOUNDARY = /不会删|不删|做不了|never delete|cannot delete|can't delete/i

/** 文本是否含 CJK 字符（剥引号后粗检用）。 */
export function textHasCjk(text: string): boolean {
  return CJK_CHAR.test(text)
}

/** 按 CJK 字符占比判主语言（>0.3 → 中文为主；长度门用）。 */
export function isCjkPrimary(text: string): boolean {
  const trimmed = text.trim()
  if (!trimmed) {
    return false
  }
  const cjkCount = (trimmed.match(/[\u3400-\u9fff]/g) ?? []).length
  return cjkCount / trimmed.length > 0.3
}

export type ChitchatReplyGateReason = 'too_long' | 'language_mismatch' | 'missing_delete_boundary'

/**
 * 非召回回复门禁：长度 / 按目标语言粗检（先剥引号原文）/ 删除边界。
 * 失败返回 reason；通过返回 null。
 */
export function gateChitchatReply(
  clue: string,
  reply: string,
  targetLanguage: StickyReplyLanguage = 'en'
): ChitchatReplyGateReason | null {
  const trimmed = reply.trim()
  if (!trimmed) {
    return null
  }

  if (isCjkPrimary(trimmed)) {
    if (trimmed.length > 160) {
      return 'too_long'
    }
  } else {
    const words = trimmed.split(/\s+/).filter(Boolean)
    if (words.length > 80) {
      return 'too_long'
    }
  }

  // 剥引号原文后再比语言，避免引用中文标题误杀英文回复（反之亦然）
  const replyForLang = stripQuotedSpansForLanguageGate(trimmed)
  const replyHasCjk = textHasCjk(replyForLang)
  if (targetLanguage === 'zh' && !replyHasCjk) {
    return 'language_mismatch'
  }
  if (targetLanguage === 'en' && replyHasCjk) {
    return 'language_mismatch'
  }

  if (DELETE_CLUE.test(clue) && !DELETE_BOUNDARY.test(trimmed)) {
    return 'missing_delete_boundary'
  }

  return null
}

/** 可注入的补全函数（单测 mock / 真 API）；须带 taskKind。 */
export type LlmChatCompleter = (
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  options: LlmChatCompleteOptions
) => Promise<string>

/**
 * 带 usage 的补全入口（Q7 离线评估计量；旧 `complete` 仍返回 string）。
 * 仅 parse / framing 计量点接此入口；narrow / follow-up 不接。
 */
export type LlmChatCompleterDetailed = (
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  options: LlmChatCompleteOptions
) => Promise<LlmChatDetailedResult>

export interface ParseRecallClueWithLlmOptions {
  nowMs?: number
  complete: LlmChatCompleter
  /** 有则走 detailed 并记 prompt/completion token 到 trace（Q7）。 */
  completeDetailed?: LlmChatCompleterDetailed
  trace?: ClueFlowTrace
  /**
   * 是否读写 `llm-parse-cache`（默认 true，生产路径）。
   * 离线换模对比仍须 false：切换后有最多一次陈旧命中窗口（见 llm-parse-cache）。
   */
  useCache?: boolean
  /**
   * MCP 等入口：非召回不需要对话回复（仍一次 structured call；不写 assistantReply）。
   */
  skipNonRecallReply?: boolean
  /**
   * 目标回复语言（放 user 消息保 system 静态；缓存键含此段防串语）。
   */
  replyLanguage?: StickyReplyLanguage
}

/** 从提议取非召回回复候选（新字段优先，兼容旧 assistantReply）。 */
function pickNonRecallReplyCandidate(proposal: LlmParsedClueProposal): string | undefined {
  const primary = proposal.reply_if_non_recall?.trim()
  if (primary) {
    return primary
  }
  const legacy = proposal.assistantReply?.trim()
  return legacy || undefined
}

/**
 * 门禁通过则用模型回复；失败 / 空 → 确定性 canned（不 reask、不二次调用）。
 */
function resolveNonRecallReply(args: {
  clue: string
  intent: RecallClueIntent
  proposal: LlmParsedClueProposal
  skipReply: boolean
  trace: ClueFlowTrace
  replyLanguage: StickyReplyLanguage
}): string | undefined {
  if (args.skipReply || args.proposal.crisis_flag) {
    return undefined
  }
  const candidate = pickNonRecallReplyCandidate(args.proposal)
  if (candidate) {
    const gateReason = gateChitchatReply(args.clue, candidate, args.replyLanguage)
    if (gateReason == null) {
      recordNlgGateOutcome('chitchat', 'accepted')
      return candidate
    }
    args.trace('warn', 'LLM 非召回回复：门禁拒收，走 canned', {
      reason: gateReason,
      textLength: candidate.length,
      replyLanguage: args.replyLanguage
    })
    recordNlgGateOutcome('chitchat', `rejected:${gateReason}`)
  } else {
    args.trace('warn', 'LLM 非召回回复：空字段，走 canned', {})
  }
  return buildNonRecallCannedFallback(args.clue, args.intent, args.replyLanguage)
}

/**
 * LLM 口语 → ParsedRecallClue。
 * 流程：LLM prompt → 文本 → JSON → Zod 提议 →（非召回用同次 reply_if_non_recall）→ 确定性映射。
 * 无二次闲聊调用。缓存命中也不再发第二次调用。
 */
export async function parseRecallClueWithLlm(
  clue: string,
  options: ParseRecallClueWithLlmOptions
): Promise<ParsedRecallClue> {
  const nowMs = options.nowMs ?? Date.now()
  const trace = options.trace ?? noopClueFlowTrace
  const useCache = options.useCache !== false
  const skipNonRecallReply = options.skipNonRecallReply === true
  const replyLanguage: StickyReplyLanguage = options.replyLanguage ?? 'en'
  const messages = buildLlmParseClueMessages(clue, { replyLanguage })

  const applyNonRecallReply = (proposal: LlmParsedClueProposal): LlmParsedClueProposal => {
    if (!isNonRecallIntent(proposal.intent) || proposal.crisis_flag) {
      return {
        ...proposal,
        assistantReply: null,
        reply_if_non_recall: null
      }
    }
    const reply = resolveNonRecallReply({
      clue,
      intent: proposal.intent,
      proposal,
      skipReply: skipNonRecallReply,
      trace,
      replyLanguage
    })
    return {
      ...proposal,
      reply_if_non_recall: reply ?? null,
      assistantReply: reply ?? null
    }
  }

  // 1) cache 命中：跳过解析 LLM；非召回直接用缓存回复，不再二次调用
  if (useCache) {
    const cached = getCachedLlmParse(clue, { nowMs, replyLanguage })
    if (cached) {
      trace('info', 'LLM 解析：cache 命中，跳过 completer', {
        clue,
        replyLanguage,
        contentTerms: cached.contentTerms
      })
      const withReply = applyNonRecallReply(cached)
      return mapLlmProposalToParsedClue(clue, withReply, nowMs)
    }
  }

  // 异步 LLM 开始前捕获代际；写 cache 前校验，换号/退出后丢弃
  const sessionEpochAtStart = getSessionEpoch()

  trace('info', 'LLM 解析：已构造 messages', {
    messageCount: messages.length,
    systemChars: messages[0]?.content.length ?? 0,
    userChars: messages[1]?.content.length ?? 0
  })

  const startedAt = Date.now()
  let text: string
  let promptTokens: number | null = null
  let completionTokens: number | null = null
  let totalTokens: number | null = null
  /** detailed 路径透传的模型名；plain 路径不传，写入缓存按 unknown。 */
  let model: string | undefined
  if (options.completeDetailed) {
    const detailed = await options.completeDetailed(messages, { taskKind: 'nlu' })
    text = detailed.text
    promptTokens = detailed.usage.promptTokens
    completionTokens = detailed.usage.completionTokens
    totalTokens = detailed.usage.totalTokens
    model = detailed.model
  } else {
    text = await options.complete(messages, { taskKind: 'nlu' })
  }
  trace('info', 'LLM 解析：completer 返回', {
    durationMs: Date.now() - startedAt,
    textLength: text.length,
    textPreview: text.length > 240 ? `${text.slice(0, 240)}…` : text,
    promptTokens,
    completionTokens,
    totalTokens
  })

  const rawJson = parseJsonObjectFromLlmText(text)
  const jsonKeys =
    rawJson !== null && typeof rawJson === 'object' && !Array.isArray(rawJson)
      ? Object.keys(rawJson as Record<string, unknown>)
      : []
  trace('info', 'LLM 解析：已抽取 JSON', {
    keys: jsonKeys
  })

  // 整单 Zod 失败仍抛错 → understand 走 rules_fallback；回复门禁失败才 canned
  const proposalRaw = LlmParsedClueProposalSchema.parse(rawJson)
  const proposal = applyNonRecallReply(proposalRaw)

  if (useCache) {
    if (isSessionEpochCurrent(sessionEpochAtStart)) {
      setCachedLlmParse(clue, proposal, {
        nowMs: Date.now(),
        replyLanguage,
        ...(model !== undefined ? { model } : {})
      })
    } else {
      trace('info', 'LLM 解析：会话代际失效，丢弃 cache 写回', {
        capturedEpoch: sessionEpochAtStart,
        resource: 'llm_parse_cache'
      })
    }
  }
  trace('info', 'LLM 解析：Zod 提议通过', {
    timeLabel: proposal.timeLabel ?? null,
    objectTypes: proposal.objectTypes ?? null,
    behaviorHints: proposal.behaviorHints ?? null,
    noteHint: proposal.noteHint ?? false,
    contentTerms: proposal.contentTerms,
    confidence: proposal.confidence,
    crisis_flag: proposal.crisis_flag,
    intent: proposal.intent
  })

  const mapped = mapLlmProposalToParsedClue(clue, proposal, nowMs)
  trace('info', 'LLM 解析：已映射 ParsedRecallClue', {
    contentTerms: mapped.contentTerms,
    timeLabel: mapped.timeRange?.label ?? null,
    timeFrom: mapped.timeRange?.from ?? null,
    timeTo: mapped.timeRange?.to ?? null,
    objectTypes: mapped.objectTypes ?? null,
    confidence: mapped.confidence,
    crisisFlag: mapped.crisisFlag ?? false
  })
  return mapped
}

/** 用 OpenAI 兼容配置构造 completer（开发直连；忽略 taskKind，仅本地调试）。 */
export function createOpenAiCompatibleCompleter(
  config: OpenAiCompatibleChatConfig
): LlmChatCompleter {
  return (messages, options) => {
    const temperature = options.temperature ?? config.temperature
    return completeOpenAiCompatibleChat(
      temperature === undefined ? config : { ...config, temperature },
      messages
    )
  }
}

/**
 * 开发直连 detailed completer（保留 usage；经 Detailed，不经只返回 text 的薄包装）。
 */
export function createOpenAiCompatibleCompleterDetailed(
  config: OpenAiCompatibleChatConfig
): LlmChatCompleterDetailed {
  return async (messages, options) => {
    const temperature = options.temperature ?? config.temperature
    const detailed = await completeOpenAiCompatibleChatDetailed(
      temperature === undefined ? config : { ...config, temperature },
      messages
    )
    // 直连 detailed 无上游 model 字段；用请求配置的 model 标记缓存隔离。
    return { text: detailed.text, usage: detailed.usage, model: config.model }
  }
}

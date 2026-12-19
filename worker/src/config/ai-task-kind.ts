/**
 * 托管 / 线索 chat 补全的任务种类（taskKind）单一事实源。
 * Phase 0–1：观测 + 模型/maxTokens 路由插座；未配分档 env 时模型与全局 AI_HOSTED_MODEL 一致。
 * 见 yiveno-docs/specs/architecture/2026-10-任务级模型路由方案.md
 *
 * ## 新增 taskKind checklist（一次改齐）
 * 1. 本注册表登记（kind / route / maxTokens / tier）
 * 2. route=hosted 须在 `hosted-system-prompts.ts` 登记指纹（前缀 + 锚行）
 * 3. 扩展侧镜像表同步（`extension/.../ai-chat-task-kind.ts`）
 * 4. 配额口径确认（hosted 月/日 vs dedicated 专用端点日配额 / 独立配额）
 * 5. 更新 `yiveno-docs/specs/engineering/prompt-constraints-map.md` §1（约束 / 校验 / eval）
 * 6. hosted：指纹契约测覆盖新常量；补扩展 builder 最小样例路径
 * 7. 用户可见 NLG：接入 `nlg-gate-metrics` 计数口径
 *
 * 改既有 prompt 文案：见同文档 §2（指纹同步 / Stage 1 或门禁计数 / 对照表 / 缓存版本自然失效）。
 */

import { AI_MAX_COMPLETION_TOKENS, resolveHostedModel } from './ai-hosted'

/** 请求路由：hosted=/api/ai/hosted/complete；dedicated=专用端点。 */
export type AiChatTaskRoute = 'hosted' | 'dedicated'

/**
 * 模型分档（对应可选 env 覆盖组）。
 * - nlu / nlg / enrichment / gs_samples / dreaming / extract
 */
export type AiChatTaskTier =
  | 'nlu' // 线索理解
  | 'nlg' // Framing / 追问 / Narrow / 画像
  | 'enrichment' // Capture enrichment
  | 'gs_samples' // Getting Started 示意 clue
  | 'dreaming' // 夜间命题编译
  | 'extract' // 打开页内容提炼

export type AiChatTaskRegistryEntry = {
  kind: string
  route: AiChatTaskRoute
  maxTokens: number
  tier: AiChatTaskTier
}

/**
 * 全量 taskKind 注册表（顺序稳定；派生闭集 / maxTokens / hosted 路由均由此出）。
 * maxTokens = 现网生效值（gs_samples 以 handler 700 为准，非旧 cap 表 400）。
 */
export const AI_CHAT_TASK_REGISTRY = [
  { kind: 'nlu', route: 'hosted', maxTokens: 400, tier: 'nlu' }, // clue 理解 → 结构化槽位
  { kind: 'framing_nlg', route: 'hosted', maxTokens: 256, tier: 'nlg' }, // Framing 润色
  { kind: 'follow_up_nlg', route: 'hosted', maxTokens: 256, tier: 'nlg' }, // need_a_clue 追问
  { kind: 'narrow_polish', route: 'hosted', maxTokens: 128, tier: 'nlg' }, // composer Narrow 举例润色
  { kind: 'portrait_narrative', route: 'hosted', maxTokens: 256, tier: 'nlg' }, // 画像摘要自然语言组装
  { kind: 'portrait_cluster', route: 'hosted', maxTokens: 512, tier: 'nlg' }, // 待确认项语义聚类
  { kind: 'llm_adjudicate', route: 'hosted', maxTokens: 1600, tier: 'nlu' }, // 条件裁决 / 契合重排（Top5 或 fit Top12）
  { kind: 'sane_synopsis', route: 'hosted', maxTokens: 512, tier: 'nlu' }, // SANE synopsis 先选（A1 融合）
  { kind: 'enrichment', route: 'dedicated', maxTokens: 400, tier: 'enrichment' }, // Capture enrichment
  { kind: 'gs_samples', route: 'dedicated', maxTokens: 700, tier: 'gs_samples' }, // Getting Started 示意 clue
  { kind: 'dreaming', route: 'dedicated', maxTokens: 3000, tier: 'dreaming' }, // 夜间命题编译
  { kind: 'extract', route: 'dedicated', maxTokens: 800, tier: 'extract' } // 打开库内页内容提炼
] as const satisfies readonly AiChatTaskRegistryEntry[]

/** 已支持的 chat 任务种类（闭集；由注册表派生）。 */
export const AI_CHAT_TASK_KINDS = AI_CHAT_TASK_REGISTRY.map(entry => entry.kind)

export type AiChatTaskKind = (typeof AI_CHAT_TASK_REGISTRY)[number]['kind']

/** 缺省任务（兼容旧客户端未传 taskKind）。 */
export const AI_CHAT_TASK_KIND_DEFAULT: AiChatTaskKind = 'nlu'

/** route=hosted 的 kind 集（供 hosted/complete 闭集派生）。 */
export const HOSTED_ROUTE_TASK_KINDS = AI_CHAT_TASK_REGISTRY.filter(
  entry => entry.route === 'hosted'
).map(entry => entry.kind) as AiChatTaskKind[]

export type HostedRouteTaskKind = Extract<
  (typeof AI_CHAT_TASK_REGISTRY)[number],
  { route: 'hosted' }
>['kind']

/** NLG 浅任务（可共享 AI_HOSTED_MODEL_NLG 覆盖）。 */
const NLG_TASK_KINDS = new Set<AiChatTaskKind>(
  AI_CHAT_TASK_REGISTRY.filter(entry => entry.tier === 'nlg').map(entry => entry.kind)
)

/**
 * 解析请求体 taskKind；未知或空 → 默认 nlu（不 400，兼容旧客户端）。
 */
export function parseAiChatTaskKind(raw: unknown): AiChatTaskKind {
  if (typeof raw !== 'string') {
    return AI_CHAT_TASK_KIND_DEFAULT
  }
  const trimmed = raw.trim()
  if ((AI_CHAT_TASK_KINDS as readonly string[]).includes(trimmed)) {
    return trimmed as AiChatTaskKind
  }
  return AI_CHAT_TASK_KIND_DEFAULT
}

export type AiTaskModelEnv = {
  AI_HOSTED_MODEL?: string
  /** 可选：仅 nlu 覆盖 */
  AI_HOSTED_MODEL_NLU?: string
  /** 可选：framing / follow_up / narrow 共用覆盖 */
  AI_HOSTED_MODEL_NLG?: string
  /** 可选：enrichment 覆盖 */
  AI_HOSTED_MODEL_ENRICHMENT?: string
  /** 可选：gs_samples 覆盖 */
  AI_HOSTED_MODEL_GS_SAMPLES?: string
  /** 可选：dreaming 覆盖（默认仍 AI_HOSTED_MODEL / deepseek-flash） */
  AI_HOSTED_MODEL_DREAMING?: string
  /** 可选：extract 覆盖（打开页内容提炼） */
  AI_HOSTED_MODEL_EXTRACT?: string
}

function resolveTier(taskKind: AiChatTaskKind): AiChatTaskTier {
  const entry = AI_CHAT_TASK_REGISTRY.find(item => item.kind === taskKind)
  if (!entry) {
    return 'nlu'
  }
  return entry.tier
}

/**
 * 按 taskKind 解析模型名；未配分档 env 时回退全局 AI_HOSTED_MODEL。
 * 客户端不得传 model 字符串——仅服务端由此决定。
 */
export function resolveHostedModelForTask(env: AiTaskModelEnv, taskKind: AiChatTaskKind): string {
  const fallback = resolveHostedModel(env)
  switch (resolveTier(taskKind)) {
    case 'nlu': {
      const override = env.AI_HOSTED_MODEL_NLU?.trim()
      return override || fallback
    }
    case 'nlg': {
      const override = env.AI_HOSTED_MODEL_NLG?.trim()
      return override || fallback
    }
    case 'enrichment': {
      const override = env.AI_HOSTED_MODEL_ENRICHMENT?.trim()
      return override || fallback
    }
    case 'gs_samples': {
      const override = env.AI_HOSTED_MODEL_GS_SAMPLES?.trim()
      return override || fallback
    }
    case 'dreaming': {
      const override = env.AI_HOSTED_MODEL_DREAMING?.trim()
      return override || fallback
    }
    case 'extract': {
      const override = env.AI_HOSTED_MODEL_EXTRACT?.trim()
      return override || fallback
    }
  }
}

/** 是否属于浅 NLG 任务（观测/后续配额权重用）。 */
export function isNlgAiChatTaskKind(taskKind: AiChatTaskKind): boolean {
  return NLG_TASK_KINDS.has(taskKind)
}

/**
 * 各 task 的 maxTokens 服务端上限（亦作未传 requested 时的默认）。
 * 由注册表派生；NLG / polish 更短，压费用与超时。
 */
export const AI_CHAT_TASK_MAX_TOKENS: Record<AiChatTaskKind, number> = Object.fromEntries(
  AI_CHAT_TASK_REGISTRY.map(entry => [entry.kind, entry.maxTokens])
) as Record<AiChatTaskKind, number>

/**
 * Provider 出口钳制硬顶：默认全局 1024；任务 cap 更高时抬到任务 cap（dreaming=3000）。
 * 供 clampCompletionMaxTokens 第三参，避免 resolve 后的值在出口再被 1024 压回。
 */
export function resolveCompletionTokensHardCap(taskKind?: AiChatTaskKind): number {
  if (taskKind == null) {
    return AI_MAX_COMPLETION_TOKENS
  }
  return Math.max(AI_MAX_COMPLETION_TOKENS, AI_CHAT_TASK_MAX_TOKENS[taskKind])
}

/**
 * 按 taskKind 解析 maxTokens：先落到合法区间，再钳到该任务上限。
 * 客户端可传更小值；不得突破任务 cap（防刷）。
 * 天花板 = max(全局 AI_MAX_COMPLETION_TOKENS, 任务 cap)，使 dreaming 等高于全局值的任务不被 1024 钳死。
 */
export function resolveHostedMaxTokensForTask(
  taskKind: AiChatTaskKind,
  requested: number | undefined
): number {
  const cap = AI_CHAT_TASK_MAX_TOKENS[taskKind]
  const ceiling = resolveCompletionTokensHardCap(taskKind)
  const raw = requested ?? cap
  if (!Number.isFinite(raw)) {
    return Math.min(cap, Math.max(1, Math.floor(cap)))
  }
  const withinCeiling = Math.min(ceiling, Math.max(1, Math.floor(raw)))
  return Math.min(cap, withinCeiling)
}

/**
 * Dreaming 按批次自适应 maxTokens：底 600 + 每源 300，硬顶 3000。
 * 1 源 → 900；8 源 → 3000。
 */
export function resolveDreamingAdaptiveMaxTokens(sourceCount: number): number {
  const count = Number.isFinite(sourceCount) ? Math.max(0, Math.floor(sourceCount)) : 0
  return Math.min(3000, 600 + 300 * count)
}

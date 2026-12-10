/**
 * 扩展 ↔ Worker 鉴权声明表（契约权威）。
 * 凡扩展用 `ydt_` device token 调用的路由须接受双栈；须正式账号的端点对匿名显式 403。
 * 声明与路由实现不一致 → 契约测试必须红。
 */

/** 允许的 Bearer 形态。 */
export type AuthTokenKind =
  | 'device' // ydt_ device token
  | 'supabase' // 官网/迁移窗 Supabase access JWT
  | 'none' // 公开或专用签名（非扩展主路径 Bearer）

/** 匿名 device token 策略。 */
export type AnonymousPolicy =
  | 'allow' // 匿名可用（配额另计）
  | 'forbid_403' // 匿名 → 403 anonymous_not_allowed
  | 'n/a' // 非 device 主路径或不适用

export interface ExtensionDeviceAuthEndpoint {
  /** HTTP 方法 */
  method: 'GET' | 'POST' | 'PUT' | 'DELETE'
  /** 完整路径（含 /api 前缀） */
  path: string
  /** 路由源文件内注册的相对 path 字面（如 '/status'） */
  routePathLiteral: string
  /** 路由源文件（相对 worker/src） */
  routeFile: string
  /**
   * 匿名拒绝实现所在文件（相对 worker/src）；缺省 = routeFile。
   * dreaming/extract 等在 handler 内 403。
   */
  anonymousRejectFile?: string
  /** 中间件期望字面（源码须含） */
  middlewareLiteral: 'deviceAuthOrSupabaseAuth' | 'deviceAuth' | 'none'
  /** 允许的 token 种类 */
  allowedTokens: readonly AuthTokenKind[]
  /** 匿名策略 */
  anonymous: AnonymousPolicy
  /** 备注 */
  note?: string
}

/**
 * 扩展侧会带 device token（或双栈）调用的 Worker 端点声明。
 * 官网-only（纯 supabaseAuth、扩展不调用）不入本表。
 */
export const EXTENSION_DEVICE_AUTH_MATRIX: readonly ExtensionDeviceAuthEndpoint[] = Object.freeze([
  {
    method: 'GET',
    path: '/api/account/subscription',
    routePathLiteral: '/subscription',
    routeFile: 'routes/account.ts',
    middlewareLiteral: 'deviceAuthOrSupabaseAuth',
    allowedTokens: ['device', 'supabase'],
    anonymous: 'allow',
    note: '订阅探测；匿名可读 Free 快照'
  },
  {
    method: 'PUT',
    path: '/api/account/mcp',
    routePathLiteral: '/mcp',
    routeFile: 'routes/account.ts',
    middlewareLiteral: 'deviceAuthOrSupabaseAuth',
    allowedTokens: ['device', 'supabase'],
    anonymous: 'forbid_403',
    note: '只读 MCP 云端开关；须正式账号'
  },
  {
    method: 'POST',
    path: '/api/account/delete',
    routePathLiteral: '/delete',
    routeFile: 'routes/account.ts',
    middlewareLiteral: 'deviceAuthOrSupabaseAuth',
    allowedTokens: ['device', 'supabase'],
    anonymous: 'forbid_403',
    note: '删除账号；须正式账号'
  },
  {
    method: 'POST',
    path: '/api/research/sketch',
    routePathLiteral: '/sketch',
    routeFile: 'routes/research.ts',
    middlewareLiteral: 'deviceAuthOrSupabaseAuth',
    allowedTokens: ['device', 'supabase'],
    anonymous: 'forbid_403',
    note: '暗线草图上传；须正式账号'
  },
  {
    method: 'DELETE',
    path: '/api/research/sketch',
    routePathLiteral: '/sketch',
    routeFile: 'routes/research.ts',
    middlewareLiteral: 'deviceAuthOrSupabaseAuth',
    allowedTokens: ['device', 'supabase'],
    anonymous: 'forbid_403',
    note: '暗线草图清空；须正式账号'
  },
  {
    method: 'GET',
    path: '/api/memory/sync/status',
    routePathLiteral: '/status',
    routeFile: 'routes/memory-sync.ts',
    middlewareLiteral: 'deviceAuthOrSupabaseAuth',
    allowedTokens: ['device', 'supabase'],
    anonymous: 'allow',
    note: '同步 status；Pro 另层门禁'
  },
  {
    method: 'POST',
    path: '/api/memory/sync/pull',
    routePathLiteral: '/pull',
    routeFile: 'routes/memory-sync.ts',
    middlewareLiteral: 'deviceAuthOrSupabaseAuth',
    allowedTokens: ['device', 'supabase'],
    anonymous: 'allow',
    note: '同步 pull；Pro 另层门禁'
  },
  {
    method: 'POST',
    path: '/api/memory/sync/push',
    routePathLiteral: '/push',
    routeFile: 'routes/memory-sync.ts',
    middlewareLiteral: 'deviceAuthOrSupabaseAuth',
    allowedTokens: ['device', 'supabase'],
    anonymous: 'allow',
    note: '同步 push；Pro 另层门禁'
  },
  {
    method: 'POST',
    path: '/api/memory/sync/replace',
    routePathLiteral: '/replace',
    routeFile: 'routes/memory-sync.ts',
    middlewareLiteral: 'deviceAuthOrSupabaseAuth',
    allowedTokens: ['device', 'supabase'],
    anonymous: 'allow',
    note: '同步 replace；Pro 另层门禁'
  },
  {
    method: 'POST',
    path: '/api/ai/hosted/complete',
    routePathLiteral: '/hosted/complete',
    routeFile: 'routes/ai.ts',
    middlewareLiteral: 'deviceAuthOrSupabaseAuth',
    allowedTokens: ['device', 'supabase'],
    anonymous: 'allow',
    note: '托管 LLM；匿名终身配额'
  },
  {
    method: 'GET',
    path: '/api/ai/hosted/quota',
    routePathLiteral: '/hosted/quota',
    routeFile: 'routes/ai.ts',
    middlewareLiteral: 'deviceAuthOrSupabaseAuth',
    allowedTokens: ['device', 'supabase'],
    anonymous: 'allow'
  },
  {
    method: 'POST',
    path: '/api/ai/embed',
    routePathLiteral: '/embed',
    routeFile: 'routes/ai.ts',
    middlewareLiteral: 'deviceAuthOrSupabaseAuth',
    allowedTokens: ['device', 'supabase'],
    anonymous: 'allow'
  },
  {
    method: 'POST',
    path: '/api/ai/enrichment/complete',
    routePathLiteral: '/enrichment/complete',
    routeFile: 'routes/ai.ts',
    middlewareLiteral: 'deviceAuthOrSupabaseAuth',
    allowedTokens: ['device', 'supabase'],
    anonymous: 'allow'
  },
  {
    method: 'POST',
    path: '/api/ai/gs-clue-samples/complete',
    routePathLiteral: '/gs-clue-samples/complete',
    routeFile: 'routes/ai.ts',
    middlewareLiteral: 'deviceAuthOrSupabaseAuth',
    allowedTokens: ['device', 'supabase'],
    anonymous: 'allow'
  },
  {
    method: 'POST',
    path: '/api/ai/preference/parse',
    routePathLiteral: '/preference/parse',
    routeFile: 'routes/ai.ts',
    middlewareLiteral: 'deviceAuthOrSupabaseAuth',
    allowedTokens: ['device', 'supabase'],
    anonymous: 'allow'
  },
  {
    method: 'POST',
    path: '/api/ai/dreaming/complete',
    routePathLiteral: '/dreaming/complete',
    routeFile: 'routes/ai.ts',
    anonymousRejectFile: 'handlers/ai-dreaming.ts',
    middlewareLiteral: 'deviceAuthOrSupabaseAuth',
    allowedTokens: ['device', 'supabase'],
    anonymous: 'forbid_403',
    note: 'handler 内 reject anonymous'
  },
  {
    method: 'POST',
    path: '/api/ai/extract/complete',
    routePathLiteral: '/extract/complete',
    routeFile: 'routes/ai.ts',
    anonymousRejectFile: 'handlers/ai-extract.ts',
    middlewareLiteral: 'deviceAuthOrSupabaseAuth',
    allowedTokens: ['device', 'supabase'],
    anonymous: 'forbid_403',
    note: 'handler 内 reject anonymous'
  },
  {
    method: 'POST',
    path: '/api/auth/bind-code',
    routePathLiteral: '/bind-code',
    routeFile: 'routes/auth.ts',
    middlewareLiteral: 'deviceAuth',
    allowedTokens: ['device'],
    anonymous: 'allow',
    note: '绑定 OTP；仅 device'
  },
  {
    method: 'POST',
    path: '/api/auth/bind-verify',
    routePathLiteral: '/bind-verify',
    routeFile: 'routes/auth.ts',
    middlewareLiteral: 'deviceAuth',
    allowedTokens: ['device'],
    anonymous: 'allow'
  },
  {
    method: 'POST',
    path: '/api/auth/promote',
    routePathLiteral: '/promote',
    routeFile: 'routes/auth.ts',
    middlewareLiteral: 'deviceAuth',
    allowedTokens: ['device'],
    anonymous: 'allow',
    note: '匿名转正；调用方本身可为匿名'
  },
  {
    method: 'POST',
    path: '/api/auth/claim-by-otp',
    routePathLiteral: '/claim-by-otp',
    routeFile: 'routes/auth.ts',
    middlewareLiteral: 'deviceAuth',
    allowedTokens: ['device'],
    anonymous: 'allow'
  },
  {
    method: 'POST',
    path: '/api/auth/device-revoke-self',
    routePathLiteral: '/device-revoke-self',
    routeFile: 'routes/auth.ts',
    middlewareLiteral: 'deviceAuth',
    allowedTokens: ['device'],
    anonymous: 'allow'
  },
  {
    method: 'POST',
    path: '/api/auth/website-session',
    routePathLiteral: '/website-session',
    routeFile: 'routes/auth.ts',
    middlewareLiteral: 'deviceAuthOrSupabaseAuth',
    allowedTokens: ['device', 'supabase'],
    anonymous: 'allow'
  },
  {
    method: 'GET',
    path: '/api/mcp/tools',
    routePathLiteral: '/tools',
    routeFile: 'routes/mcp.ts',
    middlewareLiteral: 'deviceAuthOrSupabaseAuth',
    allowedTokens: ['device', 'supabase'],
    anonymous: 'allow',
    note: 'MCP 工具列表；偏好/Pro 另层'
  },
  {
    method: 'POST',
    path: '/api/ai/clue/complete',
    routePathLiteral: '/clue/complete',
    routeFile: 'routes/ai.ts',
    middlewareLiteral: 'none',
    allowedTokens: ['none'],
    anonymous: 'n/a',
    note: '开发/未登录降级；IP 配额；豁免 device 矩阵'
  }
])

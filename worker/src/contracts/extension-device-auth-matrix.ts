import { WORKER_ROUTE_PREFIX, WORKER_ROUTES } from '@yiveno/types'
/**
 * 扩展 ↔ Worker 鉴权声明表 + 豁免清单（契约权威）。
 *
 * 不变量：扩展用 `ydt_` device token 调用的路由须入本表并接受 device；
 * 须正式账号的端点对匿名显式 403 + `anonymous_not_allowed`。
 * 声明表 / 扩展调用点 / 路由实现任一漂移 → 契约测试必须红。
 */

/** 允许的 Bearer 形态。 */
export type AuthTokenKind =
  | 'device' // ydt_ device token
  | 'supabase' // 仅官网路由；扩展矩阵不再声明
  | 'trial' // ytt_ 安装级试用令牌（无 userId；仅 AI hosted/embed/quota）
  | 'none' // 公开、内联鉴权或无 Bearer

/** 匿名 device token 策略。 */
export type AnonymousPolicy =
  | 'allow' // 匿名可用（配额/Pro 另计）
  | 'forbid_403' // 匿名 → 403 anonymous_not_allowed
  | 'n/a' // 非 device Bearer 主路径

/** 试用令牌策略（与匿名独立；无账号路径）。 */
export type TrialTokenPolicy =
  | 'allow' // 试用令牌可用（仅 AI hosted/embed/quota）
  | 'forbid_403' // 试用令牌 → 403 trial_token_not_allowed
  | 'n/a' // 非 Bearer 主路径 / 公开

/** 中间件挂载方式（源码绑定用）。 */
export type MiddlewareMount =
  | 'per_route' // 写在 method(path, middleware, handler) 同行
  | 'router_use_all' // router.use('*', middleware)
  | 'none' // 无 device/supabase 中间件

export interface ExtensionDeviceAuthEndpoint {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  /** 完整路径 */
  path: string
  /** 路由文件内相对 path 字面 */
  routePathLiteral: string
  /** 相对 worker/src */
  routeFile: string
  /** 匿名拒绝实现文件；缺省 = routeFile */
  anonymousRejectFile?: string
  middlewareLiteral: 'deviceAuthOrTrialAuth' | 'deviceOrSupabaseAuth' | 'deviceAuth' | 'none'
  middlewareMount: MiddlewareMount
  /** router 变量名（源码绑定；router_use_all / per_route 用） */
  routerVar: string
  allowedTokens: readonly AuthTokenKind[]
  anonymous: AnonymousPolicy
  /** 缺省 = forbid_403（除允许试用的 AI 三端点） */
  trialToken?: TrialTokenPolicy
  /**
   * 扩展生产源码中出现的完整 `/api/...` 字面（精确匹配）；
   * 仅经 helper 相对 path 调用的端点可省略，改由动态模板 resolvedPaths 覆盖。
   */
  extensionPathLiterals?: readonly string[]
  note?: string
}

export interface ExtensionWorkerApiExemption {
  /** 完整路径；动态则写模板说明 */
  path: string
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE' | '*'
  reason: string
  /** 扩展若出现该字面量，扫描视为已登记豁免 */
  extensionPathLiterals?: readonly string[]
}

/**
 * 扩展侧动态拼接模板：
 * 契约测试读 `clientFile`，解析 `helperName(...)` 第一实参字符串字面，
 * 归一化为 `pathPrefix + path`，并与 `resolvedPaths` 精确相等。
 * 另扫描源码中 `/api/…${` 前缀，须精确对应已登记 `pathPrefix`（不得 blanket 子路径）。
 */
export interface ExtensionWorkerApiDynamicTemplate {
  /** 模板中的固定前缀（含 /api；可精确命中前缀本身，不覆盖子路径） */
  pathPrefix: string
  /** 相对仓根的扩展客户端文件 */
  clientFile: string
  /**
   * 同文件内调用 helper 时传入相对 path 的函数名
   *（如 memorySyncFetch / researchFetch）。
   */
  helperName: string
  /** 人工登记的完整 path；须与 helper 实参提取集合精确相等 */
  resolvedPaths: readonly string[]
  note: string
}

/**
 * 扩展用 device / device+trial / 公开降级调用的 Worker 端点声明。
 * 官网-only、外部 MCP 包、公开票、无 Bearer 注册 → 见豁免清单。
 */
export const EXTENSION_DEVICE_AUTH_MATRIX: readonly ExtensionDeviceAuthEndpoint[] = Object.freeze([
  {
    method: 'GET',
    path: WORKER_ROUTES.ACCOUNT_CONTEXT,
    routePathLiteral: '/context',
    routeFile: 'routes/account.ts',
    middlewareLiteral: 'deviceAuth',
    middlewareMount: 'per_route',
    routerVar: 'accountRouter',
    allowedTokens: ['device'],
    anonymous: 'forbid_403',
    extensionPathLiterals: [WORKER_ROUTES.ACCOUNT_CONTEXT],
    note: '账号上下文合并读；被动零 Dodo；C2 拒匿名 device'
  },
  {
    method: 'GET',
    path: WORKER_ROUTES.ACCOUNT_SUBSCRIPTION,
    routePathLiteral: '/subscription',
    routeFile: 'routes/account.ts',
    middlewareLiteral: 'deviceAuth',
    middlewareMount: 'per_route',
    routerVar: 'accountRouter',
    allowedTokens: ['device'],
    anonymous: 'forbid_403',
    extensionPathLiterals: [WORKER_ROUTES.ACCOUNT_SUBSCRIPTION],
    note: '订阅探测；C2 拒匿名 device'
  },
  {
    method: 'PUT',
    path: WORKER_ROUTES.ACCOUNT_MCP,
    routePathLiteral: '/mcp',
    routeFile: 'routes/account.ts',
    middlewareLiteral: 'deviceAuth',
    middlewareMount: 'per_route',
    routerVar: 'accountRouter',
    allowedTokens: ['device'],
    anonymous: 'forbid_403',
    extensionPathLiterals: [WORKER_ROUTES.ACCOUNT_MCP],
    note: '只读 MCP 云端开关；须正式账号'
  },
  {
    method: 'POST',
    path: WORKER_ROUTES.ACCOUNT_DELETE,
    routePathLiteral: '/delete',
    routeFile: 'routes/account.ts',
    middlewareLiteral: 'deviceAuth',
    middlewareMount: 'per_route',
    routerVar: 'accountRouter',
    allowedTokens: ['device'],
    anonymous: 'forbid_403',
    extensionPathLiterals: [WORKER_ROUTES.ACCOUNT_DELETE],
    note: '删除账号；须正式账号'
  },
  {
    method: 'POST',
    path: WORKER_ROUTES.RESEARCH_SKETCH,
    routePathLiteral: '/sketch',
    routeFile: 'routes/research.ts',
    middlewareLiteral: 'deviceAuth',
    middlewareMount: 'router_use_all',
    routerVar: 'researchRouter',
    allowedTokens: ['device'],
    anonymous: 'forbid_403',
    extensionPathLiterals: [WORKER_ROUTES.RESEARCH],
    note: '暗线草图上传；须正式账号；researchFetch 实参 /sketch'
  },
  {
    method: 'DELETE',
    path: WORKER_ROUTES.RESEARCH_SKETCH,
    routePathLiteral: '/sketch',
    routeFile: 'routes/research.ts',
    middlewareLiteral: 'deviceAuth',
    middlewareMount: 'router_use_all',
    routerVar: 'researchRouter',
    allowedTokens: ['device'],
    anonymous: 'forbid_403',
    extensionPathLiterals: [WORKER_ROUTES.RESEARCH],
    note: '暗线草图清空；须正式账号'
  },
  {
    method: 'GET',
    path: WORKER_ROUTES.MEMORY_SYNC_STATUS,
    routePathLiteral: '/status',
    routeFile: 'routes/memory-sync.ts',
    middlewareLiteral: 'deviceAuth',
    middlewareMount: 'router_use_all',
    routerVar: 'memorySyncRouter',
    allowedTokens: ['device'],
    anonymous: 'forbid_403',
    note: '同步 status；Pro 另层门禁'
  },
  {
    method: 'POST',
    path: WORKER_ROUTES.MEMORY_SYNC_PULL,
    routePathLiteral: '/pull',
    routeFile: 'routes/memory-sync.ts',
    middlewareLiteral: 'deviceAuth',
    middlewareMount: 'router_use_all',
    routerVar: 'memorySyncRouter',
    allowedTokens: ['device'],
    anonymous: 'forbid_403',
    note: '同步 pull；Pro 另层门禁'
  },
  {
    method: 'POST',
    path: WORKER_ROUTES.MEMORY_SYNC_PUSH,
    routePathLiteral: '/push',
    routeFile: 'routes/memory-sync.ts',
    middlewareLiteral: 'deviceAuth',
    middlewareMount: 'router_use_all',
    routerVar: 'memorySyncRouter',
    allowedTokens: ['device'],
    anonymous: 'forbid_403',
    note: '同步 push；Pro 另层门禁'
  },
  {
    method: 'POST',
    path: WORKER_ROUTES.MEMORY_SYNC_REPLACE,
    routePathLiteral: '/replace',
    routeFile: 'routes/memory-sync.ts',
    middlewareLiteral: 'deviceAuth',
    middlewareMount: 'router_use_all',
    routerVar: 'memorySyncRouter',
    allowedTokens: ['device'],
    anonymous: 'forbid_403',
    note: '同步 replace；Pro 另层门禁'
  },
  {
    method: 'POST',
    path: WORKER_ROUTES.MEMORY_SYNC_DELETE_ALL,
    routePathLiteral: '/delete-all',
    routeFile: 'routes/memory-sync.ts',
    middlewareLiteral: 'deviceAuth',
    middlewareMount: 'router_use_all',
    routerVar: 'memorySyncRouter',
    allowedTokens: ['device'],
    anonymous: 'forbid_403',
    note: '隐私删云；仅需登录（与 status 同层）；Pro 不挡'
  },
  {
    method: 'POST',
    path: WORKER_ROUTES.MEMORY_SYNC_DEVICE_WATERMARK,
    routePathLiteral: '/device/watermark',
    routeFile: 'routes/memory-sync.ts',
    middlewareLiteral: 'deviceAuth',
    middlewareMount: 'router_use_all',
    routerVar: 'memorySyncRouter',
    allowedTokens: ['device'],
    anonymous: 'forbid_403',
    note: '设备 pull 水位上报；供云端墓碑回收确认 · 0101-26'
  },
  {
    method: 'POST',
    path: WORKER_ROUTES.MEMORY_SYNC_ASSETS_PULL,
    routePathLiteral: '/assets/pull',
    routeFile: 'routes/memory-sync.ts',
    middlewareLiteral: 'deviceAuth',
    middlewareMount: 'router_use_all',
    routerVar: 'memorySyncRouter',
    allowedTokens: ['device'],
    anonymous: 'forbid_403',
    note: 'asset pull（偏好+附注）；Pro 另层门禁 · ADR-033'
  },
  {
    method: 'POST',
    path: WORKER_ROUTES.MEMORY_SYNC_ASSETS_PUSH,
    routePathLiteral: '/assets/push',
    routeFile: 'routes/memory-sync.ts',
    middlewareLiteral: 'deviceAuth',
    middlewareMount: 'router_use_all',
    routerVar: 'memorySyncRouter',
    allowedTokens: ['device'],
    anonymous: 'forbid_403',
    note: 'asset push（偏好+附注）；Pro 另层门禁 · ADR-033'
  },
  {
    method: 'POST',
    path: WORKER_ROUTES.MEDIA_REFS_PULL,
    routePathLiteral: '/refs/pull',
    routeFile: 'routes/media-sync.ts',
    middlewareLiteral: 'deviceAuth',
    middlewareMount: 'router_use_all',
    routerVar: 'mediaSyncRouter',
    allowedTokens: ['device'],
    anonymous: 'forbid_403',
    note: '媒体 refs pull；Pro 另层门禁 · ADR-035 · F 批接线',
    extensionPathLiterals: [WORKER_ROUTES.MEDIA_REFS_PULL]
  },
  {
    method: 'POST',
    path: WORKER_ROUTES.MEDIA_REFS_PUSH,
    routePathLiteral: '/refs/push',
    routeFile: 'routes/media-sync.ts',
    middlewareLiteral: 'deviceAuth',
    middlewareMount: 'router_use_all',
    routerVar: 'mediaSyncRouter',
    allowedTokens: ['device'],
    anonymous: 'forbid_403',
    note: '媒体 refs push；Pro 另层门禁 · ADR-035 · F 批接线',
    extensionPathLiterals: [WORKER_ROUTES.MEDIA_REFS_PUSH]
  },
  {
    method: 'POST',
    path: WORKER_ROUTES.MEDIA_PRESIGN_PUT,
    routePathLiteral: '/presign/put',
    routeFile: 'routes/media-sync.ts',
    middlewareLiteral: 'deviceAuth',
    middlewareMount: 'router_use_all',
    routerVar: 'mediaSyncRouter',
    allowedTokens: ['device'],
    anonymous: 'forbid_403',
    note: 'R2 PUT 预签名；Pro 门禁 · ADR-035 · F 批接线',
    extensionPathLiterals: [WORKER_ROUTES.MEDIA_PRESIGN_PUT]
  },
  {
    method: 'POST',
    path: WORKER_ROUTES.MEDIA_PRESIGN_CONFIRM,
    routePathLiteral: '/presign/confirm',
    routeFile: 'routes/media-sync.ts',
    middlewareLiteral: 'deviceAuth',
    middlewareMount: 'router_use_all',
    routerVar: 'mediaSyncRouter',
    allowedTokens: ['device'],
    anonymous: 'forbid_403',
    note: '上传 confirm（R2 head）；Pro 门禁 · F 批接线',
    extensionPathLiterals: [WORKER_ROUTES.MEDIA_PRESIGN_CONFIRM]
  },
  {
    method: 'POST',
    path: WORKER_ROUTES.MEDIA_PRESIGN_GET,
    routePathLiteral: '/presign/get',
    routeFile: 'routes/media-sync.ts',
    middlewareLiteral: 'deviceAuth',
    middlewareMount: 'router_use_all',
    routerVar: 'mediaSyncRouter',
    allowedTokens: ['device'],
    anonymous: 'forbid_403',
    note: 'R2 GET 预签名；Pro 门禁 · F 批接线',
    extensionPathLiterals: [WORKER_ROUTES.MEDIA_PRESIGN_GET]
  },
  {
    method: 'POST',
    path: WORKER_ROUTES.AI_HOSTED_COMPLETE,
    routePathLiteral: '/hosted/complete',
    routeFile: 'routes/ai.ts',
    middlewareLiteral: 'deviceAuthOrTrialAuth',
    middlewareMount: 'per_route',
    routerVar: 'aiRouter',
    allowedTokens: ['device', 'trial'],
    anonymous: 'forbid_403',
    trialToken: 'allow',
    extensionPathLiterals: [WORKER_ROUTES.AI_HOSTED_COMPLETE],
    note: '托管 LLM；匿名/试用终身配额'
  },
  {
    method: 'GET',
    path: WORKER_ROUTES.AI_HOSTED_QUOTA,
    routePathLiteral: '/hosted/quota',
    routeFile: 'routes/ai.ts',
    middlewareLiteral: 'deviceAuthOrTrialAuth',
    middlewareMount: 'per_route',
    routerVar: 'aiRouter',
    allowedTokens: ['device', 'trial'],
    anonymous: 'forbid_403',
    trialToken: 'allow',
    extensionPathLiterals: [WORKER_ROUTES.AI_HOSTED_QUOTA],
    note: '配额只读；含试用令牌'
  },
  {
    method: 'POST',
    path: WORKER_ROUTES.AI_EMBED,
    routePathLiteral: '/embed',
    routeFile: 'routes/ai.ts',
    middlewareLiteral: 'deviceAuthOrTrialAuth',
    middlewareMount: 'per_route',
    routerVar: 'aiRouter',
    allowedTokens: ['device', 'trial'],
    anonymous: 'forbid_403',
    trialToken: 'allow',
    extensionPathLiterals: [WORKER_ROUTES.AI_EMBED],
    note: 'embeddings；匿名/试用终身 1000（开发期临时；上线前恢复 30）'
  },
  {
    method: 'POST',
    path: WORKER_ROUTES.AI_ENRICHMENT_COMPLETE,
    routePathLiteral: '/enrichment/complete',
    routeFile: 'routes/ai.ts',
    middlewareLiteral: 'deviceAuth',
    middlewareMount: 'per_route',
    routerVar: 'aiRouter',
    allowedTokens: ['device'],
    anonymous: 'forbid_403',
    extensionPathLiterals: [WORKER_ROUTES.AI_ENRICHMENT_COMPLETE]
  },
  {
    method: 'POST',
    path: WORKER_ROUTES.AI_ENRICHMENT_TITLE,
    routePathLiteral: '/enrichment/title',
    routeFile: 'routes/ai.ts',
    middlewareLiteral: 'deviceAuth',
    middlewareMount: 'per_route',
    routerVar: 'aiRouter',
    allowedTokens: ['device'],
    anonymous: 'forbid_403',
    extensionPathLiterals: [WORKER_ROUTES.AI_ENRICHMENT_TITLE]
  },
  {
    method: 'POST',
    path: WORKER_ROUTES.AI_GS_CLUE_SAMPLES_COMPLETE,
    routePathLiteral: '/gs-clue-samples/complete',
    routeFile: 'routes/ai.ts',
    middlewareLiteral: 'deviceAuth',
    middlewareMount: 'per_route',
    routerVar: 'aiRouter',
    allowedTokens: ['device'],
    anonymous: 'forbid_403',
    extensionPathLiterals: [WORKER_ROUTES.AI_GS_CLUE_SAMPLES_COMPLETE]
  },
  {
    method: 'POST',
    path: WORKER_ROUTES.AI_PREFERENCE_PARSE,
    routePathLiteral: '/preference/parse',
    routeFile: 'routes/ai.ts',
    middlewareLiteral: 'deviceAuth',
    middlewareMount: 'per_route',
    routerVar: 'aiRouter',
    allowedTokens: ['device'],
    anonymous: 'forbid_403',
    extensionPathLiterals: [WORKER_ROUTES.AI_PREFERENCE_PARSE]
  },
  {
    method: 'POST',
    path: WORKER_ROUTES.AI_PREFERENCE_OPTIMIZE,
    routePathLiteral: '/preference/optimize',
    routeFile: 'routes/ai.ts',
    middlewareLiteral: 'deviceAuth',
    middlewareMount: 'per_route',
    routerVar: 'aiRouter',
    allowedTokens: ['device'],
    anonymous: 'forbid_403',
    extensionPathLiterals: [WORKER_ROUTES.AI_PREFERENCE_OPTIMIZE]
  },
  {
    method: 'POST',
    path: WORKER_ROUTES.AI_DREAMING_COMPLETE,
    routePathLiteral: '/dreaming/complete',
    routeFile: 'routes/ai.ts',
    anonymousRejectFile: 'handlers/ai-dreaming.ts',
    middlewareLiteral: 'deviceAuth',
    middlewareMount: 'per_route',
    routerVar: 'aiRouter',
    allowedTokens: ['device'],
    anonymous: 'forbid_403',
    extensionPathLiterals: [WORKER_ROUTES.AI_DREAMING_COMPLETE],
    note: 'handler 内 reject anonymous'
  },
  {
    method: 'POST',
    path: WORKER_ROUTES.AI_EXTRACT_COMPLETE,
    routePathLiteral: '/extract/complete',
    routeFile: 'routes/ai.ts',
    anonymousRejectFile: 'handlers/ai-extract.ts',
    middlewareLiteral: 'deviceAuth',
    middlewareMount: 'per_route',
    routerVar: 'aiRouter',
    allowedTokens: ['device'],
    anonymous: 'forbid_403',
    extensionPathLiterals: [WORKER_ROUTES.AI_EXTRACT_COMPLETE],
    note: 'handler 内 reject anonymous'
  },
  {
    method: 'POST',
    path: WORKER_ROUTES.AUTH_DEVICE_REVOKE_SELF,
    routePathLiteral: '/device-revoke-self',
    routeFile: 'routes/auth.ts',
    middlewareLiteral: 'deviceAuth',
    middlewareMount: 'per_route',
    routerVar: 'authRouter',
    allowedTokens: ['device'],
    anonymous: 'forbid_403',
    extensionPathLiterals: [WORKER_ROUTES.AUTH_DEVICE_REVOKE_SELF],
    note: 'C2：deviceAuth 拒匿名'
  },
  {
    method: 'GET',
    path: WORKER_ROUTES.AUTH_DEVICES,
    routePathLiteral: '/devices',
    routeFile: 'routes/auth.ts',
    middlewareLiteral: 'deviceAuth',
    middlewareMount: 'per_route',
    routerVar: 'authRouter',
    allowedTokens: ['device'],
    anonymous: 'forbid_403',
    extensionPathLiterals: [WORKER_ROUTES.AUTH_DEVICES],
    note: '扩展 Settings；正式账号；官网 supabase 旧路已删'
  },
  {
    method: 'POST',
    path: WORKER_ROUTES.AUTH_DEVICE_REVOKE,
    routePathLiteral: '/device-revoke',
    routeFile: 'routes/auth.ts',
    middlewareLiteral: 'deviceAuth',
    middlewareMount: 'per_route',
    routerVar: 'authRouter',
    allowedTokens: ['device'],
    anonymous: 'forbid_403',
    extensionPathLiterals: [WORKER_ROUTES.AUTH_DEVICE_REVOKE],
    note: '撤销指定设备；正式账号；仅 deviceAuth'
  },
  {
    method: 'POST',
    path: WORKER_ROUTES.AUTH_DEVICE_RENAME,
    routePathLiteral: '/device-rename',
    routeFile: 'routes/auth.ts',
    middlewareLiteral: 'deviceAuth',
    middlewareMount: 'per_route',
    routerVar: 'authRouter',
    allowedTokens: ['device'],
    anonymous: 'forbid_403',
    extensionPathLiterals: [WORKER_ROUTES.AUTH_DEVICE_RENAME],
    note: '改设备名；正式账号；仅 deviceAuth'
  },
  {
    method: 'GET',
    path: WORKER_ROUTES.AUTH_PROFILE,
    routePathLiteral: '/profile',
    routeFile: 'routes/auth.ts',
    middlewareLiteral: 'deviceAuth',
    middlewareMount: 'per_route',
    routerVar: 'authRouter',
    allowedTokens: ['device'],
    anonymous: 'forbid_403',
    extensionPathLiterals: [WORKER_ROUTES.AUTH_PROFILE],
    note: '读账号称呼 preferredName；匿名可用（转正同 userId 保留）'
  },
  {
    method: 'PATCH',
    path: WORKER_ROUTES.AUTH_PROFILE,
    routePathLiteral: '/profile',
    routeFile: 'routes/auth.ts',
    middlewareLiteral: 'deviceAuth',
    middlewareMount: 'per_route',
    routerVar: 'authRouter',
    allowedTokens: ['device'],
    anonymous: 'forbid_403',
    extensionPathLiterals: [WORKER_ROUTES.AUTH_PROFILE],
    note: '写账号称呼 preferredName；匿名可用；空白清空'
  },
  {
    method: 'POST',
    path: WORKER_ROUTES.BILLING_PORTAL_SESSION,
    routePathLiteral: '/portal-session',
    routeFile: 'routes/billing.ts',
    middlewareLiteral: 'deviceOrSupabaseAuth',
    middlewareMount: 'per_route',
    routerVar: 'billingRouter',
    allowedTokens: ['device', 'supabase'],
    anonymous: 'forbid_403',
    extensionPathLiterals: [WORKER_ROUTES.BILLING_PORTAL_SESSION],
    note: 'Dodo Customer Portal；正式 Pro；扩展 device + 官网 supabase 双栈'
  },
  {
    method: 'POST',
    path: WORKER_ROUTES.AI_CLUE_COMPLETE,
    routePathLiteral: '/clue/complete',
    routeFile: 'routes/ai.ts',
    middlewareLiteral: 'none',
    middlewareMount: 'none',
    routerVar: 'aiRouter',
    allowedTokens: ['none'],
    anonymous: 'n/a',
    extensionPathLiterals: [WORKER_ROUTES.AI_CLUE_COMPLETE],
    note: '开发/未登录降级；IP 配额；无 device Bearer'
  }
])

/** 扩展动态路径模板（memory sync / research）。 */
export const EXTENSION_WORKER_API_DYNAMIC_TEMPLATES: readonly ExtensionWorkerApiDynamicTemplate[] =
  Object.freeze([
    {
      pathPrefix: WORKER_ROUTE_PREFIX.MEMORY_SYNC,
      clientFile: 'extension/src/infrastructure/messaging/memory-sync-api-client.ts',
      helperName: 'memorySyncFetch',
      resolvedPaths: Object.freeze([
        WORKER_ROUTES.MEMORY_SYNC_STATUS,
        WORKER_ROUTES.MEMORY_SYNC_PULL,
        WORKER_ROUTES.MEMORY_SYNC_PUSH,
        WORKER_ROUTES.MEMORY_SYNC_REPLACE,
        WORKER_ROUTES.MEMORY_SYNC_DELETE_ALL,
        WORKER_ROUTES.MEMORY_SYNC_DEVICE_WATERMARK,
        WORKER_ROUTES.MEMORY_SYNC_ASSETS_PULL,
        WORKER_ROUTES.MEMORY_SYNC_ASSETS_PUSH
      ]),
      note: 'URL=`${base}/api/memory/sync${path}`；契约测解析 memorySyncFetch 第一实参'
    },
    {
      pathPrefix: WORKER_ROUTE_PREFIX.MEDIA,
      clientFile: 'extension/src/infrastructure/messaging/media-sync-api-client.ts',
      helperName: 'mediaSyncFetch',
      resolvedPaths: Object.freeze([
        WORKER_ROUTES.MEDIA_REFS_PULL,
        WORKER_ROUTES.MEDIA_REFS_PUSH,
        WORKER_ROUTES.MEDIA_PRESIGN_PUT,
        WORKER_ROUTES.MEDIA_PRESIGN_CONFIRM,
        WORKER_ROUTES.MEDIA_PRESIGN_GET
      ]),
      note: 'URL=`${base}/api/media${path}`；契约测解析 mediaSyncFetch 第一实参'
    },
    {
      pathPrefix: WORKER_ROUTE_PREFIX.RESEARCH,
      clientFile: 'extension/src/infrastructure/messaging/dual-thread-research-api-client.ts',
      helperName: 'researchFetch',
      resolvedPaths: Object.freeze([WORKER_ROUTES.RESEARCH_SKETCH]),
      note: 'URL=`${base}/api/research${path}`；契约测解析 researchFetch 第一实参；POST/DELETE 共用 /sketch'
    }
  ])

/**
 * 豁免：扩展源码可出现字面量，但不要求入 device 鉴权声明表
 *（或根本不是扩展调用）。
 */
export const EXTENSION_WORKER_API_EXEMPTIONS: readonly ExtensionWorkerApiExemption[] =
  Object.freeze([
    {
      path: WORKER_ROUTES.AUTH_DEVICE_REGISTER,
      method: 'POST',
      reason: '扩展调用，但无 ydt_ Bearer；mode 内联鉴权（Turnstile / website_connect）',
      extensionPathLiterals: [WORKER_ROUTES.AUTH_DEVICE_REGISTER]
    },
    {
      path: WORKER_ROUTES.AUTH_TRIAL_TOKEN,
      method: 'POST',
      reason: '安装级试用令牌签发；无 Bearer；body=installId+Turnstile；幂等按 installId',
      extensionPathLiterals: [WORKER_ROUTES.AUTH_TRIAL_TOKEN]
    },
    {
      path: WORKER_ROUTES.AUTH_EXTENSION_UNINSTALL_REVOKE,
      method: 'POST',
      reason: '公开卸载票 body.token；非 device Bearer；扩展写 uninstall URL 时拼此路径',
      extensionPathLiterals: [WORKER_ROUTES.AUTH_EXTENSION_UNINSTALL_REVOKE]
    },
    {
      path: WORKER_ROUTES.AUTH_EXTENSION_SESSION,
      method: 'POST',
      reason: '已弃用 410 Gone；扩展生产源码不再调用（改 device-register）'
    },
    {
      path: WORKER_ROUTES.MEMORY_SYNC_RESTORE_LATEST_BACKUP,
      method: 'POST',
      reason: 'Worker 存在；扩展源码无调用点（grep 无命中）'
    },
    {
      path: WORKER_ROUTES.MCP_TOOLS,
      method: 'GET',
      reason: '外部 MCP 客户端 packages/yiveno-mcp；扩展 UI/SW 不直调'
    },
    {
      path: WORKER_ROUTES.MCP_TOOLS_CALL,
      method: 'POST',
      reason: '外部 MCP 客户端 packages/yiveno-mcp；扩展 UI/SW 不直调'
    },
    {
      path: WORKER_ROUTES.BILLING_CHECKOUT_SESSION,
      method: 'POST',
      reason: '官网-only（website/src/services/billing.ts）；supabaseAuth'
    },
    {
      path: WORKER_ROUTES.BILLING_CHECKOUT_VERIFY,
      method: 'POST',
      reason: '官网-only；双栈但扩展无调用'
    },
    {
      path: WORKER_ROUTES.WEBSITE_SUBSCRIPTION,
      method: 'GET',
      reason: '官网-only；supabaseAuth'
    },
    {
      path: WORKER_ROUTES.WEBSITE_UNINSTALL_FEEDBACK,
      method: 'POST',
      reason: '官网卸载反馈页；非扩展 Background'
    }
  ])

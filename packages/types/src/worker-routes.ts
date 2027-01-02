/**
 * Worker 对外路由路径单点（扩展 / Worker / 官网共用）。
 * 改路径先改本文件；两侧禁止再手写同义裸字符串副本。
 */

/** 路由挂载前缀（app.route 基座） */
export const WORKER_ROUTE_PREFIX = {
  AUTH: '/api/auth',
  EVAL: '/api/eval',
  AI: '/api/ai',
  MEMORY_SYNC: '/api/memory/sync',
  MEDIA: '/api/media',
  RESEARCH: '/api/research',
  ACCOUNT: '/api/account',
  MCP: '/api/mcp',
  BILLING: '/api/billing',
  WEBHOOKS_DODO: '/api/webhooks/dodo',
  WEBSITE: '/api/website',
  HEALTH: '/health',
  API_HEALTH: '/api/health'
} as const

export type WorkerRoutePrefix = (typeof WORKER_ROUTE_PREFIX)[keyof typeof WORKER_ROUTE_PREFIX]

/** 完整路径（扩展客户端与契约矩阵共用） */
export const WORKER_ROUTES = {
  ACCOUNT_CONTEXT: '/api/account/context',
  ACCOUNT_SUBSCRIPTION: '/api/account/subscription',
  ACCOUNT_MCP: '/api/account/mcp',
  ACCOUNT_DELETE: '/api/account/delete',

  AUTH_DEVICE_REGISTER: '/api/auth/device-register',
  AUTH_TRIAL_TOKEN: '/api/auth/trial-token',
  AUTH_DEVICE_REVOKE_SELF: '/api/auth/device-revoke-self',
  AUTH_DEVICES: '/api/auth/devices',
  AUTH_DEVICE_REVOKE: '/api/auth/device-revoke',
  AUTH_DEVICE_RENAME: '/api/auth/device-rename',
  AUTH_PROFILE: '/api/auth/profile',
  AUTH_EXTENSION_SESSION: '/api/auth/extension-session',
  AUTH_EXTENSION_UNINSTALL_REVOKE: '/api/auth/extension-uninstall-revoke',

  AI_CLUE_COMPLETE: '/api/ai/clue/complete',
  AI_ENRICHMENT_COMPLETE: '/api/ai/enrichment/complete',
  AI_ENRICHMENT_TITLE: '/api/ai/enrichment/title',
  AI_GS_CLUE_SAMPLES_COMPLETE: '/api/ai/gs-clue-samples/complete',
  AI_EMBED: '/api/ai/embed',
  AI_HOSTED_QUOTA: '/api/ai/hosted/quota',
  AI_HOSTED_COMPLETE: '/api/ai/hosted/complete',
  AI_DREAMING_COMPLETE: '/api/ai/dreaming/complete',
  AI_EXTRACT_COMPLETE: '/api/ai/extract/complete',
  AI_PREFERENCE_PARSE: '/api/ai/preference/parse',
  AI_PREFERENCE_OPTIMIZE: '/api/ai/preference/optimize',

  MEMORY_SYNC_STATUS: '/api/memory/sync/status',
  MEMORY_SYNC_PULL: '/api/memory/sync/pull',
  MEMORY_SYNC_PUSH: '/api/memory/sync/push',
  MEMORY_SYNC_REPLACE: '/api/memory/sync/replace',
  MEMORY_SYNC_RESTORE_LATEST_BACKUP: '/api/memory/sync/restore-latest-backup',
  MEMORY_SYNC_DELETE_ALL: '/api/memory/sync/delete-all',
  MEMORY_SYNC_DEVICE_WATERMARK: '/api/memory/sync/device/watermark',
  MEMORY_SYNC_ASSETS_PULL: '/api/memory/sync/assets/pull',
  MEMORY_SYNC_ASSETS_PUSH: '/api/memory/sync/assets/push',

  MEDIA_REFS_PULL: '/api/media/refs/pull',
  MEDIA_REFS_PUSH: '/api/media/refs/push',
  MEDIA_PRESIGN_PUT: '/api/media/presign/put',
  MEDIA_PRESIGN_CONFIRM: '/api/media/presign/confirm',
  MEDIA_PRESIGN_GET: '/api/media/presign/get',

  RESEARCH: '/api/research',
  RESEARCH_SKETCH: '/api/research/sketch',

  MCP: '/api/mcp',
  MCP_TOOLS: '/api/mcp/tools',
  MCP_TOOLS_CALL: '/api/mcp/tools/call',

  BILLING_CHECKOUT_SESSION: '/api/billing/checkout-session',
  BILLING_CHECKOUT_VERIFY: '/api/billing/checkout/verify',
  BILLING_PORTAL_SESSION: '/api/billing/portal-session',

  WEBSITE_UNINSTALL_FEEDBACK: '/api/website/uninstall-feedback',
  WEBSITE_SUBSCRIPTION: '/api/website/subscription',

  EVAL_MINT_SESSION: '/api/eval/mint-session',

  HEALTH: '/health',
  API_HEALTH: '/api/health'
} as const

export type WorkerRoutePath = (typeof WORKER_ROUTES)[keyof typeof WORKER_ROUTES]

/** 全部完整路径闭集（契约测 / grep 用） */
export const WORKER_ROUTE_PATHS: readonly WorkerRoutePath[] = Object.freeze(
  Object.values(WORKER_ROUTES)
)

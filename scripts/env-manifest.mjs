/**
 * 环境变量单一契约源（Batch B）。
 * 键表 / 生产 secret 组 / wrangler 差异允许表 / KEY_META。
 * 本文件只含键名与元数据，永不含 secret 值。
 */

import { WRANGLER_PUBLIC_AUTHORITY_KEYS } from './env-publishable-authority.mjs'

export { WRANGLER_PUBLIC_AUTHORITY_KEYS }

/** @type {readonly string[]} */
export const SHARED_OPTIONAL_KEYS = Object.freeze([
  'DODO_PAYMENTS_API_KEY',
  'DODO_PAYMENTS_WEBHOOK_KEY',
  'DODO_PAYMENTS_ENVIRONMENT',
  'DODO_PRODUCT_ID_PRO_MONTHLY',
  'DODO_PRODUCT_ID_PRO_ANNUAL',
  'DODO_PRODUCT_ID_FOUNDING_MONTHLY',
  'DODO_PRODUCT_ID_FOUNDING_ANNUAL',
  'BILLING_FOUNDING_ENABLED',
  'CF_AIG_RUN_TOKEN',
  'DEEPSEEK_API_KEY',
  'OPENAI_API_KEY',
  'GOOGLE_AI_API_KEY',
  'GROQ_API_KEY',
  'DEEPINFRA_API_KEY',
  'CLOUDFLARE_API_TOKEN',
  'CLOUDFLARE_AI_GATEWAY_TOKEN',
  'TURNSTILE_SECRET_KEY',
  'AI_HOSTED_QUOTA_EXEMPT_USER_IDS',
  'ALIYUN_DM_ACCESS_KEY_ID',
  'ALIYUN_DM_ACCESS_KEY_SECRET',
  'ALIYUN_DM_ACCOUNT_NAME',
  'ALIYUN_DM_FROM_ALIAS',
  'ALIYUN_DM_REPLY_ADDRESS',
  'ALIYUN_DM_REGION_ID',
  'ALIYUN_DM_ENDPOINT',
  'EVAL_MINT_TOKEN',
  'MEDIA_R2_ACCESS_KEY_ID',
  'MEDIA_R2_SECRET_ACCESS_KEY'
])

/** @type {readonly string[]} */
export const EXTENSION_KEYS = Object.freeze([
  'VITE_API_BASE_URL',
  'VITE_WEBSITE_URL',
  'VITE_SUPABASE_URL',
  'VITE_SUPABASE_ANON_KEY',
  'VITE_CLOUDFLARE_WORKER_URL',
  'VITE_RUNTIME_ENV'
])

/** @type {readonly string[]} */
export const WORKER_KEYS = Object.freeze([
  'SUPABASE_URL',
  'SUPABASE_ANON_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'WEBSITE_URL',
  'CF_AIG_RUN_TOKEN',
  'DEEPINFRA_API_KEY',
  'OPENAI_API_KEY',
  'GOOGLE_AI_API_KEY',
  'GROQ_API_KEY',
  'TURNSTILE_SECRET_KEY',
  'AI_HOSTED_QUOTA_EXEMPT_USER_IDS',
  'DODO_PAYMENTS_API_KEY',
  'DODO_PAYMENTS_WEBHOOK_KEY',
  'DODO_PAYMENTS_ENVIRONMENT',
  'DODO_PRODUCT_ID_PRO_MONTHLY',
  'DODO_PRODUCT_ID_PRO_ANNUAL',
  'DODO_PRODUCT_ID_FOUNDING_MONTHLY',
  'DODO_PRODUCT_ID_FOUNDING_ANNUAL',
  'BILLING_FOUNDING_ENABLED',
  'ALIYUN_DM_ACCESS_KEY_ID',
  'ALIYUN_DM_ACCESS_KEY_SECRET',
  'ALIYUN_DM_ACCOUNT_NAME',
  'ALIYUN_DM_FROM_ALIAS',
  'ALIYUN_DM_REPLY_ADDRESS',
  'ALIYUN_DM_REGION_ID',
  'ALIYUN_DM_ENDPOINT',
  'EVAL_MINT_TOKEN',
  'MEDIA_R2_ACCESS_KEY_ID',
  'MEDIA_R2_SECRET_ACCESS_KEY',
  'MEDIA_R2_BUCKET_NAME'
])

/** @type {readonly [string, string][]} */
export const WEBSITE_KEYS = Object.freeze([
  ['PUBLIC_API_BASE_URL', 'PUBLIC_API_BASE_URL'],
  ['PUBLIC_SUPABASE_URL', 'SUPABASE_URL'],
  ['PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_ANON_KEY'],
  ['PUBLIC_WEBSITE_URL', 'WEBSITE_URL'],
  // Turnstile sitekey：源键 = wrangler.toml TURNSTILE_SITE_KEY；Secret 进 Worker / Supabase Attack Protection
  ['PUBLIC_TURNSTILE_SITE_KEY', 'TURNSTILE_SITE_KEY']
])

/** Supabase 三键：profile 专属（development→dev 项目 / production→prod 项目）；禁止 shared 回落。 */
export const SUPABASE_PROFILE_KEYS = Object.freeze([
  'SUPABASE_URL',
  'SUPABASE_ANON_KEY',
  'SUPABASE_SERVICE_ROLE_KEY'
])

/** @type {readonly string[]} */
export const LEGACY_SHARED_FALLBACK_KEYS = Object.freeze([
  'DODO_PAYMENTS_API_KEY',
  'DODO_PAYMENTS_WEBHOOK_KEY',
  'DODO_PAYMENTS_ENVIRONMENT',
  'DODO_PRODUCT_ID_PRO_MONTHLY',
  'DODO_PRODUCT_ID_PRO_ANNUAL',
  'DODO_PRODUCT_ID_FOUNDING_MONTHLY',
  'DODO_PRODUCT_ID_FOUNDING_ANNUAL',
  'BILLING_FOUNDING_ENABLED',
  'ALIYUN_DM_ACCESS_KEY_ID',
  'ALIYUN_DM_ACCESS_KEY_SECRET',
  'ALIYUN_DM_ACCOUNT_NAME',
  'ALIYUN_DM_FROM_ALIAS',
  'ALIYUN_DM_REPLY_ADDRESS',
  'ALIYUN_DM_REGION_ID',
  'ALIYUN_DM_ENDPOINT'
])

/** @type {Readonly<{ development: readonly string[], production: readonly string[] }>} */
export const LEGACY_PROFILE_KEYS = Object.freeze({
  development: Object.freeze([
    'WEBSITE_URL',
    'VITE_WEBSITE_URL',
    'VITE_API_BASE_URL',
    'VITE_CLOUDFLARE_WORKER_URL',
    'SUPABASE_URL',
    'SUPABASE_ANON_KEY',
    'SUPABASE_SERVICE_ROLE_KEY'
  ]),
  production: Object.freeze(['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY'])
})

/** 允许从 process.env 读入的源键（Pages Git 构建无本地 env 文件时用）。 */
export const PROCESS_ENV_SOURCE_KEYS = Object.freeze([
  ...new Set([
    ...SHARED_OPTIONAL_KEYS,
    ...EXTENSION_KEYS,
    ...WORKER_KEYS,
    ...LEGACY_SHARED_FALLBACK_KEYS,
    ...LEGACY_PROFILE_KEYS.development,
    ...LEGACY_PROFILE_KEYS.production,
    ...WEBSITE_KEYS.flatMap(([targetKey, sourceKey]) => [targetKey, sourceKey]),
    'SUPABASE_URL',
    'SUPABASE_ANON_KEY',
    'TURNSTILE_SITE_KEY',
    'PUBLIC_TURNSTILE_SITE_KEY'
  ])
])

/** 本地调参键：仅经 worker/.dev.vars.local 覆盖层合并进生成产物。 */
export const WORKER_OPTIONAL_KEYS = Object.freeze([
  'AI_CLUE_DAILY_LIMIT',
  'AI_ENRICHMENT_PROXY_ENABLED',
  'AI_ENRICHMENT_DAILY_LIMIT',
  'AI_GS_CLUE_SAMPLES_PROXY_ENABLED',
  'AI_GS_CLUE_SAMPLES_DAILY_LIMIT',
  'AI_EMBED_DAILY_LIMIT',
  'AI_EMBED_FREE_DAILY_LIMIT',
  'AI_HOSTED_FREE_MONTHLY_QUOTA',
  'AI_HOSTED_FREE_DAILY_CAP',
  'AI_HOSTED_DAILY_CAP',
  'AI_HOSTED_ANONYMOUS_LIFETIME_QUOTA',
  'AI_EMBED_ANONYMOUS_LIFETIME_LIMIT',
  'AI_HOSTED_MODEL_NLU',
  'AI_HOSTED_MODEL_NLG',
  'AI_HOSTED_MODEL_ENRICHMENT',
  'AI_HOSTED_MODEL_GS_SAMPLES',
  'AI_HOSTED_MODEL_EXTRACT',
  'AI_DREAMING_FREE_DAILY_CAP',
  'AI_DREAMING_FREE_MONTHLY_QUOTA',
  'AI_DREAMING_PRO_DAILY_CAP',
  'AI_DREAMING_PRO_MONTHLY_QUOTA',
  'AI_EXTRACT_FREE_DAILY_CAP',
  'AI_EXTRACT_FREE_MONTHLY_QUOTA',
  'AI_EXTRACT_PRO_DAILY_CAP',
  'AI_EXTRACT_PRO_MONTHLY_QUOTA',
  'AI_ROUTING_MODE',
  'AI_GATEWAY_TOKEN',
  /** 仅 gateway-compat deepseek/；原生路径不读；可经 .dev.vars.local 注入 */
  'DEEPSEEK_API_KEY',
  'SUBSCRIPTION_RECONCILE_SCHEDULED_ENABLED',
  'SYNC_WRITE_RATE_LIMIT_PER_MIN'
])

/** @type {readonly string[]} */
export const WORKER_BINDINGS = Object.freeze([
  'AI',
  'EMAIL',
  'AI_USAGE_KV',
  'AI_QUOTA_LEDGER',
  'MEDIA_BUCKET'
])

/** @type {readonly string[]} */
export const LEGACY_ENV_KEYS = Object.freeze([])

export const PRODUCTION_SECRET_GROUPS = Object.freeze({
  core: Object.freeze([
    'SUPABASE_SERVICE_ROLE_KEY',
    'DEEPINFRA_API_KEY',
    'CF_AIG_RUN_TOKEN',
    'TURNSTILE_SECRET_KEY'
  ]),
  dodo: Object.freeze([
    'DODO_PAYMENTS_API_KEY',
    'DODO_PAYMENTS_WEBHOOK_KEY',
    'DODO_PRODUCT_ID_PRO_MONTHLY',
    'DODO_PRODUCT_ID_PRO_ANNUAL'
  ]),
  dodoFounding: Object.freeze([
    'DODO_PRODUCT_ID_FOUNDING_MONTHLY',
    'DODO_PRODUCT_ID_FOUNDING_ANNUAL'
  ]),
  optional: Object.freeze([
    'ALIYUN_DM_ACCESS_KEY_ID',
    'ALIYUN_DM_ACCESS_KEY_SECRET',
    'AI_GATEWAY_TOKEN',
    'DEEPSEEK_API_KEY', // 存量 secret；验收后删除。gateway-compat deepseek/ 可选；原生路径不读
    'OPENAI_API_KEY',
    'GOOGLE_AI_API_KEY',
    'GROQ_API_KEY',
    'EVAL_MINT_TOKEN'
  ]),
  /** R2 S3 兼容 API 令牌（预签名 PUT/GET；E1 端点上线前可缺，成组配置） */
  mediaR2: Object.freeze(['MEDIA_R2_ACCESS_KEY_ID', 'MEDIA_R2_SECRET_ACCESS_KEY'])
})

/** 生产 secret 全集（名称对账 / 未知 WARN）。 */
export const PRODUCTION_SECRET_NAME_SET = Object.freeze(
  new Set([
    ...PRODUCTION_SECRET_GROUPS.core,
    ...PRODUCTION_SECRET_GROUPS.dodo,
    ...PRODUCTION_SECRET_GROUPS.dodoFounding,
    ...PRODUCTION_SECRET_GROUPS.optional,
    ...PRODUCTION_SECRET_GROUPS.mediaR2
  ])
)

export const WRANGLER_VAR_DIFF_ALLOWLIST = Object.freeze({
  productionOnly: Object.freeze(['AI_CLUE_PROXY_ENABLED']),
  // DODO：生产可 live_mode、开发可 test_mode 并存；本批只解除自锁，不切换生产值
  valueDiffs: Object.freeze([
    'SUPABASE_URL',
    'SUPABASE_ANON_KEY',
    'DODO_PAYMENTS_ENVIRONMENT',
    'MEDIA_R2_BUCKET_NAME'
  ])
})

/** @type {readonly string[]} */
export const CRITICAL_WRANGLER_EQUAL_KEYS = Object.freeze([
  'AI_PROVIDER',
  'AI_HOSTED_MODEL',
  'AI_HOSTED_MONTHLY_QUOTA'
])

/** @typedef {'public' | 'secret' | 'config'} KeyCategory */
/** @typedef {{ key: string, category: KeyCategory, targets: string, authority: string }} KeyMetaRow */

/** @type {Readonly<Record<string, Partial<KeyMetaRow>>>} */
const KEY_META_OVERRIDES = Object.freeze({
  SUPABASE_URL: {
    category: 'public',
    targets: 'profile → extension/worker/website',
    authority:
      'profile 专属：development→dev 项目、production→prod 项目；Worker 顶层 [vars]=dev、[env.production.vars]=prod；禁止 shared 回落'
  },
  SUPABASE_ANON_KEY: {
    category: 'public',
    targets: 'wrangler → extension/worker/website',
    authority:
      '唯一权威 worker/wrangler.toml（顶层=dev / [env.production.vars]=prod）；须 sb_publishable_ 前缀；官网/扩展由 sync 派生；禁止钥匙串'
  },
  SUPABASE_SERVICE_ROLE_KEY: {
    category: 'secret',
    targets: 'profile → worker',
    authority:
      'profile 专属：development→dev、production→prod（Worker secret / 本地 profile）；禁止进扩展与官网；禁止 shared 回落'
  },
  TURNSTILE_SECRET_KEY: {
    category: 'secret',
    targets: 'profile → worker',
    authority: 'Worker 必需 secret；与 Supabase Attack Protection 使用同一 secret'
  },
  TURNSTILE_SITE_KEY: {
    category: 'public',
    targets: 'wrangler → website（→ PUBLIC_TURNSTILE_SITE_KEY）',
    authority: '唯一权威 worker/wrangler.toml vars；禁止钥匙串；不得带首尾引号'
  },
  PUBLIC_TURNSTILE_SITE_KEY: {
    category: 'public',
    targets: 'wrangler TURNSTILE_SITE_KEY → website',
    authority: '由 wrangler.toml TURNSTILE_SITE_KEY 派生；禁止钥匙串 / 禁止手工多份同步'
  },
  VITE_SUPABASE_ANON_KEY: {
    category: 'public',
    targets: 'wrangler SUPABASE_ANON_KEY → extension',
    authority: '由 wrangler.toml SUPABASE_ANON_KEY 派生；禁止钥匙串'
  },
  PUBLIC_SUPABASE_ANON_KEY: {
    category: 'public',
    targets: 'wrangler SUPABASE_ANON_KEY → website',
    authority: '由 wrangler.toml SUPABASE_ANON_KEY 派生；禁止钥匙串'
  },
  DODO_PAYMENTS_ENVIRONMENT: {
    category: 'config',
    targets: 'profile → worker；wrangler production.vars',
    authority: '生产以 wrangler [env.production.vars] 为权威；dev-env 校验 API key 前缀'
  },
  EVAL_MINT_TOKEN: {
    category: 'secret',
    targets: 'profile optional → worker',
    authority: '可选；Actions 评测 mint；缺失时 mint 端点 503'
  },
  AI_ROUTING_MODE: {
    category: 'config',
    targets: 'worker/.dev.vars.local（可选）',
    authority: '本地覆盖层；勿手改生成的 .dev.vars'
  },
  CF_AIG_RUN_TOKEN: {
    category: 'secret',
    targets: 'profile → worker',
    authority: 'Worker 必需；AI Gateway Run token（cf-aig-authorization）；deepseek 原生 BYOK 路径'
  },
  AI_GATEWAY_TOKEN: {
    category: 'secret',
    targets: 'worker optional / production secret',
    authority: '可选；仅 AI_PROVIDER=gateway-compat 时可能需要'
  },
  DEEPSEEK_API_KEY: {
    category: 'secret',
    targets: 'profile optional（eval / gateway-compat）',
    authority:
      '原生 deepseek 已改 Gateway BYOK，Worker 主路径不读；留作 extension eval / gateway-compat；生产存量待验收后删'
  },
  DEEPINFRA_API_KEY: {
    category: 'secret',
    targets: 'profile → worker',
    authority:
      'DeepInfra OpenAI 兼容 API（`AI_PROVIDER=deepinfra` 默认托管 chat）；eval batch0 C 臂同源；生产 Worker secret；dev 钥匙串 yiveno-dev.DEEPINFRA_API_KEY'
  },
  CLOUDFLARE_API_TOKEN: {
    category: 'secret',
    targets: 'profile optional（eval / Workers AI）',
    authority: '本地源文件；Workers AI Read；eval harness 用，不进生产 Worker secrets'
  },
  CLOUDFLARE_AI_GATEWAY_TOKEN: {
    category: 'secret',
    targets: 'profile optional（运维 / AI Gateway API）',
    authority:
      '本地钥匙串；Cloudflare API Token（AI Gateway 日志读写/删除等运维）；不进 Worker secrets、不进运行时注入'
  },
  MEDIA_R2_ACCESS_KEY_ID: {
    category: 'secret',
    targets: 'profile → worker production secret',
    authority:
      'R2 S3 兼容 Access Key ID（32 字符；R2 API tokens）；勿填 Cloudflare API Token；Worker presign 门禁 media_r2_credentials_invalid'
  },
  MEDIA_R2_SECRET_ACCESS_KEY: {
    category: 'secret',
    targets: 'profile → worker production secret',
    authority:
      'R2 S3 兼容 Secret Access Key（64 字符）；与 MEDIA_R2_ACCESS_KEY_ID 成组；永不进扩展与官网'
  },
  MEDIA_R2_BUCKET_NAME: {
    category: 'config',
    targets: 'wrangler [vars] / [env.production.vars]',
    authority:
      'R2 桶名；与 [[r2_buckets]] bucket_name 一致；dev=yiveno-media-dev / prod=yiveno-media-prod'
  }
})

/** @type {ReadonlySet<string>} */
const SECRET_KEYS = new Set([
  ...PRODUCTION_SECRET_GROUPS.core,
  ...PRODUCTION_SECRET_GROUPS.dodo,
  ...PRODUCTION_SECRET_GROUPS.dodoFounding,
  ...PRODUCTION_SECRET_GROUPS.optional,
  ...PRODUCTION_SECRET_GROUPS.mediaR2
])

/** @type {ReadonlySet<string>} */
const PUBLIC_KEYS = new Set([
  'SUPABASE_URL',
  'SUPABASE_ANON_KEY',
  'TURNSTILE_SITE_KEY',
  'PUBLIC_API_BASE_URL',
  'PUBLIC_SUPABASE_URL',
  'PUBLIC_SUPABASE_ANON_KEY',
  'PUBLIC_WEBSITE_URL',
  'PUBLIC_TURNSTILE_SITE_KEY',
  'WEBSITE_URL',
  'VITE_API_BASE_URL',
  'VITE_WEBSITE_URL',
  'VITE_SUPABASE_URL',
  'VITE_SUPABASE_ANON_KEY',
  'VITE_CLOUDFLARE_WORKER_URL',
  'VITE_RUNTIME_ENV'
])

/**
 * @param {string} key
 * @returns {KeyCategory}
 */
function defaultCategory(key) {
  if (PUBLIC_KEYS.has(key) || key.startsWith('VITE_') || key.startsWith('PUBLIC_')) return 'public'
  if (SECRET_KEYS.has(key) || /(_SECRET|_KEY|CLIENT_SECRET)$/u.test(key)) return 'secret'
  return 'config'
}

/**
 * @param {string} key
 * @returns {string}
 */
function defaultTargets(key) {
  if (EXTENSION_KEYS.includes(key)) return 'extension runtime'
  if (WEBSITE_KEYS.some(([t]) => t === key)) return 'website'
  if (WORKER_OPTIONAL_KEYS.includes(key)) return 'worker/.dev.vars.local → worker/.dev.vars'
  if (WORKER_KEYS.includes(key) || SHARED_OPTIONAL_KEYS.includes(key)) {
    return 'profile → worker'
  }
  if (LEGACY_PROFILE_KEYS.development.includes(key)) return 'profile'
  return 'source'
}

/**
 * @param {string} key
 * @returns {string}
 */
function defaultAuthority(key) {
  if (key === 'SUPABASE_URL') {
    return 'profile 专属 + wrangler（顶层=dev / production vars=prod）'
  }
  if (key === 'SUPABASE_ANON_KEY' || key === 'TURNSTILE_SITE_KEY') {
    return '唯一权威 worker/wrangler.toml vars'
  }
  if (key === 'DODO_PAYMENTS_ENVIRONMENT') {
    return 'wrangler [env.production.vars]（生产）；development 默认 test_mode'
  }
  if (WORKER_OPTIONAL_KEYS.includes(key)) {
    return '本地 worker/.dev.vars.local 覆盖；生成产物 .dev.vars'
  }
  if (SECRET_KEYS.has(key)) {
    return '本地源文件 → 生成 / Worker secrets（永不入库）'
  }
  return '本地源文件 → 生成文件'
}

/** 源键 ∪ worker 键（含可选 / 网站目标键）的文档表行。 */
export const KEY_META = Object.freeze(
  [
    ...new Set([
      'SUPABASE_URL',
      'SUPABASE_ANON_KEY',
      'SUPABASE_SERVICE_ROLE_KEY',
      'TURNSTILE_SITE_KEY',
      'PUBLIC_TURNSTILE_SITE_KEY',
      ...SHARED_OPTIONAL_KEYS,
      ...EXTENSION_KEYS,
      ...WORKER_KEYS,
      ...WORKER_OPTIONAL_KEYS,
      ...WEBSITE_KEYS.map(([targetKey]) => targetKey),
      ...LEGACY_PROFILE_KEYS.development,
      ...LEGACY_PROFILE_KEYS.production
    ])
  ]
    .sort((a, b) => a.localeCompare(b))
    .map(key => {
      const override = KEY_META_OVERRIDES[key] || {}
      return Object.freeze({
        key,
        category: /** @type {KeyCategory} */ (override.category || defaultCategory(key)),
        targets: override.targets || defaultTargets(key),
        authority: override.authority || defaultAuthority(key)
      })
    })
)

/**
 * development 单一钥匙串闭集（macOS · service `yiveno-dev.<KEY>`）：URL / 机密 / 非 wrangler 权威公开配置。
 * publishable anon 与 Turnstile sitekey **不进**钥匙串（见 WRANGLER_PUBLIC_AUTHORITY_KEYS）。
 * production 不走此表；Worker 调参仍仅 `worker/.dev.vars.local`（WORKER_OPTIONAL_KEYS，非全量闭集）。
 */
export const DEV_KEYCHAIN_EXTRA_KEYS = Object.freeze([
  'JWT_SECRET',
  'DASHSCOPE_API_KEY',
  'OPENROUTER_API_KEY',
  'PERPLEXITY_API_KEY',
  'DEEPSEEK_API_KEY',
  'DEEPINFRA_API_KEY',
  'WEBSITE_URL'
])

const WRANGLER_PUBLIC_AUTHORITY_KEY_SET = new Set(WRANGLER_PUBLIC_AUTHORITY_KEYS)

/** @type {readonly string[]} */
export const DEV_KEYCHAIN_KEYS = Object.freeze(
  [
    ...new Set([
      ...EXTENSION_KEYS,
      ...WORKER_KEYS,
      ...SHARED_OPTIONAL_KEYS,
      ...DEV_KEYCHAIN_EXTRA_KEYS
    ])
  ]
    .filter(key => !WRANGLER_PUBLIC_AUTHORITY_KEY_SET.has(key))
    .sort()
)

/** .env.example 须覆盖的源键（profile + website 源键；wrangler 权威公开键仅作占位说明）。 */
export const EXAMPLE_SOURCE_KEYS = Object.freeze([
  ...new Set([
    'SUPABASE_URL',
    'SUPABASE_ANON_KEY',
    'SUPABASE_SERVICE_ROLE_KEY',
    'TURNSTILE_SITE_KEY',
    ...SHARED_OPTIONAL_KEYS,
    ...LEGACY_PROFILE_KEYS.development,
    ...LEGACY_PROFILE_KEYS.production,
    ...WEBSITE_KEYS.map(([, sourceKey]) => sourceKey)
  ])
])

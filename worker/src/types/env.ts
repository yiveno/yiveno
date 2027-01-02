/**
 * Worker 环境变量类型。
 *
 * 绑定与已知 Secret/vars 由 `wrangler types` 生成（见 `worker-configuration.d.ts` 的 Cloudflare.Env）。
 * 此处只补充未写入 wrangler.toml / .dev.vars、但代码可选读取的键。
 *
 * 变更 wrangler.toml 或 .dev.vars 后请运行：`bun run types:gen`
 */

/** wrangler 生成的绑定 + 本地可选覆盖键 */
export type Env = Cloudflare.Env & {
  NODE_ENV?: string
  /**
   * Actions / 评测 mint 共享口令（生产 optional secret）。
   * 未配置 → POST /api/eval/mint-session 返回 503。
   */
  EVAL_MINT_TOKEN?: string
  /**
   * 评测 mint 固定邮箱；缺省 retrieval-ablation-local@yiveno.dev。
   * 写入 wrangler [vars]；禁止由请求体传入。
   */
  EVAL_MINT_USER_EMAIL?: string
  /** M1 线索代理开关；"false" 关闭 */
  AI_CLUE_PROXY_ENABLED?: string
  /** 线索理解按 IP 日调用上限 */
  AI_CLUE_DAILY_LIMIT?: string
  /** Capture enrichment 代理开关；"false" 关闭 */
  AI_ENRICHMENT_PROXY_ENABLED?: string
  /** enrichment 提议按 IP 日调用上限（默认 80） */
  AI_ENRICHMENT_DAILY_LIMIT?: string
  /** Getting Started 示意 clue 代理开关；"false" 关闭 */
  AI_GS_CLUE_SAMPLES_PROXY_ENABLED?: string
  /** GS 示意 clue 按 IP 日调用上限（默认 40） */
  AI_GS_CLUE_SAMPLES_DAILY_LIMIT?: string
  /** embedding 按用户日调用上限（Pro；开发期临时默认 10000，上线前恢复 500） */
  AI_EMBED_DAILY_LIMIT?: string
  /** embedding Free 日上限（开发期临时默认 2000，上线前恢复 100） */
  AI_EMBED_FREE_DAILY_LIMIT?: string
  /** 托管 LLM Free 月配额覆盖 */
  AI_HOSTED_FREE_MONTHLY_QUOTA?: string
  /** 托管 LLM Free 日盖 */
  AI_HOSTED_FREE_DAILY_CAP?: string
  /** 托管 LLM Pro 日盖 */
  AI_HOSTED_DAILY_CAP?: string
  /** 匿名档 LLM 终身配额覆盖（开发期临时默认 500；上线前恢复 15） */
  AI_HOSTED_ANONYMOUS_LIFETIME_QUOTA?: string
  /**
   * 逗号分隔的测试账号 userId 白名单；服务端已验身份、客户端不可伪造。
   * 名单内照常计数，但永不因配额被拒；空 = 无豁免。
   */
  AI_HOSTED_QUOTA_EXEMPT_USER_IDS?: string
  /** 匿名档 embedding 终身调用上限覆盖（开发期临时默认 1000；上线前恢复 30） */
  AI_EMBED_ANONYMOUS_LIFETIME_LIMIT?: string
  /**
   * 任务级模型覆盖（可选 · Phase 1+ 插座；未设则用 AI_HOSTED_MODEL）。
   * 见 yiveno-docs/specs/architecture/2026-10-任务级模型路由方案.md
   */
  AI_HOSTED_MODEL_NLU?: string
  AI_HOSTED_MODEL_NLG?: string
  AI_HOSTED_MODEL_ENRICHMENT?: string
  AI_HOSTED_MODEL_GS_SAMPLES?: string
  AI_HOSTED_MODEL_DREAMING?: string
  AI_HOSTED_MODEL_EXTRACT?: string
  /** Dreaming Free 日/月调用上限覆盖 */
  AI_DREAMING_FREE_DAILY_CAP?: string
  AI_DREAMING_FREE_MONTHLY_QUOTA?: string
  /** Dreaming Pro 日/月调用上限覆盖 */
  AI_DREAMING_PRO_DAILY_CAP?: string
  AI_DREAMING_PRO_MONTHLY_QUOTA?: string
  /** Extract Free 日/月调用上限覆盖 */
  AI_EXTRACT_FREE_DAILY_CAP?: string
  AI_EXTRACT_FREE_MONTHLY_QUOTA?: string
  /** Extract Pro 日/月调用上限覆盖 */
  AI_EXTRACT_PRO_DAILY_CAP?: string
  AI_EXTRACT_PRO_MONTHLY_QUOTA?: string
  /**
   * 聊天补全 Provider：deepinfra（默认）| deepseek（Gateway BYOK 回滚）| gateway-compat。
   * 未知值 → 503 ai_provider_unsupported。换厂商时加 adapter + 改此变量，业务 handler 不改。
   */
  AI_PROVIDER?: string
  /**
   * 路由模式（Batch 2）：single（缺省）| shadow | quota。
   * 生产保持缺省 single；shadow 只记决策仍走现行单 provider；quota 本批等同 shadow。
   * 未知值 → AiProviderError misconfigured。
   * 不写入 wrangler vars（缺省 = single）；本地经 worker/.dev.vars.local 覆盖（dev-env 合并生成），不要手改 .dev.vars。
   */
  AI_ROUTING_MODE?: string
  /**
   * AI Gateway Run token（deepseek 原生 adapter 必需）。
   * 写入 `cf-aig-authorization`；与 BYOK 别名 `yiveno-gateway-byok` 联用。
   * 生产 Secret；本地经 env sync → `.dev.vars`。
   * 亦见于 Cloudflare.Env（types:gen）；此处作语义说明与缺绑定兜底。
   */
  CF_AIG_RUN_TOKEN?: string
  /**
   * AI Gateway Authenticated Gateway 的 Run token（仅 `AI_PROVIDER=gateway-compat`）。
   * deepseek 原生路径改用 `CF_AIG_RUN_TOKEN`，不再读本键。
   */
  AI_GATEWAY_TOKEN?: string
  /**
   * DeepInfra API key（`AI_PROVIDER=deepinfra` 必需；生产 Worker secret）。
   */
  DEEPINFRA_API_KEY?: string
  /**
   * DeepSeek API key（可选；仅 `AI_PROVIDER=gateway-compat` 且模型前缀 deepseek/）。
   * deepseek 原生 adapter 经 Gateway BYOK，不读本键。
   */
  DEEPSEEK_API_KEY?: string
  /**
   * OpenAI API key（可选；仅 `AI_PROVIDER=gateway-compat` 且模型前缀 openai/ 时需要）。
   */
  OPENAI_API_KEY?: string
  /**
   * Google AI Studio API key（可选；仅 `AI_PROVIDER=gateway-compat` 且模型前缀 google-ai-studio/ 时需要）。
   */
  GOOGLE_AI_API_KEY?: string
  /**
   * Groq API key（可选；仅 `AI_PROVIDER=gateway-compat` 且模型前缀 groq/ 时需要）。
   * 不写入 wrangler 生产 vars；本地 `.dev.vars` / 可选 Secret 即可。
   */
  GROQ_API_KEY?: string
  /** 定时清理总开关；"false" 关闭。 */
  CLEANUP_SCHEDULED_ENABLED?: string
  /** 每个 owner 保留的 memory_sync_backups 条数。 */
  CLEANUP_MEMORY_SYNC_BACKUPS_KEEP?: string
  /** subscriptions / payment_records 软删保留天数。 */
  CLEANUP_SOFT_DELETE_RETENTION_DAYS?: string
  /** memory_items / asset / media 墓碑保留天数（默认 90 天）。 */
  CLEANUP_TOMBSTONE_RETENTION_DAYS?: string
  /**
   * 匿名 Auth 清理 dry-run：未设或非 `"false"` = 只记日志不删；
   * 显式 `"false"` 才撤 KV + Admin deleteUser。
   */
  ANON_CLEANUP_DRY_RUN?: string
  /** 匿名清理 cron 开关；`"false"` 关闭。 */
  ANON_CLEANUP_SCHEDULED_ENABLED?: string
  /** Dodo Payments API key；checkout / 对账；生产必配 */
  DODO_PAYMENTS_API_KEY?: string
  /** Dodo Standard Webhooks signing secret（whsec_…） */
  DODO_PAYMENTS_WEBHOOK_KEY?: string
  /** test_mode | live_mode；缺省按 test_mode */
  DODO_PAYMENTS_ENVIRONMENT?: string
  DODO_PRODUCT_ID_PRO_MONTHLY?: string
  DODO_PRODUCT_ID_PRO_ANNUAL?: string
  DODO_PRODUCT_ID_FOUNDING_MONTHLY?: string
  DODO_PRODUCT_ID_FOUNDING_ANNUAL?: string
  /** "true" 时开放 Founding 套餐 */
  BILLING_FOUNDING_ENABLED?: string
  /** 结构化反馈邮件收件人；须为 Routing 已验证 destination（默认 hi.yiveno@gmail.com） */
  FEEDBACK_TO_EMAIL?: string
  /** 订阅定时对账开关；"false" 关闭 */
  SUBSCRIPTION_RECONCILE_SCHEDULED_ENABLED?: string
  /**
   * 阿里云 DirectMail AccessKey（Pro 欢迎信 SingleSendMail）。
   * 未配则跳过欢迎信，不 5xx webhook。
   */
  ALIYUN_DM_ACCESS_KEY_ID?: string
  ALIYUN_DM_ACCESS_KEY_SECRET?: string
  /** 发信地址；默认 hello@yiveno.com（须在 DirectMail 控制台已创建） */
  ALIYUN_DM_ACCOUNT_NAME?: string
  /** 发件显示名；默认 Yiveno（≤15 字符） */
  ALIYUN_DM_FROM_ALIAS?: string
  /** 回信地址；默认 support@yiveno.com */
  ALIYUN_DM_REPLY_ADDRESS?: string
  /** RegionId；默认 cn-hangzhou */
  ALIYUN_DM_REGION_ID?: string
  /** API 端点；默认 https://dm.aliyuncs.com/ */
  ALIYUN_DM_ENDPOINT?: string
  /**
   * Cloudflare Turnstile secret；须与 Supabase CAPTCHA 配置同一值。
   * 缺失则发码拒绝（fail-closed）。
   */
  TURNSTILE_SECRET_KEY?: string
  /**
   * Workers AI binding（wrangler `[ai]`）。
   * 跑 `bun run types:gen` 后也会出现在 Cloudflare.Env；此处作兜底。
   */
  AI?: Ai
  /**
   * Cloudflare Email Sending（wrangler `[[send_email]]`）。
   * 卸载/结构化反馈邮件仍用此绑定；欢迎信已改 DirectMail。
   */
  EMAIL?: SendEmail
  /**
   * R2 媒体桶（wrangler `[[r2_buckets]]` · binding `MEDIA_BUCKET`）。
   * image-sync E0 绑定；E1 起用于对象校验与生命周期。
   */
  MEDIA_BUCKET?: R2Bucket
  /**
   * R2 S3 兼容 Access Key（预签名 PUT/GET）。
   * 生产 Worker secret；本地经 env sync → `.dev.vars`。
   */
  MEDIA_R2_ACCESS_KEY_ID?: string
  /**
   * R2 S3 兼容 Secret Key；与 `MEDIA_R2_ACCESS_KEY_ID` 成组。
   */
  MEDIA_R2_SECRET_ACCESS_KEY?: string
  /**
   * R2 桶名（与 wrangler `bucket_name` 一致；预签名 URL 路径用）。
   */
  MEDIA_R2_BUCKET_NAME?: string
  /**
   * Sync 写端点每分钟每 owner 限速阈值（默认 120 批/分钟/owner；KV 非强一致，目标削峰非精确计费）。
   */
  SYNC_WRITE_RATE_LIMIT_PER_MIN?: string
}

# 环境变量方案

## 目标

- 共享第三方配置复用，不在三个项目各自维护一份
- 开发环境与生产环境严格分离，禁止把 `localhost` 带进生产配置
- 下游运行时文件统一由脚本生成，不手改生成产物

## 源文件

**macOS development（默认）：** 闭集键**单一维护**在专属钥匙串 `yiveno.keychain-db`（见下节）。**禁止**再保留 `.env.development.local` / `.env.shared.local.migrated`（`env:check:dev` 失败）。

**production：** 仍用仓库根 `.env.production.local`（**永不**提交 git）+ Cloudflare Worker secrets。

**已退役：** `.env.shared.local`、`.env.development.local`（macOS dev）、`.env.shared.local.migrated`。

**禁止**手改生成产物：`worker/.dev.vars`、`.env.runtime/*`、`website/.env.development` / `website/.env.production`——下次 `env:sync` 会覆盖。

### macOS development · 单一 Keychain（`dev-secrets-keychain`）

**仅本地 development**；**production 仍用 profile 源 + Cloudflare secrets**，不与 dev Keychain 合并。

| 项           | 约定                                                                                                                                                                                                                                                                                                                                                          |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 闭集         | `scripts/env-manifest.mjs` · `DEV_KEYCHAIN_KEYS`（dev URL / 机密 / 非 wrangler 权威公开配置；**不含** `SUPABASE_ANON_KEY` / `VITE_SUPABASE_ANON_KEY` / `TURNSTILE_SITE_KEY` / `PUBLIC_TURNSTILE_SITE_KEY`——公开值唯一权威为 `worker/wrangler.toml`）                                                                                                          |
| 钥匙串文件   | `~/Library/Keychains/yiveno.keychain-db`（「钥匙串访问」左侧 **yiveno**）；`YIVENO_KEYCHAIN_PATH` 可覆盖                                                                                                                                                                                                                                                      |
| 口令策略     | 创建时空密码（随 macOS 用户会话解锁）                                                                                                                                                                                                                                                                                                                         |
| 条目命名     | service = `yiveno-dev.<KEY>` · account = 当前 macOS 用户名                                                                                                                                                                                                                                                                                                    |
| 注入         | `env:sync:dev`、`run-worker-dev`、`run-website-dev`、extension `build:watch` 前注入 **process.env**；**worker** sync 先写无闭集机密产物，再 **`materialize` 合并钥匙串 `WORKER_KEYS` 进 `.dev.vars`（0600）**；**publishable / sitekey** 由 sync 从 `wrangler.toml` 写入扩展/官网生成文件（不读钥匙串）；**website** 写入 `PUBLIC_*`（Astro 只认 `PUBLIC_*`） |
| 调参 overlay | 仅 `worker/.dev.vars.local`（`WORKER_OPTIONAL_KEYS` 调参；非全量闭集）                                                                                                                                                                                                                                                                                        |
| 禁用         | 非 macOS 或 `YIVENO_DEV_KEYCHAIN=0` → 回退 `.env.development.local` 明文源（CI 无钥匙串时）                                                                                                                                                                                                                                                                   |

```bash
bun run env:keychain:bootstrap                    # 创建 / 解锁 / 搜索列表
bun run env:keychain:migrate -- --purge-local     # 自遗留明文迁入并删 profile 源（只报键名）
bun run env:keychain:list
bun run env:keychain:set -- SUPABASE_URL          # stdin 写入
bun run env:keychain:collect-migrate              # 登录钥匙串副本 → 专属文件
bun run env:keychain:purge-public                 # dry-run：列将删的公开键名
bun run env:keychain:purge-public -- --apply      # 删除钥匙串中 publishable/sitekey 残留
```

缺键时启动脚本 / check 只报键名（**永不**打印值）。

### `.env.production.local`

生产 profile：Supabase prod URL + 正式 URL + 与生产一致的第三方机密（与 development 可同键不同值）。

- `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY`（**prod 项目**；URL 须匹配 wrangler `[env.production.vars]`）
- `SUPABASE_ANON_KEY` / `TURNSTILE_SITE_KEY`：**勿再维护**——唯一权威 `worker/wrangler.toml`；`env:sync` 派生到扩展/官网；文件中若残留须与 toml 一致
- `WEBSITE_URL`
- `VITE_WEBSITE_URL`
- `VITE_API_BASE_URL`
- `VITE_CLOUDFLARE_WORKER_URL`

默认应指向正式域名：

- `WEBSITE_URL=https://yiveno.com`
- `VITE_API_BASE_URL=https://api.yiveno.com`

## 生成文件

以下文件为运行时**纯输出**，不手改、不作为源回填：

- `.env.runtime/.env.development`
- `.env.runtime/.env.production`
- `worker/.dev.vars`（生成后权限 **0600**；**macOS dev**：`env sync` 写可选调参与公开键后 **同批 materialize 钥匙串 `WORKER_KEYS`**；`run-worker-dev` 启动前再合并一次；wrangler 退出后 sync 可还原无机密产物，**运行中改钥匙串须 sync + 重启 worker**）
- `website/.env.development` / `website/.env.production`（按 profile 拆分；勿再用遗留 `website/.env`）

本地 Worker 调参（配额 / `AI_ROUTING_MODE` 等）写 **`worker/.dev.vars.local`**（仅 `WORKER_OPTIONAL_KEYS`；`sync` **永不**写入该文件）。覆盖层出现 `WORKER_KEYS` 或未知键 → `env:check` 失败。

契约源与脚本：

- `scripts/env-manifest.mjs`（单一键表 / secret 组 / KEY_META）
- `scripts/dev-env.mjs`
- `scripts/check-env-contract.mjs`

## 权威与轮换

- **公开值单一来源：** `SUPABASE_ANON_KEY`（须 `sb_publishable_`）与 `TURNSTILE_SITE_KEY` 只写在 `worker/wrangler.toml`（顶层=dev / `[env.production.vars]`=prod）。`env:sync` 派生 `VITE_SUPABASE_ANON_KEY` / `PUBLIC_SUPABASE_ANON_KEY` / `PUBLIC_TURNSTILE_SITE_KEY`。**禁止**钥匙串与手工多份同步；残留用 `env:keychain:purge-public`。
- **Supabase URL / service_role：** development（macOS）→ Keychain 的 `SUPABASE_URL` 对齐 wrangler **顶层 `[vars]`**；production → `.env.production.local` 的 URL 对齐 **`[env.production.vars]`**。两 profile 的 `SUPABASE_URL` **必须不同**。`service_role` 只进 Worker secret / 本地源，**永不**进 `wrangler.toml`。
- **Dodo 环境：** 生产以 wrangler **`[env.production.vars].DODO_PAYMENTS_ENVIRONMENT`** 为权威。切 `live_mode` 须同步改 wrangler 环境、Worker secrets 与本地源；`dev-env` 校验 `DODO_PAYMENTS_API_KEY` 前缀（`test_mode`→`dodo_test_`，`live_mode`→`dodo_live_`）与 webhook `whsec_` 前缀。
- **Turnstile：** Secret = `TURNSTILE_SECRET_KEY`（profile / Worker secret；与 Supabase Attack Protection **同一 secret**）。公开 sitekey = wrangler `TURNSTILE_SITE_KEY` → website `PUBLIC_TURNSTILE_SITE_KEY`；不得带首尾引号、不得等于 secret。

## 命令

```bash
bun run env:sync:dev
bun run env:sync:prod
bun run env:check:dev
bun run env:check:prod
bun run env:contract:check
bun run env:docs:sync
bun run env:keychain:list
bun run env:keychain:migrate
```

含义：

- `env:keychain:*`：仅 development · macOS（见上节）；列表/迁移/补录**只输出键名**
- `env:migrate:single-layer`：一次性把遗留 `.env.shared.local` 合并进 profile 源并归档（只报键名）
- `env:sync:*`：把 profile 源文件生成到各子项目运行时文件（不读 `.dev.vars` 回填、不覆盖 profile 源）
- `env:check:*`：**只读**校验——不写生成文件、不删遗留 `website/.env`；按 target 渲染期望内容与磁盘比对（stale → 失败，提示先 `env:sync`）；无本地源文件（Pages）则跳过 stale。另校验缺字段、`localhost` 混进错误环境、公开键角色门、Supabase wrangler 权威、Dodo 前缀/成组等。遗留 `website/.env` 若为本工具生成头 → 报 ERR（须 `env:sync` 删除）；非生成 → ERR（须手工迁键后删除）
- `env:contract:check`：manifest 自洽、wrangler 双集、Worker 声明键、文档标记表、`.env.example` 键覆盖
- `env:docs:sync`：按 `KEY_META` 写回下方标记表
- **公开键角色门（development / production 均生效）：** `SUPABASE_ANON_KEY` / `VITE_SUPABASE_ANON_KEY` / `PUBLIC_SUPABASE_ANON_KEY` **必须** `sb_publishable_` 前缀（JWT anon / `sb_secret_` → ERR；只报键名，**永不打印值**）。sitekey 首尾引号 → ERR。`target=worker|all` 且存在 `SUPABASE_SERVICE_ROLE_KEY` 时须为 service_role，且不得与 anon 相等。`PUBLIC_TURNSTILE_SITE_KEY` 与 `TURNSTILE_SECRET_KEY` 相等 → 失败。
- **target 必需集：** `extension` → `SUPABASE_URL` + `SUPABASE_ANON_KEY`；`website` → 另加 `PUBLIC_TURNSTILE_SITE_KEY`；`worker` / `all` → 另加 `SUPABASE_SERVICE_ROLE_KEY`（extension `build:prod` 不连带要求 service role / Dodo）
- **production 额外硬门：** 合并后的 `PUBLIC_SUPABASE_URL`、`PUBLIC_SUPABASE_ANON_KEY`、`PUBLIC_TURNSTILE_SITE_KEY` 任一为空即失败（anon/sitekey 来自 wrangler toml 派生）。`website` 的 `build:prod` 会先跑该 check；只报变量名与 `(set)/(missing)`。
- **process.env 覆盖可见性：** check（及 sync 非 quiet）会列出被 `process.env` 覆盖的**键名**（不列值）；development 的 Supabase 三键**禁止**被 process.env 覆盖；anon/sitekey 最终仍以 wrangler 为准
- **Pages Git 构建：** sync 从仓内 `worker/wrangler.toml` 派生 publishable / sitekey；`SUPABASE_URL` 等仍可由构建环境变量注入。`build:prod --target=website|extension` 只要求本 target 必需键。调用一律 `bun --no-env-file`

## 键表（由 manifest 生成）

<!-- env-manifest:start -->

| Key                                        | Category | Targets                                           | Authority                                                                                                                                             |
| ------------------------------------------ | -------- | ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AI_CLUE_DAILY_LIMIT`                      | config   | worker/.dev.vars.local → worker/.dev.vars         | 本地 worker/.dev.vars.local 覆盖；生成产物 .dev.vars                                                                                                  |
| `AI_DREAMING_FREE_DAILY_CAP`               | config   | worker/.dev.vars.local → worker/.dev.vars         | 本地 worker/.dev.vars.local 覆盖；生成产物 .dev.vars                                                                                                  |
| `AI_DREAMING_FREE_MONTHLY_QUOTA`           | config   | worker/.dev.vars.local → worker/.dev.vars         | 本地 worker/.dev.vars.local 覆盖；生成产物 .dev.vars                                                                                                  |
| `AI_DREAMING_PRO_DAILY_CAP`                | config   | worker/.dev.vars.local → worker/.dev.vars         | 本地 worker/.dev.vars.local 覆盖；生成产物 .dev.vars                                                                                                  |
| `AI_DREAMING_PRO_MONTHLY_QUOTA`            | config   | worker/.dev.vars.local → worker/.dev.vars         | 本地 worker/.dev.vars.local 覆盖；生成产物 .dev.vars                                                                                                  |
| `AI_EMBED_ANONYMOUS_LIFETIME_LIMIT`        | config   | worker/.dev.vars.local → worker/.dev.vars         | 本地 worker/.dev.vars.local 覆盖；生成产物 .dev.vars                                                                                                  |
| `AI_EMBED_DAILY_LIMIT`                     | config   | worker/.dev.vars.local → worker/.dev.vars         | 本地 worker/.dev.vars.local 覆盖；生成产物 .dev.vars                                                                                                  |
| `AI_EMBED_FREE_DAILY_LIMIT`                | config   | worker/.dev.vars.local → worker/.dev.vars         | 本地 worker/.dev.vars.local 覆盖；生成产物 .dev.vars                                                                                                  |
| `AI_ENRICHMENT_DAILY_LIMIT`                | config   | worker/.dev.vars.local → worker/.dev.vars         | 本地 worker/.dev.vars.local 覆盖；生成产物 .dev.vars                                                                                                  |
| `AI_ENRICHMENT_PROXY_ENABLED`              | config   | worker/.dev.vars.local → worker/.dev.vars         | 本地 worker/.dev.vars.local 覆盖；生成产物 .dev.vars                                                                                                  |
| `AI_EXTRACT_FREE_DAILY_CAP`                | config   | worker/.dev.vars.local → worker/.dev.vars         | 本地 worker/.dev.vars.local 覆盖；生成产物 .dev.vars                                                                                                  |
| `AI_EXTRACT_FREE_MONTHLY_QUOTA`            | config   | worker/.dev.vars.local → worker/.dev.vars         | 本地 worker/.dev.vars.local 覆盖；生成产物 .dev.vars                                                                                                  |
| `AI_EXTRACT_PRO_DAILY_CAP`                 | config   | worker/.dev.vars.local → worker/.dev.vars         | 本地 worker/.dev.vars.local 覆盖；生成产物 .dev.vars                                                                                                  |
| `AI_EXTRACT_PRO_MONTHLY_QUOTA`             | config   | worker/.dev.vars.local → worker/.dev.vars         | 本地 worker/.dev.vars.local 覆盖；生成产物 .dev.vars                                                                                                  |
| `AI_GATEWAY_TOKEN`                         | secret   | worker optional / production secret               | 可选；仅 AI_PROVIDER=gateway-compat 时可能需要                                                                                                        |
| `AI_GS_CLUE_SAMPLES_DAILY_LIMIT`           | config   | worker/.dev.vars.local → worker/.dev.vars         | 本地 worker/.dev.vars.local 覆盖；生成产物 .dev.vars                                                                                                  |
| `AI_GS_CLUE_SAMPLES_PROXY_ENABLED`         | config   | worker/.dev.vars.local → worker/.dev.vars         | 本地 worker/.dev.vars.local 覆盖；生成产物 .dev.vars                                                                                                  |
| `AI_HOSTED_ANONYMOUS_LIFETIME_QUOTA`       | config   | worker/.dev.vars.local → worker/.dev.vars         | 本地 worker/.dev.vars.local 覆盖；生成产物 .dev.vars                                                                                                  |
| `AI_HOSTED_DAILY_CAP`                      | config   | worker/.dev.vars.local → worker/.dev.vars         | 本地 worker/.dev.vars.local 覆盖；生成产物 .dev.vars                                                                                                  |
| `AI_HOSTED_FREE_DAILY_CAP`                 | config   | worker/.dev.vars.local → worker/.dev.vars         | 本地 worker/.dev.vars.local 覆盖；生成产物 .dev.vars                                                                                                  |
| `AI_HOSTED_FREE_MONTHLY_QUOTA`             | config   | worker/.dev.vars.local → worker/.dev.vars         | 本地 worker/.dev.vars.local 覆盖；生成产物 .dev.vars                                                                                                  |
| `AI_HOSTED_MODEL_ENRICHMENT`               | config   | worker/.dev.vars.local → worker/.dev.vars         | 本地 worker/.dev.vars.local 覆盖；生成产物 .dev.vars                                                                                                  |
| `AI_HOSTED_MODEL_EXTRACT`                  | config   | worker/.dev.vars.local → worker/.dev.vars         | 本地 worker/.dev.vars.local 覆盖；生成产物 .dev.vars                                                                                                  |
| `AI_HOSTED_MODEL_GS_SAMPLES`               | config   | worker/.dev.vars.local → worker/.dev.vars         | 本地 worker/.dev.vars.local 覆盖；生成产物 .dev.vars                                                                                                  |
| `AI_HOSTED_MODEL_NLG`                      | config   | worker/.dev.vars.local → worker/.dev.vars         | 本地 worker/.dev.vars.local 覆盖；生成产物 .dev.vars                                                                                                  |
| `AI_HOSTED_MODEL_NLU`                      | config   | worker/.dev.vars.local → worker/.dev.vars         | 本地 worker/.dev.vars.local 覆盖；生成产物 .dev.vars                                                                                                  |
| `AI_HOSTED_QUOTA_EXEMPT_USER_IDS`          | config   | profile → worker                                  | 本地源文件 → 生成文件                                                                                                                                 |
| `AI_ROUTING_MODE`                          | config   | worker/.dev.vars.local（可选）                    | 本地覆盖层；勿手改生成的 .dev.vars                                                                                                                    |
| `ALIYUN_DM_ACCESS_KEY_ID`                  | secret   | profile → worker                                  | 本地源文件 → 生成 / Worker secrets（永不入库）                                                                                                        |
| `ALIYUN_DM_ACCESS_KEY_SECRET`              | secret   | profile → worker                                  | 本地源文件 → 生成 / Worker secrets（永不入库）                                                                                                        |
| `ALIYUN_DM_ACCOUNT_NAME`                   | config   | profile → worker                                  | 本地源文件 → 生成文件                                                                                                                                 |
| `ALIYUN_DM_ENDPOINT`                       | config   | profile → worker                                  | 本地源文件 → 生成文件                                                                                                                                 |
| `ALIYUN_DM_FROM_ALIAS`                     | config   | profile → worker                                  | 本地源文件 → 生成文件                                                                                                                                 |
| `ALIYUN_DM_REGION_ID`                      | config   | profile → worker                                  | 本地源文件 → 生成文件                                                                                                                                 |
| `ALIYUN_DM_REPLY_ADDRESS`                  | config   | profile → worker                                  | 本地源文件 → 生成文件                                                                                                                                 |
| `BILLING_FOUNDING_ENABLED`                 | config   | profile → worker                                  | 本地源文件 → 生成文件                                                                                                                                 |
| `CF_AIG_RUN_TOKEN`                         | secret   | profile → worker                                  | Worker 必需；AI Gateway Run token（cf-aig-authorization）；deepseek 原生 BYOK 路径                                                                    |
| `CLOUDFLARE_AI_GATEWAY_TOKEN`              | secret   | profile optional（运维 / AI Gateway API）         | 本地钥匙串；Cloudflare API Token（AI Gateway 日志读写/删除等运维）；不进 Worker secrets、不进运行时注入                                               |
| `CLOUDFLARE_API_TOKEN`                     | secret   | profile optional（eval / Workers AI）             | 本地源文件；Workers AI Read；eval harness 用，不进生产 Worker secrets                                                                                 |
| `DEEPINFRA_API_KEY`                        | secret   | profile → worker                                  | DeepInfra OpenAI 兼容 API（`AI_PROVIDER=deepinfra` 默认托管 chat）；eval batch0 C 臂同源；生产 Worker secret；dev 钥匙串 yiveno-dev.DEEPINFRA_API_KEY |
| `DEEPSEEK_API_KEY`                         | secret   | profile optional（eval / gateway-compat）         | 原生 deepseek 已改 Gateway BYOK，Worker 主路径不读；留作 extension eval / gateway-compat；生产存量待验收后删                                          |
| `DODO_PAYMENTS_API_KEY`                    | secret   | profile → worker                                  | 本地源文件 → 生成 / Worker secrets（永不入库）                                                                                                        |
| `DODO_PAYMENTS_ENVIRONMENT`                | config   | profile → worker；wrangler production.vars        | 生产以 wrangler [env.production.vars] 为权威；dev-env 校验 API key 前缀                                                                               |
| `DODO_PAYMENTS_WEBHOOK_KEY`                | secret   | profile → worker                                  | 本地源文件 → 生成 / Worker secrets（永不入库）                                                                                                        |
| `DODO_PRODUCT_ID_FOUNDING_ANNUAL`          | secret   | profile → worker                                  | 本地源文件 → 生成 / Worker secrets（永不入库）                                                                                                        |
| `DODO_PRODUCT_ID_FOUNDING_MONTHLY`         | secret   | profile → worker                                  | 本地源文件 → 生成 / Worker secrets（永不入库）                                                                                                        |
| `DODO_PRODUCT_ID_PRO_ANNUAL`               | secret   | profile → worker                                  | 本地源文件 → 生成 / Worker secrets（永不入库）                                                                                                        |
| `DODO_PRODUCT_ID_PRO_MONTHLY`              | secret   | profile → worker                                  | 本地源文件 → 生成 / Worker secrets（永不入库）                                                                                                        |
| `EVAL_MINT_TOKEN`                          | secret   | profile optional → worker                         | 可选；Actions 评测 mint；缺失时 mint 端点 503                                                                                                         |
| `GOOGLE_AI_API_KEY`                        | secret   | profile → worker                                  | 本地源文件 → 生成 / Worker secrets（永不入库）                                                                                                        |
| `GROQ_API_KEY`                             | secret   | profile → worker                                  | 本地源文件 → 生成 / Worker secrets（永不入库）                                                                                                        |
| `MEDIA_R2_ACCESS_KEY_ID`                   | secret   | profile → worker production secret                | R2 S3 兼容 Access Key ID（32 字符；R2 API tokens）；勿填 Cloudflare API Token；Worker presign 门禁 media_r2_credentials_invalid                       |
| `MEDIA_R2_BUCKET_NAME`                     | config   | wrangler [vars] / [env.production.vars]           | R2 桶名；与 [[r2_buckets]] bucket_name 一致；dev=yiveno-media-dev / prod=yiveno-media-prod                                                            |
| `MEDIA_R2_SECRET_ACCESS_KEY`               | secret   | profile → worker production secret                | R2 S3 兼容 Secret Access Key（64 字符）；与 MEDIA_R2_ACCESS_KEY_ID 成组；永不进扩展与官网                                                             |
| `OPENAI_API_KEY`                           | secret   | profile → worker                                  | 本地源文件 → 生成 / Worker secrets（永不入库）                                                                                                        |
| `PUBLIC_API_BASE_URL`                      | public   | website                                           | 本地源文件 → 生成文件                                                                                                                                 |
| `PUBLIC_SUPABASE_ANON_KEY`                 | public   | wrangler SUPABASE_ANON_KEY → website              | 由 wrangler.toml SUPABASE_ANON_KEY 派生；禁止钥匙串                                                                                                   |
| `PUBLIC_SUPABASE_URL`                      | public   | website                                           | 本地源文件 → 生成文件                                                                                                                                 |
| `PUBLIC_TURNSTILE_SITE_KEY`                | public   | wrangler TURNSTILE_SITE_KEY → website             | 由 wrangler.toml TURNSTILE_SITE_KEY 派生；禁止钥匙串 / 禁止手工多份同步                                                                               |
| `PUBLIC_WEBSITE_URL`                       | public   | website                                           | 本地源文件 → 生成文件                                                                                                                                 |
| `SUBSCRIPTION_RECONCILE_SCHEDULED_ENABLED` | config   | worker/.dev.vars.local → worker/.dev.vars         | 本地 worker/.dev.vars.local 覆盖；生成产物 .dev.vars                                                                                                  |
| `SUPABASE_ANON_KEY`                        | public   | wrangler → extension/worker/website               | 唯一权威 worker/wrangler.toml（顶层=dev / [env.production.vars]=prod）；须 sb_publishable_ 前缀；官网/扩展由 sync 派生；禁止钥匙串                    |
| `SUPABASE_SERVICE_ROLE_KEY`                | secret   | profile → worker                                  | profile 专属：development→dev、production→prod（Worker secret / 本地 profile）；禁止进扩展与官网；禁止 shared 回落                                    |
| `SUPABASE_URL`                             | public   | profile → extension/worker/website                | profile 专属：development→dev 项目、production→prod 项目；Worker 顶层 [vars]=dev、[env.production.vars]=prod；禁止 shared 回落                        |
| `SYNC_WRITE_RATE_LIMIT_PER_MIN`            | config   | worker/.dev.vars.local → worker/.dev.vars         | 本地 worker/.dev.vars.local 覆盖；生成产物 .dev.vars                                                                                                  |
| `TURNSTILE_SECRET_KEY`                     | secret   | profile → worker                                  | Worker 必需 secret；与 Supabase Attack Protection 使用同一 secret                                                                                     |
| `TURNSTILE_SITE_KEY`                       | public   | wrangler → website（→ PUBLIC_TURNSTILE_SITE_KEY） | 唯一权威 worker/wrangler.toml vars；禁止钥匙串；不得带首尾引号                                                                                        |
| `VITE_API_BASE_URL`                        | public   | extension runtime                                 | 本地源文件 → 生成文件                                                                                                                                 |
| `VITE_CLOUDFLARE_WORKER_URL`               | public   | extension runtime                                 | 本地源文件 → 生成文件                                                                                                                                 |
| `VITE_RUNTIME_ENV`                         | public   | extension runtime                                 | 本地源文件 → 生成文件                                                                                                                                 |
| `VITE_SUPABASE_ANON_KEY`                   | public   | wrangler SUPABASE_ANON_KEY → extension            | 由 wrangler.toml SUPABASE_ANON_KEY 派生；禁止钥匙串                                                                                                   |
| `VITE_SUPABASE_URL`                        | public   | extension runtime                                 | 本地源文件 → 生成文件                                                                                                                                 |
| `VITE_WEBSITE_URL`                         | public   | extension runtime                                 | 本地源文件 → 生成文件                                                                                                                                 |
| `WEBSITE_URL`                              | public   | profile → worker                                  | 本地源文件 → 生成文件                                                                                                                                 |

<!-- env-manifest:end -->

## 子项目读取方式

- `extension`
  - 从 `.env.runtime/.env.development` 或 `.env.runtime/.env.production` 读取
  - `vite.config.ts` 已指向根目录 `.env.runtime`
- `worker`
  - 本地开发读取 `worker/.dev.vars`
  - Cloudflare 线上环境变量在 Worker Dashboard / Wrangler 环境中维护
  - **本地 `wrangler dev` / Workers AI（embed）：** `worker/wrangler.toml` `[ai] remote = true`；三进程默认走 **非 `--local`**（`mprocs.yaml` → `bun run --cwd worker dev`；`watch:stream` → `bun run dev:worker`）。Workers AI **无本地模拟**；`bun run --cwd worker dev:local`（`--local`）会禁用全部 remote binding，`env.AI.run` 抛 `Binding AI needs to be run remotely`，`POST /api/ai/embed` → 502 `embed_failed`/`ai_run_failed`。仅离线/无 CF 登录排障用 `dev:local`（此时 embed 不可用；Hosted complete 默认走 DeepInfra，回滚 `AI_PROVIDER=deepseek` 仍可通）。须本机已 `wrangler login`。钥匙串/profile 中的 `CLOUDFLARE_API_TOKEN`（eval · Workers AI Read）**不得**传给 `wrangler dev`：`scripts/run-worker-dev.mjs` 启动前会剥掉该变量，避免盖掉 OAuth 导致 remote proxy `edge-preview`「No access」。
  - **生产 `[env.production]`：** `workers_dev = false`。`EVAL_MINT_USER_EMAIL` 写入 vars（评测 mint 固定邮箱）
  - **`bun run deploy`（`worker/package.json`）：** 先跑 `scripts/check-prod-secrets.mjs`（`wrangler secret list --env production`，只对账名称）再 `wrangler deploy --env production`。核心必需：`SUPABASE_SERVICE_ROLE_KEY` / `DEEPINFRA_API_KEY` / `CF_AIG_RUN_TOKEN`（回滚 DeepSeek Gateway）/ `TURNSTILE_SECRET_KEY`。Dodo 组部分存在 → 失败；全缺 → WARN（若 `[env.production.vars]` 中 `DODO_PAYMENTS_ENVIRONMENT=live_mode` 则全缺也失败）。`EVAL_MINT_TOKEN` 缺失 → WARN（评测 schedule 需要）。自建 OAuth / `JWT_SECRET` **已退役**
  - **AI Gateway（非 Secret，写在 `worker/wrangler.toml` `[vars]`）**
    - `AI_PROVIDER`（可选）：聊天补全实现，默认 `deepinfra`；回滚 `deepseek`（Gateway BYOK）；eval 探针 `gateway-compat`；换厂商时加 Worker adapter + 改此变量
    - `AI_ROUTING_MODE`（可选 · Batch 3）：`single`（缺省 · kill switch）| `shadow` | `quota`。生产保持缺省 `single`（行为与现行一致；不触账本、不查注册表）。`shadow` 只记候选决策仍走现行单 provider。`quota` 按注册表顺序真实切换候选（隐私门 / reserve / failover）；账本不可用或无合格候选时安全回落 DeepSeek 单路。**生产未启用 quota**；gemini/groq 仍未合格。未知值 → misconfigured
    - Durable Object 绑定 `AI_QUOTA_LEDGER`（类 `AiQuotaLedger`，migration tag `v1-ai-quota-ledger`）：上游候选额度账本；须随下次 `wrangler deploy` 生效。未绑定 / stub 失败时客户端 no-op（`available=false`），quota 模式跳过 reserve 不挡请求。`single` 模式不调用账本
    - `AI_HOSTED_MODEL`：全局默认 chat 模型（现网 `deepseek-ai/DeepSeek-V4.1-Flash-1214`；回滚 deepseek 时改回 `deepseek-flash`）
    - **任务级模型覆盖（可选 · Phase 1 插座；未设 = 全任务同 `AI_HOSTED_MODEL`，勿当已分模上线）**
      - `AI_HOSTED_MODEL_NLU`：仅 `taskKind=nlu`
      - `AI_HOSTED_MODEL_NLG`：`framing_nlg` / `follow_up_nlg` / `narrow_polish`
      - `AI_HOSTED_MODEL_ENRICHMENT` / `AI_HOSTED_MODEL_GS_SAMPLES`：对应任务（若走可配置层）
      - `AI_HOSTED_MODEL_DREAMING` / `AI_HOSTED_MODEL_EXTRACT`：夜间命题 / 打开页内容提炼（可选覆盖）
      - 请求体可带 `taskKind`（闭集；缺省 `nlu`）；**禁止**客户端传任意 `model` 名
      - **maxTokens 服务端按 task 钳制**（nlu/enrichment/gs 400；framing/follow_up 256；narrow_polish 128；dreaming 3000；extract 800）；客户端可传更小。方案见 `docs/architecture/2026-10-任务级模型路由方案.md`
      - **内容提炼独立配额**（KV 前缀 `extract_ai:`，与 `dreaming_ai:` 分桶）：`POST /api/ai/extract/complete`；可选覆盖 `AI_EXTRACT_FREE_DAILY_CAP` / `AI_EXTRACT_FREE_MONTHLY_QUOTA` / `AI_EXTRACT_PRO_DAILY_CAP` / `AI_EXTRACT_PRO_MONTHLY_QUOTA`（默认 Free 5/天·20/月，Pro 30/天·300/月）
      - **偏好自由文本解析**（计 1 次 hosted 配额，非独立桶）：`POST /api/ai/preference/parse`；双栈 Bearer；返回 Zod 门禁后的 proposal
      - **偏好正文改写**（计 1 次 hosted 配额，非独立桶）：`POST /api/ai/preference/optimize`；双栈 Bearer；只压缩理顺、保留事实；失败（provider/schema/配额门前）不扣配额
    - `AI_GATEWAY_ACCOUNT_ID`：Cloudflare Account ID
    - `AI_GATEWAY_ID`：Gateway 名称（当前 `yiveno`）；Dashboard 需先创建同名 Gateway
    - **默认 hosted chat**：`AI_PROVIDER=deepinfra`，Secret `DEEPINFRA_API_KEY` → 直连 `api.deepinfra.com` OpenAI 兼容接口；思考链关：`reasoning_effort=none`（只读 `content`）
    - **回滚 `AI_PROVIDER=deepseek`**：二者 Gateway 变量都非空时经 `gateway.ai.cloudflare.com` BYOK 转发；adapter **要求** Gateway（缺 account/id → misconfigured）
    - Secret（deepseek 路径）：`CF_AIG_RUN_TOKEN`（头 `cf-aig-authorization`）+ `cf-aig-byok-alias: yiveno-gateway-byok`；**不含** `Authorization`，Worker **不读** `DEEPSEEK_API_KEY`
    - Gateway 非 2xx / 网络失败诚实报错，**不**回退直连
    - `DEEPSEEK_API_KEY` 仅留作 extension eval / `AI_PROVIDER=gateway-compat` deepseek/ 前缀；生产存量 secret 验收后另删
    - Handler 经 `resolveAiChatCompleter(env)` 走路由层；`resolveAiChatProvider(env)` 仍解析现行单 provider。业务不直连 DeepSeek 客户端
    - Capture enrichment：`POST /api/ai/enrichment/complete`；轻量命题标题 `POST /api/ai/enrichment/title`（同 enrichment 用户+IP 日配额池）；可选 `AI_ENRICHMENT_PROXY_ENABLED=false` 关闭；`AI_ENRICHMENT_DAILY_LIMIT`（默认 80）
    - Getting Started 示意 clue：`POST /api/ai/gs-clue-samples/complete`；可选 `AI_GS_CLUE_SAMPLES_PROXY_ENABLED=false` 关闭；`AI_GS_CLUE_SAMPLES_DAILY_LIMIT`（默认 40，按 IP）
- `website`
  - 本地读取 `website/.env.development`（由 `env:sync:dev` 生成；production 同步写 `website/.env.production`，互不覆盖）
  - **Cloudflare Pages（`yiveno-website` · Git 连 `main`）**
    - 根目录留空（monorepo 根，才能读到 `bun.lock`）；勿再设 `website` 为 root（会触发 `npm install` → `workspace:*` 失败）
    - Build command：`bun install --frozen-lockfile && bun run --cwd website build:prod`
    - Build output：`website/dist`
    - Env：`SKIP_DEPENDENCY_INSTALL=true`、`BUN_VERSION=1.4.0`；Production：`SUPABASE_URL`（prod 项目）；`SUPABASE_ANON_KEY` / `PUBLIC_TURNSTILE_SITE_KEY` 由 `build:prod` → `env:sync` 从仓内 `worker/wrangler.toml` 派生（Pages 后台可不再维护这两项公开值）。`TURNSTILE_SECRET_KEY` 在 Worker secrets + Supabase Attack Protection，非 Pages。可选 `PUBLIC_API_BASE_URL` / `PUBLIC_WEBSITE_URL`
    - Path includes：`website/*`、`packages/*`（design-tokens）
    - 本机直推仍可用：`bun run deploy:web`
    - **软性 geo 域名跳转（与 UI 语言无关）**
      - 代码：`website/functions/_middleware.ts` + `website/src/geo/resolve-geo-domain-redirect.ts`
      - 规则：CF `request.cf.country === CN` → `https://yiveno.cn`（同 path/query）；其它有国家码 → `https://yiveno.com`；港台澳走 `.com`
      - 软性：Cookie / `?geo_domain=com|cn|stay`（Cookie 名 `yiveno_geo_domain`）；爬虫 UA 与 `*.pages.dev` / localhost 不跳
      - **开关 `GEO_CN_MARKET_LIVE`**（Pages 环境变量 / `website/wrangler.toml` `[vars]`）：**已启用 `true`（2026-10-26）**。`CN` → `yiveno.cn`；其它有 CF 国家码 → `yiveno.com`；港台澳走 `.com`；Cookie / `?geo_domain=com|cn|stay` 可软性覆盖。临时关闭：改 `false` 后 `bun run deploy:web`
      - **运维现状（2026-10-26）：** `yiveno.cn` Zone 已在 CF；Pages `yiveno-website` Custom domains 含 **`yiveno.com` / `www.yiveno.com` / `yiveno.cn` / `www.yiveno.cn`**（均 active）。DNS 可用 CNAME→`yiveno-website.pages.dev`（推荐）或 CNAME→`yiveno.com`（当前亦可；均须橙云 Proxied）

## 维护规则

- 第三方机密与 Worker secret：**development** 写 `.env.development.local`；生产对拍写 `.env.production.local`（同键可不同值）
- 内部地址、环境切换项放对应 profile 文件
- Cloudflare Worker 线上变量必须与本地源文件保持同名、同语义
- 修改环境变量后先执行：

```bash
bun run env:sync:dev
bun run env:check:dev
```

- 生产发布前必须执行：

```bash
bun run env:sync:prod
bun run env:check:prod
```

## 当前 Dodo 规则

- **结账价权威在 Dodo Product**；Yiveno 只维护 plan id → Product ID 与展示锚点（`worker/src/services/billing/plans.ts`）。标准展示价 **$7.99/月 · $59.99/年**。详见 `docs/pricing.md`。
- **权益投影**在 Supabase `subscriptions`（非第二账本）；对账与门禁见产品文档 **§A.3.2**（TTL 24h / grace 48h；Dodo 非 `active` 立刻降级；`on_hold` 非 Pro）。
- 扩展升级入口：官网 `/pricing`；管理入口：扩展 Settings → 账户 → Dodo Customer Portal。扩展**不**嵌 checkout SDK。官网 `/account` 已下线（重定向）。
- 官网：`POST /api/billing/checkout-session` `{ plan }` → Dodo hosted `checkout_url`（Worker 写入 `metadata.yiveno_user_id`）。
- **账单门户：** `POST /api/billing/portal-session` 双栈（扩展 `ydt_` device / 官网 supabase JWT）；正式 Pro + Dodo customer；`return_url` → `/pricing?billing=portal_return` 轻提示。主路径扩展 Settings；无扩展兜底：`/login?intent=portal` 一次性登录 → 兑 portalUrl → local signOut → 跳 Dodo Portal。官网 `/logout` 与 `/auth/extension-session-probe` **已删**。
- **认证主路径（ADR-028 / ADR-029 · 取代旧 `extension-session` 单活跃租约）：** 官网 Supabase Auth（Email OTP / Google / Microsoft）→ 接通时 Worker `POST /api/auth/device-register`（`mode=website_connect`）签发 **device token** → 交接写入扩展（`YIVENO_AUTH_DEVICE_HANDOFF`）。多设备可并存（软上限 20）；**无** 409 / 挤掉弹窗 / `ext_auth_session` 租约。旧 `POST /api/auth/extension-session` → **410**。扩展→官网反铸（`website-session` / `/auth/from-extension`）**批 B 已删**。统一绑定 OTP：`bind-code` / `bind-verify` → promote（同 userId）或 claim（新 device token）。Devices：扩展 Settings 账户区（device Bearer）。匿名试用 + 超期清理见 ADR-028。详释：`docs/AUTH_GUIDE.md` · `docs/device-token-design.md` · 产品文档 §登录态对齐。
- **同浏览器 UI 桥（ADR-019 子集）：** 官网 `chrome.runtime.connect(extensionId, { name: 'yiveno-ui-bridge' })` ↔ SW `onConnectExternal`；**仅**握手 + Turnstile 试用令牌（`website_turnstile_token`）；**禁止** Port 传 access/refresh。常驻登录态镜像 / Connect ack 已拆除。登录接通主路径：扩展开 `/login?connect_extension=1` → 官网 `device-register` + `YIVENO_AUTH_DEVICE_HANDOFF`。
- **卸载 / 退登：** 扩展安装即 `setUninstallURL` → `/auth/extension-uninstalled`；登录态可带作废票 `?token=` → `POST /api/auth/extension-uninstall-revoke`；主动退出 `device-revoke-self`（或消费本地作废票）。落地页可选反馈 `POST /api/website/uninstall-feedback`（KV 底账成功即 200；邮件 `waitUntil` 尽力；From=`feedback@yiveno.com`）。欢迎信仍用 From=`hello@`（DirectMail API）。见产品文档 §账户与同步「用户触点三轨」。
- Webhook：`POST /api/webhooks/dodo`，校验 Standard Webhooks（`DODO_PAYMENTS_WEBHOOK_KEY`）。产品欢迎信走 **阿里云 DirectMail**（`ALIYUN_DM_ACCESS_KEY_*`；发件 `hello@yiveno.com`）。未配 AK / 发信失败只打日志，不 5xx。
- 对账：`DODO_PAYMENTS_API_KEY` → `GET /subscriptions/{id}`；未配时门禁退化为投影+硬门槛（生产必须配齐）。
- 对外档位：Free + **仅 Pro**（Power User / Team / `premium` 预留不售）
- 云同步须有效 Pro（服务端门禁，不只看扩展本地 snapshot）
- **禁止**生产手工授 Pro；开发假数据须 `test-` 前缀（门禁会拒绝）或短 `period_end`

### Dodo 上线检查清单

1. [ ] Dodo 已建 Pro Monthly / Annual 订阅商品（test 与 live 各一套 `pdt_…`，不可混用）
2. [ ] Webhook → `https://api.yiveno.com/api/webhooks/dodo`；`.env.*.local` 已设 `DODO_PAYMENTS_API_KEY`、`DODO_PAYMENTS_WEBHOOK_KEY`、`DODO_PAYMENTS_ENVIRONMENT`、Product ID
3. [ ] `bun run env:sync:prod && bun run env:check:prod`；Worker Secrets 含 API key / webhook secret / Product ID
4. [ ] 测试购买：webhook 写库（`verified`）→ 回扩展 Settings / 官网账户页自动对账 → `isPro` → 同步可用
5. [ ] Dodo `cancelled`（立即）/ `on_hold` / 全额退当前周期 → Refresh 或 Cron 后立刻收回；库内 `test-` 行不得为 Pro
6. [ ] （上线前）欢迎信：`.env.production.local` + 生产 Worker Secrets 配齐 `ALIYUN_DM_ACCESS_KEY_ID` / `ALIYUN_DM_ACCESS_KEY_SECRET`；DirectMail 控制台 `hello@yiveno.com` 可 API 发信；手测开通 Pro 收信
7. [ ] （可选 · 卸载反馈）Workers Paid + Email Sending enable `yiveno.com`；手测卸载反馈进 `feedback@`→Gmail（失败不得 5xx）；生产须 `bun run deploy:worker` 后 `POST /api/website/uninstall-feedback` 非 404

## GitHub Actions · Recall 真实评测 Secrets

> **用途：** 手动 workflow [`.github/workflows/recall-real-eval.yml`](../.github/workflows/recall-real-eval.yml)（`workflow_dispatch`；现仅 BGE 消融）。  
> **与 PR CI 分计：** 日常 CI 只跑确定性 `test:must`；真实 BGE **不**进每次 PR。  
> **本机 NLU 试跑（Recall 理解阶段）：** `cd extension && bun run nlu:try -- "<clue>"` → 产品同款 `understandRecallClue`；可选 `DEEPSEEK_API_KEY` / `PARSE_GOLD_LLM_API_KEY` 等注入与 `yiveno.dev.clueLlm` 同源 completer（CLI 不走 Chrome 托管登录态）。规则强制：`bun run nlu:try:rules -- "<clue>"`（`NLU_TRY_FORCE_MODE=lexical`）。  
> **配置位置：** 仓库 Settings → Secrets and variables → Actions。

| Secret                                                             | 用途                                                                                                                                                                                                                                               | 必填                 |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| `SUPABASE_URL` + `SUPABASE_ANON_KEY` + `SUPABASE_SERVICE_ROLE_KEY` | 消融本机：**admin mint JWT** → Worker `POST /api/auth/device-register`（`website_connect`）兑 **ydt_**（embed 仅认 ydt_/ytt_；裸 JWT → `unsupported_bearer`）。Actions 优先 `RETRIEVAL_ABLATION_MINT_TOKEN` → `/api/eval/mint-session` 直出 ydt_。 | 跑消融时与下行二选一 |
| `RETRIEVAL_ABLATION_ACCESS_TOKEN`                                  | 消融用短期 **ydt\_ Bearer**（会过期；仅当不想把 service role 放进 Actions 时用）                                                                                                                                                                   | 跑消融时与上行二选一 |
| `RETRIEVAL_ABLATION_API_BASE`                                      | embed API 基址；未设默认 `https://api.yiveno.com`                                                                                                                                                                                                  | 可选                 |
| `RETRIEVAL_ABLATION_USER_EMAIL`                                    | mint 目标邮箱；默认 `retrieval-ablation-local@yiveno.dev`                                                                                                                                                                                          | 可选                 |

### 消融鉴权是什么

BGE 消融要打 **Yiveno Worker** `POST /api/ai/embed`（鉴权后才出真实向量）。鉴权物是**登录用户 access JWT**——**不是** DeepSeek Key。

| 场景                       | 做法                                                                                       |
| -------------------------- | ------------------------------------------------------------------------------------------ |
| **本机**                   | `.env*.local` 有 `SUPABASE_*` → 脚本自动 mint；无需手贴 token                              |
| **GitHub Actions（推荐）** | 配 `SUPABASE_URL` / `SUPABASE_ANON_KEY` / `SUPABASE_SERVICE_ROLE_KEY` → workflow 每次 mint |
| **GitHub Actions（备选）** | 配短期 `RETRIEVAL_ABLATION_ACCESS_TOKEN`（过期需换）                                       |

**安全：** service role 仅用于评测 mint；勿写入仓库；Actions Secret 权限与生产同源，只给可信维护者。

**Actions mint 踩坑：** `SUPABASE_SERVICE_ROLE_KEY` 必须是 Dashboard → API → **service_role**（标 secret），**不要**误贴 `anon` `public`。URL / anon / service_role 须同一 project。贴错时日志会出现 `This endpoint requires a valid …`，job 会红。

**门禁：**

- **消融：** workflow 默认 `RETRIEVAL_ABLATION_GATE_MODE=vs_baseline`——对照 `extension/tests/eval/fixtures/2026-10-L2召回消融-real-run-b2-aligned.json` 主口径 include；召回/MRR/nDCG 不得降、negFP 不得升。本地默认 `off`（仅测量）。
- **理解层：** 验收 / 试跑 = `cd extension && bun run nlu:try -- "<真实 clue>"`；定死 `PARSE_GOLD_CASES` 批跑 must **已退役**。`test:must` 仍跑 eval 目录机制与其它套件，**不**再绿金标口语全表。

**触发：** `workflow_dispatch`（改 embed / 发版前）+ **每周一 06:00 UTC cron** 跑消融（人忘了跑的兜底；Secrets 未配会红）。**不**挡 PR。

## 禁止事项

- 禁止手改 `worker/.dev.vars`（纯生成；本地调参用 `worker/.dev.vars.local`）
- 禁止手改 `website/.env.development` / `website/.env.production`
- 禁止把生产域名写进 `.env.development.local`
- 禁止把 `localhost` 写进 `.env.production.local`
- 禁止把真实密钥提交进仓库

## Staging 开通手册（未建资源 · 公开真实用户前必须完成）

> 本小节只写步骤与名单；**不**在本批创建 Cloudflare / Supabase staging 资源。

1. **独立 Supabase 项目**（与生产隔离）：新建项目；记下 `SUPABASE_URL` / publishable anon / `service_role`；创建评测用户 `retrieval-ablation-local@yiveno.dev`（或与 `EVAL_MINT_USER_EMAIL` 一致）。
2. **独立 KV namespace**：为 staging Worker 新建 `AI_USAGE_KV`（及所需 Durable Object）绑定；**禁止**复用生产 KV id。
3. **wrangler `env.staging`（草案）：**
   - `workers_dev = false`
   - cron：关闭，或保留但 `ANON_CLEANUP_DRY_RUN=true` / reconcile dry-run
   - `[env.staging.vars]`：独立 `SUPABASE_*`、`DODO_PAYMENTS_ENVIRONMENT=test_mode`、`EVAL_MINT_USER_EMAIL=…`
   - secrets 名单：与生产 core（`SUPABASE_SERVICE_ROLE_KEY` / `CF_AIG_RUN_TOKEN` / `TURNSTILE_SECRET_KEY`）+ 可选 `EVAL_MINT_TOKEN` / Dodo test 组；**禁止**把生产 live Dodo / 生产 service_role 拷进 staging
4. **本地邮件：** 只发测试收件箱；DirectMail / Email Routing destination 用测试地址，勿打真实用户。
5. **本地切 staging：**
   - 在 profile 源写入 staging 键（或临时 export），`bun run env:sync:dev && bun run env:check:dev`
   - Worker：`wrangler dev --env staging`（或等价）；扩展 `VITE_API_BASE_URL` 指向 staging API
6. **回滚：** 恢复生产 profile 源 → `env:sync:*`；停用 staging wrangler 进程；确认扩展 API base 回到生产/本地。
7. **门禁：** 公开真实用户前必须完成本手册；staging 未就绪不得暗示已有隔离预发环境。

# R2 媒体桶运维（image-sync · E0）

> **本批只落仓配置与命令；不在 Agent 会话内创建桶、改 CORS、写 secret。**  
> 绑定名 `MEDIA_BUCKET`；开发桶 `yiveno-media-dev`、生产桶 `yiveno-media-prod`（见 `worker/wrangler.toml`）。

## 1. 创建桶（账号面 · 一次性）

```bash
cd worker
bunx wrangler r2 bucket create yiveno-media-dev
bunx wrangler r2 bucket create yiveno-media-prod
```

若 `bucket list` 已可见两桶则跳过。

## 2. 应用 CORS

权威 JSON：`worker/media/r2-bucket-cors.json`（wrangler 要求顶层 `rules` 数组；每项用 `allowed.origins|methods|headers`、`exposeHeaders`、`maxAgeSeconds`；允许 `GET`/`PUT`/`HEAD` 与 `x-amz-checksum-sha256`；来源限官网域与 `chrome-extension://*`）。

```bash
cd worker
bunx wrangler r2 bucket cors set yiveno-media-dev --file media/r2-bucket-cors.json
bunx wrangler r2 bucket cors set yiveno-media-prod --file media/r2-bucket-cors.json
```

核对：

```bash
bunx wrangler r2 bucket cors list yiveno-media-dev
bunx wrangler r2 bucket cors list yiveno-media-prod
```

## 3. R2 S3 兼容 API 令牌 → Worker secrets

在 Cloudflare Dashboard → R2 → **Manage R2 API tokens**，创建 **Object Read & Write**（S3 兼容凭证）。  
**`MEDIA_R2_ACCESS_KEY_ID` 须恰好 32 字符、`MEDIA_R2_SECRET_ACCESS_KEY` 须 64 字符**（勿把 Cloudflare API Token / Workers 密钥误填入；错长会致扩展 PUT `400 InvalidArgument`）。

写入 Worker production secrets（只写名称，值在 Dashboard 生成后本地粘贴；勿入库）：

```bash
cd worker
bunx wrangler secret put MEDIA_R2_ACCESS_KEY_ID --env production
bunx wrangler secret put MEDIA_R2_SECRET_ACCESS_KEY --env production
```

本地 `wrangler dev`：`MEDIA_R2_ACCESS_KEY_ID` / `MEDIA_R2_SECRET_ACCESS_KEY` 写入 **`.env.development.local`**（勿手改 `worker/.dev.vars`），`bun run env:sync:dev` 生成 `worker/.dev.vars`（见 `docs/ENVIRONMENT.md`）。

门禁：`bun run --cwd worker check:prod-secrets`（成组缺失 WARN；只配一半 ERR）。

## 4. 部署注意

- Worker 代码引用 `MEDIA_BUCKET` 绑定前，**必须先存在对应桶**，否则 deploy 可能失败。
- E0 未含 `/media/refs/*` 端点；E1 起再部署依赖预签名的路由。

## 5. 本地 dev 与 confirm

- 扩展 PUT 使用 `POST /api/media/presign/put` 返回的 **`url`**（`headers` 为空；SigV4 仅签 `host`）；fetch 零自定义头。**禁止**自加 `Content-Type` / checksum 头。
- `wrangler dev --local` 时 `MEDIA_BUCKET` 为本地模拟；confirm 的 head 走与预签名相同的 **S3/R2 API**（`MEDIA_R2_*`），与直传真桶一致。

## 6. 流量披露

扩展上架披露见根目录 `CHROMEWEBSTORE.md` / `EDGEADDONS.md`（`*.r2.cloudflarestorage.com` Pro 图片直传直下）。

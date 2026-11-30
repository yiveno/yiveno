---
title: 2026-11-30 候选 eval 第二轮（glm-4.7-flash + gpt-oss-20b）
created: 2026-11-30 19:19 +0800
updated: 2026-11-30 22:13 +0800
author: agent:cursor
scope: 只评测；Stage 1 70 条 harness；候选 Workers AI glm-4.7-flash 与 Groq gpt-oss-20b；不改产品代码、不改生产配置、不扩展 Worker adapter
status: complete
upstream:
  - extension/scripts/clue-chain-gateway-compat-eval.ts
  - extension/tests/eval/clue-chain/
  - docs/audits/2026-11-27-gateway-compat-eval.md
  - HEAD 73384051（续跑开工）→ 本提交
downstream:
  - 生产模型切换讨论（GLM 因 p95 未过门槛，不建议进入切换；Groq 已放弃）
---

# 2026-11-30 候选 eval 第二轮（glm-4.7-flash + gpt-oss-20b）

## 1. Step 0（续跑实测 · HEAD 73384051）

| 项                     | 实测                                                                                                    |
| ---------------------- | ------------------------------------------------------------------------------------------------------- |
| HEAD（续跑开工）       | `73384051690abecd95b3b962be07d84c6fa27551`（`docs(eval): glm/groq20b 第二轮评测阻塞报告`）              |
| git status（开工）     | 干净                                                                                                    |
| worker test            | **479 pass / 0 fail**（73 files）                                                                       |
| extension typecheck    | **通过**（`vue-tsc -b --noEmit`）                                                                       |
| 对照门槛基线           | 沿用 deepseek：core **70/70**、p95 **2119 ms** → core≥69、intent 70/70、JSON≤1%、p95≤**3178.5 ms**      |
| `CLOUDFLARE_API_TOKEN` | **present**（`.env.shared.local`；帐户令牌 · Workers AI Read；不读值）                                  |
| `GROQ_API_KEY`         | present 但本批 **放弃**（见 §3）                                                                        |
| env-manifest           | `CLOUDFLARE_API_TOKEN` 已登记 `SHARED_OPTIONAL_KEYS`（**不**进 `WORKER_KEYS`）；`env:contract:check` OK |

## 2. GLM 路由与参数（沿用上一轮核实）

| 项          | 值                                                                                         |
| ----------- | ------------------------------------------------------------------------------------------ |
| 模型串      | `workers-ai/@cf/zai-org/glm-4.7-flash`                                                     |
| 鉴权        | `Authorization: Bearer CLOUDFLARE_API_TOKEN`                                               |
| 思考        | `chat_template_kwargs.enable_thinking: false`（官方默认 true；本批最小思考）               |
| max tokens  | `max_completion_tokens: 1024`                                                              |
| temperature | **0**                                                                                      |
| 固定时钟    | `nowMs=1784980800000`                                                                      |
| 缓存        | `cf-aig-skip-cache: true` + 开跑 `clearLlmParseCache()`                                    |
| 冒烟        | 原始 Gateway HTTP **200**（可解析）；harness `CLUE_CHAIN_LIMIT=1` → `src=llm`、judge match |

## 3. Groq 组 · 放弃

| 项         | 结论                                                                                                                                |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| 状态       | **放弃**；本批不重试                                                                                                                |
| 原因       | `console.groq.com/keys` 页面本身返回 **Forbidden**（地区/账号级封锁）；此前 API 直连与 Gateway 亦一律 403                           |
| 证据       | 早期探针 `extension/tests/eval/clue-chain/runs/probes/probe-groq-gpt-oss-20b-403_2026-11-30_1case.json`；用户确认控制台页 Forbidden |
| 正式 70 条 | **未跑**                                                                                                                            |

## 4. GLM 组指标（70 条）

| 指标                              |                                   实测 |
| --------------------------------- | -------------------------------------: |
| core                              |                     **69/70**（98.6%） |
| intent                            |                              **70/70** |
| topic                             |                                  61/62 |
| time                              |                                  62/62 |
| type                              |                                  62/62 |
| entities                          |      57/62（不入预注册硬门槛；记残差） |
| JSON 解析失败数（rules_fallback） | **0**（失败率 **0%**；全部 `src=llm`） |
| 延迟 p50 / p95（ms，HTTP 墙钟）   |                       5041 / **19059** |
| prompt / completion tokens        |                         168488 / 18012 |
| HTTP 调用数                       |                                    140 |
| retries429                        |                                      0 |

### 产物

- run：`extension/tests/eval/clue-chain/runs/run-compat-candidate-workers-ai-glm-4.7-flash_2026-11-30_14-12-35_73384051.json`
- 指针：`extension/tests/eval/clue-chain/runs/latest-compat-glm.json`
- 冒烟 1 条：`extension/tests/eval/clue-chain/runs/probes/smoke-glm-1case_2026-11-30.json`

## 5. 失败聚类（GLM）

| 聚类                                              | 条数 | ids   | 失败字段           |
| ------------------------------------------------- | ---: | ----- | ------------------ |
| D · 极度缺乏信息——应诚实空主题，却抽出「收藏/说」 |    1 | `D02` | topic（拖垮 core） |

entities 未过但未拖垮 core：`03`（缺「拼多多」字面）、`11`（缺「周杰伦」）、`19`（缺「明朝」）、`A15`（缺「小米」）、`D07`（缺「小米/美的」）——多为拉丁转写/拼音残留，与上一轮 groq-120b 同类。

不调 prompt、不重跑凑分。

## 6. 门槛判读（预注册）

| 门槛           | 实测       | 结果     |
| -------------- | ---------- | -------- |
| core ≥69       | 69         | **过**   |
| intent 70/70   | 70/70      | **过**   |
| JSON ≤1%       | 0%（0/70） | **过**   |
| p95 ≤3178.5 ms | **19059**  | **不过** |

**结论：候选 `workers-ai/@cf/zai-org/glm-4.7-flash` 预注册门槛不过（p95）。** Groq gpt-oss-20b 已放弃，无门槛判读。两者均不进入生产切换讨论。生产默认仍为 deepseek 原生 provider。

## 7. 费用

| 模型          | 本轮实际                 | 付费参照                                                                                                                                                                                                     |
| ------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| glm-4.7-flash | 免费 Neurons 层记 **$0** | $0.0605 / $0.40 per 1M → 付费切换成本参照 **≈ $0.0174**（168488×0.0605 + 18012×0.40）/1e6；来源 [Workers AI 模型页](https://developers.cloudflare.com/workers-ai/models/glm-4.7-flash/)，核实 **2026-11-30** |
| gpt-oss-20b   | **$0**（放弃，无计费）   | —                                                                                                                                                                                                            |

Neurons：本轮 usage total tokens **186500**（HTTP 计量）；免费额度日限以 Cloudflare Dashboard 为准（未中途耗尽）。

## 8. 本批工程改动

- `scripts/env-manifest.mjs`：`CLOUDFLARE_API_TOKEN` → `SHARED_OPTIONAL_KEYS` + KEY_META（secret；**不**进 `WORKER_KEYS`）
- `.env.example` / `docs/ENVIRONMENT.md`：随 `env:docs:sync` 对齐
- 报告与 run / latest-compat-glm 指针

未改产品代码、生产配置、Worker adapter。

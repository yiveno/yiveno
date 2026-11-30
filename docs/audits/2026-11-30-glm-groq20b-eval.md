---
title: 2026-11-30 候选 eval 第二轮（glm-4.7-flash + gpt-oss-20b）
created: 2026-11-30 19:19 +0800
updated: 2026-11-30 19:19 +0800
author: agent:cursor
scope: 只评测；Stage 1 70 条 harness；候选 Workers AI glm-4.7-flash 与 Groq gpt-oss-20b；不改产品代码、不改生产配置、不扩展 Worker adapter
status: blocked
upstream:
  - extension/scripts/clue-chain-gateway-compat-eval.ts
  - extension/tests/eval/clue-chain/
  - docs/audits/2026-11-27-gateway-compat-eval.md
  - HEAD 108285d8
downstream:
  - 人工补齐 GROQ_API_KEY（有效）与 CLOUDFLARE_API_TOKEN 后续跑
---

# 2026-11-30 候选 eval 第二轮（glm-4.7-flash + gpt-oss-20b）

## 1. Step 0（实测）

| 项                      | 实测                                                                                                               |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------ |
| HEAD                    | `108285d80e2ff05dccb590cc15100ef755271a0e`（`test(eval): 新增 exact-vs-bridge 翻转计数评测脚本`）                  |
| git status（开工）      | 干净                                                                                                               |
| worker test             | **479 pass / 0 fail**（73 files）                                                                                  |
| extension typecheck     | **通过**（`vue-tsc -b --noEmit`）                                                                                  |
| 可比性 `6465e312..HEAD` | `build-llm-parse-prompt.ts` + `clue20_expected.json` + `clue50_phase1_fixed.json` → **空 diff**                    |
| 对照门槛基线            | 沿用既有 deepseek：core **70/70**、p95 **2119 ms** → 门槛 core≥69、intent 70/70、JSON 失败率≤1%、p95≤**3178.5 ms** |
| `GROQ_API_KEY`          | **present**（`.env.shared.local`；不读值）                                                                         |
| `CLOUDFLARE_API_TOKEN`  | **absent**（env-manifest 未登记；本地 env 无）                                                                     |
| `AI_GATEWAY_TOKEN`      | **absent**                                                                                                         |
| Gateway 账号/id         | 可从 `worker/wrangler.toml` `[vars]` 读取（非凭据）；DeepSeek 经 Gateway 探针 **200**                              |

## 2. GLM 路由核实（官方文档 · 2026-11-30）

| 项                                  | 结论                                                                                                                                                            |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 模型                                | Workers AI `@cf/zai-org/glm-4.7-flash`                                                                                                                          |
| Gateway Unified API（compat）模型串 | `workers-ai/@cf/zai-org/glm-4.7-flash`（官方 [Unified API](https://developers.cloudflare.com/ai-gateway/usage/chat-completion/) 示例格式 `workers-ai/@cf/...`） |
| 鉴权                                | `Authorization: Bearer <CLOUDFLARE_API_TOKEN>`；权限 **Account → Workers AI → Read**（官方 REST / Workers AI 文档）                                             |
| 思考开关                            | 类型默认 `chat_template_kwargs.enable_thinking: true`；本批最小思考拟发 **`enable_thinking: false`**                                                            |
| max tokens                          | `max_completion_tokens: 1024`（官方 schema 支持；`max_tokens` 标 deprecated）                                                                                   |
| Neurons                             | 免费额度约 10,000/日；本轮估算约 2.4K（未开跑）                                                                                                                 |
| 阻塞                                | **缺 `CLOUDFLARE_API_TOKEN`**。按提示词：不注册账号、不创建 token、不读 wrangler 凭据 → **停跑 GLM**                                                            |

eval CLI 已加 `--arm=glm`；缺 token 时早退并打印所需键名与权限（实测已触发）。

## 3. Groq 组执行结果（阻塞）

| 项         | 实测                                                                                                                                                                                             |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 目标模型   | `groq/openai/gpt-oss-20b`                                                                                                                                                                        |
| 请求体     | 复用既有 groq arm：`reasoning_effort=low`、`include_reasoning=false`、`max_completion_tokens=1024`；`temperature=0`；`cf-aig-skip-cache: true`；开跑 `clearLlmParseCache`；`nowMs=1784980800000` |
| 限速       | ≤2 RPM；分钟 token 预算 ≤7K；429 退避最多 2 次                                                                                                                                                   |
| Key        | present，但 **全端点 HTTP 403 Forbidden**                                                                                                                                                        |
| 探针       | Gateway compat（20b/120b）、直连 `api.groq.com` chat + models → 一律 `{"error":{"message":"Forbidden"}}`                                                                                         |
| 对照       | 同机 `DEEPSEEK_API_KEY` 直连与 Gateway → **200**（排除本机/网络/Gateway 全局故障）                                                                                                               |
| 完整 70 条 | **未开跑**（鉴权失败；凑分重跑无意义）                                                                                                                                                           |

冒烟 1 条曾误落盘；已移出正式 `latest`，保留探针：

`extension/tests/eval/clue-chain/runs/probes/probe-groq-gpt-oss-20b-403_2026-11-30_1case.json`

`latest-compat-groq.json` 已恢复为上一轮 gpt-oss-120b 正式 70 条指针（避免被冒烟覆盖）。

## 4. 两组指标

| 指标                              | 候选 A glm-4.7-flash |        候选 B gpt-oss-20b |
| --------------------------------- | -------------------: | ------------------------: |
| core                              |            —（未跑） |                 —（未跑） |
| intent                            |                    — |                         — |
| topic / time / type / entities    |                    — |                         — |
| JSON 解析失败数（rules_fallback） |                    — |                         — |
| p50 / p95                         |                    — |                         — |
| prompt / completion tokens        |                    — |                         — |
| HTTP 调用数                       |                    0 |        探针若干（均 403） |
| 429 次数                          |                    — | 0（未进入限速，直接 403） |

## 5. 失败聚类

无正式 70 条结果。不做 prompt 调参、不重跑凑分。

## 6. 门槛判读

| 门槛         | glm  | groq-20b |
| ------------ | ---- | -------- |
| core ≥69     | 未测 | 未测     |
| intent 70/70 | 未测 | 未测     |
| JSON ≤1%     | 未测 | 未测     |
| p95 ≤3178.5  | 未测 | 未测     |

**结论：两候选本批均未完成评测，无法判过/不过预注册门槛。**

阻塞优先级：

1. **Groq**：更新本地 `.env.shared.local` 中有效的 `GROQ_API_KEY`（当前 present 但 403；疑似作废/禁用）。
2. **GLM**：人工创建并写入 `CLOUDFLARE_API_TOKEN`（Workers AI Read）；建议同步登记 env-manifest（本批未改 manifest，避免越权扩配置）。

续跑命令（补齐密钥后）：

```bash
cd extension && bun scripts/clue-chain-gateway-compat-eval.mjs --arm=groq
cd extension && bun scripts/clue-chain-gateway-compat-eval.mjs --arm=glm
# 中断后续跑：CLUE_CHAIN_RESUME=1
```

## 7. 费用

| 模型                | 本轮实际                  | 付费参照（未跑）                                                                                                                                                   |
| ------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| glm-4.7-flash       | **$0**（未调用）          | $0.0605 / $0.40 per 1M（来源：[Workers AI 模型页](https://developers.cloudflare.com/workers-ai/models/glm-4.7-flash/)，核实 **2026-11-30**）；免费 Neurons 层记 $0 |
| gpt-oss-20b（Groq） | **$0**（403，无计费用量） | $0.075 / $0.30 per 1M（来源：[Groq 模型页](https://console.groq.com/docs/model/openai/gpt-oss-20b)，核实 **2026-11-30**）；免费层记 $0                             |

## 8. eval CLI 改动摘要

恢复并扩展休眠删除的 `extension/scripts/clue-chain-gateway-compat-eval.{ts,mjs}`：

- groq 默认模型改为 `groq/openai/gpt-oss-20b`（label `candidate-groq-gpt-oss-20b`）
- 新增 `--arm=glm`：`workers-ai/@cf/zai-org/glm-4.7-flash`；body `max_completion_tokens=1024` + `chat_template_kwargs.enable_thinking=false`
- 缺 `CLOUDFLARE_API_TOKEN` 早退（不发请求）

未改产品代码、生产配置、Worker adapter。

---
title: 2026-12 E1 rag-memorysim disposition（E1-01–E1-07）
created: 2026-12-05T18:28:00+08:00
updated: 2026-12-05T18:28:00+08:00
author: agent:cursor
scope: extension/tests/eval/rag-memorysim E1 同语料评测
status: complete
upstream: Muse E1 brief + E1-07 余额事故处置增量
downstream: runs/run-2026-12-04_14-53-48 metrics + e107-acceptance-evidence.json
---

# E1 rag-memorysim disposition（E1-01–E1-07）

## 跑次锚点

| 项              | 值                                                                                              |
| --------------- | ----------------------------------------------------------------------------------------------- |
| runId           | `run-2026-12-04_14-53-48`                                                                       |
| Strong configId | `e107-strong-v1`                                                                                |
| promptsSha256   | `5ce5b90fd4b2f7d849ada2583ca99d420a5cc22aa2ce60498199500c2b30ee8e`                              |
| cluesDev n      | 896                                                                                             |
| holdout         | **未跑**（仅生成）                                                                              |
| 验收证据        | `extension/tests/eval/rag-memorysim/runs/run-2026-12-04_14-53-48/e107-acceptance-evidence.json` |

## 开发集微平均（n=896 · 原始行重算 = disk metrics）

| 臂                  |   R@1 |   R@5 |   MRR | nDCG@5 | negFH | negAbs | posFalseAbs | fmRescue |         medLat |
| ------------------- | ----: | ----: | ----: | -----: | ----: | -----: | ----------: | -------: | -------------: |
| rag_base            | 0.072 | 0.295 | 0.171 |  0.186 | 0.529 |  0.471 |       0.018 |    0.253 |    **invalid** |
| rag_strong          | 0.066 | 0.238 | 0.125 |  0.153 |     0 |  1.000 |       0.416 |    0.198 | **11598.5 ms** |
| yiveno_current      | 0.052 | 0.269 | 0.149 |  0.163 | 0.135 |  0.865 |       0.105 |    0.236 |    **invalid** |
| yiveno_core（诊断） | 0.054 | 0.266 | 0.146 |  0.160 | 0.135 |  0.865 |       0.041 |    0.236 |    **invalid** |

- Strong 失败面（**计入**指标，未剔除）：ok 611 · llm_empty 209 · JSON Parse 51 · llm_json_missing 24 · other 1 · **insufficient_balance 0** · errorRate ≈ 0.318
- Base/Current/Core 的 `medLat=0`：多数行为 E1-07 前复用行的旧延迟；**延迟列标 invalid**。Strong 为 `process.hrtime` 墙钟，有效。

## 手算对账（rag_base R@5 · 按 stratum 各 1）

与程序 `ranked` 一致：exact 命中 rank3；semi-vague gold 在 rank6→R@5=0；vague 未入 Top5；false-memory 源目标 rank3；negative 无 gold（程序未 abstain，属 Base 假阳性面）。

## E1-01 … E1-07

### E1-01 · A/B 注入与评测入口

- **Disposition：** 采纳方案 A：stub IDB/chrome/鉴权，经 Vite SSR alias 走完整 `HybridRecallBackend` + hosted NLU + 真实 bge-m3；四项排除写在 manifest。
- **证据：** `stubs/*`、`scripts/rag-memorysim-run.mjs`、`arms/yiveno-current.ts`。

### E1-02 · 语料与线索冻结

- **Disposition：** 仅 user-sim；seed=42；endIso=`2026-11-28`；70/30 split seed=`20261204`；holdout 只生成不跑。
- **证据：** `frozen/corpus-*.json`、`clues-dev.json`(896)、`clues-holdout.json`(404)、`manifest.json`。

### E1-03 · 分档与 false-memory

- **Disposition：** stratum 映射 + 五类 false-memory 变换已冻结；救援率用源目标。
- **证据：** `stratum.ts`、`false-memory.ts`、manifest `stratumCounts*` / `falseMemory*`。

### E1-04 · 真实 bge-m3

- **Disposition：** 冒烟通过 model=`@cf/baai/bge-m3` dim=1024；embed 磁盘缓存（gitignore）+ manifest sha。
- **证据：** embed-client；跑次 embed 字段。

### E1-05 · RAG-Strong LLM 通路

- **Disposition：** Strong rewrite/rerank **直连 DeepSeek**（hosted/complete 强制 NLU 指纹，不适配自定义 prompt）；Current 理解仍 hosted。
- **证据：** `llm-client.ts`；manifest `llmTransport=deepseek_chat_completions_direct`。

### E1-06 · 指标与同表对比

- **Disposition：** 四臂统一 `ArmClueOutput`；微平均 + stratum/persona 表；Core 仅诊断。同表见上。
- **注意：** Strong R@5(0.238) 低于 Base(0.295)；Current(0.269) 略低于 Base；Strong 高 posFalseAbs 与 empty/parse 失败面相关，**不得**解读为「已打赢 Strong」。

### E1-07 · 余额事故处置

- **事故：** DeepSeek `insufficient_balance` 曾导致 Strong 大量假弃答；并行批次挪目录曾截断 jsonl。
- **处置：** 冻结 `e107-strong-v1`（prompt 原文、candidateTextChars=500、maxTokens=2048、重试策略）写入 manifest；**作废**事故期/旧配置 Strong 行；同配置重跑全部 896；余额错误 **立即停跑、禁止重试循环**；墙钟延迟用 hrtime。
- **验收：** n=896 · clueId 唯一 · balance=0 · 全部 `strongConfigId=e107-strong-v1` · `e107-acceptance-evidence.json` 中 `allMicroMatch=true`（原始行重算 ≡ disk metrics）。

## 残留风险（诚实）

1. Strong 仍有 ~32% empty/parse 类失败，基线偏弱；对比 Yiveno 时须带失败面，不可假装完美 RAG。
2. Base/Current/Core 延迟列 invalid（复用旧行）。
3. Holdout 未跑；不得外推 holdout。
4. LLM 磁盘缓存在同配置下可加速；cache key 含 maxTokens/messages，与冻结配置一致。

---
title: 2026-12 AG-OPT-03 Batch 3C validation 一次性验真
created: 2026-12-07T12:39:35+08:00
updated: 2026-12-07T12:39:35+08:00
author: agent:cursor
scope: AG-OPT-03 Batch 3C 冻结配置；validation-2026-12-07 只跑一次 yiveno_core；不调参不重跑
status: complete
upstream: Batch 3C（bf5bc5e5 · liftSemanticTopInHybridFusion）；validation-2026-12-07 冻结
downstream: 验真未过 → 本批停；不修权重/阈值；不重跑验证集
---

# AG-OPT-03 Batch 3C · validation 一次性验真

## Step 0

| 项                     | 值                                                                                                                                                              |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 开工 HEAD              | `bf5bc5e53b3c7e0d18cd341ee612a77b1403b771`（Batch 3C 已合入）                                                                                                   |
| 工作区                 | 干净；`git status` 无未提交改动                                                                                                                                 |
| eval 脏文件（ignored） | `frozen/derived/memory-anchors.json` · `frozen/derived/propositions.json` · `runs/embed-cache.json` · `runs/llm-cache.json` — **与本批源码面零交集** → 直接继续 |
| 改前 `test:must`       | **29 files / 214 tests** 全绿                                                                                                                                   |
| 验证集 / E3            | 本批只跑 validation；**未**跑 E3；**未**调参                                                                                                                    |

## 1. 跑次身份

| 项           | 值                                                                                                                                |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| 命令         | `bun run rag-memorysim:run -- --phase run-validation --arms yiveno_core --arm-isolation=process`                                  |
| 口径         | 规则 `parseRecallClue` + 磁盘 embed 缓存语料向量；query cold bypass；**零 hosted LLM**（`meanLlmCalls=0` · `llm.networkCalls=0`） |
| runId        | `run-2026-12-07_04-17-54`                                                                                                         |
| code HEAD    | `bf5bc5e53b3c7e0d18cd341ee612a77b1403b771`                                                                                        |
| n            | 1129                                                                                                                              |
| cluesSha256  | `a992ec8849617caed4c2b598e236fce5cd58dbbe5447ed18091759328330dec9`（与冻结 manifest 一致）                                        |
| holdout 交集 | ids=0 · textHashes=0                                                                                                              |
| abstain 阈值 | 沿用冻结开发集 `0.494`（**未**在验证集上重校准）                                                                                  |

## 2. 指标（micro + 五档）

> **并列说明：** 下表「开发集修后」来自 `run-2026-12-06_19-53-30`（n=896）；验证集档构成不同（exact 177/285/276/235/156 vs 开发 exact 137/231/242/182/104），**不可直接比增量**。

| 指标     | 开发集修后 | **验证集（本跑）** |
| -------- | ---------: | -----------------: |
| R@5      |      0.289 |          **0.278** |
| R@1      |      0.072 |          **0.056** |
| MRR      |      0.162 |          **0.150** |
| fmRescue |      0.214 |          **0.268** |
| negFH    |      0.135 |          **1.000** |
| negAbs   |      0.865 |          **0.000** |

### 验证集五档（yiveno_core）

| 档                |   n |   R@5 |   R@1 |   MRR | fmRescue |     negFH |    negAbs |
| ----------------- | --: | ----: | ----: | ----: | -------: | --------: | --------: |
| exact             | 177 | 0.508 | 0.102 | 0.277 |        — |         — |         — |
| semi-vague        | 285 | 0.347 | 0.060 | 0.175 |        — |         — |         — |
| vague-associative | 276 | 0.058 | 0.022 | 0.042 |        — |         — |         — |
| false-memory      | 235 |     — |     — |     — |    0.268 |         — |         — |
| negative          | 156 |     — |     — |     — |        — | **1.000** | **0.000** |

负例抽查：156/156 均 `abstain=false` 且 `ranked.length>0`（指标口径与开发集同核，非聚合 bug）。

## 3. 验真门禁

| 条件                   |  阈值 |      实测 | 结果     |
| ---------------------- | ----: | --------: | -------- |
| R@5 ≥ 开发集修前 0.266 | 0.266 |     0.278 | 过       |
| negFH ≤ 0.145          | 0.145 | **1.000** | **未过** |

**结论：验真未过。** 本批按 Brief **停**——不修、不重跑验证集、不改阈值/权重。

## 4. 本批文件

| 路径                                                                | 说明                                                                                    |
| ------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `extension/tests/eval/rag-memorysim/run.ts`                         | `--phase run-validation`；完整性哈希核对；禁止回写主冻结 manifest / 覆盖 latest-metrics |
| `extension/tests/eval/rag-memorysim/holdout-split.ts`               | validation split 元字段                                                                 |
| `extension/tests/eval/rag-memorysim/rag-memorysim-contract.test.ts` | validation meta 合同                                                                    |
| `runs/run-2026-12-07_04-17-54/{metrics.json,yiveno_core.jsonl}`     | 一次性证据                                                                              |
| 本文件                                                              | disposition                                                                             |

## 5. 门禁

| 命令             | 结果                                                |
| ---------------- | --------------------------------------------------- |
| 改前 `test:must` | 29 / 214 全绿                                       |
| 改后 `test:must` | **29 files / 215 tests** 全绿（+1 validation meta） |

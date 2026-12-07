---
title: 2026-12 AG-OPT-03 validation-v2 负例重生与一次性验真
created: 2026-12-07T13:52:28+08:00
updated: 2026-12-07T13:52:28+08:00
author: agent:cursor
scope: AG-OPT-03；validation-2026-12-07-v2 负例短式重生 + 只跑一次 yiveno_core；不调参不重跑
status: complete
upstream: negFH 只读诊断（7cb66f7e · docs/audits/2026-12-AG-OPT-03-validation-negFH-只读诊断.md）；v1 废弃不可比
downstream: 验真已过 → 收官可用 v2；禁止在 v2 上调参；禁止跑 E3 留出
---

# AG-OPT-03 · validation-v2 负例重生与一次性验真

## Step 0

| 项               | 值                                                                                              |
| ---------------- | ----------------------------------------------------------------------------------------------- |
| 开工 HEAD        | `7cb66f7e940d37050e2696e98b356fa2a074b04b`（`docs(eval): ag-opt-03 validation negFH 只读诊断`） |
| 工作区           | 仅 `.cursor/mcp.json` 脏；**eval 目录无脏文件**（与本批文件面零交集）→ 直接继续                 |
| 改前 `test:must` | **29 files / 215 tests** 全绿；`vue-tsc` 通过                                                   |
| 本批动作         | 重生负例 → 冻结 v2 → 只跑一次 `yiveno_core`；**未**跑 E3；**未**调参                            |

## 1. 负例模板修复

| 项           | 值                                                                                                   |
| ------------ | ---------------------------------------------------------------------------------------------------- |
| 源包         | `validation-2026-12-07`（其余四档线索原样拷贝）                                                      |
| 新包         | `frozen/validation-2026-12-07-v2/`                                                                   |
| 负例模板     | `that thing about ${label} I saved a while ago`（开发集短式同族；`the`→`that` 避开 E3 留出同文哈希） |
| 只改档       | **negative 156**；exact / semi-vague / vague-associative / false-memory **零漂移**                   |
| cluesSha256  | `4a6758267db531390592c65290d132b34691613c88aa25d2af64c7f5858b6f22`                                   |
| holdout 交集 | ids=0 · textHashes=0                                                                                 |

### 负例质量门（规则 parse）

| 指标                      | 开发集参照 | **v2 实测** | 门        |
| ------------------------- | ---------: | ----------: | --------- |
| `\|contentTerms\|` 均值   |       3.36 |   **3.333** | 约 3–4    |
| 虚词假佐证通过率          |      0.000 |   **0.000** | &lt; 0.20 |
| FULL 假佐证通过率（对照） |      0.135 |   **0.141** | —         |

## 2. 跑次身份（只一次）

| 项           | 值                                                                                                                        |
| ------------ | ------------------------------------------------------------------------------------------------------------------------- |
| 命令         | `bun run rag-memorysim:run -- --phase run-validation --arms yiveno_core --arm-isolation=process`                          |
| 口径         | 规则 `parseRecallClue` + 磁盘 embed 缓存；query cold bypass；**零 hosted LLM**（`meanLlmCalls=0` · `llm.networkCalls=0`） |
| runId        | `run-2026-12-07_05-21-25`                                                                                                 |
| kind         | `rag-memorysim-validation-2026-12-07-v2`                                                                                  |
| n            | 1129                                                                                                                      |
| cluesSha256  | 与冻结 manifest 一致                                                                                                      |
| abstain 阈值 | 沿用冻结开发集 `0.494`（**未**在验证集上重校准）                                                                          |

## 3. 指标（micro + 五档）

| 指标     | **v2 本跑** |
| -------- | ----------: |
| R@5      |   **0.278** |
| R@1      |   **0.056** |
| MRR      |   **0.150** |
| fmRescue |   **0.268** |
| negFH    |   **0.141** |
| negAbs   |   **0.859** |

### 五档（yiveno_core）

| 档                |   n |   R@5 |   R@1 |   MRR | fmRescue |     negFH |    negAbs |
| ----------------- | --: | ----: | ----: | ----: | -------: | --------: | --------: |
| exact             | 177 | 0.508 | 0.102 | 0.277 |        — |         — |         — |
| semi-vague        | 285 | 0.347 | 0.060 | 0.175 |        — |         — |         — |
| vague-associative | 276 | 0.058 | 0.022 | 0.042 |        — |         — |         — |
| false-memory      | 235 |     — |     — |     — |    0.268 |         — |         — |
| negative          | 156 |     — |     — |     — |        — | **0.141** | **0.859** |

## 4. 验真门禁

| 条件          |  阈值 |  实测 | 结果   |
| ------------- | ----: | ----: | ------ |
| R@5 ≥ 0.266   | 0.266 | 0.278 | **过** |
| negFH ≤ 0.145 | 0.145 | 0.141 | **过** |

**结论：验真通过。** 本批按 Brief 停——不在 v2 上继续调参/重跑。

## 5. 本批文件

| 路径                                                                            | 说明                            |
| ------------------------------------------------------------------------------- | ------------------------------- |
| `extension/tests/eval/rag-memorysim/validation-2026-12-07-v2.ts`                | v2 构建 / 完整性 / 负例质量探针 |
| `extension/tests/eval/rag-memorysim/scripts/build-validation-2026-12-07-v2.mjs` | 冻结入口                        |
| `extension/tests/eval/rag-memorysim/frozen/validation-2026-12-07-v2/`           | clues + manifest                |
| `extension/tests/eval/rag-memorysim/run.ts`                                     | `run-validation` 改接 v2        |
| `extension/tests/eval/rag-memorysim/holdout-split.ts`                           | validation kind → v2            |
| `extension/tests/eval/rag-memorysim/rag-memorysim-contract.test.ts`             | v2 合同                         |
| `runs/run-2026-12-07_05-21-25/{metrics.json,yiveno_core.jsonl}`                 | 一次性证据                      |
| 本文件                                                                          | disposition                     |

## 6. 门禁

| 命令             | 结果                                        |
| ---------------- | ------------------------------------------- |
| 改前 `test:must` | 29 / 215 全绿                               |
| 改后 `test:must` | **29 files / 216 tests** 全绿（+1 v2 合同） |

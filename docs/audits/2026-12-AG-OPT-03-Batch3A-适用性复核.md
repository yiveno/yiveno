---
title: 2026-12 AG-OPT-03 Batch 3A 适用性复核与验证集冻结
created: 2026-12-07T01:43:38+08:00
updated: 2026-12-07T01:46:50+08:00
author: agent:cursor
scope: AG-OPT-03 Batch 3A；validation-2026-12-07 冻结 + 开发集候选阶段诊断；不实现向量保底
status: complete
upstream: E3 98321473；Batch1 154ae6a5；Batch2 adc80193
downstream: frozen/validation-2026-12-07；runs/candidate-stage-diag-2026-12-07；3B go/no-go
---

# AG-OPT-03 Batch 3A · 适用性复核与验证集冻结

## Step 0

| 项               | 值                                                            |
| ---------------- | ------------------------------------------------------------- |
| 开工 HEAD        | `98321473d3608ecba679ca087d8bcdad246cd822`（E3 留出集正式跑） |
| 工作区           | 干净；eval 目录无脏文件 → 与本批零交集，直接继续              |
| 改前 `test:must` | **29 files / 212 tests** 全绿                                 |
| Batch 1 / 2      | 已是 HEAD 祖先（`154ae6a5` / `adc80193`）                     |

## 本批目标（未越界）

- 只复核 Batch 3（扩 Hybrid 召回面 / 向量保底）是否值得做
- **不**改生产召回行为；**不**在 E3 留出集或新验证集上调参；**不**调 hosted LLM

## 1. 验证集冻结 `validation-2026-12-07`

| 项            | 值                                                                                   |
| ------------- | ------------------------------------------------------------------------------------ |
| 路径          | `extension/tests/eval/rag-memorysim/frozen/validation-2026-12-07/`                   |
| seed          | `validationSeed=20261207` · `corpusSeed=42`（现有冻结语料）                          |
| 生成方式      | 确定性 user-sim 同族模板重采样；`no-llm`                                             |
| 排除          | E3 留出集 clueId ∪ 线索文本 sha256（排除文本撞车 **171**）                           |
| n             | **1129**                                                                             |
| 分档          | exact 177 · semi-vague 285 · vague-associative 276 · false-memory 235 · negative 156 |
| `cluesSha256` | `a992ec8849617caed4c2b598e236fce5cd58dbbe5447ed18091759328330dec9`                   |
| 留出交集      | id **0** · textHash **0**                                                            |

本批只做完整性校验；**禁止**在该集上跑选型指标或调参。

## 2. 开发集候选阶段诊断（yiveno_current 路径语义）

| 项   | 值                                                                                  |
| ---- | ----------------------------------------------------------------------------------- |
| 理解 | **规则 `parseRecallClue` only**（`hostedLlmCalls=0`）                               |
| 入口 | 复刻 `listForKeywordRecall` 倒排/合并决策 + 评分/佐证；`finalRank` = 关键词折叠池序 |
| 产出 | `runs/candidate-stage-diag-2026-12-07/{rows.jsonl,summary.json}`                    |

### 关键计数

|                                       计数 |                                     值 |
| -----------------------------------------: | -------------------------------------: |
|                                   正例诊断 |                                    610 |
|                               错误记忆诊断 |                                    182 |
| 候选未入池（正例 `mergedCandidate=false`） |                **76**（全为 bookmark） |
|                                 摘录未入池 |                                  **0** |
|                    未入池 × probe=inverted |                                 **76** |
|            结构主因 `not_in_inverted_base` | **76**（`missReasonBreakdown` 唯一桶） |
|                   其中评分或佐证会先行挡下 |                                 **76** |
|                     **Batch 3 可覆盖子集** |             **0**（占未入池 **0.0%**） |
|         错误记忆未救援（规则口径，单独计） |   **137**（**不**并入 Batch 3 可覆盖） |

Batch 3 可覆盖定义（本批）：金标书签 ∧ 倒排探针锁定 `inverted` ∧ 未进 `mergedCandidate` ∧ 假设入池后评分≥10 且佐证可通过。

观测：76 条未入池书签均为 `postingHit=false`、`keywordScore=0`、`corroborationPass=false`——向量若强行捞回，交付层佐证仍会滤掉。

## 3. 3B 建议门槛

**不建议做向量保底（Batch 3 / 3B）。**

可覆盖子集占候选未入池 **0% ≪ 15%** 门槛；主残差不是「倒排锁定后书签可被语义近邻合法回收」，而是词面/佐证本身不成立。若未来再议，须先另开诊断（hosted 理解或金标槽位）证明存在「佐证可过、仅差入池」子集，再仅在 **eval flag** 下验证倒排锁定时的书签语义补池。

## 4. 文件清单

| 路径                                                                         | 说明                        |
| ---------------------------------------------------------------------------- | --------------------------- |
| `extension/tests/eval/rag-memorysim/validation-2026-12-07.ts`                | 冻结生成 + 完整性断言       |
| `extension/tests/eval/rag-memorysim/candidate-stage-diag.ts`                 | 候选阶段诊断                |
| `extension/tests/eval/rag-memorysim/scripts/build-validation-2026-12-07.mjs` | 冻结脚本                    |
| `extension/tests/eval/rag-memorysim/scripts/run-candidate-stage-diag.mjs`    | 诊断脚本                    |
| `extension/tests/eval/rag-memorysim/rag-memorysim-contract.test.ts`          | 完整性 + coverable 谓词单测 |
| `frozen/validation-2026-12-07/{clues,manifest}.json`                         | 冻结产物                    |
| `runs/candidate-stage-diag-2026-12-07/*`                                     | 诊断产物                    |
| 本文件                                                                       | disposition                 |

`extension/src`：**无改动**。

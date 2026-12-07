---
title: 2026-12 AG-OPT-03 Batch 3C Hybrid 排序损耗诊断与语义位次保护
created: 2026-12-07T04:06:05+08:00
updated: 2026-12-07T04:06:05+08:00
author: agent:cursor
scope: AG-OPT-03 Batch 3C；已入池已佐证金标 Hybrid 排名轨迹；liftSemanticTopInHybridFusion；不调验证集/E3
status: complete
upstream: Batch 3B；Antigravity 复核（rag_base 胜过 yiveno 的入池已佐证残差）
downstream: runs/hybrid-rank-traj-3c；runs/run-2026-12-06_19-40-47（修前）；runs/run-2026-12-06_19-53-30（修后）
---

# AG-OPT-03 Batch 3C · Hybrid 排序损耗与语义位次保护

## Step 0

| 项               | 值                                                   |
| ---------------- | ---------------------------------------------------- |
| 开工 HEAD        | `f88b201281d6e568d39baf6a86bbdea3c6a06b93`           |
| 工作区           | 干净起步；eval 无与本批源码面相交的脏文件 → 直接继续 |
| 改前 `test:must` | **29 files / 214 tests** 全绿                        |
| 验证集 / E3      | **未**跑选型指标、**未**调参                         |

## 1. 排名轨迹分类（开发集 · 规则 parse · 缓存向量）

母集：正例 + 错误记忆；`buildClueEmbeddingText` + 磁盘 embed 缓存；复刻 `fuseHybridMatches` 阶段序。

|                 计数 |      值 |
| -------------------: | ------: |
|     正例已入池已佐证 |     436 |
| 错误记忆已入池已佐证 |     108 |
|            掉出 Top5 | **336** |

| 机制桶                       |      计数 | 说明（不贴线索原文）                                                         |
| ---------------------------- | --------: | ---------------------------------------------------------------------------- |
| RRF 权失衡                   |   **250** | 全部在 RRF 后已 >5；含语义 Top5 被词面池压没 **74**                          |
| collapse 截断/折叠吞没       |        79 | 57 条 soft2 位次 >74；22 条 ≤74 但 collapse 后 id 消失（重复键并入兄弟代表） |
| clue embedding 失真          |         7 | 剥词后语义近邻显著差于 raw clue                                              |
| 双扣副作用                   |         0 | soft×2 未改交付序（改分不重排）                                              |
| 被无佐证候选挤占             |         0 | soft 后按 score 重排再硬滤无法额外救回                                       |
| still_in_top5 / not_in_scope | 208 / 248 | 对照                                                                         |

**掉出五类之和 = 336 = dropoutFromTop5**（闭合）。产物：`runs/hybrid-rank-traj-3c/`。

## 2. 修复机制（只修最大类）

**`liftSemanticTopInHybridFusion`**：等权 RRF + 词面领先者保护 + 打分排序之后，对语义序 Top-N（N=5=首屏）保证融合位次不差于语义名次；`reservedHeadId` 保护已占首位的词面领先者。

- **不**放宽佐证门、**不**降低 `RECALL_MIN_MATCH_SCORE`
- **不**用 E3 留出集 / validation-2026-12-07 调参
- 同类变体单测：Top1 抬升、中位 Top3、已在位不改、与 keyword leader 共存、`isKeywordLeaderProtected`

## 3. 开发集复测（yiveno_core · 规则 + 缓存向量 · 零 hosted LLM）

| 指标     | 修前 `19-40-47` | 修后 `19-53-30` |               Δ |
| -------- | --------------: | --------------: | --------------: |
| R@5      |           0.266 |       **0.289** |      **+0.023** |
| R@1      |           0.054 |           0.072 |          +0.018 |
| MRR      |           0.146 |           0.162 |          +0.016 |
| fmRescue |           0.236 |           0.214 |          −0.022 |
| negFH    |           0.135 |           0.135 |    0（≤+0.010） |
| negAbs   |           0.865 |           0.865 | 0（降幅≤0.010） |

负例护栏全过；R@5 净增 → **保留修复**。

## 4. 文件清单

| 路径                                                                 | 说明                                                         |
| -------------------------------------------------------------------- | ------------------------------------------------------------ |
| `extension/src/core/recall/hybrid-fusion.ts`                         | `liftSemanticTopInHybridFusion` + `isKeywordLeaderProtected` |
| `extension/src/core/recall/hybrid-fusion.test.ts`                    | 同类变体                                                     |
| `extension/src/application/recall/backends/hybrid-recall-backend.ts` | fuse 末段接线                                                |
| `hybrid-rank-traj-diag.ts` + runner                                  | 诊断                                                         |
| `runs/hybrid-rank-traj-3c/` · 修前/修后 run                          | 证据                                                         |
| 产品文档 § 佐证门 Hybrid 段 + 变更表                                 | Normative 同步                                               |
| 本文件                                                               | disposition                                                  |

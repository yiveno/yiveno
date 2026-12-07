---
title: 2026-12 AG-OPT-03 Batch 3D collapse 截断与折叠吞没
created: 2026-12-07T15:11:25+08:00
updated: 2026-12-07T15:27:33+08:00
author: agent:cursor
scope: AG-OPT-03 Batch 3D；collapse 截断上限与重复键并入；RECALL_COLLAPSE_BACKFILL_EXTRA；不调验证集/E3
status: complete
upstream: Batch 3C（docs/audits/2026-12-AG-OPT-03-Batch3C-Hybrid排序损耗与语义位次保护.md；runs/hybrid-rank-traj-3c/）
downstream: runs/hybrid-rank-traj-3d；runs/run-2026-12-07_07-07-55
---

# AG-OPT-03 Batch 3D · collapse 截断 / 折叠吞没

## Step 0

| 项               | 值                                                                                                    |
| ---------------- | ----------------------------------------------------------------------------------------------------- |
| 开工实测 HEAD    | `a8a911939ad6cbc01220cc5473a8f4cc66571331`（`chore(cursor): cloudflare mcp 去掉 authorization 头`）   |
| 会话初见 HEAD    | `b98d9da62221b90ef84ff2378e1caee5b9e5aa47`；随后 mcp 提交使工作区干净，以开工实测为准                 |
| 工作区           | 脏文件仅曾见 staged `.cursor/mcp.json`（已由上述 chore 合入）；**与本批源码/文档面零交集** → 直接继续 |
| 改前 `test:must` | **29 files / 216 tests** 全绿                                                                         |
| 改后 `test:must` | **29 files / 216 tests** 全绿（零回退）                                                               |
| 验证集 / E3      | **未**跑选型指标、**未**调参                                                                          |

## 1. 79 条 collapse 轨迹（闭合）

母集：3C `runs/hybrid-rank-traj-3c/` 中 `mechanism=collapse_truncation` **79** 条（掉出 Top5 336 的子集）。

### 1.1 截断上限 74 的来源

| 常量                             | 值           | 角色                                    |
| -------------------------------- | ------------ | --------------------------------------- |
| `RECALL_RESULT_POOL_LIMIT`       | 50           | 交付 UI 的排序池软顶（Normative）       |
| `RECALL_COLLAPSE_BACKFILL_EXTRA` | **原 24**    | 硬佐证 / Top·Also 互斥滤后补位余量      |
| 折叠互异组上限                   | **50+24=74** | `collapseRecallMatches(..., { limit })` |

设定依据（改前）：折叠时多取余量，供互斥过滤后仍能补满池软顶。Hybrid soft2 尾部位次实测可到 **111**，余量 24 不足 → 已入池互异组在硬佐证前被截掉。

### 1.2 重复键判定

单一真相源 `getMemoryFoldKey`（`derive-memory-duplicate-key.ts`）：

| kind        | 字段                                                                                        |
| ----------- | ------------------------------------------------------------------------------------------- |
| `bookmark`  | 规范化完整 URL（host 小写去 www、去默认端口、非根 path 去尾 `/`；保留 protocol/query/hash） |
| `excerpt`   | `selectedText.trim()`（**不**拼 sourceUrl）                                                 |
| `singleton` | 空 URL/空正文时退化为 `id`                                                                  |
| 跨类型      | 书签 ↔ 摘录**永不**互折                                                                     |

### 1.3 兄弟代表选择与独立出路

`pickDuplicateRepresentative` / `compareRecallDuplicateMembers`：

**score 高 → 有 note → lastOpenedAt → openCount → createdAt 最晚 → id**

- 组首次出现顺序保留 soft2 遍历序；代表可因上述比较换成后到组员。
- 被并入者只进 `duplicateGroup.siblings`，**不另占排序位**；eval 按金标 **id** 计命中 → 代表≠金标即 `collapseRank=null`。
- 无「独立再入池」旁路（产品折叠语义）。

### 1.4 桶拆分（79 = 57 + 22）

| 桶         |   计数 | 操作定义（3C 启发式）                     | soft2 位次         |
| ---------- | -----: | ----------------------------------------- | ------------------ |
| 截断启发式 | **57** | soft2 位次 **>74** 且 collapse 后 id 消失 | 77–111（中位 100） |
| 并入启发式 | **22** | soft2 位次 **≤74** 且 collapse 后 id 消失 | 6–37               |

**最大类 = 57（截断启发式）** → 本批只修折叠上限。

> **修后校正：** 上限提到 125 后，原 57 中仍有 29 条 `collapseRank=null` 且 soft2≤111。在「遍历序位次 ≤ limit」时仍丢 id ⇒ 实为**同键并入**（键已在更早位次出现，代表≠金标），被 soft2>74 启发式误标为截断。真截断 ≈ 进入 collapse 的 **28** 条。

## 2. 修复机制

**`RECALL_COLLAPSE_BACKFILL_EXTRA`：24 → 75**（折叠上限 **74 → 125**）。

- 覆盖实测 soft2 尾 **≤111**，并留余量。
- 交付池仍 ≤50；**不**放宽佐证门、**不**降低 `RECALL_MIN_MATCH_SCORE`、**不**动 3C `liftSemanticTopInHybridFusion`、**不**碰 E3 / validation 调参。
- 单测：互异组尾部位次在 limit=74 被吞、limit=125 保留。

## 3. 轨迹复测（修后 · `hybrid-rank-traj-3d`）

| 项                   | 3C（修前轨迹） | 3D（抬高上限后） |
| -------------------- | -------------: | ---------------: |
| dropoutFromTop5      |            336 |          **332** |
| collapse_truncation  |             79 |           **55** |
| still_in_top5        |            208 |          **212** |
| rrf_weight_imbalance |            250 |              270 |

### 原 79 条救回（口径：修后 traj `finalRank≤5`）

| 结果                                    |                                 计数 |
| --------------------------------------- | -----------------------------------: |
| **traj 救回 Top5**                      | **3**（截断启发式 2 + 并入启发式 1） |
| 进入 collapse 但未进 Top5（多改标 rrf） |                    26（均来自原 57） |
| 仍 collapse 吞没                        |                                   50 |

traj 救回 finalRank：`4, 5, 5`。  
对照完整 `yiveno_core` 臂：上述 3 条的交付 Top5 **未**相对 `19-53-30` 净增金标命中（traj 与全臂 query embed / 路径有差）；全臂 Top5 列表仅 4/896 条有序差、金标命中增益/损失 **0/0**。

## 4. 开发集复测（yiveno_core · 规则 parse + 缓存向量 · 零 hosted LLM）

命令：`bun run rag-memorysim:run -- --phase run-dev --arms yiveno_core --arm-isolation=process`（中断后续 `--resume=run-2026-12-07_07-07-55`）。  
`llm.networkCalls=0` · `meanLlm=0`。

| 指标     | 修前基线 `19-53-30`（3C 后） | 修后 `07-07-55` |   Δ | 护栏            |
| -------- | ---------------------------: | --------------: | --: | --------------- |
| R@5      |                        0.289 |       **0.289** |   0 | —               |
| R@1      |                        0.072 |           0.072 |   0 | —               |
| MRR      |                        0.162 |           0.162 |   0 | —               |
| fmRescue |                        0.214 |           0.214 |   0 | —               |
| negFH    |                        0.135 |           0.135 |   0 | ≤ +0.010 ✅     |
| negAbs   |                        0.865 |           0.865 |   0 | 降幅 ≤ 0.010 ✅ |

护栏未破；R@5 持平。机制修正保留（真截断不再在 74 处丢互异组；残差并入/rrf 留给后续桶）。

## 5. 文件清单

| 路径                                                           | 说明                                   |
| -------------------------------------------------------------- | -------------------------------------- |
| `extension/src/core/recall/build-recall-result.ts`             | `RECALL_COLLAPSE_BACKFILL_EXTRA` 24→75 |
| `extension/src/core/recall/collapse-recall-duplicates.test.ts` | 尾部互异组截断/保留                    |
| `extension/tests/eval/rag-memorysim/hybrid-rank-traj-diag.ts`  | 产物目录改 `hybrid-rank-traj-3d`       |
| `docs/product/Yiveno-产品文档-v4.0.md`                         | §3.1 折叠截断余量 + 变更表             |
| `runs/hybrid-rank-traj-3d/`                                    | 修后轨迹                               |
| `runs/run-2026-12-07_07-07-55/`                                | 开发集复测                             |
| 本文件                                                         | disposition                            |

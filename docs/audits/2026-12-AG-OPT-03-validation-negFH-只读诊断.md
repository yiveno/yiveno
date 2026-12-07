---
title: 2026-12 AG-OPT-03 validation negFH 1.000 只读诊断
created: 2026-12-07T12:59:38+08:00
updated: 2026-12-07T12:59:38+08:00
author: agent:cursor
scope: AG-OPT-03；run-2026-12-07_04-17-54 yiveno_core validation negFH=1.000；只读对比开发集负例与弃答路径；禁止重跑验证集、禁止调参
status: complete
upstream: Batch 3C validation 一次性验真（859bf808 · docs/audits/2026-12-AG-OPT-03-Batch3C-validation验真.md）；开发集修后 run-2026-12-06_19-53-30
downstream: 波次收官口径；后续若修验证集负例模板须另开 Brief（重生冻结 clues + 一次性重验）
---

# AG-OPT-03 · validation negFH 1.000 只读诊断

## Step 0

| 项                      | 值                                                                                                               |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------- |
| 开工 HEAD               | `859bf80882663efdd4f0a326ff314e71ade02752`（`test(eval): batch 3c validation 一次性验真` · 与 origin/main 对齐） |
| 工作区                  | 干净（`git status` 无未提交改动）                                                                                |
| eval 脏文件             | **无**（与本批文件面零交集）→ 直接继续                                                                           |
| 改前 / 改后 `test:must` | **29 files / 215 tests** 全绿（零回退）                                                                          |
| 本批动作                | 只读诊断 + 本审计落盘；**未**重跑验证集；**未**调参                                                              |

## 1. 负例构造对比（validation vs 开发集）

| 维度                                  | 开发集（`user-sim/generate.ts` → `clues-dev.json`）                                                             | 验证集（`validation-2026-12-07.ts` → `frozen/validation-2026-12-07/clues.json`）                                                        |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| 标签源                                | `USER_SIM_NEGATIVE_TOPICS`（同表）                                                                              | 同表                                                                                                                                    |
| 模板                                  | `the thing about ${label} I saved a while ago`（另有 deleted-item 路径；**本冻结包 104/104 均为 never-saved**） | 三选一变体：`did I ever save…` / `…was never in my vault` / `…thought I bookmarked but probably didn't`                                 |
| 复用真实条目 `contentTerms` / aspect  | **否**（topic label 模板）                                                                                      | **否**（仅 label 填槽）                                                                                                                 |
| `targetId` / gold                     | 104/104 `null`                                                                                                  | 156/156 `null`                                                                                                                          |
| 标签整组 ⊆ 单条语料                   | 0/104                                                                                                           | 0/156                                                                                                                                   |
| 规则 parse 后 `\|contentTerms\|` 均值 | **3.36**（多为 `thing` + label 词）                                                                             | **7.63**（label + **大量模板虚词**）                                                                                                    |
| 虚词进入 `contentTerms` 的典型成员    | 几乎无（仅 `thing`）                                                                                            | `was` / `never` / `in` / `vault` / `thought` / `but` / `probably` / `didn` / `did` / `ever` / `anything` / `on` / `can` / `it` / `t` 等 |

### 机制抽查（不贴线索原文）

对冻结语料跑「≥1 条 alive 条目通过 `itemCorroboratesContentTerms`」代理（与交付硬佐证同核：任一 contentTerm 有词面即可）：

| 集合                 | FULL `retrievalContentTerms` 通过率 | 仅 label 词通过率 | 仅模板虚词通过率 |
| -------------------- | ----------------------------------: | ----------------: | ---------------: |
| **validation n=156** |                           **1.000** |             0.141 |        **1.000** |
| **dev n=104**        |                           **0.135** |             0.135 |            0.000 |

抽查命中虚词（机制统计）：多条 validation 负例在去掉 label 后，仍靠 `in` / `on` / `it` / `t` / `but` / `ever` 等与语料撞词面过佐证门。

**对照闭合：** 开发集 FULL 通过率 **0.135** = 该跑 `negFH 0.135`；验证集 FULL 通过率 **1.000** = 该跑 `negFH 1.000`。

## 2. yiveno_core 弃答路径（run-validation vs run-dev）

| 检查项                                      | 证据                                                                                                                           | 结论                                 |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------ |
| `abstainThreshold` 0.494 是否进入 core 判定 | `run.ts` 仅传给 `runRagBaseClue({ abstainThreshold })`；`runYivenoCoreClue` **无此参数**                                       | **未进入** yiveno_core               |
| core 弃答定义                               | `arms/yiveno-core.ts`：`abstain = ranked.length === 0`（`fuseHybridMatches`→`buildRecallResult` 空/`no_match`）                | 与相位无关的同一条路径               |
| 分数来源                                    | validation 负例 top1 ∈ **[79, 254]**（Hybrid 融合分）；0.494 是 **rag_base** 余弦阈值                                          | 不可与 core 分数直接比               |
| `liftSemanticTopInHybridFusion`（3C）       | 仅对已有融合序做语义 Top-N 位次抬升；**不**从空池造候选、**不**放宽佐证门 / minScore                                           | **不能**单独制造 `ranked.length>0`   |
| 相位分叉                                    | `run-dev` / `run-validation` 对 yiveno_core 调用同一 `runYivenoCoreClue`；validation 仅冻结 rag_base 阈值、禁止回写主 manifest | **无** validation 专用弃答短路       |
| 开发集对照                                  | `run-2026-12-06_19-53-30`：104 负例中 **90 abstain**、14 false-hit（negFH=0.135）                                              | 同臂弃答在「无虚词假佐证」时**有效** |

跑次事实（已冻结，未重跑）：`run-2026-12-07_04-17-54` 负例 156/156 `abstain=false` 且 `ranked.length>0`；`negAbs=0.000`。

## 3. 定性结论（二选一）

### **A — 验证集负例生成缺陷（负例在机制上被当成可答）**

**主因：** validation 为避开 holdout 同文哈希而改写的负例表面模板，把大量功能词灌进规则 `contentTerms`；佐证门是「至少一个 contentTerm 有库内词面」→ 虚词几乎总能撞上语料 → Hybrid 交付硬滤后仍非空 → core 按 `ranked.length===0` 计，**永不弃答** → `negFH=1.000`。

**不是 B：** core 在 validation 相位并未关掉弃答；0.494 本就不作用在 yiveno_core；开发集同臂 negAbs=0.865 证明弃答链路可用。根因在**评测负例措辞与 parse/佐证的交互**，不在相位分叉。

**3C 是否沾边：** **否（非主因）**。`liftSemanticTopInHybridFusion` 只重排已有候选；本故障在「虚词假佐证把门打开」之前已决定邻域非空。开发集修后 negFH 仍 0.135，亦说明 3C 未破坏负例弃答。

### 波次收官应怎么写

1. **Batch 3C 开发集护栏仍成立**（R@5 净增；negFH/negAbs 未恶化）。
2. **validation 一次性验真 negFH 门未过的主因 = 验证集负例模板缺陷（结论 A）**，不是 Hybrid 位次保护回归，也不是 core validation 弃答失效。
3. **收官表述建议：** 「3C 机制合入；validation 验真因负例表面模板引入虚词假佐证导致 negFH 不可比，评测集需另 Brief 重生后再一次性验真；本波不对验证集调参/重跑选型。」
4. **后续修复方向（本批不做）：** 负例模板对齐开发集短式 / 禁止把否定陈述虚词写入 clue 表面以致进入 `contentTerms`；重生 `validation-2026-12-07` clues 后只跑一次验真。

## 4. 门禁

| 命令                                | 结果              |
| ----------------------------------- | ----------------- |
| `cd extension && bun run test:must` | **29 / 215** 全绿 |

## 5. 本批文件

| 路径   | 说明                                    |
| ------ | --------------------------------------- |
| 本文件 | 只读诊断 disposition（结论 A + 证据表） |

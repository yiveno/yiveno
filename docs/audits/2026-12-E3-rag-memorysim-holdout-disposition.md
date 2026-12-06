---
title: 2026-12 E3 rag-memorysim 留出集正式跑 disposition
created: 2026-12-07T00:58:52+08:00
updated: 2026-12-07T00:59:54+08:00
author: agent:cursor
scope: extension/tests/eval/rag-memorysim E3 留出集六臂正式表 + 地基门/增益门
status: complete
upstream: E2.1 commit 196754f5 / HEAD 起点 60b6e055 + run-2026-12-06_05-44-00
downstream: runs/run-2026-12-06_14-06-21 + e3-acceptance-evidence.json + e3-gate-stats.json
---

# E3 rag-memorysim 留出集正式跑 disposition

## Step 0 修正口径

| 项                      | 值                                                                                                                                                                                                   |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| HEAD（开工）            | `60b6e0554d9393169184a0a3f7bcdd69fc27c7b5`                                                                                                                                                           |
| 总线索                  | **1300**（开发集 **896** + 留出集 **404**）                                                                                                                                                          |
| 留出分档                | exact 63 · semi-vague 103 · vague-associative 108 · false-memory 78 · negative 52                                                                                                                    |
| 留出身份                | `stableStringify(clues)+"\n"` → sha256 **`06d78574bd4bb7527ee2f65c883524a0d42a8bbe9f3f9a29859ead2f6f0fe675`**（与 manifest `cluesHoldoutSha256` 一致）                                               |
| 磁盘 pretty-print       | 仅记录；**未**改写 `frozen/clues-holdout.json`                                                                                                                                                       |
| 未跑证据                | 开发集 metrics `holdoutNotRun=true`；无既有 holdout run 目录                                                                                                                                         |
| 命题/锚（E2.1 derived） | coverage **0.910** · dropped **0** · emb dim **1024**；anchors **4870** · coverage **1.0** · sourceQuote pass **4870**；`compileTransport=deepseek_direct`（prompt=worker 镜像；绕过 hosted 日配额） |
| `extension/src`         | **全程无改动**                                                                                                                                                                                       |

## E3-0 holdout 相位

| 项       | 内容                                                                          |
| -------- | ----------------------------------------------------------------------------- |
| 入口     | `--phase run-holdout`（默认 `run-dev` 行为不变）                              |
| 线索     | `clues-holdout.json`；abstain 用冻结开发集阈值 `0.494`（禁止 holdout 重校准） |
| metrics  | `split=holdout` · `holdoutNotRun=false` · `kind=rag-memorysim-e3-holdout`     |
| contract | **11/11**（含 n=404 / 分档 / 内容哈希 / meta）                                |
| 门禁     | contract 11 · `test:must` 212 · typecheck pass · knip exit 0                  |

## E3-1 正式跑

| 项        | 值                                                                                             |
| --------- | ---------------------------------------------------------------------------------------------- |
| runId     | **`run-2026-12-06_14-06-21`**                                                                  |
| 臂        | rag_base · rag_strong · yiveno_current · yiveno_core · yiveno_dreaming_sem · yiveno_memory_sim |
| 隔离      | 每臂独立进程 · `--arm-isolation=process` · 同 run resume                                       |
| Strong    | `e2-strong-v3`；query/LLM 失败面见下                                                           |
| base/core | query embed **`bypassCache`**                                                                  |
| Yiveno    | hosted understand；Dreaming-Sem / MemorySim 用 E2.1 derived                                    |
| 余额      | **无** `insufficient_balance`；未触发重试循环                                                  |

## E3-2 跑次验收

| 门禁                            | 结果                                                                                                                |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| 每臂 n=404 · clueId 唯一        | **通过**（六臂）                                                                                                    |
| errorCount                      | 六臂均为 **0**                                                                                                      |
| Strong `insufficient_balance`   | **0**                                                                                                               |
| empty+parse+other 失败率        | **0%**（≤15%）                                                                                                      |
| JSONL 重算 micro match          | **`allMicroMatch=true`**                                                                                            |
| `harnessContentSha256` 三处一致 | **`3a2df166…1e2a`**（manifest / metrics / evidence）                                                                |
| `strongFailureSurface`          | 非空：ok=404 · empty/parse/other/balance=0                                                                          |
| `latencyValidity`               | base/core=`valid_query_embed_cold_bypass`；strong=`valid_wall_clock_hrtime`；三 Yiveno hosted=`warm_or_mixed_cache` |
| 未提交                          | derived 全量 JSON · embed-cache · llm-cache（gitignore）                                                            |

证据：`runs/run-2026-12-06_14-06-21/e3-acceptance-evidence.json`

## E3-3 六臂微平均（holdout n=404）

| 臂                  |       R@1 |       R@5 |       MRR |    nDCG@5 | negFH |    negAbs | posFalseAbs |  fmRescue | medLat | coldMed | err |
| ------------------- | --------: | --------: | --------: | --------: | ----: | --------: | ----------: | --------: | -----: | ------: | --: |
| rag_base            |     0.055 |     0.296 |     0.165 |     0.177 | 0.519 |     0.481 |       0.018 |     0.192 |   1215 |    1215 |   0 |
| rag_strong          | **0.102** | **0.369** | **0.186** | **0.231** | **0** | **1.000** |       0.077 | **0.205** |    839 |    6553 |   0 |
| yiveno_current      |     0.044 |     0.321 |     0.147 |     0.179 | 0.173 |     0.827 |       0.102 |     0.205 |   3257 |    3257 |   0 |
| yiveno_core         |     0.044 |     0.274 |     0.132 |     0.153 | 0.173 |     0.827 |       0.040 |     0.167 | 1498.5 |  1498.5 |   0 |
| yiveno_dreaming_sem |     0.051 |     0.318 |     0.151 |     0.180 | 0.212 |     0.788 |       0.095 |     0.192 |   3410 |    3410 |   0 |
| yiveno_memory_sim   |     0.055 |     0.339 |     0.161 |     0.194 | 0.231 |     0.769 |       0.102 |     0.179 |   3614 |    3614 |   0 |

对照开发集（E2.1）：holdout 上 strong R@5 **0.369** > 开发集 0.346；current holdout **0.321** > 开发集 0.269。

### 分档（byStratum · 摘要）

| stratum           |   n | strong R@5/救援/neg        | current       | memory_sim    |
| ----------------- | --: | -------------------------- | ------------- | ------------- |
| exact             |  63 | R@5 **0.730**              | 0.651         | 0.683         |
| semi-vague        | 103 | R@5 **0.427**              | 0.408         | **0.437**     |
| vague-associative | 108 | R@5 **0.102**              | 0.046         | 0.046         |
| false-memory      |  78 | fmRescue 0.205             | 0.205         | 0.179         |
| negative          |  52 | negFH **0** / negAbs **1** | 0.173 / 0.827 | 0.231 / 0.769 |

### bySourceQueryType（R@5 或对应率）

| type                  |  base |    strong | current |  core | dream |       mem |
| --------------------- | ----: | --------: | ------: | ----: | ----: | --------: |
| concrete              | 0.587 | **0.730** |   0.651 | 0.587 | 0.683 |     0.683 |
| paraphrase            | 0.540 |     0.492 |   0.556 | 0.444 | 0.556 | **0.603** |
| temporal              | 0.075 | **0.325** |   0.175 | 0.150 | 0.125 |     0.175 |
| associative           | 0.061 |     0.061 |   0.030 | 0.015 | 0.030 |     0.030 |
| vague                 | 0.071 | **0.167** |   0.071 | 0.071 | 0.048 |     0.071 |
| false_memory (rescue) | 0.192 |     0.205 |   0.205 | 0.167 | 0.192 |     0.179 |
| negative (negFH)      | 0.519 |     **0** |   0.173 | 0.173 | 0.212 |     0.231 |

### byPersona（R@5 · strong / current / memory_sim；每 persona n≈31）

| persona              | strong | current | memory_sim |
| -------------------- | -----: | ------: | ---------: |
| academic-researcher  |  0.381 |   0.333 |      0.381 |
| casual-light-user    |  0.381 |   0.286 |      0.333 |
| creator              |  0.286 |   0.238 |      0.238 |
| deep-researcher      |  0.238 |   0.238 |      0.238 |
| fragmented-browser   |  0.286 |   0.333 |      0.333 |
| hoarder              |  0.429 |   0.333 |      0.333 |
| indie-dev-researcher |  0.571 |   0.333 |      0.333 |
| knowledge-worker     |  0.476 |   0.286 |      0.333 |
| misremembering-user  |  0.381 |   0.381 |      0.381 |
| non-organizer        |  0.429 |   0.381 |      0.381 |
| product-manager      |  0.286 |   0.333 |      0.333 |
| scene-memory-user    |  0.273 |   0.318 |      0.364 |
| task-sprinter        |  0.381 |   0.381 |      0.429 |

### 配对 bootstrap / McNemar

| 项                                                   | 值                                                  |
| ---------------------------------------------------- | --------------------------------------------------- |
| seed                                                 | **20261206**                                        |
| reps                                                 | **10000**                                           |
| 地基（exact+semi-vague n=166）delta = current−strong | −0.0422 · 95% CI **[−0.133, +0.048]**（含 0）       |
| 地基 McNemar                                         | b=24 · c=31 · χ²≈0.655 · discordant=55              |
| 增益（vague+fm n=186）delta = mem−strong             | −0.0430 · 95% CI **[−0.086, 0]**（含 0 / 贴边上界） |

## 地基门判定

**分母：** exact + semi-vague · **n=166**

| 项                     | 值                  |
| ---------------------- | ------------------- |
| rag_strong R@5         | **0.542**           |
| yiveno_current R@5     | **0.500**           |
| 差距（strong−current） | **4.22 pp**（>2pp） |
| CI 是否不含 0          | **否**（含 0）      |
| **判定**               | **未证实输**        |

点估计 current 落后 strong >2pp，但配对 bootstrap CI 含 0 → 按预注册规则不得判「地基输」。

## 增益门判定

**分母：** vague-associative + false-memory · **n=186**

| 条件                                | 实测                                              | 过？     |
| ----------------------------------- | ------------------------------------------------- | -------- |
| 路径 A：R@5 领先 ≥10pp 且 CI 不含 0 | lead **−4.30 pp**；CI 含 0                        | 否       |
| 路径 B：R@5 ∈±2pp                   | \|−4.30\| > 2                                     | 否       |
| 路径 B：negFH 低 ≥15pp              | strong 0 → mem 0.231（**更差** −23pp）            | 否       |
| 路径 B：有效冷中位延迟低 ≥40%       | Yiveno=`warm_or_mixed_cache` → **延迟路径未证实** | 否       |
| 弃答正确率 ≥ strong                 | mem 0.769 < strong **1.000**                      | 否       |
| **判定**                            |                                                   | **未过** |

## Dreaming-Sem 次级（相对 yiveno_current）

|   ΔR@1 |   ΔR@5 | ΔnegFH | ΔfmRescue |
| -----: | -----: | -----: | --------: |
| +0.007 | −0.004 | +0.038 |    −0.013 |

命题语义复用相对 Current **无实质增益**；negFH 略升。

## E3-4 失败分类（不贴 clue 原文）

计数为「失败事件」；占比=该类 / 该臂 totalFail。

### yiveno_current（totalFail=257 · 占 n 的 63.6%）

| 类             | 计数 | 占失败 |
| -------------- | ---: | -----: |
| 候选未入池     |  131 |  51.0% |
| 错误记忆未救援 |   62 |  24.1% |
| 错误弃答       |   28 |  10.9% |
| 入池未进 Top5  |   27 |  10.5% |
| 负例误命中     |    9 |   3.5% |

### yiveno_memory_sim（totalFail=257 · 63.6%）

| 类             | 计数 | 占失败 |
| -------------- | ---: | -----: |
| 候选未入池     |  126 |  49.0% |
| 错误记忆未救援 |   64 |  24.9% |
| 错误弃答       |   28 |  10.9% |
| 入池未进 Top5  |   27 |  10.5% |
| 负例误命中     |   12 |   4.7% |

### rag_strong（totalFail=235 · 58.2%）

| 类             | 计数 | 占失败 |
| -------------- | ---: | -----: |
| 候选未入池     |  152 |  64.7% |
| 错误记忆未救援 |   62 |  26.4% |
| 错误弃答       |   21 |   8.9% |
| 入池未进 Top5  |    0 |     0% |
| 负例误命中     |    0 |     0% |

主残差仍是**检索未入池**与 **false-memory 未救援**；MemorySim 未压低这两类，且负例误命中高于 Current。

分档 / persona / transform 明细：`e3-gate-stats.json` → `failureTaxonomy`。

## 证据等级与下一步建议

| 结论                         | 等级       | 说明                                                              |
| ---------------------------- | ---------- | ----------------------------------------------------------------- |
| 留出集六臂表可发表（同口径） | **强**     | n=404 全臂 err=0；JSONL 重算一致；Strong 失败面干净               |
| 地基门「Yiveno 输给 Strong」 | **未证实** | 点估计 −4.2pp 但 CI 含 0                                          |
| 增益门 MemorySim             | **未过**   | R@5 未领先；negFH/弃答劣于 Strong；延迟路径因 hosted 缓存不可核验 |
| Dreaming-Sem                 | **无增益** | 相对 Current 持平略差                                             |

**建议（非本批范围）：**

1. 地基：优先打 exact/semi-vague 的「候选未入池」与 temporal 弱档，再谈重排。
2. 增益：MemorySim 锚未在 vague/false-memory 拉开差距；若续研，先离线评估锚→召回因果，勿扩生产开关。
3. 延迟门：hosted parse 复用可观测前，增益门路径 B 的延迟支路保持「未证实」。
4. 命题口径：E3 derived 仍记 **`deepseek_direct`**（非 hosted derive）。

## 收口门禁

| 命令            | 结果        |
| --------------- | ----------- |
| contract        | **11/11**   |
| test:must       | **212/212** |
| typecheck       | **pass**    |
| knip            | **exit 0**  |
| `extension/src` | **无改动**  |

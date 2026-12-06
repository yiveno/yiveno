---
title: 2026-12 E2 rag-memorysim Dreaming-Sem / MemorySim disposition
created: 2026-12-06T17:26:18+08:00
updated: 2026-12-06T21:21:16+08:00
author: agent:cursor
scope: extension/tests/eval/rag-memorysim E2 闭合核查（C1–C7）
status: complete
upstream: E1b run-2026-12-05_10-48-54 + E2 闭合核查批 Brief
downstream: runs/run-2026-12-06_05-44-00 + frozen/derived/* + e2-acceptance-evidence.json
note: E2.1 后六臂 metrics/evidence 由 JSONL 重生成（不重跑臂）；Dreaming-Sem 数字以重生成后为准
---

# E2 Dreaming-Sem / MemorySim disposition（闭合核查）

## Step 0 定锚（闭合批开工）

| 项                 | 值                                                                                                                       |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| HEAD               | `02983fbd287a21506fcbc97f6f24b28fcdffb43d`                                                                               |
| 范围               | 仅 `extension/tests/eval/rag-memorysim/**`、`extension/scripts/rag-memorysim-run.mjs`、`.prettierignore`、本 disposition |
| `extension/src` 脏 | **空**（`git diff --name-only HEAD -- extension/src`）                                                                   |
| 评测进程           | 开工时无；C3 期间有 `rag-memorysim:run`，收口时已退出                                                                    |

### 改动前门禁摘要

| 命令                                                                                          | 结果                                                                                                               |
| --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `cd extension && bun run test:run -- tests/eval/rag-memorysim/rag-memorysim-contract.test.ts` | **8/8**                                                                                                            |
| `cd extension && bun run test:must`                                                           | **209/209**                                                                                                        |
| `cd extension && bun run test:run`                                                            | **2706/2706**                                                                                                      |
| `bun run i18n:check`                                                                          | **通过**（1007 keys）                                                                                              |
| `cd extension && bun run typecheck`                                                           | 初测有 E2 eval TS 错 → 已修；复测 **通过**                                                                         |
| `bun run knip`                                                                                | **exit 0**                                                                                                         |
| `cd extension && bun run lint:check`                                                          | **失败（既有）**：`PortraitPanel.vue` 5× error（非本批）；本批曾有 `offline-derive.ts` unused `dirname` → **已修** |

## E2-C1 开关探针

```text
node tests/eval/rag-memorysim/scripts/probe-dreaming-switch-binding.mjs
```

完整 JSON：

```json
{
  "before": { "preferReadEnabled": false, "semanticNoteMatchEnabled": false },
  "after": { "preferReadEnabled": true, "semanticNoteMatchEnabled": true },
  "liveBindingOk": true
}
```

**结论：** `liveBindingOk=true` → **不**重跑 Dreaming-Sem / MemorySim。

证据：`extension/tests/eval/rag-memorysim/scripts/probe-dreaming-switch-binding.mjs`

## E2-C2 派生校验

产物：`runs/run-2026-12-06_05-44-00/derived-validation.json`

### 命题

| 项                   | 值                                                  |
| -------------------- | --------------------------------------------------- |
| rows 总数            | 2912                                                |
| status               | ok 1316 · empty 233 · omitted 21 · **dropped 1342** |
| discardedUntraceable | 16                                                  |
| compileModel         | `deepseek-flash`                                    |
| embed                | `@cf/baai/bge-m3` · count **1973** · dim **1024**   |
| 有命题源覆盖率       | **0.452**（1315/2912）                              |

### 锚

| 项                   | 值                                                        |
| -------------------- | --------------------------------------------------------- |
| anchors 总数         | 4870                                                      |
| discardedUntraceable | 0                                                         |
| embed                | `@cf/baai/bge-m3` · count **4870** · dim **1024**         |
| 有锚源覆盖率         | **1.0**（2912/2912）                                      |
| sourceQuote 重算     | **pass 4870 / fail 0**（冻结语料 + `source-text` 同口径） |

**MemorySim 锚断言范围：** 每条锚的 `sourceQuote` 须为对应 `sourceItemId` 原件 `memoryItemSourceText` 或 `memoryItemTitle` 的可追溯子串（大小写不敏感 / 空白折叠）；失败锚在派生期丢弃并计入 `discardedUntraceable`（本跑 0）。

## E2-C3 同代码基线三臂

| 项                                | 值                                             |
| --------------------------------- | ---------------------------------------------- |
| 跑次（六臂同目录）                | **`run-2026-12-06_05-44-00`**（未新开 run id） |
| 臂                                | `rag_base` / `yiveno_current` / `yiveno_core`  |
| n / 唯一 id / err                 | 各 **896 / 896 / 0**                           |
| `yiveno_current` understandSource | `llm` **895** · `rules_fallback` **1**         |

**六臂表不再并 E1b。**

### 冷查询中位 caveat

- `yiveno_current` / Dreaming-Sem / MemorySim / Strong：有非缓存命中行 → `medianColdLatencyMs` 有值。
- `rag_base` / `yiveno_core`：本闭合批在**暖 embed 缓存**下重跑，**896 行 `cacheHit=true`** → 冷行集合为空 → `medianColdLatencyMs=null`（字段齐备，值为空）；`medianLatencyMs` 仍为墙钟（base≈1ms · core≈43.5ms）。曾试空缓存冷跑会强制重 embed 全库索引，成本过高已中止。

### Yiveno 臂延迟 caveat

Dreaming-Sem / MemorySim / Current 的 `latencyMs` 含 hosted 理解 + embed；**受 parse/LLM 结果缓存与 embed 缓存影响**。Current 本批 `cacheHit=false` 全行（臂侧固定标记），冷中位=全行中位。

## E2-C4 证据一致性

| 项                   | 值                                                                                                                                                     |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| harnessContentSha256 | `6beff17fff5caafc3db5eff182a78137b4eab210d451cb6ff7af85a4befcbd9f`                                                                                     |
| 一致面               | manifest ≡ metrics ≡ acceptance ≡ 现场重算                                                                                                             |
| strongFailureSurface | 非空：ok **896** · errorRate **0**                                                                                                                     |
| latencyValidity      | 六臂皆 `valid_wall_clock_hrtime`                                                                                                                       |
| errorCountByArm      | 六臂皆 **0**                                                                                                                                           |
| llm 统计             | **`status: unavailable`** — `llm-client` 仅服务 `rag_strong`；`yiveno_*` 走 hosted completer，本批未汇总 hosted 网络计数；各臂 `meanLlmCalls` 见 micro |
| acceptance           | `e2-acceptance-evidence.json` · **`allMicroMatch=true`** · 六臂 diffs 皆空                                                                             |

### harness 排除（非 run-time）

`harness-integrity.ts` 走路经 **跳过** `scripts/`（及 `frozen/` / `runs/`）。

| 排除                                           | 理由                                |
| ---------------------------------------------- | ----------------------------------- |
| `scripts/probe-dreaming-switch-binding.mjs` 等 | 闭合探针 / 验收脚本，不进臂执行路径 |
| `scripts/write-e2-acceptance-evidence.mjs`     | 事后重算，不进 run-time             |
| `scripts/write-derived-validation.mjs`         | 派生摘要，不进 run-time             |
| `scripts/read-dreaming-switches-via-alias.ts`  | 探针辅助模块                        |

## E2-C5 manifest 口径

| 字段                        | 含义                                                                                          |
| --------------------------- | --------------------------------------------------------------------------------------------- |
| `finalHead=02983fbd…`       | **E2 开跑前 HEAD**，不是 E2 最终提交                                                          |
| `e2ClosureHead`             | 闭合批写 evidence 时的 `git rev-parse HEAD`（本批提交前仍为 02983fbd）                        |
| `recallProdUnchanged=false` | **`a85380f4..02983fbd` 期间其它批次**改过 Recall 检索相关生产路径的历史记账；**不是**本批引入 |
| 本批未改生产                | 提交前 `git diff --name-only HEAD -- extension/src` = **空**；提交文件清单见 E2-C7            |

## E2-C6 六臂微平均（n=896 · 同跑次 · 无 E1b 并表）

> **E2.1 证据补齐（2026-12-06）：** 六臂 JSONL 未重跑；`write-e2-acceptance-evidence.mjs` 从 JSONL 重算 metrics/evidence。  
> Dreaming-Sem 新数（命题覆盖修复后 896 真重跑）：R@1 **0.049** · R@5 **0.277** · MRR **0.148** · negFH **0.163** · fmRescue **0.214** · medLat **2663**。  
> 命题修复走 eval `--derive-transport=deepseek_direct`（绕过 hosted 日配额；prompt = worker 镜像）。**E3 报告须保留该口径**，不得写成 hosted derive。

| 臂                  |   R@1 |   R@5 |   MRR | nDCG@5 | negFH | negAbs | fmRescue | medLat | coldMedLat | err | meanLlm |
| ------------------- | ----: | ----: | ----: | -----: | ----: | -----: | -------: | -----: | ---------: | --: | ------: |
| rag_base            | 0.072 | 0.295 | 0.171 |  0.186 | 0.529 |  0.471 |    0.253 |      1 |   **null** |   0 |       0 |
| rag_strong          | 0.097 | 0.346 | 0.182 |  0.223 |     0 |  1.000 |    0.291 |   6339 |       7996 |   0 |       2 |
| yiveno_current      | 0.054 | 0.269 | 0.149 |  0.163 | 0.135 |  0.865 |    0.225 |   2386 |       2386 |   0 |       1 |
| yiveno_core         | 0.054 | 0.266 | 0.146 |  0.160 | 0.135 |  0.865 |    0.236 |   43.5 |   **null** |   0 |       0 |
| yiveno_dreaming_sem | 0.049 | 0.277 | 0.148 |  0.165 | 0.163 |  0.837 |    0.214 |   2663 |       2663 |   0 |       1 |
| yiveno_memory_sim   | 0.057 | 0.266 | 0.150 |  0.164 | 0.173 |  0.827 |    0.225 |   1306 |       1306 |   0 |       1 |

### 原始 query type（R@5；false_memory=rescue；negative=negFH）

| type              |  base | strong | current |  core | dreaming_sem | memory_sim |
| ----------------- | ----: | -----: | ------: | ----: | -----------: | ---------: |
| concrete          | 0.650 |  0.752 |   0.569 | 0.562 |        0.584 |      0.562 |
| paraphrase        | 0.496 |  0.539 |   0.468 | 0.475 |        0.489 |      0.461 |
| temporal          | 0.089 |  0.211 |   0.133 | 0.100 |        0.133 |      0.133 |
| vague             | 0.114 |  0.114 |   0.068 | 0.068 |        0.068 |      0.068 |
| associative       | 0.019 |  0.019 |   0.013 | 0.019 |        0.013 |      0.013 |
| false_memory      | 0.253 |  0.291 |   0.225 | 0.236 |        0.214 |      0.225 |
| negative（↓更好） | 0.529 |      0 |   0.135 | 0.135 |        0.163 |      0.173 |

## E2-C7 门禁与提交

收口前复跑：

- contract：**8/8**
- `git diff --name-only HEAD -- extension/src`：**空**

提交与 push 结果写在对话最终汇报（commit hash / 文件清单 / `git status`）。

---
title: 2026-12 E1b rag-memorysim Strong v2 disposition
created: 2026-12-05T18:48:38+08:00
updated: 2026-12-05T21:15:00+08:00
author: agent:cursor
scope: extension/tests/eval/rag-memorysim E1b Strong 硬化与四臂新鲜重跑
status: complete
upstream: E1 run-2026-12-04_14-53-48 + E1b 续行指令
downstream: runs/run-2026-12-05_10-48-54 metrics + e1b-acceptance-evidence.json
---

# E1b Strong v2 disposition

## 前置（E1 收尾）

| 项                | 值                                                                                  |
| ----------------- | ----------------------------------------------------------------------------------- |
| E1 HEAD（开跑时） | `4c5b88f4743790799cb95eb2b3d0274186b19f1c`                                          |
| 开跑基线 codeHead | `a85380f423bd8fdcc744dc969d467393d09b9bc1`                                          |
| E1b 跑次          | `run-2026-12-05_10-48-54`                                                           |
| Strong configId   | `e1b-strong-v2`                                                                     |
| manifestSha256    | `23c23fce1722d6c98cf38be194599e78153bf68d1b9c01d229bd8f621d7cf26a`                  |
| 验收证据          | `runs/run-2026-12-05_10-48-54/e1b-acceptance-evidence.json`（`allMicroMatch=true`） |

## E1b-01 · 根因定位（接 e107-strong-v1 · n=896）

原始失败面：empty 209 · parse（`JSON Parse error: Expected ']'`）51 · `llm_json_missing` 24 · socket 1 · balance 0。

| 根因类    | 计数（行级） | 说明                                                                                                     |
| --------- | -----------: | -------------------------------------------------------------------------------------------------------- |
| 空内容    |          209 | `error=llm_empty_response`；全部 `llmCalls=2`（rewrite 过、rerank 空）；缓存不写空响应；median lat≈46.6s |
| JSON 截断 |           75 | 51× `Expected ']'` + 24× `llm_json_missing`（无闭合 `}` 的半截对象，同属截断）                           |
| 格式漂移  |            0 | 未见完整但非 JSON 的「跑题」正文                                                                         |
| 超时      |            0 | 无 timeout 字面                                                                                          |
| 其它      |            1 | socket 意外关闭                                                                                          |

### 空内容样本（脱敏）

1. `clueId=academic-researcher:fm-author_replace-q-055` · `error=llm_empty_response` · lat=49842 · llmCalls=2
2. `clueId=academic-researcher:fm-author_replace-q-056` · `error=llm_empty_response` · lat=49260 · llmCalls=2

### JSON 截断样本（脱敏 · llm-cache）

1. len=94：`{"ranking":[{"id":"66d03caa-…","score":0.72},{"id":"6e5dd22a-6f5d-53`
2. len=154：`{"ranking":[{"id":"da032af7-…","score":0.78},{"id":"bdeb7fc6-…","score":0.74},{"id":"44c35bbc-45c3-5d4`

**机制缺陷（v2 已修）：** 先缓存再 parse → 截断文永久污染；parse 失败不重试。

## E1b-02 · 配置硬化

| 项                       | e107-strong-v1      | e1b-strong-v2                   |
| ------------------------ | ------------------- | ------------------------------- |
| configId                 | e107-strong-v1      | **e1b-strong-v2**               |
| maxTokens                | 2048                | **8192**                        |
| response_format          | 无                  | **`{type:json_object}`**        |
| empty/parse 重试         | 仅 empty/网络       | **同 prompt ≤2 次**（含 parse） |
| 解析                     | indexOf/lastIndexOf | **首个完整对象 + 截断闭合容错** |
| 缓存                     | 任意非空文本        | **仅可解析 JSON**；坏缓存丢弃   |
| Top-30 / Top-5 / prompts | 不变                | **不变**（promptsSha 未变）     |

## E1b-03 · 重跑验收

| 门禁                                | 结果                                           |
| ----------------------------------- | ---------------------------------------------- |
| n=896 且 id 唯一                    | **通过**                                       |
| Strong 失败率 empty+parse+other     | **0%**（≤15%）                                 |
| insufficient_balance                | **0**                                          |
| 全行 `strongConfigId=e1b-strong-v2` | **通过**                                       |
| metrics 原始行重算 match            | **`allMicroMatch=true`**                       |
| 四臂延迟列                          | **全部 `valid_wall_clock_hrtime`**（reused=0） |

## E1b-04 · 四臂指标

### 微平均（n=896）

| 臂             |       R@1 |       R@5 |   MRR | nDCG@5 | negFH |    negAbs | posFalseAbs |  fmRescue |     medLat |
| -------------- | --------: | --------: | ----: | -----: | ----: | --------: | ----------: | --------: | ---------: |
| rag_base       |     0.072 |     0.295 | 0.171 |  0.186 | 0.529 |     0.471 |       0.018 |     0.253 |          1 |
| rag_strong     | **0.090** | **0.316** | 0.171 |  0.207 | **0** | **1.000** |       0.057 | **0.302** | **5076.5** |
| yiveno_current |     0.054 |     0.269 | 0.148 |  0.163 | 0.135 |     0.865 |       0.120 |     0.231 |       2754 |
| yiveno_core    |     0.054 |     0.266 | 0.146 |  0.160 | 0.135 |     0.865 |       0.041 |     0.236 |         56 |

相对 E1（e107）：Strong R@5 0.238→**0.316**；失败面 31.8%→**0%**。

### 分档（byStratum · R@5 / 专用列）

| 臂             | exact R@5 | semi-vague R@5 | vague-assoc R@5 |  fmRescue | negFH |    negAbs |
| -------------- | --------: | -------------: | --------------: | --------: | ----: | --------: |
| rag_base       |     0.650 |          0.338 |           0.054 |     0.253 | 0.529 |     0.471 |
| rag_strong     | **0.693** |      **0.381** |           0.041 | **0.302** | **0** | **1.000** |
| yiveno_current |     0.569 |          0.338 |           0.033 |     0.231 | 0.135 |     0.865 |
| yiveno_core    |     0.562 |          0.329 |           0.037 |     0.236 | 0.135 |     0.865 |

### 原始 query type 子表（R@5；false_memory 用 rescue；negative 用 negFH）

| type                   |   n |  base |    strong | current |  core |
| ---------------------- | --: | ----: | --------: | ------: | ----: |
| concrete               | 137 | 0.650 | **0.693** |   0.569 | 0.562 |
| paraphrase             | 141 | 0.496 | **0.532** |   0.468 | 0.475 |
| temporal               |  90 | 0.089 | **0.144** |   0.133 | 0.100 |
| vague                  |  88 | 0.114 |     0.080 |   0.068 | 0.068 |
| associative            | 154 | 0.019 |     0.019 |   0.013 | 0.019 |
| false_memory（rescue） | 182 | 0.253 | **0.302** |   0.231 | 0.236 |
| negative（negFH↓更好） | 104 | 0.529 |     **0** |   0.135 | 0.135 |

### Strong 失败面与延迟

- ok 896 · empty 0 · parse 0 · other 0 · balance 0 · errorRate **0**
- Strong medLat **5076.5 ms**（墙钟有效）

### 门禁实测

- contract test：**4/4**
- `e1b-acceptance-evidence.json`：`allMicroMatch=true`

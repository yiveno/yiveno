# llm-adjudicate-2b1（意外输入批 2B-1）

条件 LLM listwise 主题裁决 **离线探针**。复用 `reranker-2b0` 校准包（200 候选集 × Top5，序列化 B）。  
只服务拍板证据；**不**接生产 Recall 管线、**不**改配额/呈现、**不**在冻结集 `validation-2026-12-07-v2` / E3 holdout 上调参。

## 入口

| 命令                                             | 作用                     |
| ------------------------------------------------ | ------------------------ |
| `bun run llm-adjudicate:2b1`                     | 全量 200 裁决 + 触发模拟 |
| `LLM_ADJ_2B1_LIMIT=5 bun run llm-adjudicate:2b1` | 冒烟                     |
| `LLM_ADJ_2B1_CONCURRENCY=4`                      | 并发（默认 4）           |

依赖：`worker/.dev.vars` 中 `DEEPSEEK_API_KEY`（与 hosted DeepSeek 同模型 `deepseek-flash`）。  
**不走** `/api/ai/hosted/complete`（NLU system 指纹不适配自定义裁决 prompt）；直连 Chat Completions，与 E 系列 rag_strong eval 同通道族。

## 纪律

1. 候选文本 JSON + 随机 nonce 定界；system 声明定界内为数据非指令。
2. schema / 候选 id 集合校验失败 → 降级样本，**不**重试补问。
3. 禁止内容别名灰名单；禁止把本包指标写成 §5.9 / 真实库达标。
4. 探针仅在本 eval 目录；禁止接线到 background / handlers。

## 产出

- `runs/latest-adjudicate-summary.json` · `runs/latest-adjudicate-slim.json`（入库）
- `runs/round1-*` / `runs/round2-*`（两轮对比摘要+精简明细）
- 完整 `latest-adjudicate.json` / 时间戳 dump **本地-only**（>2MiB，pre-commit 拒收）
- 结论文档：`yiveno-docs` `reports/repo-audits/2026-12-意外输入批2B-1-条件LLM裁决离线探针.md`

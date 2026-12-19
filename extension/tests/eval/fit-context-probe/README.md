# fit-context-probe（双向 NLU · 处境契合离线探针）

验证「线索动机理解（fitContext）+ 查询现场交叉契合重排」前两步可行性。  
**只服务拍板证据；不接生产 Recall 管线、不改配额、不在冻结集调参。**

## 入口

| 命令                                        | 作用                                                           |
| ------------------------------------------- | -------------------------------------------------------------- |
| `bun run fit-context:fixtures`              | 重建 `fixtures/situational-fit-pack.json`（40 处境 + 10 精确） |
| `bun run fit-context:parse`                 | L1+fitContext 解析探针                                         |
| `bun run fit-context:rank`                  | listwise 契合重排（读 `latest-parse-slim.json`）               |
| `FIT_CTX_LIMIT=5 bun run fit-context:parse` | 冒烟                                                           |

依赖：`worker/.dev.vars` 中 `DEEPSEEK_API_KEY`（与 2B-1 同通道 `deepseek-flash`）。  
**不走** `/api/ai/hosted/complete`。

## 纪律

1. 候选/线索 JSON + 随机 nonce 定界；system 声明定界内为数据。
2. schema / id 集合失败 → 降级样本，不重试补问。
3. 禁止内容别名灰名单；禁止针对单曲/特例分支；禁止把本包指标写成 §5.9 达标。
4. 探针仅本 eval 目录；禁止接线 background / handlers。

## 验收门

**Parse：** 类型锚 ≥95% · 情绪隔离 ≥95% · 状态时间不误绑 =100% · 精确 fitContext 空 =100%。

**Rank：**

- **主指标** Top2 均为 `fit` 标签 ≥ **90%**（fit 内部互换不算失败）
- 冲突项降队尾 ≥ 80%
- 假空弃答 = 0
- 精确反例零污染（唯一目标保持 Top1）
- 金标 Top2 序：次级参考，**不设门**

## 产出

- `runs/latest-parse-summary.json` · `latest-parse-slim.json`
- `runs/latest-rank-summary.json` · `latest-rank-slim.json`
- `runs/round1-*` / `round2-*`（两轮对比）
- 完整时间戳 dump：本地-only（gitignore）
- 结论文档：`yiveno-docs` `reports/repo-audits/2026-12-双向NLU-处境契合离线探针.md`

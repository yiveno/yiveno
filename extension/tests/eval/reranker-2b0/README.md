# reranker-2b0（意外输入批 2B-0）

Workers AI `@cf/baai/bge-reranker-base` **探针 + 校准包**。只服务拍板证据；**不**接生产 Recall 管线、**不**改呈现、**不**在冻结集 `validation-2026-12-07-v2` / E3 holdout 上调参。

## 入口（已登记）

| 命令                             | 作用                                           |
| -------------------------------- | ---------------------------------------------- |
| `bun run reranker:2b0:fixtures`  | 生成合成 fixture                               |
| `bun run reranker:2b0:probe`     | P1 schema/标度 + P3 四象限 / 延迟 / 序列化 A/B |
| `bun run reranker:2b0:calibrate` | P2 ROC + 双阈值灵敏度                          |

依赖：本机 `worker/wrangler.toml` + `worker/.dev.vars`（经 wrangler `getPlatformProxy` → `env.AI.run`）。  
**须用 Node 跑 probe/calibrate**（Bun 下 remote AI binding 不可用，见 wrangler 报错 `Remote bindings can't work under Bun`）。

## 标注 / 生成纪律

1. **正例**：主题对齐（query 意图 = 摘录意图）；档位 `exact` / `semi_vague` / `vague` / `false_memory` 由规则改写线索，非真人标注。
2. **硬负例**：与正例共享 `contentTerms`（声明可过词面佐证门），但意图错位（如「缓解心情的歌」↔「神经压迫」综述）。
3. **禁止**：内容别名灰名单；把本包指标写成 §5.9 / 真实库达标；改冻结集。
4. **合成 ≠ 真实分布**：见各 fixture `meta.distributionGap`。上线前须真实库抽检。

## 产出

- `fixtures/probe-quadrants.json` · `fixtures/calibration-pack.json`
- `runs/latest-probe-summary.json` · `runs/latest-calibration-summary.json`
- 结论文档：`yiveno-docs` `reports/repo-audits/2026-12-意外输入批2B-0-reranker探针与校准.md`

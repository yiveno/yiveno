# SANE synopsis 先选探针（eval-only）

对照 arXiv:2608.00658v2 第一段：宽召回候选后由 LM 看 synopsis 选 top-k。  
**不改生产代码。** 结论只对记录的模型权重与运行日期成立。

## 跑法

```bash
# Phase 0：零 LLM，冻结并集 + 天花板 + S5
bun ./extension/tests/eval/sane-synopsis/scripts/run-phase0.mjs

# Phase 1 确认轮（去锚定）：Fisher-Yates 洗牌呈现；concrete 聚合还原 100 案
bun ./extension/tests/eval/sane-synopsis/scripts/run-phase1.mjs

# 冒烟
SANE_PHASE1_LIMIT=3 bun ./extension/tests/eval/sane-synopsis/scripts/run-phase1.mjs

# 余额中断后续跑（默认开启；跳过已 parseOk）
bun ./extension/tests/eval/sane-synopsis/scripts/run-phase1.mjs
# 强制全量重跑：SANE_PHASE1_RESUME=0
```

LLM key 经 `lib/load-env.mjs` 从 `worker/.dev.vars` 注入；**禁止**打印或写入产物。

## 去锚定确认轮（相对首轮）

- 候选呈现前 Fisher-Yates 洗牌；3 个固定种子写死在 `run-phase1.mjs`（每 run 一粒）。
- 每案每 run 记录 `perm`（呈现位 → 原始候选下标）；synopsis **不含**原生分 / RRF 序 / `rrfRank`。
- 聚合按原始抽样名单：concrete 对照 **100**（含与可救重叠的 14 案）；仅 LLM 调用层按 `taskId` 去重。
- 门 3 主判 = concrete R@1 **net** 下降 ≤ 1 案；`gross breakage` 只记录不判门。

## 产物

| 文件                                | 说明                                                 |
| ----------------------------------- | ---------------------------------------------------- |
| `runs/frozen-candidates.json`       | 逐案冻结并集候选（**gitignore**；`run-phase0` 再生） |
| `runs/phase0-summary.json`          | 天花板 / S5 / Phase0 门（入库）                      |
| `runs/phase1-summary.json`          | 首轮（RRF 序锚定）四臂 + 判定门（入库，只读对照）    |
| `runs/phase1-cases.json`            | 首轮逐案明细（gitignore）                            |
| `runs/phase1-deanchor-summary.json` | 确认轮汇总 + 五门（入库）                            |
| `runs/phase1-deanchor-cases.json`   | 确认轮逐案明细（gitignore）                          |

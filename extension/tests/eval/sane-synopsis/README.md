# SANE synopsis 先选探针（eval-only）

对照 arXiv:2608.00658v2 第一段：宽召回候选后由 LM 看 synopsis 选 top-k。  
**不改生产代码。** 结论只对记录的模型权重与运行日期成立。

## 跑法

```bash
# Phase 0：零 LLM，冻结并集 + 天花板 + S5
bun ./extension/tests/eval/sane-synopsis/scripts/run-phase0.mjs

# Phase 1：仅 Phase 0 门过后方可跑
bun ./extension/tests/eval/sane-synopsis/scripts/run-phase1.mjs

# 冒烟
SANE_PHASE1_LIMIT=3 bun ./extension/tests/eval/sane-synopsis/scripts/run-phase1.mjs
```

LLM key 经 `lib/load-env.mjs` 从 `worker/.dev.vars` 注入；**禁止**打印或写入产物。

## 产物

| 文件                          | 说明                                                 |
| ----------------------------- | ---------------------------------------------------- |
| `runs/frozen-candidates.json` | 逐案冻结并集候选（**gitignore**；`run-phase0` 再生） |
| `runs/phase0-summary.json`    | 天花板 / S5 / Phase0 门（入库）                      |
| `runs/phase1-summary.json`    | 四臂指标 + 判定门（入库）                            |
| `runs/phase1-cases.json`      | 逐案明细（gitignore）                                |

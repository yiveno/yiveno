---
title: Queue 2B-1/2B-1b Stylelint SL-2 存量清零记录
created: 2026-12-10
updated: 2026-12-10
author: agent:cursor
scope: Stylelint SL-2（间距/圆角/字阶门禁）
status: cleared
upstream: docs/design/Yiveno-设计标准-v1.md §3.2/#3 · §4.5；Queue 2B-1
downstream: extension/stylelint.config.js；website/stylelint.config.js；packages/design-tokens/css/brand.css
---

# Queue 2B-1b · SL-2 存量已清零

> 原 2B-1 盘点 **105** 条；裁决「全清零不留软基线」后本批处置完毕，**SL-2 已转 error**。

## 处置口径

| 组          |    条数 | 处置                                                                                                                                  |
| ----------- | ------: | ------------------------------------------------------------------------------------------------------------------------------------- |
| extension   |      26 | 换 `--space-*` / `--radius-*` / `--text-*`；微小 rem→最近 space 或 1–2px 发丝；GS 阅读段 em + clue-url-chip `0.92em` → 阅读 overrides |
| website vue |      33 | 换 token；clamp 保留、绝对边界改 `--text-fluid-*` / `--space-section*` / `--space-hero*`                                              |
| website css |      46 | 同上；**stylelint glob 扩至** `src/**/*.{css,vue}`                                                                                    |
| **合计**    | **105** | lint:check 全仓 0                                                                                                                     |

## 新增 token（`brand.css`）

- 间距：`--space-indent` (20)、`--space-section` (40)、`--space-section-lg` (56)、`--space-hero-sm`…`--space-hero-xl` (72/80/88/96/112)
- 流体字号边界：`--text-fluid-15` … `--text-fluid-88`（闭集档，仅钉 clamp min/max）

## 规则变更

- `yiveno/token-lock-spacing-radius-font`：**error**（extension + website）
- font-size 允许 token 化 `clamp`/`min`/`max`/`calc`（禁裸 px/rem/em）
- 阅读 overrides：`excerpt-markdown` / Detail / GS Passage·Bookmarks / clue-url-chip；官网 `pages.css` prose

## 映射差 >2px

无（收紧后均 ≤2px；等值或 `calc(token ± 2px)`）。

# GEMINI.md（Yiveno · Gemini 薄指针）

> 只做入口，**不复述**硬规则。冲突时以 `.cursor/rules/project.mdc` 权威优先级为准。

## 开工必读（按序）

1. `.cursor/rules/project.mdc` — 硬规则单一权威
2. `.cursor/rules/session-boot.mdc` — 当下指针 + 冻结铁律（不复制当下）
3. `.cursor/rules/terminology.mdc` — 术语速查
4. `.cursor/rules/docs-sync-iron.mdc` — 文档↔代码同步铁律
5. `yiveno-docs/specs/product/Yiveno-术语表.md` — 术语唯一权威
6. `yiveno-docs/specs/product/CURRENT.md` — 当下焦点手写源

其余权威入口见根目录 `AGENTS.md`。

## Gemini 作业纪律

- **只 commit，不 push**（提示词明示 push 除外）。
- 汇报写入 `yiveno/.signal/outbox/<order_no>.json`（字段契约：`order_no` / `report_md` / `git_head`；文件名=order_no；详规见 `yiveno-docs/specs/cursor-signal-relay-spec-2026-12-16.md`）。
- **首步 gemini arm：** 写 `yiveno/.signal/gemini-signal-armed.txt`——首行订单号，第二行会话标题与当前时间戳，回读确认。

## 说明

Gemini **不**自动加载 `.cursor/rules/`；上表须会话起手先读。规则正文仍在 `.cursor/rules/`（gb 常驻 alwaysApply 为 `agent-core` / `docs-sync-iron` / `project` 三份），本文件不镜像、不瘦身。
